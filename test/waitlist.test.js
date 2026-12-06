import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryRepository } from '../src/repositories/memory.js';
import { createMockPaymentGateway } from '../src/lib/mockPaymentGateway.js';
import { createBookingService } from '../src/services/bookingService.js';
import { createWaitlistService } from '../src/services/waitlistService.js';
import { newId } from '../src/domain/ids.js';

async function setup() {
  
  let current = new Date('2026-12-06T10:00:00Z');
  const now = () => new Date(current);
  const repository = createMemoryRepository();
  const waitlist = createWaitlistService({ repository, now, offerMinutes: 15 });
  const bookings = createBookingService({
    repository,
    paymentGateway: createMockPaymentGateway(),
    now,
    onSeatsFreed: (tierId) => waitlist.offerNext(tierId),
  });
  const event = await repository.insertEvent({
    id: newId(), organizerId: 'org', title: 'Summit', city: 'Lagos',
    venue: '', startsAt: '2027-01-20T12:00:00Z', status: 'published',
  });
  const tier = await repository.insertTier({
    id: newId(), eventId: event.id, name: 'General', priceCents: 100_000, capacity: 1, sold: 0,
  });
  return {
    repository, waitlist, bookings, tier,
    advanceMinutes: (m) => { current = new Date(current.getTime() + m * 60 * 1000); },
  };
}

// Ada holds the only seat. Bayo, Chidi and Dayo join, in that order.
async function soldOutWithQueue(ctx) {
  const ada = await ctx.bookings.book('ada', { tierId: ctx.tier.id, quantity: 1 });
  await ctx.bookings.pay('ada', ada.reference, { paymentToken: 'tok_success' });
  const bayo = await ctx.waitlist.join('bayo', { tierId: ctx.tier.id, quantity: 1 });
  const chidi = await ctx.waitlist.join('chidi', { tierId: ctx.tier.id, quantity: 1 });
  const dayo = await ctx.waitlist.join('dayo', { tierId: ctx.tier.id, quantity: 1 });
  return { ada, bayo, chidi, dayo };
}

const statusOf = async (ctx, entry) => (await ctx.repository.findWaitlistEntry(entry.id)).status;

test('S11 join the waitlist', async (t) => {
  await t.test('is rejected with NOT_SOLD_OUT while seats remain', async () => {
    const ctx = await setup();
    await assert.rejects(ctx.waitlist.join('bayo', { tierId: ctx.tier.id, quantity: 1 }), { code: 'NOT_SOLD_OUT' });
  });
  await t.test('adds people at the end of the line, and refuses a repeat', async () => {
    const ctx = await setup();
    const { bayo, chidi, dayo } = await soldOutWithQueue(ctx);
    assert.deepEqual([bayo.position, chidi.position, dayo.position], [1, 2, 3]);
    await assert.rejects(ctx.waitlist.join('bayo', { tierId: ctx.tier.id, quantity: 1 }), { code: 'ALREADY_ON_WAITLIST' });
  });
});

test('S12 offers, in order, for a limited time', async (t) => {
  await t.test('a freed seat is offered to the first person only, and held for them', async () => {
    const ctx = await setup();
    const { ada, bayo, chidi, dayo } = await soldOutWithQueue(ctx);
    await ctx.bookings.cancel('ada', ada.reference);
    assert.equal(await statusOf(ctx, bayo), 'offered');
    assert.equal(await statusOf(ctx, chidi), 'waiting');
    assert.equal(await statusOf(ctx, dayo), 'waiting');
    assert.equal((await ctx.repository.findTier(ctx.tier.id)).sold, 1);
    await assert.rejects(ctx.bookings.book('zed', { tierId: ctx.tier.id, quantity: 1 }), { code: 'SOLD_OUT' });
  });

  await t.test('an offer that expires passes the seat to the next person', async () => {
    const ctx = await setup();
    const { ada, bayo, chidi } = await soldOutWithQueue(ctx);
    await ctx.bookings.cancel('ada', ada.reference);
    ctx.advanceMinutes(16);
    assert.equal(await ctx.waitlist.expireOffers(), 1);
    assert.equal(await statusOf(ctx, bayo), 'expired');
    assert.equal(await statusOf(ctx, chidi), 'offered');
    assert.equal((await ctx.repository.findTier(ctx.tier.id)).sold, 1);
  });

  await t.test('accepting an expired offer is rejected with OFFER_EXPIRED', async () => {
    const ctx = await setup();
    const { ada, bayo } = await soldOutWithQueue(ctx);
    await ctx.bookings.cancel('ada', ada.reference);
    ctx.advanceMinutes(16);
    await assert.rejects(ctx.waitlist.accept('bayo', bayo.id), { code: 'OFFER_EXPIRED' });
    await assert.rejects(ctx.waitlist.accept('bayo', bayo.id), { code: 'OFFER_EXPIRED' });
  });

  await t.test('accepting in time creates a pending booking for the held seat', async () => {
    const ctx = await setup();
    const { ada, bayo } = await soldOutWithQueue(ctx);
    await ctx.bookings.cancel('ada', ada.reference);
    const booking = await ctx.waitlist.accept('bayo', bayo.id);
    assert.equal(booking.status, 'pending');
    assert.equal(booking.quantity, 1);
    assert.equal(await statusOf(ctx, bayo), 'accepted');
    assert.equal((await ctx.repository.findTier(ctx.tier.id)).sold, 1);
  });
});
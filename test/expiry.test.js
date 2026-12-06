import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryRepository } from '../src/repositories/memory.js';
import { createMockPaymentGateway } from '../src/lib/mockPaymentGateway.js';
import { createBookingService } from '../src/services/bookingService.js';
import { newId } from '../src/domain/ids.js';

async function setup() {
  let current = new Date('2026-12-06T10:00:00Z');
  const now = () => new Date(current);
  const repository = createMemoryRepository();
  const bookings = createBookingService({
    repository, paymentGateway: createMockPaymentGateway(), now, holdMinutes: 15,
  });
  const event = await repository.insertEvent({
    id: newId(), organizerId: 'org', title: 'Summit', city: 'Lagos',
    venue: '', startsAt: '2027-01-20T12:00:00Z', status: 'published',
  });
  const tier = await repository.insertTier({
    id: newId(), eventId: event.id, name: 'General', priceCents: 100_000, capacity: 3, sold: 0,
  });
  return {
    repository, bookings, tier,
    advanceMinutes: (m) => { current = new Date(current.getTime() + m * 60 * 1000); },
  };
}

const sold = async (ctx) => (await ctx.repository.findTier(ctx.tier.id)).sold;
const statusOf = async (ctx, ref) => (await ctx.repository.findBookingByReference(ref)).status;

test('S10 unpaid bookings expire', async (t) => {
  await t.test('an old pending booking is cancelled and its seats released once', async () => {
    const ctx = await setup();
    const b = await ctx.bookings.book('ada', { tierId: ctx.tier.id, quantity: 2 });
    ctx.advanceMinutes(16);
    assert.equal(await ctx.bookings.expireUnpaid(), 1);
    assert.equal(await statusOf(ctx, b.reference), 'cancelled');
    assert.equal(await sold(ctx), 0);
    assert.equal(await ctx.bookings.expireUnpaid(), 0);
    assert.equal(await sold(ctx), 0);
  });

  await t.test('a fresh pending booking is left alone', async () => {
    const ctx = await setup();
    const b = await ctx.bookings.book('ada', { tierId: ctx.tier.id, quantity: 1 });
    ctx.advanceMinutes(5);
    assert.equal(await ctx.bookings.expireUnpaid(), 0);
    assert.equal(await statusOf(ctx, b.reference), 'pending');
  });

  await t.test('a paid booking never expires', async () => {
    const ctx = await setup();
    const b = await ctx.bookings.book('ada', { tierId: ctx.tier.id, quantity: 1 });
    await ctx.bookings.pay('ada', b.reference, { paymentToken: 'tok_success' });
    ctx.advanceMinutes(120);
    assert.equal(await ctx.bookings.expireUnpaid(), 0);
    assert.equal(await statusOf(ctx, b.reference), 'paid');
    assert.equal(await sold(ctx), 1);
  });

  await t.test('paying an expired booking is rejected with BOOKING_EXPIRED', async () => {
    const ctx = await setup();
    const b = await ctx.bookings.book('ada', { tierId: ctx.tier.id, quantity: 1 });
    ctx.advanceMinutes(16);
    await assert.rejects(
      ctx.bookings.pay('ada', b.reference, { paymentToken: 'tok_success' }),
      { code: 'BOOKING_EXPIRED' },
    );
    assert.equal(await sold(ctx), 0);
  });

  await t.test('still BOOKING_EXPIRED after the job already cancelled it', async () => {
    const ctx = await setup();
    const b = await ctx.bookings.book('ada', { tierId: ctx.tier.id, quantity: 1 });
    ctx.advanceMinutes(16);
    await ctx.bookings.expireUnpaid();
    await assert.rejects(
      ctx.bookings.pay('ada', b.reference, { paymentToken: 'tok_success' }),
      { code: 'BOOKING_EXPIRED' },
    );
  });
});
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryRepository } from '../src/repositories/memory.js';
import { createMockPaymentGateway } from '../src/lib/mockPaymentGateway.js';
import { createBookingService } from '../src/services/bookingService.js';
import { newId } from '../src/domain/ids.js';

const EVENT_START = '2026-12-20T12:00:00Z';

async function setup(nowIso) {
  const repository = createMemoryRepository();
  const paymentGateway = createMockPaymentGateway();
  const service = createBookingService({
    repository,
    paymentGateway,
    now: () => new Date(nowIso),
  });
  const event = await repository.insertEvent({
    id: newId(), organizerId: 'org', title: 'Summit', city: 'Lagos',
    venue: '', startsAt: EVENT_START, status: 'published',
  });
  const tier = await repository.insertTier({
    id: newId(), eventId: event.id, name: 'General',
    priceCents: 100_000, capacity: 5, sold: 0,
  });
  return { repository, service, tier };
}

async function paidBooking(ctx, quantity = 2) {
  const booking = await ctx.service.book('ada', { tierId: ctx.tier.id, quantity });
  await ctx.service.pay('ada', booking.reference, { paymentToken: 'tok_success' });
  return booking;
}

const soldNow = async (ctx) => (await ctx.repository.findTier(ctx.tier.id)).sold;

test('S09 cancel a paid booking and get a refund', async (t) => {
  await t.test('10 days before: 100% refunded and seats released', async () => {
    const ctx = await setup('2026-12-10T12:00:00Z');
    const booking = await paidBooking(ctx);
    const result = await ctx.service.cancel('ada', booking.reference);
    assert.equal(result.status, 'cancelled');
    assert.equal(result.refundPercent, 100);
    assert.equal(result.refundCents, 200_000);
    assert.equal(await soldNow(ctx), 0);
  });

  await t.test('3 days before: 50% refunded', async () => {
    const ctx = await setup('2026-12-17T12:00:00Z');
    const booking = await paidBooking(ctx);
    const result = await ctx.service.cancel('ada', booking.reference);
    assert.equal(result.refundPercent, 50);
    assert.equal(result.refundCents, 100_000);
  });

  await t.test('1 day before: nothing refunded, seats still released', async () => {
    const ctx = await setup('2026-12-19T12:00:00Z');
    const booking = await paidBooking(ctx);
    const result = await ctx.service.cancel('ada', booking.reference);
    assert.equal(result.refundCents, 0);
    assert.equal(await soldNow(ctx), 0);
  });

  await t.test('cancelling twice is rejected and seats are released only once', async () => {
    const ctx = await setup('2026-12-10T12:00:00Z');
    const booking = await paidBooking(ctx, 2);
    await ctx.service.book('bayo', { tierId: ctx.tier.id, quantity: 3 });
    await ctx.service.cancel('ada', booking.reference);
    assert.equal(await soldNow(ctx), 3);
    await assert.rejects(ctx.service.cancel('ada', booking.reference), { code: 'INVALID_TRANSITION' });
    assert.equal(await soldNow(ctx), 3);
  });

  await t.test('two cancels at the same moment release the seats once', async () => {
    const ctx = await setup('2026-12-10T12:00:00Z');
    const booking = await paidBooking(ctx, 2);
    await ctx.service.book('bayo', { tierId: ctx.tier.id, quantity: 3 });
    const results = await Promise.allSettled([
      ctx.service.cancel('ada', booking.reference),
      ctx.service.cancel('ada', booking.reference),
    ]);
    assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
    assert.equal(await soldNow(ctx), 3);
  });

  await t.test('an event that has started cannot be cancelled', async () => {
    const ctx = await setup('2026-12-20T13:00:00Z');
    const booking = await paidBooking(ctx);
    await assert.rejects(ctx.service.cancel('ada', booking.reference), { code: 'EVENT_STARTED' });
    assert.equal(await soldNow(ctx), 2);
  });
});
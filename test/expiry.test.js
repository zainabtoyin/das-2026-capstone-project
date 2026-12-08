import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryRepository } from '../src/repositories/memory.js';
import { createBookingService } from '../src/services/bookingService.js';
import { createMockPaymentGateway } from '../src/lib/mockPaymentGateway.js';
import { fixedClock } from '../src/lib/clock.js';

const minutes = (n) => n * 60 * 1000;
const START = Date.parse('2027-03-01T10:00:00Z');

async function setup() {
  const repository = createMemoryRepository();
  const clock = fixedClock('2027-03-01T10:00:00Z');
  const service = createBookingService({
    repository,
    paymentGateway: createMockPaymentGateway(),
    now: clock.now,
  });
  await repository.insertEvent({
    id: 'evt', title: 'Test', city: 'Lagos', venue: 'Hall',
    startsAt: '2027-04-01T10:00:00.000Z', status: 'published', organizerId: 'org',
  });
  await repository.insertTier({
    id: 'tier', eventId: 'evt', name: 'General', priceCents: 500000, capacity: 5, sold: 0,
  });
  return { repository, clock, service };
}

describe('S10 unpaid bookings expire', () => {
  it('shows when the hold ends, 10 minutes after booking', async () => {
    const { service } = await setup();
    const booking = await service.book('ada', { tierId: 'tier', quantity: 2 });
    assert.equal(booking.holdUntil, new Date(START + minutes(10)).toISOString());
  });

  it('does nothing before the hold has ended', async () => {
    const { repository, clock, service } = await setup();
    await service.book('ada', { tierId: 'tier', quantity: 2 });
    clock.set(START + minutes(10) - 1000);
    assert.equal(await service.expirePending(), 0);
    assert.equal((await repository.findTier('tier')).sold, 2);
  });

  it('cancels an old pending booking and releases its seats once', async () => {
    const { repository, clock, service } = await setup();
    const booking = await service.book('ada', { tierId: 'tier', quantity: 2 });
    clock.set(START + minutes(10));
    assert.equal(await service.expirePending(), 1);
    assert.equal((await repository.findTier('tier')).sold, 0);
    assert.equal((await service.getBooking('ada', booking.reference)).status, 'cancelled');
    // running the job again must not release the seats a second time
    assert.equal(await service.expirePending(), 0);
    assert.equal((await repository.findTier('tier')).sold, 0);
  });

  it('refuses to pay an expired booking with BOOKING_EXPIRED', async () => {
    const { clock, service } = await setup();
    const booking = await service.book('ada', { tierId: 'tier', quantity: 1 });
    clock.set(START + minutes(11));
    await service.expirePending();
    await assert.rejects(
      service.pay('ada', booking.reference, { paymentToken: 'tok_success' }),
      { code: 'BOOKING_EXPIRED' },
    );
  });

  it('refuses to pay after the hold even if the job has not run yet', async () => {
    const { repository, clock, service } = await setup();
    const booking = await service.book('ada', { tierId: 'tier', quantity: 1 });
    clock.set(START + minutes(11));
    await assert.rejects(
      service.pay('ada', booking.reference, { paymentToken: 'tok_success' }),
      { code: 'BOOKING_EXPIRED' },
    );
    assert.equal((await repository.findTier('tier')).sold, 0);
  });

  it('never touches a paid booking', async () => {
    const { repository, clock, service } = await setup();
    const booking = await service.book('ada', { tierId: 'tier', quantity: 2 });
    await service.pay('ada', booking.reference, { paymentToken: 'tok_success' });
    clock.set(START + minutes(60));
    assert.equal(await service.expirePending(), 0);
    assert.equal((await service.getBooking('ada', booking.reference)).status, 'paid');
    assert.equal((await repository.findTier('tier')).sold, 2);
  });
});
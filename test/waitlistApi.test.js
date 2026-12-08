// The waitlist, the refund preview and the expiry job, through the real server.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createTicketingServer } from '../src/server.js';
import { createMemoryRepository } from '../src/repositories/memory.js';
import { fixedClock } from '../src/lib/clock.js';
import { signToken } from '../src/lib/token.js';

const SECRET = 'test-secret-test-secret';
const tokenFor = (user) => signToken({ sub: user, role: user.startsWith('org') ? 'organizer' : 'attendee' }, SECRET);
const DAY = 24 * 60 * 60 * 1000;

describe('waitlist, refund preview and expiry through the API', () => {
  const clock = fixedClock(new Date().toISOString());
  let server;
  let baseUrl;

  before(async () => {
    server = createTicketingServer({ repository: createMemoryRepository(), authSecret: SECRET, now: clock.now });
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  async function call(method, path, { user, body } = {}) {
    const headers = {};
    if (user) headers.authorization = `Bearer ${tokenFor(user)}`;
    if (body !== undefined) headers['content-type'] = 'application/json';
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  }

  // A published event 30 days away with one tier.
  async function setupEvent(capacity) {
    const created = await call('POST', '/api/events', {
      user: 'org-1',
      body: { title: 'Wiring test', city: 'Lagos', venue: 'Hall', startsAt: new Date(Date.now() + 30 * DAY).toISOString() },
    });
    const eventId = created.body.id;
    const tier = await call('POST', `/api/events/${eventId}/tiers`, {
      user: 'org-1',
      body: { name: 'General', priceCents: 500000, capacity },
    });
    await call('POST', `/api/events/${eventId}/publish`, { user: 'org-1' });
    return { eventId, tierId: tier.body.id };
  }

  it('refuses to join the waitlist while seats remain', async () => {
    const { tierId } = await setupEvent(2);
    const result = await call('POST', '/api/waitlist', { user: 'bayo', body: { tierId, quantity: 1 } });
    assert.equal(result.status, 409);
    assert.equal(result.body.error.code, 'NOT_SOLD_OUT');
  });

  it('offers a freed seat to the first person in line, who can accept it', async () => {
    const { eventId, tierId } = await setupEvent(1);
    const booked = await call('POST', '/api/bookings', { user: 'ada', body: { tierId, quantity: 1 } });
    assert.equal(booked.status, 201);

    const joined = await call('POST', '/api/waitlist', { user: 'bayo', body: { tierId, quantity: 1 } });
    assert.equal(joined.status, 201);
    assert.equal(joined.body.status, 'waiting');
    assert.equal(joined.body.position, 1);

    // Ada cancels: the seat is offered to Bayo and held for him.
    const cancelled = await call('POST', `/api/bookings/${booked.body.reference}/cancel`, { user: 'ada' });
    assert.equal(cancelled.status, 200);
    const mine = await call('GET', '/api/waitlist', { user: 'bayo' });
    assert.equal(mine.body.entries[0].status, 'offered');
    assert.ok(mine.body.entries[0].offerExpiresAt);

    // Someone else cannot accept Bayo's offer.
    const stolen = await call('POST', `/api/waitlist/${joined.body.id}/accept`, { user: 'cayo' });
    assert.equal(stolen.status, 403);

    const accepted = await call('POST', `/api/waitlist/${joined.body.id}/accept`, { user: 'bayo' });
    assert.equal(accepted.status, 201);
    assert.equal(accepted.body.status, 'pending');
    const event = await call('GET', `/api/events/${eventId}`);
    assert.equal(event.body.tiers[0].seatsLeft, 0);
  });

  it('shows the refund before cancelling a paid booking', async () => {
    const { tierId } = await setupEvent(3);
    const booked = await call('POST', '/api/bookings', { user: 'ada', body: { tierId, quantity: 2 } });
    const reference = booked.body.reference;
    const paid = await call('POST', `/api/bookings/${reference}/pay`, { user: 'ada', body: { paymentToken: 'tok_success' } });
    assert.equal(paid.status, 200);

    const preview = await call('GET', `/api/bookings/${reference}/refund`, { user: 'ada' });
    assert.equal(preview.status, 200);
    assert.equal(preview.body.percent, 100);
    assert.equal(preview.body.refundCents, 1000000);

    const other = await call('GET', `/api/bookings/${reference}/refund`, { user: 'bayo' });
    assert.equal(other.status, 403);
  });

  it('the maintenance job expires an unpaid hold, and paying it gives BOOKING_EXPIRED', async () => {
    const { tierId } = await setupEvent(1);
    const booked = await call('POST', '/api/bookings', { user: 'ada', body: { tierId, quantity: 1 } });
    const reference = booked.body.reference;

    clock.set(Date.now() + 11 * 60 * 1000); // 11 minutes later
    const result = await server.maintenance.run();
    assert.ok(result.expiredBookings >= 1);

    const after = await call('GET', `/api/bookings/${reference}`, { user: 'ada' });
    assert.equal(after.body.status, 'cancelled');
    const pay = await call('POST', `/api/bookings/${reference}/pay`, { user: 'ada', body: { paymentToken: 'tok_success' } });
    assert.equal(pay.status, 409);
    assert.equal(pay.body.error.code, 'BOOKING_EXPIRED');
  });
});
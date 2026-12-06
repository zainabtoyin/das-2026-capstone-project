import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTicketingServer } from '../src/server.js';
import { createMemoryRepository } from '../src/repositories/memory.js';
import { createMockPaymentGateway } from '../src/lib/mockPaymentGateway.js';
import { createRateLimiter } from '../src/lib/rateLimit.js';
import { signToken } from '../src/lib/token.js';

const SECRET = 'test-secret-test-secret';
const tokenFor = (user, role) => signToken({ sub: user, role }, SECRET);

async function start() {
  const server = createTicketingServer({
    repository: createMemoryRepository(),
    paymentGateway: createMockPaymentGateway(),
    authSecret: SECRET,
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  async function call(method, path, { user, role = 'attendee', body } = {}) {
    const headers = {};
    if (user) headers.authorization = `Bearer ${tokenFor(user, role)}`;
    if (body !== undefined) headers['content-type'] = 'application/json';
    const response = await fetch(baseUrl + path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, headers: response.headers, body: await response.json() };
  }
  return { server, call };
}

test('security headers are sent on every response', async () => {
  const { server, call } = await start();
  try {
    const result = await call('GET', '/health');
    assert.equal(result.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(result.headers.get('referrer-policy'), 'no-referrer');
    assert.match(result.headers.get('content-security-policy'), /script-src 'self'/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('the rate limiter stops too many attempts, then lets people back in', () => {
  let time = 0;
  const limit = createRateLimiter({ max: 3, windowMs: 1000, now: () => time });
  for (let i = 0; i < 3; i += 1) limit.hit('1.2.3.4');
  assert.throws(() => limit.hit('1.2.3.4'), { code: 'RATE_LIMITED' });
  limit.hit('5.6.7.8');
  time = 1001;
  limit.hit('1.2.3.4');
});

test('publish, book, pay, ticket, then the door: one scan wins, forged and attendee scans fail', async () => {
  const { server, call } = await start();
  try {
    const startsAt = new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString();
    const org = { user: 'org-1', role: 'organizer' };
    const event = (await call('POST', '/api/events', { ...org, body: { title: 'Summit', city: 'Lagos', venue: 'Hall', startsAt } })).body;
    const tier = (await call('POST', `/api/events/${event.id}/tiers`, { ...org, body: { name: 'General', priceCents: 500000, capacity: 5 } })).body;
    await call('POST', `/api/events/${event.id}/publish`, org);
    const booking = (await call('POST', '/api/bookings', { user: 'ada', body: { tierId: tier.id, quantity: 1 } })).body;

    // No ticket until it is paid.
    assert.equal((await call('GET', `/api/bookings/${booking.reference}/ticket`, { user: 'ada' })).status, 409);

    await call('POST', `/api/bookings/${booking.reference}/pay`, { user: 'ada', body: { paymentToken: 'tok_success' } });

    // The refund preview, 30 days out: 100%.
    const preview = await call('GET', `/api/bookings/${booking.reference}/refund-preview`, { user: 'ada' });
    assert.equal(preview.body.percent, 100);

    const ticket = await call('GET', `/api/bookings/${booking.reference}/ticket`, { user: 'ada' });
    assert.equal(ticket.status, 200);
    const { code } = ticket.body;

    // An attendee cannot scan.
    assert.equal((await call('POST', '/api/checkin', { user: 'ada', body: { code } })).status, 403);

    // A forged code is rejected.
    const forged = await call('POST', '/api/checkin', { user: 'staff-1', role: 'staff', body: { code: `${code}x` } });
    assert.equal(forged.status, 400);
    assert.equal(forged.body.error.code, 'INVALID_TICKET');

    // Two staff at the same moment: exactly one is admitted.
    const both = await Promise.all([
      call('POST', '/api/checkin', { user: 'staff-1', role: 'staff', body: { code } }),
      call('POST', '/api/checkin', { user: 'staff-2', role: 'staff', body: { code } }),
    ]);
    assert.deepEqual(both.map((r) => r.status).sort(), [200, 409]);

    // A later scan is a duplicate.
    const again = await call('POST', '/api/checkin', { user: 'staff-1', role: 'staff', body: { code } });
    assert.equal(again.status, 409);
    assert.equal(again.body.error.code, 'ALREADY_CHECKED_IN');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
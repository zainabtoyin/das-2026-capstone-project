import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryRepository } from '../src/repositories/memory.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';
import { createMockPaymentGateway } from '../src/lib/mockPaymentGateway.js';
import { createBookingService } from '../src/services/bookingService.js';
import { createCheckinService } from '../src/services/checkinService.js';
import { signTicket } from '../src/lib/ticketToken.js';
import { newId } from '../src/domain/ids.js';

const SECRET = 'ticket-secret-ticket-secret';

for (const [name, makeRepository] of Object.entries({ memory: createMemoryRepository, sqlite: createSqliteRepository })) {
  test(`S14 and S15 check-in (${name} repository)`, async (t) => {
    async function setup() {
      const repository = makeRepository();
      const bookings = createBookingService({ repository, paymentGateway: createMockPaymentGateway() });
      const checkin = createCheckinService({ repository, ticketSecret: SECRET });
      const event = await repository.insertEvent({
        id: newId(), organizerId: 'org', title: 'Summit', city: 'Lagos',
        venue: '', startsAt: '2027-01-20T12:00:00Z', status: 'published',
      });
      const tier = await repository.insertTier({
        id: newId(), eventId: event.id, name: 'General', priceCents: 100_000, capacity: 5, sold: 0,
      });
      const booking = await bookings.book('ada', { tierId: tier.id, quantity: 1 });
      await bookings.pay('ada', booking.reference, { paymentToken: 'tok_success' });
      const { code } = await checkin.issueTicket('ada', booking.reference);
      return { repository, bookings, checkin, booking, code, event, tier };
    }

    await t.test('a paid booking is checked in and the time is recorded', async () => {
      const ctx = await setup();
      const result = await ctx.checkin.checkIn('staff-1', { code: ctx.code });
      assert.equal(result.status, 'checked_in');
      assert.ok(result.checkedInAt);
      assert.equal((await ctx.repository.findBookingByReference(ctx.booking.reference)).status, 'checked_in');
    });

    await t.test('an edited or made-up code is INVALID_TICKET', async () => {
      const ctx = await setup();
      const flipped = ctx.code.slice(0, 20) + (ctx.code[20] === 'A' ? 'B' : 'A') + ctx.code.slice(21);
      await assert.rejects(ctx.checkin.checkIn('staff-1', { code: flipped }), { code: 'INVALID_TICKET' });
      await assert.rejects(ctx.checkin.checkIn('staff-1', { code: 'not-a-real-code' }), { code: 'INVALID_TICKET' });
      const forged = signTicket(ctx.booking.reference, 'some-other-secret-some-other');
      await assert.rejects(ctx.checkin.checkIn('staff-1', { code: forged }), { code: 'INVALID_TICKET' });
    });

    await t.test('a second scan is rejected as a duplicate and shows the first time', async () => {
      const ctx = await setup();
      const first = await ctx.checkin.checkIn('staff-1', { code: ctx.code });
      await assert.rejects(
        ctx.checkin.checkIn('staff-2', { code: ctx.code }),
        (error) => error.code === 'ALREADY_CHECKED_IN' && error.message.includes(first.checkedInAt),
      );
    });

    await t.test('two scans at the same moment admit exactly one', async () => {
      const ctx = await setup();
      const results = await Promise.allSettled([
        ctx.checkin.checkIn('staff-1', { code: ctx.code }),
        ctx.checkin.checkIn('staff-2', { code: ctx.code }),
      ]);
      assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
    });

    await t.test('a cancelled booking is rejected', async () => {
      const ctx = await setup();
      await ctx.bookings.cancel('ada', ctx.booking.reference);
      await assert.rejects(ctx.checkin.checkIn('staff-1', { code: ctx.code }), { code: 'TICKET_NOT_VALID' });
    });

    await t.test('a ticket for a different event is rejected', async () => {
      const ctx = await setup();
      await assert.rejects(
        ctx.checkin.checkIn('staff-1', { code: ctx.code, eventId: newId() }),
        { code: 'WRONG_EVENT' },
      );
    });

    await t.test('only a paid booking gets a ticket', async () => {
      const ctx = await setup();
      const pending = await ctx.bookings.book('ada', { tierId: ctx.tier.id, quantity: 1 });
      await assert.rejects(ctx.checkin.issueTicket('ada', pending.reference), { code: 'INVALID_STATE' });
    });
  });
}
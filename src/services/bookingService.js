// Booking rules for the API: book, pay (mock), cancel with refund.
//
// Overselling (Build 5): in Build 4 we read the tier, checked for room, and then
// saved `sold + quantity`. With an `await` between the read and the save, fifty
// requests could all read "1 seat left" and all succeed. Now the repository
// checks and takes the seats in one atomic step (`reserveSeats`), and the
// number of rows it changed tells us whether we won the seat.
//
// Refunds (Build 8): cancelling a paid booking first CLAIMS the cancel with one
// atomic compare-and-set (`claimBookingStatus`). Only the request that wins the
// claim releases the seats and refunds, so seats are released exactly once.

import { assertTransition } from '../domain/bookingStateMachine.js';
import { DomainError } from '../domain/errors.js';
import { newId, referenceCode } from '../domain/ids.js';
import { calculateRefund } from '../domain/refundPolicy.js';
import { requireQuantity, requireText, soldOutError } from '../domain/validation.js';
import { requireActor } from './eventService.js';
export const HOLD_MINUTES = 10;

function holdUntil(booking) {
  return new Date(new Date(booking.createdAt).getTime() + HOLD_MINUTES * 60 * 1000).toISOString();
}

function toPublicBooking(booking) {
  const { id, userId, chargeId, ...visible } = booking;
  if (booking.status === 'pending') visible.holdUntil = holdUntil(booking);
  return visible;
}
export function createBookingService({ repository, paymentGateway, now = () => new Date(), onSeatsFreed = async () => {} }) {
  async function getOwnBooking(actorId, reference) {
    const booking = await repository.findBookingByReference(String(reference).toUpperCase());
    if (!booking) throw new DomainError('NOT_FOUND', 'Booking not found');
    if (booking.userId !== actorId) {
      throw new DomainError('FORBIDDEN', 'Only the person who made this booking can do that');
    }
    return booking;
  }

  async function uniqueReference() {
    let reference;
    do {
      reference = referenceCode();
    } while (await repository.findBookingByReference(reference));
    return reference;
  }

    // What the attendee would get back if they cancelled right now.
  async function refundFor(booking) {
    if (booking.status === 'pending') return { percent: 0, refundCents: 0 };
    const event = await repository.findEvent(booking.eventId);
    return calculateRefund({
      amountCents: booking.amountCents,
      startsAt: event.startsAt,
      now: now(),
    });
  }
  // What the attendee would get back if they cancelled right now.
  // Cancel one pending booking whose hold has ended. The cancel is claimed
  // with a compare-and-set, so the seats are released exactly once, and a paid
  // booking can never be touched. cancelledAt = the hold time marks it expired.
  async function expireBooking(booking) {
    const claimed = await repository.claimBookingStatus(
      booking.reference,
      'pending',
      'cancelled',
      holdUntil(booking),
    );
    if (!claimed) return false;
    await repository.releaseSeats(booking.tierId, booking.quantity);
    await onSeatsFreed(booking.tierId);
    return true;
  }

  return {
    async book(actorId, input) {
      const userId = requireActor(actorId);
      if (input === null || typeof input !== 'object' || Array.isArray(input)) {
        throw new DomainError('VALIDATION', 'Request body must be a JSON object');
      }
      const { tierId, quantity } = input;
      requireText(tierId, 'tierId');
      requireQuantity(quantity);

      const tier = await repository.findTier(tierId);
      if (!tier) throw new DomainError('NOT_FOUND', 'Ticket tier not found');
      const event = await repository.findEvent(tier.eventId);
      if (!event || event.status !== 'published') {
        throw new DomainError('INVALID_STATE', 'This event is not open for booking');
      }

      // One atomic step decides who gets the seats. No check before it: a check
      // here would read a number that may already be out of date.
      if (!(await repository.reserveSeats(tierId, quantity))) {
        // Read again only to say how many seats are left in the message.
        throw soldOutError((await repository.findTier(tierId)) ?? tier);
      }

      const booking = {
        id: newId(),
        reference: await uniqueReference(),
        userId,
        eventId: event.id,
        tierId,
        quantity,
        amountCents: tier.priceCents * quantity,
        status: 'pending',
        createdAt: now().toISOString(),
      };
      try {
        return toPublicBooking(await repository.insertBooking(booking));
      } catch (error) {
        // The seats are ours but the booking was not saved: give them back.
        await repository.releaseSeats(tierId, quantity);
        throw error;
      }
    },

    // The caller's own bookings, newest first, each with enough about the event
    // and tier to show a ticket without another request.
    async listMine(actorId) {
      const bookings = await repository.listBookingsForUser(requireActor(actorId));
      return Promise.all(
        bookings.map(async (booking) => {
          const [event, tier] = await Promise.all([
            repository.findEvent(booking.eventId),
            repository.findTier(booking.tierId),
          ]);
          return {
            ...toPublicBooking(booking),
            event: event && { title: event.title, city: event.city, venue: event.venue, startsAt: event.startsAt },
            tierName: tier?.name,
          };
        }),
      );
    },

    async getBooking(actorId, reference) {
      return toPublicBooking(await getOwnBooking(requireActor(actorId), reference));
    },

    async pay(actorId, reference, input) {
      const booking = await getOwnBooking(requireActor(actorId), reference);
            // S10: once the hold has ended, the booking can no longer be paid.
      const heldUntil = holdUntil(booking);
      const holdEnded = booking.status === 'pending' && now().toISOString() >= heldUntil;
      if (holdEnded) await expireBooking(booking); // the job has not run yet: expire it now
      if (holdEnded || (booking.status === 'cancelled' && booking.cancelledAt === heldUntil)) {
        throw new DomainError('BOOKING_EXPIRED', 'The hold on these seats has ended. Please book again.');
      }
      // Paying a paid or cancelled booking is refused before any money moves.
      assertTransition(booking.status, 'paid');
      const paymentToken = requireText(input?.paymentToken, 'paymentToken');

      // The booking reference is the idempotency key: even if two pay requests
      // race past the check above, the gateway charges only once.
      const charge = await paymentGateway.charge({
        amountCents: booking.amountCents,
        paymentToken,
        idempotencyKey: booking.reference,
      });
      if (charge.status !== 'succeeded') {
        // The booking stays pending, so the attendee can try again.
        throw new DomainError('PAYMENT_DECLINED', 'The card was declined. Try another card.');
      }

      const paid = { ...booking, status: 'paid', chargeId: charge.chargeId, paidAt: now().toISOString() };
      return toPublicBooking(await repository.updateBooking(paid));
    },

        // Run on a timer (and called directly by tests): expire every pending
    // booking whose hold has ended. Returns how many it expired.
    async expirePending() {
      const cutoff = new Date(now().getTime() - HOLD_MINUTES * 60 * 1000).toISOString();
      let count = 0;
      for (const booking of await repository.listStalePendingBookings(cutoff)) {
        if (await expireBooking(booking)) count += 1;
      }
      return count;
    },
    // NEW: shows the refund before the attendee confirms the cancel.
    async refundPreview(actorId, reference) {
      const booking = await getOwnBooking(requireActor(actorId), reference);
      assertTransition(booking.status, 'cancelled');
      return refundFor(booking);
    },

    // NEW: cancel a pending OR paid booking.
    async cancel(actorId, reference) {
      const booking = await getOwnBooking(requireActor(actorId), reference);
      assertTransition(booking.status, 'cancelled');

      // Work out the refund first: a started event throws EVENT_STARTED and
      // nothing has changed yet.
      const { percent, refundCents } = await refundFor(booking);

      // Claim the cancel. Only ONE request can move the booking out of its
      // current status. A second, simultaneous cancel loses here and stops,
      // so the seats are never released twice.
      const claimed = await repository.claimBookingStatus(
        booking.reference,
        booking.status,
        'cancelled',
        now().toISOString(),
      );
      if (!claimed) {
        throw new DomainError('INVALID_TRANSITION', 'This booking was already cancelled');
      }

      await repository.releaseSeats(booking.tierId, booking.quantity);
      await onSeatsFreed(booking.tierId);

      if (booking.status === 'paid' && refundCents > 0) {
        await paymentGateway.refund({
          chargeId: booking.chargeId,
          amountCents: refundCents,
          idempotencyKey: `refund-${booking.reference}`,
        });
      }

      const cancelled = await repository.findBookingByReference(booking.reference);
      return { ...toPublicBooking(cancelled), refundPercent: percent, refundCents };
    },
  };
}
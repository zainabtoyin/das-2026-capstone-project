// Check-in (S14, S15). One scan wins: recordCheckin is an atomic
// "insert if absent", so two staff scanning at once admit exactly one.

import { DomainError } from '../domain/errors.js';
import { requireText } from '../domain/validation.js';
import { signTicket, verifyTicket } from '../lib/ticketToken.js';
import { requireActor } from './eventService.js';

export function createCheckinService({ repository, ticketSecret, now = () => new Date() }) {
  async function duplicate(reference) {
    const earlier = await repository.findCheckin(reference);
    const when = earlier ? ` at ${earlier.checkedInAt}` : '';
    return new DomainError('ALREADY_CHECKED_IN', `This ticket was already used${when}`);
  }

  return {
    // The attendee's own paid booking gets a signed code to show as a QR.
    async issueTicket(actorId, reference) {
      const userId = requireActor(actorId);
      const booking = await repository.findBookingByReference(String(reference).toUpperCase());
      if (!booking) throw new DomainError('NOT_FOUND', 'Booking not found');
      if (booking.userId !== userId) {
        throw new DomainError('FORBIDDEN', 'Only the person who made this booking can do that');
      }
      if (booking.status !== 'paid') {
        throw new DomainError('INVALID_STATE', 'Only a paid booking has a ticket');
      }
      return { reference: booking.reference, code: signTicket(booking.reference, ticketSecret) };
    },

    async checkIn(staffId, input) {
      requireActor(staffId);
      if (input === null || typeof input !== 'object' || Array.isArray(input)) {
        throw new DomainError('VALIDATION', 'Request body must be a JSON object');
      }
      const code = requireText(input.code, 'code');
      const claims = verifyTicket(code, ticketSecret);
      if (!claims) throw new DomainError('INVALID_TICKET', 'This ticket code is not valid');

      const booking = await repository.findBookingByReference(claims.ref);
      if (!booking) throw new DomainError('INVALID_TICKET', 'This ticket code is not valid');
      if (input.eventId && booking.eventId !== input.eventId) {
        throw new DomainError('WRONG_EVENT', 'This ticket is for a different event');
      }
      if (booking.status === 'checked_in') throw await duplicate(booking.reference);
      if (booking.status !== 'paid') {
        throw new DomainError('TICKET_NOT_VALID', `This booking is ${booking.status}, so the ticket is not valid`);
      }

      const checkedInAt = now().toISOString();
      if (!(await repository.recordCheckin(booking.reference, staffId, checkedInAt))) {
        throw await duplicate(booking.reference);
      }
      await repository.claimBookingStatus(booking.reference, 'paid', 'checked_in');
      return { reference: booking.reference, status: 'checked_in', checkedInAt };
    },
  };
}
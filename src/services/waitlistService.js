// Waitlist (S11, S12). A freed seat is RESERVED for the person at the head of
// the line the moment it is offered, so nobody else can book it. If the offer
// expires, the seats are released and offered to the next person.

import { DomainError } from '../domain/errors.js';
import { newId, referenceCode } from '../domain/ids.js';
import { requireQuantity, requireText } from '../domain/validation.js';
import { requireActor } from './eventService.js';

const ACTIVE = ['waiting', 'offered'];

export function createWaitlistService({ repository, now = () => new Date(), offerMinutes = 15 }) {
  async function uniqueReference() {
    let reference;
    do {
      reference = referenceCode();
    } while (await repository.findBookingByReference(reference));
    return reference;
  }

  // Offer freed seats, strictly first come, first served.
  async function offerNext(tierId) {
    const offered = [];
    for (;;) {
      const entries = await repository.listWaitlist(tierId);
      const head = entries.find((entry) => entry.status === 'waiting');
      if (!head) break;
      // Hold the seats for the head of the line. No room for them: stop.
      if (!(await repository.reserveSeats(tierId, head.quantity))) break;
      const offeredAt = now();
      const expires = new Date(offeredAt.getTime() + offerMinutes * 60 * 1000);
      const won = await repository.claimWaitlistStatus(head.id, 'waiting', 'offered', {
        offeredAt: offeredAt.toISOString(),
        offerExpiresAt: expires.toISOString(),
      });
      if (!won) {
        await repository.releaseSeats(tierId, head.quantity);
        continue;
      }
      offered.push(head.id);
    }
    return offered;
  }

  // Expire one offer exactly once, release its seats, pass them on.
  async function expireEntry(entry) {
    const won = await repository.claimWaitlistStatus(entry.id, 'offered', 'expired');
    if (won) {
      await repository.releaseSeats(entry.tierId, entry.quantity);
      await offerNext(entry.tierId);
    }
    return won;
  }

  return {
    offerNext,

    async join(actorId, input) {
      const userId = requireActor(actorId);
      if (input === null || typeof input !== 'object' || Array.isArray(input)) {
        throw new DomainError('VALIDATION', 'Request body must be a JSON object');
      }
      const { tierId, quantity } = input;
      requireText(tierId, 'tierId');
      requireQuantity(quantity);

      const tier = await repository.findTier(tierId);
      if (!tier) throw new DomainError('NOT_FOUND', 'Ticket tier not found');
      if (tier.capacity - tier.sold >= quantity) {
        throw new DomainError('NOT_SOLD_OUT', 'Seats are available, so book them instead');
      }
      const entries = await repository.listWaitlist(tierId);
      if (entries.some((e) => e.userId === userId && ACTIVE.includes(e.status))) {
        throw new DomainError('ALREADY_ON_WAITLIST', 'You are already on this waitlist');
      }
      const entry = await repository.insertWaitlistEntry({
        id: newId(),
        tierId,
        userId,
        quantity,
        status: 'waiting',
        createdAt: now().toISOString(),
      });
      const position = entries.filter((e) => e.status === 'waiting').length + 1;
      return { id: entry.id, tierId, quantity, status: 'waiting', position };
    },

    async accept(actorId, entryId) {
      const userId = requireActor(actorId);
      const entry = await repository.findWaitlistEntry(String(entryId));
      if (!entry) throw new DomainError('NOT_FOUND', 'Waitlist entry not found');
      if (entry.userId !== userId) {
        throw new DomainError('FORBIDDEN', 'Only the person on the waitlist can accept this offer');
      }
      if (entry.status === 'expired') throw new DomainError('OFFER_EXPIRED', 'This offer has expired');
      if (entry.status !== 'offered') {
        throw new DomainError('INVALID_STATE', 'There is no open offer to accept');
      }
      // Deadline passed but the job has not run yet: expire it now.
      if (now().toISOString() >= entry.offerExpiresAt) {
        await expireEntry(entry);
        throw new DomainError('OFFER_EXPIRED', 'This offer has expired');
      }
      if (!(await repository.claimWaitlistStatus(entry.id, 'offered', 'accepted'))) {
        throw new DomainError('OFFER_EXPIRED', 'This offer has expired');
      }

      // The seats are already held for this person. Make their booking.
      const tier = await repository.findTier(entry.tierId);
      const booking = {
        id: newId(),
        reference: await uniqueReference(),
        userId,
        eventId: tier.eventId,
        tierId: tier.id,
        quantity: entry.quantity,
        amountCents: tier.priceCents * entry.quantity,
        status: 'pending',
        createdAt: now().toISOString(),
      };
      try {
        const saved = await repository.insertBooking(booking);
        const { id, userId: _u, chargeId, ...visible } = saved;
        return visible;
      } catch (error) {
        await repository.releaseSeats(tier.id, entry.quantity);
        throw error;
      }
    },

        // The caller's open waitlist entries, with what the website needs to show
    // their place in line, or an offer with its deadline.
    async listMine(actorId) {
      const userId = requireActor(actorId);
      const open = (await repository.listWaitlistForUser(userId)).filter((e) => ACTIVE.includes(e.status));
      return Promise.all(
        open.map(async (entry) => {
          const tier = await repository.findTier(entry.tierId);
          const event = tier && (await repository.findEvent(tier.eventId));
          const waiting = (await repository.listWaitlist(entry.tierId)).filter((e) => e.status === 'waiting');
          const index = waiting.findIndex((e) => e.id === entry.id);
          return {
            id: entry.id,
            tierId: entry.tierId,
            quantity: entry.quantity,
            status: entry.status,
            position: index >= 0 ? index + 1 : undefined,
            offerExpiresAt: entry.offerExpiresAt,
            tierName: tier?.name,
            event: event && { id: event.id, title: event.title, city: event.city, startsAt: event.startsAt },
          };
        }),
      );
    },
    
    // Run on a timer (and called directly by tests).
    async expireOffers() {
      const due = await repository.listExpiredOffers(now().toISOString());
      let count = 0;
      for (const entry of due) {
        if (await expireEntry(entry)) count += 1;
      }
      return count;
    },
  };
}
import { DomainError } from './errors.js';

const DAY_MS = 24 * 60 * 60 * 1000;

// 7+ days before the start: 100%. 2+ days: 50%. Under 2 days: 0%.
// An exact boundary gets the better tier. Started events cannot be refunded.
export function calculateRefund({ amountCents, startsAt, now }) {
  const msUntilStart = new Date(startsAt).getTime() - new Date(now).getTime();
  if (Number.isNaN(msUntilStart)) {
    throw new DomainError('VALIDATION', 'startsAt and now must be real dates');
  }
  if (msUntilStart <= 0) {
    throw new DomainError('EVENT_STARTED', 'The event has already started');
  }

  let percent = 0;
  if (msUntilStart >= 7 * DAY_MS) percent = 100;
  else if (msUntilStart >= 2 * DAY_MS) percent = 50;

  return { percent, refundCents: Math.floor((amountCents * percent) / 100) };
}
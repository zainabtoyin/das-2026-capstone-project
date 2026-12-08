// A simple per-address limit: at most `max` hits in each window.
import { DomainError } from '../domain/errors.js';

export function createRateLimiter({ max, windowMs, now = Date.now }) {
  const hits = new Map(); // key -> { count, resetAt }

  return {
    hit(key) {
      const time = now();
      // Forget finished windows, so the map cannot grow forever.
      if (hits.size > 10_000) {
        for (const [k, entry] of hits) if (time >= entry.resetAt) hits.delete(k);
      }
      const entry = hits.get(key);
      if (!entry || time >= entry.resetAt) {
        hits.set(key, { count: 1, resetAt: time + windowMs });
        return;
      }
      entry.count += 1;
      if (entry.count > max) {
        throw new DomainError('RATE_LIMITED', 'Too many attempts. Please wait a minute and try again.');
      }
    },
  };
}
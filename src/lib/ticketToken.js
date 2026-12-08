// A signed ticket code for the QR. It carries only the booking reference.
import { signToken, verifyToken } from './token.js';

const ONE_YEAR_SECONDS = 365 * 24 * 60 * 60;

export function signTicket(reference, secret, options = {}) {
  return signToken({ ref: reference, kind: 'ticket' }, secret, { expiresInSeconds: ONE_YEAR_SECONDS, ...options });
}

// The claims, or null if the code is edited, made up, expired or not a ticket.
export function verifyTicket(code, secret, options = {}) {
  const claims = verifyToken(code, secret, options);
  if (!claims || claims.kind !== 'ticket' || typeof claims.ref !== 'string') return null;
  return claims;
}
// The API seam. Pages call only these functions and never call fetch themselves.
import { getToken, clearSession } from './session.js';

async function request(method, path, body) {
  const headers = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  const token = getToken();
  if (token) headers.authorization = `Bearer ${token}`;

  let response;
  try {
    response = await fetch(path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw Object.assign(new Error('Could not reach the server. Is it running?'), { status: 0, code: 'NETWORK' });
  }

  let data = null;
  try {
    data = await response.json();
  } catch {
    // no JSON body
  }
  if (!response.ok) {
    // A token the server no longer accepts (expired, or the server restarted).
    if (response.status === 401 && token) clearSession();
    const error = data?.error ?? {};
    throw Object.assign(new Error(error.message ?? `Request failed (${response.status})`), {
      status: response.status,
      code: error.code ?? 'ERROR',
    });
  }
  return data;
}

// Accounts
export const signup = (account) => request('POST', '/api/auth/signup', account);
export const login = (credentials) => request('POST', '/api/auth/login', credentials);
export const me = () => request('GET', '/api/auth/me');

// Events (anyone)
export function listEvents(filters = {}) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries({ limit: 100, ...filters })) {
    if (value !== undefined && value !== null && value !== '') query.set(key, String(value));
  }
  return request('GET', `/api/events?${query}`);
}
export const getEvent = (id) => request('GET', `/api/events/${encodeURIComponent(id)}`);

// Bookings (attendee)
export const createBooking = ({ tierId, quantity }) => request('POST', '/api/bookings', { tierId, quantity });
export const pay = (reference, paymentToken) =>
  request('POST', `/api/bookings/${encodeURIComponent(reference)}/pay`, { paymentToken });
export const myBookings = () => request('GET', '/api/bookings');
export const cancelBooking = (reference) =>
  request('POST', `/api/bookings/${encodeURIComponent(reference)}/cancel`);

// Events (organizer)
export const myEvents = () => request('GET', '/api/my/events');
export const createEvent = (event) => request('POST', '/api/events', event);
export const addTier = (eventId, tier) => request('POST', `/api/events/${encodeURIComponent(eventId)}/tiers`, tier);
export const publishEvent = (eventId) => request('POST', `/api/events/${encodeURIComponent(eventId)}/publish`);
export const unpublishEvent = (eventId) => request('POST', `/api/events/${encodeURIComponent(eventId)}/unpublish`);
export const refundPreview = (reference) =>
  request('GET', `/api/bookings/${encodeURIComponent(reference)}/refund`);
export const joinWaitlist = ({ tierId, quantity }) => request('POST', '/api/waitlist', { tierId, quantity });
export const myWaitlist = () => request('GET', '/api/waitlist');
export const acceptOffer = (id) => request('POST', `/api/waitlist/${encodeURIComponent(id)}/accept`);
export const ticket = (reference) => request('GET', `/api/bookings/${encodeURIComponent(reference)}/ticket`);
export const checkIn = (code) => request('POST', '/api/checkin', { code });
// Remembers who is logged in, in this browser only.
const KEY = 'ticketing.session';

export function getSession() {
  try {
    return JSON.parse(localStorage.getItem(KEY));
  } catch {
    return null;
  }
}
export const getToken = () => getSession()?.token ?? null;
export const getUser = () => getSession()?.user ?? null;

export function saveSession({ token, user }) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ token, user }));
  } catch {
    // storage blocked: the user simply stays logged out
  }
}
export function clearSession() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // nothing to clear
  }
}
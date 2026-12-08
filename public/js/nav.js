// Adds Log in, or the user's name and Log out, to the page header.
import { el } from './ui.js';
import { getUser, clearSession } from './session.js';

const header = document.querySelector('.site-header');
if (header) {
  const nav = el('nav', { class: 'nav' });
  const user = getUser();
  if (!user) {
    nav.append(el('a', { href: '/login', text: 'Log in' }));
  } else {
    nav.append(el('span', { class: 'meta', text: `${user.name} (${user.role})` }));
    if (user.role === 'attendee') nav.append(el('a', { href: '/tickets', text: 'My tickets' }));
    if (user.role === 'organizer') nav.append(el('a', { href: '/organizer', text: 'My events' }));
    if (user.role === 'staff') nav.append(el('a', { href: '/checkin', text: 'Check-in' }));
    const out = el('button', { type: 'button', text: 'Log out' });
    out.addEventListener('click', () => {
      clearSession();
      location.href = '/';
    });
    nav.append(out);
  }
  header.append(nav);
}
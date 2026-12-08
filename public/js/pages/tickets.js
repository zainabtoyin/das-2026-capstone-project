import * as api from '../api.js';
import { el, clear, formatMoney, formatDate } from '../ui.js';
import { getUser } from '../session.js';

const page = document.querySelector('#page');
const user = getUser();

function booking(b, refresh, notice) {
  const children = [
    el('h2', { text: b.event.title }),
    el('p', { class: 'meta', text: `${b.event.city} · ${b.event.venue}` }),
    el('p', { class: 'meta', text: formatDate(b.event.startsAt) }),
    el('p', { text: `${b.quantity} × ${b.tierName}` }),
    el('p', { class: 'price', text: formatMoney(b.amountCents) }),
    el('p', { class: 'meta', text: `Reference ${b.reference} · Status: ${b.status}` }),
  ];
  if (b.status === 'pending') {
    const cancel = el('button', { type: 'button', text: 'Cancel booking' });
    cancel.addEventListener('click', async () => {
      cancel.disabled = true;
      notice.textContent = '';
      try {
        await api.cancelBooking(b.reference);
        await refresh();
      } catch (error) {
        notice.textContent = error.message;
        cancel.disabled = false;
      }
    });
    children.push(cancel);
  }
  return el('li', { class: 'card' }, children);
}

async function start() {
  const notice = el('p', { role: 'alert', class: 'error', text: '' });
  const list = el('ul', { class: 'event-list' });
  page.replaceChildren(el('h1', { text: 'My tickets' }), notice, list);

  async function refresh() {
    clear(list);
    try {
      const { bookings } = await api.myBookings();
      if (bookings.length === 0) {
        list.append(el('li', { class: 'status', text: 'You have no bookings yet.' }));
        return;
      }
      list.append(...bookings.map((b) => booking(b, refresh, notice)));
    } catch (error) {
      if (error.status === 401) {
        location.href = '/login';
        return;
      }
      notice.textContent = `Could not load your tickets: ${error.message}`;
    }
  }
  await refresh();
}

if (!user) {
  location.href = '/login';
} else {
  start();
}
import * as api from '../api.js';
import { el, clear, formatMoney, formatDate, formatCountdown } from '../ui.js';
import { getUser } from '../session.js';

const page = document.querySelector('#page');
const user = getUser();
let timers = [];

function stopTimers() {
  timers.forEach(clearInterval);
  timers = [];
}

// Counts down to a fixed time, so a sleeping tab still shows the right number.
function countdown(node, iso, label, onEnd) {
  const end = new Date(iso).getTime();
  let ended = false;
  const tick = () => {
    const seconds = Math.ceil((end - Date.now()) / 1000);
    if (seconds <= 0) {
      node.textContent = `${label} has ended.`;
      if (!ended) {
        ended = true;
        onEnd?.();
      }
      return;
    }
    node.textContent = `${label}: ${formatCountdown(seconds)} left`;
  };
  tick();
  timers.push(setInterval(tick, 1000));
}

function offerCard(entry, refresh, notice) {
  const children = [
    el('h3', { text: entry.event?.title ?? 'Event' }),
    el('p', { class: 'meta', text: `${entry.quantity} × ${entry.tierName ?? 'ticket'}` }),
  ];
  if (entry.status === 'waiting') {
    children.push(el('p', { class: 'meta', text: `You are number ${entry.position} in line.` }));
  } else {
    const timer = el('p', { class: 'countdown', role: 'timer', text: '' });
    const accept = el('button', { type: 'button', class: 'primary', text: 'Accept this offer' });
    accept.addEventListener('click', async () => {
      accept.disabled = true;
      notice.textContent = '';
      try {
        await api.acceptOffer(entry.id);
        notice.textContent = 'Offer accepted. Pay below before the hold ends.';
      } catch (error) {
        notice.textContent = error.code === 'OFFER_EXPIRED' ? 'This offer has expired.' : error.message;
      }
      await refresh();
    });
    children.push(el('p', { text: 'A seat is being held for you.' }), timer, accept);
    countdown(timer, entry.offerExpiresAt, 'Offer', () => {
      accept.disabled = true;
    });
  }
  return el('li', { class: 'card' }, children);
}

// A paid booking can show its signed ticket code (the QR image comes later).
function ticketBox(b, notice) {
  const button = el('button', { type: 'button', text: 'Show my ticket' });
  const box = el('div', { class: 'ticket' }, [button]);
  button.addEventListener('click', async () => {
    button.disabled = true;
    notice.textContent = '';
    try {
      const { code } = await api.ticket(b.reference);
      box.append(
        el('p', { class: 'meta', text: 'Show this code at the door:' }),
        el('textarea', { readonly: true, rows: 4, 'aria-label': 'Ticket code', text: code }),
      );
    } catch (error) {
      notice.textContent = error.message;
      button.disabled = false;
    }
  });
  return box;
}

function bookingCard(b, refresh, notice) {
  let card;
  const children = [
    el('h2', { text: b.event.title }),
    el('p', { class: 'meta', text: `${b.event.city} · ${b.event.venue}` }),
    el('p', { class: 'meta', text: formatDate(b.event.startsAt) }),
    el('p', { text: `${b.quantity} × ${b.tierName}` }),
    el('p', { class: 'price', text: formatMoney(b.amountCents) }),
    el('p', { class: 'meta', text: `Reference ${b.reference} · Status: ${b.status}` }),
  ];

  if (b.status === 'pending') {
    const timer = el('p', { class: 'countdown', role: 'timer', text: '' });
    const select = el('select', { id: `card-${b.reference}`, name: 'card' }, [
      el('option', { value: 'tok_success', text: 'Test card that works' }),
      el('option', { value: 'tok_declined', text: 'Test card that is declined' }),
    ]);
    const pay = el('button', { type: 'submit', class: 'primary', text: `Pay ${formatMoney(b.amountCents)}` });
    const payForm = el('form', { class: 'pay-form' }, [
      el('label', { for: `card-${b.reference}`, text: 'Payment method (test only, no real cards)' }),
      select,
      pay,
    ]);
    payForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      pay.disabled = true;
      notice.textContent = '';
      try {
        await api.pay(b.reference, select.value);
        await refresh();
      } catch (error) {
        if (error.code === 'PAYMENT_DECLINED') {
          notice.textContent = 'Your card was declined. You can try again.';
          pay.disabled = false;
        } else if (error.code === 'BOOKING_EXPIRED') {
          notice.textContent = 'The hold on these seats has ended. Please book again.';
          await refresh();
        } else {
          notice.textContent = error.message;
          pay.disabled = false;
        }
      }
    });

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

    children.push(timer, payForm, cancel);
    if (b.holdUntil) {
      countdown(timer, b.holdUntil, 'Seats held', () => {
        pay.disabled = true;
      });
    }
  }

  if (b.status === 'paid') {
    const cancel = el('button', { type: 'button', text: 'Cancel and get a refund' });
    cancel.addEventListener('click', async () => {
      cancel.disabled = true;
      notice.textContent = '';
      try {
        // Show the refund BEFORE anything changes.
        const preview = await api.refundPreview(b.reference);
        const message =
          preview.refundCents === 0
            ? 'The event is less than 2 days away, so there is no refund. Your seats will be released.'
            : `If you cancel now you get ${formatMoney(preview.refundCents)} back (${preview.percent}%).`;
        const confirm = el('button', { type: 'button', class: 'primary', text: 'Confirm cancel' });
        const keep = el('button', { type: 'button', text: 'Keep my booking' });
        const box = el('div', { class: 'confirm', role: 'group' }, [
          el('p', { text: message }),
          confirm,
          keep,
        ]);
        keep.addEventListener('click', () => {
          box.remove();
          cancel.disabled = false;
        });
        confirm.addEventListener('click', async () => {
          confirm.disabled = true;
          keep.disabled = true;
          try {
            const done = await api.cancelBooking(b.reference);
            notice.textContent =
              done.refundCents > 0 ? `Cancelled. ${formatMoney(done.refundCents)} refunded.` : 'Cancelled. No refund was due.';
            await refresh();
          } catch (error) {
            notice.textContent = error.message;
            confirm.disabled = false;
            keep.disabled = false;
          }
        });
        card.append(box);
      } catch (error) {
        notice.textContent =
          error.code === 'EVENT_STARTED'
            ? 'This event has already started, so it can no longer be cancelled.'
            : error.message;
        cancel.disabled = false;
      }
    });
      children.push(ticketBox(b, notice), cancel);
  }

  card = el('li', { class: 'card' }, children);
  return card;
}

async function start() {
  const notice = el('p', { role: 'alert', class: 'error', text: '' });
  const waitHeading = el('h2', { text: 'Waitlist and offers' });
  const offers = el('ul', { class: 'event-list' });
  const list = el('ul', { class: 'event-list' });
  waitHeading.hidden = true;
  page.replaceChildren(el('h1', { text: 'My tickets' }), notice, waitHeading, offers, el('h2', { text: 'Bookings' }), list);

  async function refresh() {
    stopTimers();
    clear(offers);
    clear(list);
    try {
      const [{ entries }, { bookings }] = await Promise.all([api.myWaitlist(), api.myBookings()]);
      waitHeading.hidden = entries.length === 0;
      offers.append(...entries.map((entry) => offerCard(entry, refresh, notice)));
      if (bookings.length === 0) {
        list.append(el('li', { class: 'status', text: 'You have no bookings yet.' }));
        return;
      }
      list.append(...bookings.map((b) => bookingCard(b, refresh, notice)));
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
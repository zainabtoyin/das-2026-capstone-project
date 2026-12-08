import * as api from '../api.js';
import { el, clear, formatMoney, formatDate } from '../ui.js';
import { getUser } from '../session.js';

const page = document.querySelector('#page');
const user = getUser();

let counter = 0;
function field(label, name, type, extra = {}) {
  const id = `f-${name}-${++counter}`;
  return el('div', { class: 'field' }, [
    el('label', { for: id, text: label }),
    el('input', { id, name, type, required: true, ...extra }),
  ]);
}

async function start() {
  const notice = el('p', { role: 'alert', class: 'error', text: '' });
  const list = el('div', { class: 'my-events' });

  function fail(error) {
    if (error.status === 401) {
      location.href = '/login';
      return;
    }
    notice.textContent = error.message;
  }

  function createForm() {
    const form = el('form', { class: 'auth-form' }, [
      el('h2', { text: 'Create an event' }),
      field('Title', 'title', 'text'),
      field('City', 'city', 'text'),
      field('Venue', 'venue', 'text'),
      field('Date and time', 'startsAt', 'datetime-local'),
      el('button', { type: 'submit', class: 'primary', text: 'Create draft event' }),
    ]);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      notice.textContent = '';
      const d = Object.fromEntries(new FormData(form));
      try {
        await api.createEvent({
          title: d.title,
          city: d.city,
          venue: d.venue,
          startsAt: new Date(d.startsAt).toISOString(),
        });
        form.reset();
        await refresh();
      } catch (error) {
        fail(error);
      }
    });
    return form;
  }

  function eventCard(event) {
    const tierForm = el('form', { class: 'tier-form' }, [
      field('Tier name', 'name', 'text'),
      field('Price (₦)', 'price', 'number', { min: 0, step: '0.01' }),
      field('Capacity', 'capacity', 'number', { min: 1, step: '1' }),
      el('button', { type: 'submit', text: 'Add tier' }),
    ]);
    tierForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      notice.textContent = '';
      const d = Object.fromEntries(new FormData(tierForm));
      try {
        await api.addTier(event.id, {
          name: d.name,
          priceCents: Math.round(Number(d.price) * 100), // the screen takes naira, the API whole cents
          capacity: Number(d.capacity),
        });
        await refresh();
      } catch (error) {
        fail(error);
      }
    });

    const published = event.status === 'published';
    const toggle = el('button', {
      type: 'button',
      class: published ? '' : 'primary',
      text: published ? 'Unpublish' : 'Publish',
    });
    toggle.addEventListener('click', async () => {
      notice.textContent = '';
      toggle.disabled = true;
      try {
        await (published ? api.unpublishEvent(event.id) : api.publishEvent(event.id));
        await refresh();
      } catch (error) {
        fail(error);
        toggle.disabled = false;
      }
    });

    return el('section', { class: 'card' }, [
      el('h2', { text: event.title }),
      el('p', { class: 'meta', text: `${event.city} · ${event.venue}` }),
      el('p', { class: 'meta', text: formatDate(event.startsAt) }),
      el('p', { class: 'meta', text: `Status: ${event.status}` }),
      el(
        'ul',
        { class: 'plain-list' },
        event.tiers.map((t) =>
          el('li', { text: `${t.name}: ${formatMoney(t.priceCents)}, ${t.sold} sold of ${t.capacity}` }),
        ),
      ),
      tierForm,
      toggle,
    ]);
  }

  async function refresh() {
    clear(list);
    list.append(el('p', { class: 'status', text: 'Loading…' }));
    try {
      const { events } = await api.myEvents();
      clear(list);
      if (events.length === 0) list.append(el('p', { class: 'status', text: 'You have no events yet.' }));
      else list.append(...events.map(eventCard));
    } catch (error) {
      clear(list);
      fail(error);
    }
  }

  page.replaceChildren(el('h1', { text: 'My events' }), notice, createForm(), el('h2', { text: 'Your events' }), list);
  await refresh();
}

if (!user) {
  location.href = '/login';
} else if (user.role !== 'organizer') {
  page.replaceChildren(el('p', { role: 'alert', class: 'error', text: 'Only organizer accounts can use this page.' }));
} else {
  start();
}
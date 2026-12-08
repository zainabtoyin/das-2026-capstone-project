import * as api from '../api.js';
import { getUser } from '../session.js';

const user = getUser();
const form = document.querySelector('#scan-form');
const result = document.querySelector('#result');
const problem = document.querySelector('#problem');

if (!user) {
  location.href = '/login';
} else if (user.role !== 'staff') {
  form.hidden = true;
  problem.textContent = 'Only staff accounts can check tickets in.';
} else {
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    result.textContent = '';
    problem.textContent = '';
    const button = form.querySelector('button');
    button.disabled = true;
    try {
      const code = new FormData(form).get('code').trim();
      const admitted = await api.checkIn(code);
      result.textContent = `Admitted: ticket ${admitted.reference} at ${new Date(admitted.checkedInAt).toLocaleTimeString()}.`;
      form.reset();
    } catch (error) {
      if (error.status === 401) {
        location.href = '/login';
        return;
      }
      problem.textContent =
        {
          INVALID_TICKET: 'Rejected: this code is not valid.',
          WRONG_EVENT: 'Rejected: this ticket is for a different event.',
          TICKET_NOT_VALID: 'Rejected: this booking was cancelled or refunded.',
          RATE_LIMITED: 'Too many scans. Wait a minute and try again.',
        }[error.code] ?? `Rejected: ${error.message}`;
    } finally {
      button.disabled = false;
    }
  });
}
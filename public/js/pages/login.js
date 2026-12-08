import * as api from '../api.js';
import { saveSession } from '../session.js';

const message = document.querySelector('#message');

async function submit(form, call) {
  message.textContent = '';
  const button = form.querySelector('button');
  button.disabled = true;
  try {
    const result = await call(Object.fromEntries(new FormData(form)));
    saveSession({ token: result.token, user: result.user ?? null });
    if (!result.user) {
      const who = await api.me();
      saveSession({ token: result.token, user: who.user ?? who });
    }
    location.href = '/';
  } catch (error) {
    if (error.code === 'INVALID_CREDENTIALS') message.textContent = 'Wrong email or password.';
    else if (error.code === 'EMAIL_TAKEN') message.textContent = 'That email is already registered. Try logging in.';
    else message.textContent = error.message;
    button.disabled = false;
  }
}

document.querySelector('#login-form').addEventListener('submit', (e) => {
  e.preventDefault();
  submit(e.target, api.login);
});
document.querySelector('#signup-form').addEventListener('submit', (e) => {
  e.preventDefault();
  submit(e.target, api.signup);
});
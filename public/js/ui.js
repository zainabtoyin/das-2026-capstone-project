// Small helpers for building the page. Data always goes in with textContent
// or as text nodes, never innerHTML, so a title like "<script>" shows as text.

// el('p', { class: 'meta', text: 'Hello' }, [child1, child2])
export function el(tag, props = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'text') node.textContent = String(value);
    else if (key === 'class') node.className = value;
    else if (key === 'for') node.htmlFor = value;
    else if (key === 'disabled') node.disabled = true;
    else node.setAttribute(key, value === true ? '' : String(value));
  }
  for (const child of [].concat(children)) {
    if (child === undefined || child === null || child === false) continue;
    node.append(child); // a string becomes a text node, never HTML
  }
  return node;
}

// Remove everything inside a node.
export function clear(node) {
  node.replaceChildren();
}

// Money is whole cents everywhere. This is the ONLY place it becomes text:
// 250000 -> ₦2,500
export function formatMoney(cents) {
  const naira = cents / 100;
  return '₦' + naira.toLocaleString('en-NG', {
    minimumFractionDigits: Number.isInteger(naira) ? 0 : 2,
    maximumFractionDigits: 2,
  });
}

// An ISO date string -> "5 Dec 2026, 5:00 pm" in the visitor's time zone.
export function formatDate(iso) {
  return new Date(iso).toLocaleString('en-NG', { dateStyle: 'medium', timeStyle: 'short' });
}

// Whole seconds -> "9:05"
export function formatCountdown(totalSeconds) {
  const seconds = Math.max(0, Math.floor(totalSeconds));
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(seconds % 60).padStart(2, '0')}`;
}
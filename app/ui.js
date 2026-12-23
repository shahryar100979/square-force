// Shared pieces of the interface: routing, icons, toasts, dialogs and page frames.
import { html, store, useStore, useEffect, useState, useRef, cx } from './lib.js';

export const route = store(parse());
function parse() {
  const path = (location.hash.replace(/^#/, '') || '/learn').split('?')[0];
  const parts = path.split('/').filter(Boolean).map(decodeURIComponent);
  const query = Object.fromEntries(new URLSearchParams(location.hash.split('?')[1] ?? ''));
  return { parts, query, path };
}
addEventListener('hashchange', () => { route.set(parse()); window.scrollTo(0, 0); });
export function go(path, replace = false) {
  const target = '#' + path;
  if (replace) { history.replaceState(null, '', target); route.set(parse()); }
  else location.hash = path;
}
export function back(fallback) {
  if (history.length > 1 && document.referrer !== undefined && window.__sfNavigated) history.back();
  else go(fallback, true);
}
addEventListener('hashchange', () => { window.__sfNavigated = true; }, { once: true });

export const toast = store(null);
let toastTimer;
export function showToast(text) {
  toast.set(text);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.set(null), 2600);
}
export function Toast() {
  const text = useStore(toast);
  return text ? html`<div class="toast" role="status">${text}</div>` : null;
}

export const dialog = store(null);
export function openDialog(render) { dialog.set({ render }); }
export function closeDialog() { dialog.set(null); }
export function DialogHost() {
  const current = useStore(dialog);
  useEffect(() => {
    if (!current) return;
    const key = event => { if (event.key === 'Escape') closeDialog(); };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [current]);
  if (!current) return null;
  return html`<div class="overlay" onClick=${event => { if (event.target === event.currentTarget) closeDialog(); }}>
    <div class="card dialog" role="dialog" aria-modal="true">${current.render()}</div>
  </div>`;
}

export function TitleBar({ title, backTo, right }) {
  return html`<div class="titlebar">
    ${backTo ? html`<a class="back" href=${'#' + backTo} aria-label="Back">${icons.back}</a>` : null}
    <h1 class=${cx(right?.wide && 'wide')}>${title}</h1>
    ${right ? html`<div class="titlebar-right">${right.wide ? right.content : right}</div>` : null}
  </div>`;
}

const coachURL = new URL('./art/coach.webp', import.meta.url).href;
/** The coach, as in the apps. */
export function CoachFace({ size = 60 }) {
  return html`<img class="coach-photo" src=${coachURL} width=${size} height=${size} alt="" />`;
}
export function Coach({ title, text, tone, children }) {
  return html`<div class=${cx('card coach', tone)} aria-live="polite">
    <${CoachFace} size=${40} />
    <div class="says">${title ? html`<strong>${title}</strong>` : null}${text ? html`<p>${text}</p>` : null}${children}</div>
  </div>`;
}

/** A small menu behind a button, like the apps' toolbar menus. Items: { label, caption, icon, disabled, danger, onSelect } or 'divider'. */
export function Menu({ label, icon, items }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return;
    const away = e => { if (!ref.current?.contains(e.target)) setOpen(false); };
    const key = e => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', away); document.addEventListener('keydown', key);
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', key); };
  }, [open]);
  useEffect(() => { if (open) ref.current?.querySelector('[role=menuitem]:not([disabled])')?.focus(); }, [open]);
  return html`<div class="menu-wrap" ref=${ref}>
    <button class="icon-btn" aria-label=${label} title=${label} aria-haspopup="menu" aria-expanded=${open} onClick=${() => setOpen(!open)}>${icon}</button>
    ${open ? html`<div class="menu" role="menu" aria-label=${label}>${items.filter(Boolean).map((item, index) => item === 'divider' ? html`<hr key=${'d' + index} />`
      : html`<button key=${item.label} role="menuitem" class=${cx(item.danger && 'danger')} disabled=${item.disabled} onClick=${() => { setOpen(false); item.onSelect(); }}>
          <span class="menu-icon">${item.icon ?? null}</span><span class="menu-text"><span>${item.label}</span>${item.caption ? html`<span class="tiny muted">${item.caption}</span>` : null}</span></button>`)}</div>` : null}
  </div>`;
}

const svg = (paths, fill = false) => html`<svg viewBox="0 0 24 24" fill=${fill ? 'currentColor' : 'none'} stroke=${fill ? 'none' : 'currentColor'} stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
export const icons = {
  learn: svg(html`<path d="M2 9l10-5 10 5-10 5z" fill="currentColor"/><path d="M6 11v5c3 2.5 9 2.5 12 0v-5"/><path d="M22 9v6"/>`),
  foryou: svg(html`<circle cx="12" cy="7.5" r="4" fill="currentColor"/><path d="M4 21c0-4.4 3.6-7.5 8-7.5s8 3.1 8 7.5z" fill="currentColor"/>`),
  play: svg(html`<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M3 9h18M3 15h18M9 3v18M15 3v18" stroke-width="1.2"/><path d="M3 3h6v6H3zM9 9h6v6H9zM15 3h6v6h-6zM3 15h6v6H3zM15 15h6v6h-6z" fill="currentColor" stroke="none"/>`),
  library: svg(html`<path d="M4 4h4v16H4zM10 4h4v16h-4z" fill="currentColor" stroke="none"/><path d="M16.5 4.5l3.6-1 3 15.5-3.6 1z" fill="currentColor" stroke="none"/>`),
  settings: svg(html`<circle cx="12" cy="12" r="3.2"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>`),
  back: svg(html`<path d="M15 5l-7 7 7 7"/>`),
  chevron: svg(html`<path d="M9 5l7 7-7 7"/>`),
  search: svg(html`<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>`),
  flip: svg(html`<path d="M7 4v16M7 20l-3-3M7 20l3-3M17 20V4M17 4l-3 3M17 4l3 3"/>`),
  prev: svg(html`<path d="M15 5l-7 7 7 7"/>`),
  next: svg(html`<path d="M9 5l7 7-7 7"/>`),
  first: svg(html`<path d="M17 5l-7 7 7 7M7 5v14"/>`),
  last: svg(html`<path d="M7 5l7 7-7 7M17 5v14"/>`),
  bulb: svg(html`<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2V17h5v-1.1c0-.8.4-1.5 1-2A6 6 0 0 0 12 3z"/>`),
  undo: svg(html`<path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>`),
  flag: svg(html`<path d="M5 21V4"/><path d="M5 4h11l-2 4 2 4H5"/>`),
  more: svg(html`<circle cx="12" cy="12" r="9"/><circle cx="8" cy="12" r=".6" fill="currentColor"/><circle cx="12" cy="12" r=".6" fill="currentColor"/><circle cx="16" cy="12" r=".6" fill="currentColor"/>`),
  draw: svg(html`<circle cx="12" cy="12" r="9"/><path d="M8 10h8M8 14h8"/>`),
  palette: svg(html`<path d="M12 3a9 9 0 0 0 0 18c1.2 0 1.8-.8 1.8-1.7 0-1.3-1-1.6-1-2.6 0-.9.7-1.5 1.6-1.5H17a4 4 0 0 0 4-4c0-4.5-4-8.2-9-8.2z"/><circle cx="7.5" cy="11" r="1" fill="currentColor"/><circle cx="10" cy="7" r="1" fill="currentColor"/><circle cx="14.5" cy="7" r="1" fill="currentColor"/>`),
  info: svg(html`<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>`),
  feedbackWords: svg(html`<path d="M4 5h16v11H9l-4 4v-4H4z" fill="currentColor" stroke="none"/><path d="M12 7.6l1 2.1 2.3.3-1.7 1.6.4 2.3-2-1.1-2 1.1.4-2.3L8.7 10l2.3-.3z" fill="var(--card)" stroke="none"/>`),
  feedbackIcon: svg(html`<circle cx="12" cy="12" r="9" fill="currentColor" stroke="none"/><path d="M12 7l1.4 2.9 3.2.4-2.3 2.2.6 3.2L12 14.2l-2.9 1.5.6-3.2-2.3-2.2 3.2-.4z" fill="var(--card)" stroke="none"/>`),
  feedbackOff: svg(html`<path d="M4 5h16v11H9l-4 4v-4H4z"/><path d="M12 7.6l1 2.1 2.3.3-1.7 1.6.4 2.3-2-1.1-2 1.1.4-2.3L8.7 10l2.3-.3z"/>`),
  flame: svg(html`<path d="M12 22c4 0 7-2.8 7-6.8 0-3.6-2.4-5.8-4-8.2-.5 2-1.6 3.2-3 3.7C12.6 7.4 11 4.3 8.6 2 8.9 5.6 5 8.4 5 14.9 5 19 8 22 12 22z" fill="currentColor" stroke="none"/>`),
  check: svg(html`<path d="M5 12.5l4.5 4.5L19 7.5"/>`),
  edit: svg(html`<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>`),
  filter: svg(html`<path d="M3 6h18M6 12h12M10 18h4"/>`),
  sort: svg(html`<path d="M7 4v16M3 8l4-4 4 4M17 20V4M13 16l4 4 4-4"/>`),
  crown: svg(html`<path d="M3 8l4.5 4L12 5l4.5 7L21 8l-2 11H5z" fill="currentColor" stroke-linejoin="round"/>`),
  sliders: svg(html`<path d="M4 8h9M17 8h3M4 16h3M11 16h9"/><circle cx="15" cy="8" r="2"/><circle cx="9" cy="16" r="2"/>`),
  close: svg(html`<path d="M6 6l12 12M18 6L6 18"/>`),
  lock: svg(html`<rect x="6" y="11" width="12" height="8.5" rx="2.5"/><path d="M8.5 11V8.2a3.5 3.5 0 0 1 7 0V11"/>`),
  bell: svg(html`<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 20.5a2.2 2.2 0 0 0 4 0"/>`),
  chart: svg(html`<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>`),
  rows: svg(html`<path d="M4 6h16M4 12h16M4 18h16"/>`),
  storage: svg(html`<rect x="3" y="6" width="18" height="12" rx="2.5"/><path d="M7 14h.01M11 14h.01"/>`),
  share: svg(html`<path d="M12 3v12M8 7l4-4 4 4"/><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/>`),
};
export const chevron = html`<span class="chev">${icons.chevron}</span>`;

// Settings that belong to this browser: look, sound and board helpers.
import { store } from './lib.js';
import { readDevice, writeDevice } from './storage.js';

const THEME_KEY = 'squareforce-theme'; // shared with the policy pages
const system = matchMedia('(prefers-color-scheme: dark)');

export const prefs = store({
  theme: (() => { try { return localStorage.getItem(THEME_KEY) || 'system'; } catch { return 'system'; } })(),
  sound: true, coordinates: true, legal: true, animation: true, autoImport: true,
  ...readDevice('prefs', {}),
});
prefs.subscribe(value => {
  const { theme, ...rest } = value;
  writeDevice('prefs', rest);
  try { if (theme === 'system') localStorage.removeItem(THEME_KEY); else localStorage.setItem(THEME_KEY, theme); } catch {}
  applyTheme();
});

export function applyTheme() {
  const choice = prefs.get().theme;
  const dark = choice === 'dark' || (choice !== 'light' && system.matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', dark ? '#141716' : '#f2f2f4');
}
system.addEventListener('change', applyTheme);

// The apps' own move and capture sounds; other moments use a short tone.
const clips = {};
let audio = null;
export function playSound(kind = 'move') {
  if (!prefs.get().sound) return;
  try {
    if (kind === 'move' || kind === 'capture' || kind === 'check') {
      const name = kind === 'capture' ? 'Capture' : 'Move';
      clips[name] ??= new Audio(new URL(`./sounds/${name}.wav`, import.meta.url).href);
      const clip = clips[name].cloneNode();
      clip.volume = 0.7;
      clip.play().catch(() => {});
      return;
    }
    audio ??= new AudioContext();
    const now = audio.currentTime, gain = audio.createGain(), osc = audio.createOscillator();
    const [pitch, length] = { good: [660, 0.12], bad: [220, 0.14], end: [520, 0.25] }[kind] ?? [440, 0.08];
    osc.frequency.setValueAtTime(pitch, now);
    if (kind !== 'bad') osc.frequency.linearRampToValueAtTime(pitch * 1.5, now + length);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.12, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + length);
    osc.connect(gain).connect(audio.destination);
    osc.start(now); osc.stop(now + length + 0.02);
  } catch {}
}

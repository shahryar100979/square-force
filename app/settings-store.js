// Settings that belong to this browser: look, sound and board helpers.
import { store } from './lib.js';
import { readDevice, writeDevice } from './storage.js';

const THEME_KEY = 'squareforce-theme'; // shared with the policy pages
const system = matchMedia('(prefers-color-scheme: dark)');

export const prefs = store({
  theme: (() => { try { return localStorage.getItem(THEME_KEY) || 'system'; } catch { return 'system'; } })(),
  sound: true, coordinates: true, legal: true, animation: true, autoImport: true,
  board: 'Forest', light: '#e6dcc0', dark: '#486e5c', pieces: 'Classic', pieceScale: 1, moveFeedback: 'words', twoFeedback: false, music: true, musicLevel: 25,
  ...readDevice('prefs', {}),
});
prefs.subscribe(value => {
  const { theme, ...rest } = value;
  writeDevice('prefs', rest);
  try { if (theme === 'system') localStorage.removeItem(THEME_KEY); else localStorage.setItem(THEME_KEY, theme); } catch {}
  applyTheme();
});

/** The apps' six piece styles, drawn from the same artwork (tools/build_pieces.py). */
export const PIECE_STYLES = ['Classic', 'Tournament', 'Club', 'Modern', 'Minimal', 'Porcelain'];
export function pieceURL(name, style = prefs.get().pieces) {
  const key = PIECE_STYLES.includes(style) ? style.toLowerCase() : 'classic';
  return new URL(`./pieces/${key}/${name}.${key === 'porcelain' ? 'png' : 'svg'}`, import.meta.url).href;
}

/** How a graded move is announced in games. One choice serves every game; two players sharing a
 * screen keep their own on/off, as in the apps. */
export const FEEDBACK_STYLES = [
  { id: 'words', title: 'Words', explanation: 'The grade appears briefly in words, then stays as an icon' },
  { id: 'icon', title: 'Icon', explanation: 'Only a small icon marks a graded move' },
  { id: 'off', title: 'Off', explanation: 'Moves are not graded on the board' },
];
export function feedbackStyle(mode, value = prefs.get()) {
  if (mode !== 'two') return value.moveFeedback;
  return value.twoFeedback ? (value.moveFeedback === 'off' ? 'words' : value.moveFeedback) : 'off';
}
export function chooseFeedback(style, mode) {
  const value = prefs.get();
  // Turning feedback off for a friend does not silence the player's own games.
  prefs.set({ ...value, ...(mode === 'two' ? { twoFeedback: style !== 'off' } : {}), ...(mode !== 'two' || style !== 'off' ? { moveFeedback: style } : {}) });
}

/** The apps' board themes. Forest keeps its dimmer night colors; the others look the same day and night. */
export const BOARD_THEMES = [
  { id: 'Forest', light: '#e6dcc0', dark: '#486e5c' }, { id: 'Sandstone', light: '#f0ddc4', dark: '#ad7954' },
  { id: 'Midnight', light: '#9aafc4', dark: '#33475e' }, { id: 'Ocean', light: '#d9e8eb', dark: '#528b9c' },
  { id: 'Plum', light: '#e8ddeb', dark: '#886a91' },
];

export function applyTheme() {
  const { board, light: lightSquare, dark: darkSquare, pieceScale } = prefs.get();
  const root = document.documentElement.style;
  if (board === 'Forest') { root.removeProperty('--sq-light'); root.removeProperty('--sq-dark'); }
  else { root.setProperty('--sq-light', lightSquare); root.setProperty('--sq-dark', darkSquare); }
  root.setProperty('--piece-scale', String(Math.min(1.15, Math.max(0.6, pieceScale ?? 1))));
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

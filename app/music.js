// Background music, as in the apps (`OpeningAudio`): local tracks, shuffled, with three-second crossfades,
// and a short cue after a game. Browsers start sound only after a tap or key, so it begins with the first one.
import { prefs } from './settings-store.js';

const BACKGROUND = ['Opening', 'RoyalMarch', 'SiegeMarch', 'ShadowMarch', 'WarCouncil', 'CastleStrategy', 'ObsidianCrown', 'CrownOfAshes',
  'EmberKnights', 'EmberCavalry', 'MidnightGambit', 'QueensCouncil', 'FrozenCitadel', 'WinterGate', 'LastPawn', 'EmpireOfDawn'];
const CUES = { win: ['Victory1', 'Victory2'], draw: ['Draw1', 'Draw2'], loss: ['Reflection1', 'Reflection2'] };
// The apps' mix: quiet under play, louder for an outcome. 25% is the established level.
const MIX = { background: 0.12, win: 0.40, draw: 0.23, loss: 0.18 };
const FADE = 3000;
const url = name => new URL(`./music/${name}.m4a`, import.meta.url).href;

let player = null, mix = 'background', queue = [], lastCue = {}, unlocked = false, current = null;
const level = () => (prefs.get().music === false ? 0 : Math.max(0, Math.min(100, prefs.get().musicLevel ?? 25)));
const target = () => Math.min(1, MIX[mix] * level() / 25);

function fade(audio, to, ms, done) {
  const from = audio.volume, start = performance.now();
  clearInterval(audio._fade);
  audio._fade = setInterval(() => {
    const t = Math.min(1, (performance.now() - start) / ms);
    audio.volume = Math.max(0, Math.min(1, from + (to - from) * t));
    if (t >= 1) { clearInterval(audio._fade); done?.(); }
  }, 50);
}
function next() {
  if (!queue.length) { queue = BACKGROUND.slice().sort(() => Math.random() - 0.5); if (queue[0] === current) queue.push(queue.shift()); }
  return queue.shift();
}
function begin(name, kind = 'background') {
  if (!unlocked || !level() || document.hidden) return;
  const audio = new Audio(url(name));
  audio.volume = 0;
  audio.preload = 'auto';
  const old = player;
  player = audio; current = name; mix = kind;
  audio.play().then(() => {
    fade(audio, target(), FADE);
    if (old) fade(old, 0, FADE, () => old.pause());
  }).catch(() => { if (player === audio) player = old; });
  // Near the end, the next track fades in over this one.
  audio.addEventListener('timeupdate', () => {
    if (player === audio && audio.duration && audio.duration - audio.currentTime < FADE / 1000 && !audio._ending) {
      audio._ending = true;
      begin(kind === 'background' ? next() : next(), 'background');
    }
  });
}

/** After a game: a victory, draw or reflection cue, then the background returns. */
export function playOutcome(word) {
  const cues = CUES[word];
  if (!cues || !level()) return;
  const choice = cues.find(c => c !== lastCue[word]) ?? cues[0];
  lastCue[word] = choice;
  begin(choice, word);
}

function apply() {
  if (!level()) { if (player) { const p = player; fade(p, 0, 400, () => p.pause()); player = null; } return; }
  if (!player) begin(next());
  else fade(player, target(), 300);
}

export function startMusic() {
  // Like the apps' launch: the Opening theme first, then the others shuffled.
  queue = ['Opening', ...BACKGROUND.filter(t => t !== 'Opening').sort(() => Math.random() - 0.5)];
  const unlock = () => {
    if (unlocked) return;
    unlocked = true;
    removeEventListener('pointerdown', unlock, true); removeEventListener('keydown', unlock, true);
    apply();
  };
  addEventListener('pointerdown', unlock, true);
  addEventListener('keydown', unlock, true);
  let before = prefs.get();
  prefs.subscribe(value => {
    if (value.music !== before.music || value.musicLevel !== before.musicLevel) apply();
    before = value;
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { if (player) { player.pause(); } }
    else if (player && level()) player.play().catch(() => {});
    else apply();
  });
}

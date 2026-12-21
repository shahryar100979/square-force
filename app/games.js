// The player's games: imported from Chess.com or Lichess, or played here. Each one is checked by Arasan
// in the background, newest first, while this page is open, and the check carries on next visit.
import { store, wait } from './lib.js';
import { owner, records, persisted } from './storage.js';
import { parsePGN, positions } from './chess.js';
import { openingOf } from './openings.js';
import { reviewGame, REVIEW_VERSION } from './review.js';
import { prefs } from './settings-store.js';

export const games = store({ list: [], loaded: false, reviews: {} });
/** The player's usernames on each site; `named` dates each name so the newest wins across devices. */
export const profiles = persisted('profiles', { chesscom: '', lichess: '', lastSync: 0, named: {} });
export const importing = store(null); // { site, name, status, count, error }
export const checking = store({ active: false, done: 0, total: 0, current: null, paused: false });

const MAX_GAMES = 1000;

async function load() {
  const who = owner.get();
  games.set({ list: [], loaded: false, reviews: {} });
  const [list, reviews] = await Promise.all([records.all('games', who), records.all('reviews', who)]);
  if (owner.get() !== who) return;
  list.sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));
  const byID = {};
  for (const review of reviews) if (review.version === REVIEW_VERSION) byID[review.id] = summaryOf(review);
  games.set({ list, loaded: true, reviews: byID });
  scheduleChecks();
}
owner.subscribe(() => load());
export const ready = load();

/** What lists and cards need from a review, without the per-move evidence. */
function summaryOf(review) {
  const { frames, ...rest } = review;
  return rest;
}

export function gameByID(id) { return games.get().list.find(g => g.id === id) ?? null; }
export async function fullReview(id) {
  const review = await records.get('reviews', id);
  return review?.version === REVIEW_VERSION ? review : null;
}

export async function saveGame(game) {
  await records.put('games', game);
  const list = [game, ...games.get().list.filter(g => g.id !== game.id)].sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));
  games.patch({ list });
  scheduleChecks();
}
export async function deleteGame(id) {
  await records.remove('games', id);
  await records.remove('reviews', id);
  const { [id]: _, ...reviews } = games.get().reviews;
  games.patch({ list: games.get().list.filter(g => g.id !== id), reviews });
}

function timeClassOf(control) {
  const [base, increment = 0] = String(control ?? '').split('+').map(Number);
  if (!base) return 'daily';
  const total = base + 40 * increment;
  return total < 180 ? 'bullet' : total < 480 ? 'blitz' : total < 1500 ? 'rapid' : 'classical';
}

/** A finished public game from either site, as one record. Returns null for a game that can't be read. */
export function recordFromPGN(pgn, site, name) {
  const parsed = parsePGN(pgn);
  const h = parsed.headers;
  if (!parsed.moves.length || (h.Variant && h.Variant !== 'Standard')) return null;
  const lower = name.toLowerCase();
  const color = (h.White ?? '').toLowerCase() === lower ? 'w' : (h.Black ?? '').toLowerCase() === lower ? 'b' : null;
  if (!color) return null;
  const result = h.Result;
  if (!['1-0', '0-1', '1/2-1/2'].includes(result)) return null;
  const outcome = result === '1/2-1/2' ? 'draw' : (result === '1-0') === (color === 'w') ? 'win' : 'loss';
  const url = h.Link ?? h.Site ?? '';
  const id = site === 'lichess' ? 'li-' + (url.match(/lichess\.org\/(\w{8})/)?.[1] ?? hash(pgn)) : 'cc-' + (url.match(/(\d+)$/)?.[1] ?? hash(pgn));
  const dateText = (h.UTCDate ?? h.Date ?? '').replace(/\./g, '-');
  const date = new Date(`${dateText}T${h.UTCTime ?? h.EndTime?.split(' ')[0] ?? '12:00:00'}Z`);
  const opening = openingOf(parsed.root, parsed.moves);
  return {
    id, source: site, url, color, outcome, result,
    white: h.White, black: h.Black, whiteElo: +h.WhiteElo || null, blackElo: +h.BlackElo || null,
    termination: h.Termination ?? '', date: Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString(),
    timeControl: h.TimeControl ?? '', timeClass: timeClassOf(h.TimeControl === '-' ? '' : h.TimeControl),
    opening: opening?.name ?? h.Opening ?? null, eco: opening?.eco ?? h.ECO ?? null,
    root: parsed.root, moves: parsed.moves, clocks: parsed.clocks, rated: h.Rated !== 'false',
  };
}
function hash(text) { let h = 0; for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) | 0; return (h >>> 0).toString(36); }

export function validName(site, text) {
  const value = text.trim().replace(/^@/, '');
  return /^[A-Za-z0-9_-]{2,50}$/.test(value) ? value : null;
}

const SITE_NAMES = { chesscom: 'Chess.com', lichess: 'Lichess' };
async function fetchChecked(url, accept) {
  let response;
  try { response = await fetch(url, { headers: accept ? { Accept: accept } : {} }); }
  catch { throw new Error('No connection. Your saved games are safe; try again.'); }
  if (response.status === 404) throw Object.assign(new Error('not-found'), { status: 404 });
  if (response.status === 429) throw new Error('The site is limiting downloads. Try again in a minute.');
  if (!response.ok) throw new Error('The site didn’t answer. Try again.');
  return response;
}

/** Downloads the player's latest finished games and adds the new ones. */
export async function importGames(site, rawName) {
  const name = validName(site, rawName);
  const label = SITE_NAMES[site];
  if (!name) { importing.set({ site, name: rawName, error: `Enter a valid ${label} username.` }); return false; }
  if (importing.get()?.status === 'running') return false;
  importing.set({ site, name, status: 'running', count: 0 });
  const known = new Set(games.get().list.map(g => g.id));
  const added = [];
  const accept = async pgns => {
    const fresh = [];
    for (const pgn of pgns) {
      const record = recordFromPGN(pgn, site === 'chesscom' ? 'chess.com' : 'lichess', name);
      if (record && !known.has(record.id)) { known.add(record.id); fresh.push(record); }
      if (fresh.length % 25 === 0) await wait(0);
    }
    if (fresh.length) {
      await records.putMany('games', fresh);
      added.push(...fresh);
      const list = [...fresh, ...games.get().list].sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));
      games.patch({ list });
      importing.patch({ count: added.length });
      scheduleChecks();
    }
  };
  try {
    if (site === 'chesscom') {
      const base = `https://api.chess.com/pub/player/${encodeURIComponent(name.toLowerCase())}/games/`;
      const archives = (await (await fetchChecked(base + 'archives')).json()).archives ?? [];
      let total = 0;
      for (const month of [...archives].sort().reverse()) {
        const list = (await (await fetchChecked(month)).json()).games ?? [];
        const pgns = list.filter(g => g.rules === 'chess' && g.pgn).sort((a, b) => b.end_time - a.end_time).map(g => g.pgn);
        await accept(pgns.slice(0, MAX_GAMES - total));
        total += pgns.length;
        if (total >= MAX_GAMES) break;
      }
    } else {
      const url = `https://lichess.org/api/games/user/${encodeURIComponent(name)}?max=${MAX_GAMES}&moves=true&tags=true&clocks=true&opening=true&finished=true&perfType=ultraBullet,bullet,blitz,rapid,classical,correspondence`;
      const response = await fetchChecked(url, 'application/x-chess-pgn');
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      for (;;) {
        const { value, done } = await reader.read();
        buffer += decoder.decode(value ?? new Uint8Array(), { stream: !done });
        const parts = buffer.split(/\n\n(?=\[Event )/);
        buffer = done ? '' : parts.pop();
        if (parts.length) await accept(parts);
        if (done) { if (buffer.trim()) await accept([buffer]); break; }
      }
    }
    const before = profiles.get();
    profiles.set({ ...before, [site]: name, lastSync: Date.now(), named: before[site] === name && before.named?.[site] ? before.named : { ...before.named, [site]: new Date().toISOString() } });
    importing.set({ site, name, status: 'done', count: added.length });
    return true;
  } catch (error) {
    const message = error.status === 404 ? `Not on ${label}. Check the name or site.` : error.message;
    importing.set({ site, name, status: 'failed', count: added.length, error: message });
    return false;
  }
}

/** New games since the last visit, for a player who already added a profile. */
export async function syncProfiles({ force = false } = {}) {
  if (!force && !prefs.get().autoImport) return;
  const value = profiles.get();
  if (Date.now() - (value.lastSync ?? 0) < 15 * 60 * 1000) return;
  for (const site of ['chesscom', 'lichess']) if (value[site]) await importGames(site, value[site]);
}

// Background check: one position at a time at the lowest priority, newest game first.
let running = false;
let paused = false;
export function pauseChecks(value) { paused = value; checking.patch({ paused: value }); if (!value) scheduleChecks(); }
export function scheduleChecks() {
  if (running || paused) return;
  running = true;
  queueMicrotask(async () => {
    try {
      for (;;) {
        if (paused || document.hidden) { await wait(1500); if (paused) break; continue; }
        const { list, reviews } = games.get();
        const pending = list.filter(g => !reviews[g.id]?.complete && g.moves.length >= 2);
        checking.patch({ active: pending.length > 0, total: list.length, done: list.length - pending.length });
        if (!pending.length) break;
        const game = pending[0];
        const who = owner.get();
        checking.patch({ current: game.id });
        let review;
        try { review = await reviewGame(game, { priority: 0 }); } catch { await wait(4000); continue; }
        if (owner.get() !== who) break;
        await records.put('reviews', review, who);
        games.patch({ reviews: { ...games.get().reviews, [game.id]: summaryOf(review) } });
      }
    } finally {
      running = false;
      checking.patch({ active: false, current: null });
    }
  });
}

export function lastPositions(game) { return positions(game.root, game.moves); }

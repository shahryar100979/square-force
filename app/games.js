// The player's games: imported from Chess.com or Lichess, or played here. Each one is checked by Arasan
// in the background, the first few losses before the rest and newest first, while this page is open, and the check carries on next visit.
import { store, wait } from './lib.js';
import { owner, records, persisted } from './storage.js';
import { parsePGN, positions, replay } from './chess.js';
import { openingOf } from './openings.js';
import { reviewGame, REVIEW_VERSION } from './review.js';
import { prefs } from './settings-store.js';

export const games = store({ list: [], loaded: false, reviews: {} });
/** The player's usernames on each site; `named` dates each name so the newest wins across devices. */
export const profiles = persisted('profiles', { chesscom: '', lichess: '', lastSync: 0, named: {} });
export const importing = store(null); // { site, name, status, count, error }
export const checking = store({ active: false, done: 0, total: 0, current: null, paused: false });

const MAX_GAMES = 10000;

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
export const ready = load();
let loading = ready;
// A new account starts with its own library and no import running.
let shown = owner.get();
owner.subscribe(next => {
  if (next !== shown) importing.set(null);
  shown = next;
  loading = load();
});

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
export async function deleteGames(ids) {
  const drop = new Set(ids);
  await records.removeMany('games', drop);
  await records.removeMany('reviews', drop);
  const reviews = Object.fromEntries(Object.entries(games.get().reviews).filter(([id]) => !drop.has(id)));
  games.patch({ list: games.get().list.filter(g => !drop.has(g.id)), reviews });
}
/** Clear saved analysis, as Device storage in the apps: games and notes stay, and the check runs again. */
export async function clearReviews() {
  const ids = Object.keys(games.get().reviews);
  await records.removeMany('reviews', ids);
  games.patch({ reviews: {} });
}
/** Device storage's cleanup rules. Favorites and games in a collection are always kept. */
export const CLEANUP = [['older', 'Older than a year'], ['keepRecent', 'Keep latest 2,000'], ['short', 'Fewer than 5 moves']];
export function cleanupIDs(rule, now = Date.now()) {
  const list = games.get().list.filter(g => !g.favorite && !g.collection?.trim());
  if (rule === 'keepRecent') {
    const recent = new Set(games.get().list.slice(0, 2000).map(g => g.id));
    return list.filter(g => !recent.has(g.id)).map(g => g.id);
  }
  if (rule === 'older') {
    const cutoff = new Date(now); cutoff.setFullYear(cutoff.getFullYear() - 1);
    return list.filter(g => g.date && Date.parse(g.date) < cutoff.getTime()).map(g => g.id);
  }
  return list.filter(g => Math.ceil(g.moves.length / 2) < 5).map(g => g.id);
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

// PGN files and pasted games, as on iPhone: read them, choose whose side to learn from, then add them.
const PGN_LIMIT = 20 * 1024 * 1024;
const CONTENT_TAGS = ['Event', 'Site', 'Date', 'UTCDate', 'UTCTime', 'Round', 'White', 'Black', 'Result', 'TimeControl', 'GameId'];
const NOT_GAMES = ['analysis', 'training', 'practice', 'features', 'bookmark', 'timeline'];

/** Splits PGN text into games: a tag line after move text, or move text after a result, starts the next one. */
export function splitPGN(text) {
  const out = [];
  let lines = [], moved = false, ended = false;
  for (const line of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const tag = /^\s*\[\w+\s+"/.test(line), move = !tag && line.trim() && !line.startsWith('%');
    if ((tag && moved) || (move && ended)) { out.push(lines.join('\n')); lines = []; moved = ended = false; }
    if (move) { moved = true; ended = /(^|\s)(1-0|0-1|1\/2-1\/2|\*)\s*$/.test(line); }
    lines.push(line);
  }
  if (lines.some(line => line.trim())) out.push(lines.join('\n'));
  return out;
}

/** A Chess.com or Lichess game link in the tags gives the same id as a profile import, so the game is never added twice. */
function siteGame(tags) {
  for (const key of ['Link', 'Site']) {
    const value = (tags[key] ?? '').trim();
    const li = value.match(/^https?:\/\/(?:www\.)?lichess\.org\/(?:game\/)?([A-Za-z0-9]{8})(?:[A-Za-z0-9]{4})?(?:\/(?:white|black))?\/?(?:[?#].*)?$/);
    if (li && !NOT_GAMES.includes(li[1])) return { id: 'li-' + li[1], source: 'lichess', url: 'https://lichess.org/' + li[1] };
    const cc = value.match(/^https?:\/\/(?:www\.)?chess\.com\/game\/(live|daily)\/(\d+)\/?(?:[?#].*)?$/);
    if (cc) return { id: 'cc-' + cc[2], source: 'chess.com', url: `https://www.chess.com/game/${cc[1]}/${cc[2]}` };
  }
  return null;
}

async function sha256(text) {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  return [...bytes].map(b => b.toString(16).padStart(2, '0')).join('');
}

function pgnDate(tags) {
  const day = [tags.UTCDate, tags.Date].find(value => /^\d{4}\.\d{2}\.\d{2}$/.test(value ?? ''));
  if (!day) return null;
  const time = /^\d{2}:\d{2}:\d{2}$/.test(tags.UTCTime ?? '') ? tags.UTCTime : '12:00:00';
  const date = new Date(`${day.replace(/\./g, '-')}T${time}Z`);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

async function readOneGame(pgn, taken) {
  let parsed;
  const fail = (tags, error) => ({ tags, title: `${tags.White || 'White'} · ${tags.Black || 'Black'}`, error });
  try { parsed = parsePGN(pgn); } catch { return fail({}, 'The complete game could not be read.'); }
  const tags = parsed.headers;
  const variant = tags.Variant;
  if (variant && !['standard', 'chess', 'normal', 'from position'].includes(variant.toLowerCase())) return fail(tags, `${variant} is not supported. Import standard chess games.`);
  if (tags.SetUp && !['0', '1'].includes(tags.SetUp)) return fail(tags, 'The SetUp tag must be 0 or 1.');
  if (tags.SetUp === '1' && !tags.FEN) return fail(tags, 'This game is missing its starting FEN.');
  if (tags.FEN && tags.SetUp === '0') return fail(tags, 'The FEN and SetUp tags conflict.');
  const declared = tags.Result ?? parsed.result ?? '*';
  if (!['1-0', '0-1', '1/2-1/2', '*'].includes(declared) || (parsed.result && parsed.result !== declared)) return fail(tags, 'The result tag and move text disagree.');
  if (!parsed.complete) return fail(tags, 'The complete game could not be read.');
  if (!parsed.moves.length) return fail(tags, 'No main-line moves found.');
  if (parsed.moves.length > 1000) return fail(tags, 'This game exceeds the 1,000-ply archive limit.');
  const final = replay(parsed.root, parsed.moves);
  const mate = final.isCheckmate();
  const ended = mate ? (final.turn() === 'w' ? '0-1' : '1-0') : final.isStalemate() || final.isInsufficientMaterial() ? '1/2-1/2' : null;
  if (ended && declared !== '*' && declared !== ended) return fail(tags, 'The recorded result conflicts with the final legal position.');
  tags.Result = declared;
  const site = siteGame(tags);
  const id = site?.id ?? 'pgn-' + await sha256([parsed.root, parsed.moves.join(' '), ...CONTENT_TAGS.map(key => `${key}=${tags[key] ?? ''}`)].join('\n'));
  const item = { tags, title: `${tags.White || 'White'} · ${tags.Black || 'Black'}`, id };
  if (taken.has(id)) return { ...item, duplicate: true };
  taken.add(id);
  const opening = openingOf(parsed.root, parsed.moves);
  const name = key => (tags[key] ?? '').trim().slice(0, 80) || key;
  item.record = {
    id, source: site?.source ?? 'pgn', url: site?.url ?? '', result: declared === '*' ? ended ?? '*' : declared,
    white: name('White'), black: name('Black'), whiteElo: +tags.WhiteElo || null, blackElo: +tags.BlackElo || null,
    termination: tags.Termination ?? (mate ? 'Checkmate' : final.isStalemate() ? 'Stalemate' : ''), date: pgnDate(tags),
    timeControl: tags.TimeControl ?? '', timeClass: timeClassOf(tags.TimeControl === '-' ? '' : tags.TimeControl),
    opening: opening?.name ?? tags.Opening ?? null, eco: opening?.eco ?? tags.ECO ?? null,
    root: parsed.root, moves: parsed.moves, clocks: parsed.clocks, rated: site ? tags.Rated !== 'false' : false,
  };
  return item;
}

/** Reads pasted or chosen PGN text. Each game comes back with a record, as already in the Library, or with what is wrong. */
export async function readPGN(text) {
  if (new Blob([text]).size > PGN_LIMIT) throw new Error('Choose a PGN smaller than 20 MB. Larger histories can be split into several files.');
  const taken = new Set(games.get().list.map(g => g.id));
  const chunks = splitPGN(text), items = [];
  for (const [index, pgn] of chunks.entries()) {
    if (index % 40 === 39) await wait(0);
    items.push(await readOneGame(pgn, taken));
  }
  if (!items.length) throw new Error('No games found. Paste PGN moves or choose a .pgn file.');
  return items;
}

/** Reads chosen files as UTF-8, or Latin-1 when they aren't. */
export async function readPGNFiles(files) {
  let total = 0;
  const texts = [];
  for (const file of files) {
    total += file.size;
    if (total > PGN_LIMIT) throw new Error('Choose up to 20 MB of PGN files at a time.');
    const bytes = await file.arrayBuffer();
    try { texts.push(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); }
    catch { texts.push(new TextDecoder('iso-8859-1').decode(bytes)); }
  }
  return texts.join('\n\n');
}

/** Adds the read games with the side the player learns from. */
export async function addPGNGames(chosen) {
  const fresh = chosen.map(({ record, side }) => ({
    ...record, color: side,
    outcome: record.result === '1/2-1/2' ? 'draw' : record.result === '*' ? null : (record.result === '1-0') === (side === 'w') ? 'win' : 'loss',
  }));
  if (!fresh.length) return 0;
  await records.putMany('games', fresh);
  const ids = new Set(fresh.map(g => g.id));
  const list = [...fresh, ...games.get().list.filter(g => !ids.has(g.id))].sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));
  games.patch({ list });
  scheduleChecks();
  return fresh.length;
}

/** A username, or a profile link from either site, as the apps accept it. */
export function validName(site, text) {
  const link = text.trim().match(/^(?:https?:\/\/)?(?:www\.)?(?:chess\.com|lichess\.org)\/(?:member\/|@\/|players\/)?([A-Za-z0-9_-]{2,50})\/?(?:[?#].*)?$/i);
  const value = link ? link[1] : text.trim().replace(/^@/, '');
  return /^[A-Za-z0-9_-]{2,50}$/.test(value) ? value : null;
}
/** The site a pasted profile link names, if any. */
export function siteOfLink(text) {
  const host = text.trim().match(/^(?:https?:\/\/)?(?:www\.)?(chess\.com|lichess\.org)\//i)?.[1]?.toLowerCase();
  return host === 'chess.com' ? 'chesscom' : host === 'lichess.org' ? 'lichess' : null;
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

/** History range, as on iPhone: how far back a profile import reaches. */
export const HISTORY_RANGES = [['all', 'All games'], ['year', 'Past year'], ['twoYears', 'Past 2 years'], ['hundred', 'Latest 100 games'], ['thousand', 'Latest 1,000 games']];
function rangeOf(scope) {
  const since = scope === 'year' || scope === 'twoYears' ? (() => { const d = new Date(); d.setFullYear(d.getFullYear() - (scope === 'year' ? 1 : 2)); return d.getTime(); })() : null;
  return { since, limit: scope === 'hundred' ? 100 : scope === 'thousand' ? 1000 : MAX_GAMES };
}

/** Downloads the player's finished games in the chosen range and adds the new ones. A sync stops at games it already has. */
export async function importGames(site, rawName, { scope = 'all', sync = false } = {}) {
  const name = validName(site, rawName);
  const label = SITE_NAMES[site];
  if (!name) { importing.set({ site, name: rawName, error: `Enter a valid ${label} username.` }); return false; }
  if (importing.get()?.status === 'running') return false;
  importing.set({ site, name, status: 'running', count: 0 });
  // An import belongs to the account that started it: after a sign-in, sign-out or switch, it stops and saves nothing more.
  const who = owner.get();
  const switched = new Error('Account changed');
  const stay = () => { if (owner.get() !== who) throw switched; };
  await loading;
  stay();
  const { since, limit } = rangeOf(scope);
  const known = new Set(games.get().list.map(g => g.id));
  const added = [];
  const accept = async pgns => {
    stay();
    const fresh = [];
    for (const pgn of pgns) {
      const record = recordFromPGN(pgn, site === 'chesscom' ? 'chess.com' : 'lichess', name);
      if (record && !known.has(record.id)) { known.add(record.id); fresh.push(record); }
      if (fresh.length % 25 === 0) await wait(0);
    }
    stay();
    if (fresh.length) {
      await records.putMany('games', fresh, who);
      stay();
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
        const [, year, number] = month.match(/(\d{4})\/(\d{2})$/) ?? [];
        if (since && year && new Date(+year, +number, 1).getTime() < since) break;
        const list = (await (await fetchChecked(month)).json()).games ?? [];
        const pgns = list.filter(g => g.rules === 'chess' && g.pgn && (!since || g.end_time * 1000 >= since)).sort((a, b) => b.end_time - a.end_time).map(g => g.pgn);
        const before = added.length;
        await accept(pgns.slice(0, limit - total));
        total += pgns.length;
        if (total >= limit || (sync && pgns.length && added.length === before)) break;
      }
    } else {
      const from = sync && profiles.get().lastSync ? profiles.get().lastSync - 864e5 : since;
      const url = `https://lichess.org/api/games/user/${encodeURIComponent(name)}?max=${limit}${from ? `&since=${from}` : ''}&moves=true&tags=true&clocks=true&opening=true&finished=true&perfType=ultraBullet,bullet,blitz,rapid,classical,correspondence`;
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
    stay();
    const before = profiles.get();
    profiles.set({ ...before, [site]: name, lastSync: Date.now(), named: before[site] === name && before.named?.[site] ? before.named : { ...before.named, [site]: new Date().toISOString() } });
    importing.set({ site, name, status: 'done', count: added.length });
    return true;
  } catch (error) {
    if (error === switched) return false;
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
  for (const site of ['chesscom', 'lichess']) if (value[site]) await importGames(site, value[site], { sync: true });
}

// Background check: one position at a time at the lowest priority.
const FIRST_LOSSES = 5;
let running = false;
let paused = false;
// Games a screen is checking itself; the background leaves them alone.
const held = new Set();
let background = null;
/** Keeps the background off a game while a screen reviews it; returns the release. */
export function holdCheck(id) {
  held.add(id);
  if (checking.get().current === id) background?.abort();
  return () => { held.delete(id); scheduleChecks(); };
}
/** Saves a finished review for a library game and shares its summary. */
export async function keepReview(review, who) {
  if (!gameByID(review.id)) return;
  await records.put('reviews', review, who);
  games.patch({ reviews: { ...games.get().reviews, [review.id]: summaryOf(review) } });
}
export function pauseChecks(value) { paused = value; checking.patch({ paused: value }); if (!value) scheduleChecks(); }
export function scheduleChecks() {
  if (running || paused) return;
  running = true;
  queueMicrotask(async () => {
    try {
      for (;;) {
        if (paused || document.hidden) { await wait(1500); if (paused) break; continue; }
        const { list, reviews } = games.get();
        const pending = list.filter(g => !reviews[g.id]?.complete && g.moves.length >= 2 && !held.has(g.id));
        checking.patch({ active: pending.length > 0, total: list.length, done: list.length - pending.length });
        if (!pending.length) break;
        // Why the player loses is the first thing For you says, so the first few losses are checked first.
        const losses = list.filter(g => g.outcome === 'loss' && reviews[g.id]?.complete).length;
        const game = (losses < FIRST_LOSSES && pending.find(g => g.outcome === 'loss')) || pending[0];
        const who = owner.get();
        checking.patch({ current: game.id });
        let review;
        background = new AbortController();
        try { review = await reviewGame(game, { priority: 0, signal: background.signal }); }
        catch (error) { if (error?.name !== 'AbortError') await wait(4000); continue; }
        finally { background = null; }
        if (owner.get() !== who) break;
        await keepReview(review, who);
      }
    } finally {
      running = false;
      checking.patch({ active: false, current: null });
    }
  });
}

export function lastPositions(game) { return positions(game.root, game.moves); }

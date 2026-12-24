// Progress sync with the iPhone and Android apps through the account's `learning_progress` table.
// Each fact is one row (kind, item, value). The server merges a row the same way on every platform
// (see supabase/migrations/…_learning_progress.sql): dates keep the earliest first_*/…_at and the latest
// last_*, numbers keep the larger, true stays true, objects merge key by key, and a value carrying `lww`
// is replaced whole by a newer one. So nothing learned on one device is ever undone by another.
import { store } from './lib.js';
import { account, rest } from './account.js';
import { owner, persisted } from './storage.js';
import { lessons, puzzles, ledger, ownPractice, courses, videos } from './progress.js';
import { profiles, syncProfiles } from './games.js';

export const sync = store({ status: 'idle', last: 0 });
const state = persisted('sync', { cursor: null, sent: {} });

export const canonicalGame = id => id.replace(/^li-/, 'lichess/').replace(/^cc-/, 'chesscom/').replace(/^here-/, 'web/').replace(/^acct-/, 'account/').replace(/^pgn-/, 'pgn/');
const localGame = id => id.replace(/^lichess\//, 'li-').replace(/^chesscom\//, 'cc-').replace(/^web\//, 'here-').replace(/^account\//, 'acct-').replace(/^pgn\//, 'pgn-');
// A position from the player's own game: '<game id>:<ply>' here, '<site>/<game id>/<ply>' on the account.
const ownKey = id => { const at = id.lastIndexOf(':'); return canonicalGame(id.slice(0, at)) + '/' + id.slice(at + 1); };
const ownID = id => { const at = id.lastIndexOf('/'); return localGame(id.slice(0, at)) + ':' + id.slice(at + 1); };

// Each domain turns its local records into rows and folds rows from other devices back in.
const domains = [];
export function register(domain) { domains.push(domain); }

register({
  collect() {
    const { done, started, watched, recalled = {} } = lessons.get();
    const rows = {};
    const row = id => (rows[id] ??= { kind: 'lesson', item_id: id, value: {} });
    for (const [id, at] of Object.entries(started)) if (typeof at === 'string') row(id).value.started_at = at;
    for (const [id, at] of Object.entries(done)) row(id).value.done_at = at;
    for (const id of Object.keys(watched)) row(id).value.watched = true;
    for (const [id, { at }] of Object.entries(recalled)) row(id).value.recalled_at = at;
    return Object.values(rows);
  },
  apply(rows) {
    const value = structuredClone(lessons.get());
    for (const { kind, item_id: id, value: v } of rows) {
      if (kind !== 'lesson') continue;
      if (v.done_at && !(value.done[id] <= v.done_at)) value.done[id] = v.done_at;
      if (v.started_at && !value.started[id]) value.started[id] = v.started_at;
      if (v.watched) value.watched[id] = true;
      if (v.recalled_at && !(value.recalled[id]?.at <= v.recalled_at)) value.recalled[id] = { assisted: false, ...value.recalled[id], at: v.recalled_at };
    }
    lessons.set(value);
  },
});

register({
  collect() {
    const p = puzzles.get();
    const rows = {};
    const row = id => (rows[id] ??= { kind: 'puzzle', item_id: id, value: {} });
    for (const [id, at] of Object.entries(p.completed)) row(id).value.completed_at = at;
    for (const [id, at] of Object.entries(p.solved)) row(id).value.solved_at = at;
    const list = Object.values(rows);
    for (const [day, devices] of Object.entries(p.counts)) list.push({ kind: 'puzzle_day', item_id: day, value: { devices } });
    if (p.rating.at) list.push({ kind: 'puzzle_rating', item_id: 'current', value: { lww: p.rating.at, rating: p.rating.value } });
    for (const round of Object.values(p.rush.rounds)) list.push({ kind: 'rush', item_id: round.id, value: { first_at: round.date, correct: round.correct, missed: round.missed, seconds: round.solvingSeconds } });
    return list;
  },
  apply(rows) {
    const p = structuredClone(puzzles.get());
    for (const { kind, item_id: id, value: v } of rows) {
      if (kind === 'puzzle') {
        if (v.completed_at && !(p.completed[id] <= v.completed_at)) p.completed[id] = v.completed_at;
        if (v.solved_at && !(p.solved[id] <= v.solved_at)) p.solved[id] = v.solved_at;
      } else if (kind === 'puzzle_day') {
        const day = (p.counts[id] ??= {});
        for (const [device, n] of Object.entries(v.devices ?? {})) day[device] = Math.max(day[device] ?? 0, n);
      } else if (kind === 'puzzle_rating') {
        if (v.lww > (p.rating.at ?? '')) p.rating = { value: v.rating, at: v.lww };
      } else if (kind === 'rush') {
        if (!p.rush.rounds[id]) p.rush.rounds[id] = { id, date: v.first_at, correct: v.correct, missed: v.missed, solvingSeconds: v.seconds };
        p.rush.best = Math.max(p.rush.best ?? 0, v.correct ?? 0);
      }
    }
    puzzles.set(p);
  },
});

register({
  collect() {
    const { opened, bonus } = ledger.get();
    const list = Object.entries(opened).map(([key, at]) => {
      const [type, ...rest] = key.split(':');
      const id = rest.join(':');
      return { kind: 'opened', item_id: `${type}:${type === 'review' ? canonicalGame(id) : type === 'position' ? ownKey(id) : id}`, value: { first_at: at } };
    });
    for (const day of Object.keys(bonus)) list.push({ kind: 'bonus', item_id: day, value: { earned: true } });
    return list;
  },
  apply(rows) {
    const value = structuredClone(ledger.get());
    for (const { kind, item_id: id, value: v } of rows) {
      if (kind === 'opened') {
        const [type, ...rest] = id.split(':');
        const found = rest.join(':');
        const key = `${type}:${type === 'review' ? localGame(found) : type === 'position' ? ownID(found) : found}`;
        if (!(value.opened[key] <= v.first_at)) value.opened[key] = v.first_at;
      } else if (kind === 'bonus' && v.earned) value.bonus[id] = true;
    }
    ledger.set(value);
  },
});

register({
  collect() {
    const { solved, tried } = ownPractice.get();
    const rows = {};
    for (const [id, at] of Object.entries(tried)) (rows[id] ??= { kind: 'mistake', item_id: ownKey(id), value: {} }).value.last_tried = at;
    for (const [id, at] of Object.entries(solved)) (rows[id] ??= { kind: 'mistake', item_id: ownKey(id), value: {} }).value.solved_at = at;
    const list = Object.values(rows);
    const c = courses.get();
    const course = {};
    for (const [id, at] of Object.entries(c.completed)) (course[id] ??= { kind: 'practice', item_id: id, value: {} }).value.completed_at = at;
    for (const [id, at] of Object.entries(c.solved)) (course[id] ??= { kind: 'practice', item_id: id, value: {} }).value.solved_at = at;
    for (const [id, coins] of Object.entries(c.coins ?? {})) (course[id] ??= { kind: 'practice', item_id: id, value: {} }).value.coins = coins;
    list.push(...Object.values(course));
    const v = videos.get(), video = {};
    for (const [field, name] of [['watched', 'last_watched'], ['saved', 'last_saved'], ['unsaved', 'last_unsaved']])
      for (const [id, at] of Object.entries(v[field] ?? {})) (video[id] ??= { kind: 'video', item_id: id, value: {} }).value[name] = at;
    list.push(...Object.values(video));
    const p = profiles.get();
    for (const site of ['chesscom', 'lichess']) if (p[site] && p.named?.[site]) list.push({ kind: 'chess_site', item_id: site, value: { lww: p.named[site], name: p[site] } });
    return list;
  },
  apply(rows) {
    const own = structuredClone(ownPractice.get()), c = structuredClone(courses.get()), v = structuredClone(videos.get()), p = structuredClone(profiles.get());
    let newName = false;
    for (const { kind, item_id: id, value } of rows) {
      if (kind === 'mistake') {
        const key = ownID(id);
        if (value.solved_at && !(own.solved[key] <= value.solved_at)) own.solved[key] = value.solved_at;
        if (value.last_tried && !(own.tried[key] >= value.last_tried)) own.tried[key] = value.last_tried;
      } else if (kind === 'practice') {
        if (value.solved_at && !(c.solved[id] <= value.solved_at)) c.solved[id] = value.solved_at;
        if (value.completed_at && !(c.completed[id] <= value.completed_at)) c.completed[id] = value.completed_at;
        if (typeof value.coins === 'number' && !((c.coins ??= {})[id] >= value.coins)) c.coins[id] = value.coins;
      } else if (kind === 'video') {
        if (value.last_watched && !(v.watched[id] >= value.last_watched)) v.watched[id] = value.last_watched;
        const saved = value.last_saved ?? '', unsaved = value.last_unsaved ?? '';
        if (saved > unsaved && !(v.saved[id] >= saved)) { v.saved[id] = saved; delete v.unsaved[id]; }
        if (unsaved > saved && !(v.unsaved[id] >= unsaved)) { v.unsaved[id] = unsaved; delete v.saved[id]; }
      } else if (kind === 'chess_site' && value.name && value.lww > (p.named?.[id] ?? '')) {
        p[id] = value.name; p.named = { ...p.named, [id]: value.lww }; p.lastSync = 0; newName = true;
      }
    }
    ownPractice.set(own); courses.set(c); videos.set(v); profiles.set(p);
    // A name added in the app brings its games here too.
    if (newName) syncProfiles();
  },
});

let timer = null, running = null, wanted = false;
/** Sends what changed here and takes what changed elsewhere. Safe to call often. */
export async function syncNow() {
  if (!account.get().user) return;
  if (running) { wanted = true; return running; }
  running = (async () => {
    const who = owner.get();
    sync.patch({ status: 'syncing' });
    try {
      const saved = state.get();
      const items = domains.flatMap(d => d.collect());
      const changed = items.filter(item => saved.sent[item.kind + '|' + item.item_id] !== JSON.stringify(item.value));
      let cursor = saved.cursor, sent = { ...saved.sent };
      // A first sync sends everything; later ones only what changed, in batches.
      for (let start = 0; start === 0 || start < changed.length; start += 500) {
        const batch = changed.slice(start, start + 500);
        const result = await rest('rpc/sync_learning_progress', { method: 'POST', body: { p_items: batch, p_since: cursor } });
        if (owner.get() !== who) return;
        for (const item of batch) sent[item.kind + '|' + item.item_id] = JSON.stringify(item.value);
        if (result?.rows?.length) {
          for (const domain of domains) domain.apply(result.rows);
          // What came back is now known here too.
          for (const row of result.rows) sent[row.kind + '|' + row.item_id] = JSON.stringify(row.value);
        }
        cursor = result?.cursor ?? cursor;
        // More rows than one answer holds: page through them before sending the next batch.
        for (let page = result; page?.more;) {
          page = await rest('rpc/sync_learning_progress', { method: 'POST', body: { p_items: [], p_since: cursor } });
          if (owner.get() !== who) return;
          if (page?.rows?.length) for (const domain of domains) domain.apply(page.rows);
          for (const row of page?.rows ?? []) sent[row.kind + '|' + row.item_id] = JSON.stringify(row.value);
          cursor = page?.cursor ?? cursor;
        }
        if (!batch.length) break;
      }
      state.set({ cursor, sent });
      sync.set({ status: 'idle', last: Date.now() });
    } catch (error) {
      const missing = error.status === 404 || error.code === 'PGRST202' || error.code === '42883';
      sync.patch({ status: missing ? 'unavailable' : error.offline ? 'offline' : 'failed' });
    } finally {
      running = null;
      if (wanted) { wanted = false; schedule(); }
    }
  })();
  return running;
}

function schedule(delay = 4000) {
  clearTimeout(timer);
  timer = setTimeout(syncNow, delay);
}

// Sync when the account opens, a few seconds after any change, when the page comes back, and every few minutes.
let lastOwner = null;
owner.subscribe(who => { if (who !== 'guest' && who !== lastOwner) { lastOwner = who; schedule(300); } if (who === 'guest') lastOwner = null; });
for (const source of [lessons, puzzles, ledger, ownPractice, courses, videos, profiles]) source.subscribe(() => { if (account.get().user && !running) schedule(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden && account.get().user) schedule(500); });
setInterval(() => { if (!document.hidden && account.get().user) syncNow(); }, 3 * 60 * 1000);

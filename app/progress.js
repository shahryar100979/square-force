// Learning progress and the free daily allowance, kept per account in this browser and synced with the
// apps (sync.js). The numbers and rules are the apps' (`FreeDailyLimits`, `DailyAllowanceLedger`).
// Every record here only grows (first dates, union of ids, per-device counts), so copies from several
// devices merge without losing anything.
import { localDay } from './lib.js';
import { persisted, readDevice, writeDevice } from './storage.js';
import { pro } from './account.js';

// A few examples a day of everything Pro gives without a limit. No page names a limit before it is reached.
export const LIMITS = { lessons: 5, reviews: 2, positions: 3, puzzles: 10, rush: 3, bonusLessons: 3, bonusReviews: 1, puzzleGoal: 5 };

/** This browser's name in per-device counts. */
export const DEVICE = readDevice('device', null) ?? (() => { const id = 'web-' + crypto.randomUUID().slice(0, 8); writeDevice('device', id); return id; })();

/** done: id → first date; started: id → first date; watched: id → true (a watched solution never solves it). */
export const lessons = persisted('lessons', { done: {}, started: {}, watched: {}, recalled: {}, marked: {}, resume: {}, openings: {} });
/**
 * solved: clean solves; completed: finished at all; failed: last miss — each id → date.
 * counts: day → { device → puzzles completed }; recent/review/exposed choose the next puzzle;
 * rating: { value, at }; rush: Puzzle Rush rounds by id.
 */
export const puzzles = persisted('puzzles', { solved: {}, completed: {}, failed: {}, counts: {}, rating: { value: 800, at: '' },
  recent: [], review: [], exposed: {}, rush: { best: 0, rounds: {}, recent: [] } });
/** opened: 'lesson:<id>' / 'review:<id>' / 'position:<own position id>' → first opened; bonus: day → true; date guards against a clock moved back. */
export const ledger = persisted('allowance', { date: '', opened: {}, bonus: {} });

function guard() {
  const day = localDay();
  const record = ledger.get();
  if (record.date < day) ledger.set({ ...record, date: day });
  // A later saved date means the clock moved back: that day's use still counts, so nothing refills.
  return record.date > day ? record.date : day;
}
const PREFIX = { lessons: 'lesson:', reviews: 'review:', positions: 'position:' };
// Lessons and every practice course share the lesson allowance ('lesson:<id>', 'brilliant:<id>', 'master:<id>', …);
// reviews and positions from the player's own games have their own.
const ofKind = (kind, key) => kind === (key.startsWith(PREFIX.reviews) ? 'reviews' : key.startsWith(PREFIX.positions) ? 'positions' : 'lessons');
function usedToday(kind, day = guard()) {
  return Object.entries(ledger.get().opened).filter(([key, at]) => ofKind(kind, key) && localDay(new Date(at)) >= day).map(([key]) => key);
}
export function bonusToday() { return Boolean(ledger.get().bonus[guard()]); }

export function limitOf(kind) {
  return LIMITS[kind] + (bonusToday() ? { lessons: LIMITS.bonusLessons, reviews: LIMITS.bonusReviews }[kind] ?? 0 : 0);
}
/** Puzzles count once they are solved, rounds once they are played to the end; both keep their own record. */
const doneToday = kind => (kind === 'puzzles' ? puzzlesToday().solved
  : kind === 'rush' ? rushRounds().filter(r => localDay(new Date(r.date)) === localDay()).length : usedToday(kind).length);
export function remaining(kind) { return Math.max(0, limitOf(kind) - doneToday(kind)); }
/** Whether one more puzzle or round can begin. */
export const permitsNew = kind => pro.get().pro || remaining(kind) > 0;
/** The own positions that took today's places. */
export const positionsToday = () => usedToday('positions').map(key => key.slice(PREFIX.positions.length));
/** Started before in its own record: a lesson, or an own position that was tried or solved. */
const startedBefore = (kind, id) => (kind === 'lessons' ? lessons.get().started[id]
  : kind === 'positions' ? ownPractice.get().solved[id] ?? ownPractice.get().tried[id] : null);
/**
 * Once in a browser, the first round of training on the cause the coach named is free, whatever was used that day
 * (the apps' `giveCauseRound`): a player who solved today's positions before the cause was known still trains on
 * it. Its positions take none of today's places and stay open like ones that were tried. Null until it was given.
 */
let causeRound = readDevice('causeRound', null);
export const causeRoundGiven = () => Array.isArray(causeRound);
export const inCauseRound = id => Boolean(causeRound?.includes(id));
/** Call when that round is started. Only the first call counts. A member needs none and keeps it for later. */
export function giveCauseRound(ids) {
  if (causeRound || pro.get().pro || !ids?.length) return;
  causeRound = [...ids];
  writeDevice('causeRound', causeRound);
}
/** How many own positions can be trained on now, for a button that names a number. None means that the button has
 *  nothing to start: it names Pro instead, and never leads to the limit page. */
export function trainable(ids) {
  if (pro.get().pro) return ids.length;
  const open = ids.filter(id => startedBefore('positions', id) || inCauseRound(id) || ledger.get().opened[PREFIX.positions + id]).length;
  return Math.min(ids.length, open + remaining('positions'));
}

/** Basics, anything started before or anything already opened stays open; otherwise it needs room today. */
export function permits(kind, id, { basics = false } = {}) {
  if (pro.get().pro || basics) return true;
  if (ledger.get().opened[PREFIX[kind] + id] || startedBefore(kind, id)) return true;
  if (kind === 'positions' && inCauseRound(id)) return true;
  return usedToday(kind).length < limitOf(kind);
}

/** Records a newly opened item. Returns false when today's allowance is used. */
export function open(kind, id, options = {}) {
  if (!permits(kind, id, options)) return false;
  if (pro.get().pro || options.basics) return true;
  if (kind === 'positions' && inCauseRound(id)) return true;
  const key = PREFIX[kind] + id, record = ledger.get();
  if (!record.opened[key] && !startedBefore(kind, id)) ledger.set({ ...record, opened: { ...record.opened, [key]: new Date().toISOString() } });
  return true;
}

export function startLesson(id) {
  const value = lessons.get();
  if (!value.started[id]) lessons.set({ ...value, started: { ...value.started, [id]: new Date().toISOString() } });
}
export function finishLesson(id) {
  const value = lessons.get();
  const { [id]: mark, ...marked } = value.marked ?? {};
  // Finishing again after a reset counts as studied again.
  if (!value.done[id] || mark === false) lessons.set({ ...value, done: value.done[id] ? value.done : { ...value.done, [id]: new Date().toISOString() }, marked: mark === false ? marked : value.marked });
}
/** "Try alone" at the end of a lesson: when it was first answered, and whether a hint or a wrong move came first. */
export function recallLesson(id, assisted) {
  const value = lessons.get();
  if (!value.recalled?.[id]) lessons.set({ ...value, recalled: { ...value.recalled, [id]: { at: new Date().toISOString(), assisted } } });
}
/** Marks a lesson studied or not by hand (local, as in the apps). Studied lessons count as done everywhere here. */
export function markStudied(id, studied) {
  const value = lessons.get();
  const marked = { ...(value.marked ?? {}), [id]: studied };
  lessons.set({ ...value, marked, ...(studied && !value.done[id] ? { done: { ...value.done, [id]: new Date().toISOString() } } : {}) });
}
/** Starts a lesson from the beginning; practice scores and the first finish date are kept. */
export function resetStudy(id) {
  const value = lessons.get();
  const { [id]: _r, ...recalled } = value.recalled ?? {};
  const { [id]: _w, ...watched } = value.watched ?? {};
  const { [id]: _p, ...resume } = value.resume ?? {};
  // Done dates sync as first finishes and stay; here the lesson shows as not studied until finished again.
  const { [id]: _o, ...openings } = value.openings ?? {};
  lessons.set({ ...value, recalled, watched, resume, openings, marked: { ...(value.marked ?? {}), [id]: false } });
}

/** An opening lesson's lines, as the apps keep them in this browser: the side last chosen and each finished line ('w:<id>'). */
export function openingRecord(id, value = lessons.get()) { return value.openings?.[id] ?? { side: null, routes: [] }; }
export function chooseOpeningSide(id, side) {
  const value = lessons.get(), record = openingRecord(id, value);
  if (record.side !== side) lessons.set({ ...value, openings: { ...(value.openings ?? {}), [id]: { ...record, side } } });
}
/** A finished line. The lesson counts as studied once every essential line for that side is finished. */
export function completeOpeningRoute(id, side, routeID, essential) {
  const value = lessons.get(), record = openingRecord(id, value), key = side + ':' + routeID;
  const routes = record.routes.includes(key) ? record.routes : [...record.routes, key].sort();
  lessons.set({ ...value, openings: { ...(value.openings ?? {}), [id]: { side, routes } } });
  if (essential.length && essential.every(r => routes.includes(side + ':' + r))) finishLesson(id);
}

export function watchedLesson(id) {
  const value = lessons.get();
  if (!value.watched[id]) lessons.set({ ...value, watched: { ...value.watched, [id]: true } });
}

/** Puzzles finished today on every device of this account. */
export function puzzlesToday() {
  const counts = puzzles.get().counts[localDay()] ?? {};
  return { solved: Object.values(counts).reduce((a, b) => a + b, 0) };
}
export const puzzleRating = () => puzzles.get().rating.value ?? 800;

/** Remembers a puzzle as shown, so the next ones are fresh. */
export function notePuzzle(id, { answer = false, rush = false } = {}) {
  const value = puzzles.get();
  const next = { ...value, recent: [...value.recent.filter(x => x !== id), id].slice(-300) };
  if (answer) next.exposed = { ...value.exposed, [id]: true };
  if (rush) next.rush = { ...value.rush, recent: [...value.rush.recent.filter(x => x !== id), id].slice(-12) };
  puzzles.set(next);
}

/**
 * A finished puzzle, as the apps count it: a completed one counts toward today's goal and the streak;
 * only a clean, unaided solve counts as solved. The fifth of the day earns the free bonus once.
 */
export function recordPuzzle(puzzle, { clean, assisted = false, completed = true }) {
  // One name for each result, as in the apps: help is a hint or the Solution; a wrong move alone is a retry.
  const value = puzzles.get();
  const day = localDay(), now = new Date().toISOString();
  const id = puzzle.id;
  const solvedNow = completed && clean && !assisted;
  const repeated = Boolean(value.solved[id]) || value.recent.includes(id);
  const next = { ...value };
  if (solvedNow && !value.solved[id]) next.solved = { ...value.solved, [id]: now };
  if (!solvedNow) next.failed = { ...value.failed, [id]: now };
  if (completed && !value.completed[id]) next.completed = { ...value.completed, [id]: now };
  if (completed) {
    const counts = value.counts[day] ?? {};
    next.counts = { ...value.counts, [day]: { ...counts, [DEVICE]: (counts[DEVICE] ?? 0) + 1 } };
  }
  // A practice estimate that sets the difficulty; it is not a chess rating.
  const rating = value.rating.value ?? 800;
  const expected = 1 / (1 + 10 ** ((puzzle.rating - rating) / 400));
  next.rating = { value: Math.round(Math.max(400, Math.min(3000, rating + (repeated ? 8 : 24) * ((solvedNow ? 1 : 0) - expected)))), at: now };
  next.review = value.review.filter(x => x !== id);
  if (!solvedNow) next.review = [...next.review, id].slice(-300);
  next.recent = [...value.recent.filter(x => x !== id), id].slice(-300);
  // The Puzzles page's progress and Recent puzzles (this browser only, as in the apps).
  next.history = [...(value.history ?? []), { id, at: now, result: solvedNow ? 'Solved' : !completed ? 'Unfinished' : assisted ? 'Solved with help' : 'Solved on a retry', assisted: !solvedNow, completed, rating: next.rating.value }].slice(-300);
  puzzles.set(next);
  let bonus = false;
  if (completed && !pro.get().pro && puzzlesToday().solved >= LIMITS.puzzleGoal && !bonusToday()) {
    ledger.set({ ...ledger.get(), bonus: { ...ledger.get().bonus, [guard()]: true } });
    bonus = true;
  }
  return { bonus };
}

export function rushRounds() { return Object.values(puzzles.get().rush.rounds).sort((a, b) => a.date.localeCompare(b.date)); }
export function rushBest() { return rushRounds().reduce((best, r) => Math.max(best, r.correct), puzzles.get().rush.best ?? 0); }
export function finishRush(round) {
  const value = puzzles.get();
  const rounds = { ...value.rush.rounds, [round.id]: round };
  // Keep the newest 60 rounds, as the apps do.
  const kept = Object.values(rounds).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 60);
  puzzles.set({ ...value, rush: { ...value.rush, best: Math.max(value.rush.best ?? 0, round.correct), rounds: Object.fromEntries(kept.map(r => [r.id, r])) } });
}

/** Days in a row with a finished puzzle on any device, today or ending yesterday. */
export function streakDays() {
  const counts = puzzles.get().counts;
  const active = day => Object.values(counts[day] ?? {}).some(n => n > 0);
  const date = new Date();
  if (!active(localDay(date))) date.setDate(date.getDate() - 1);
  let count = 0;
  while (active(localDay(date))) { count++; date.setDate(date.getDate() - 1); }
  return count;
}

/** Own-game practice: '<game id>:<ply>' → date solved; tried keeps a miss so it comes back first. */
export const ownPractice = persisted('ownPractice', { solved: {}, tried: {} });

/**
 * Spaced review of solved own mistakes, as flashcards on iPhone: back the next day, then 3, 7 and 30 days after
 * each clean answer. A hint brings it back one step sooner; a wrong move or the solution starts it over at one day.
 * The fourth clean answer retires it. Kept in this browser, as on the phone.
 */
export const REVIEW_GAPS = [1, 3, 7, 30];
export const REVIEW_SESSION = 10;
export const mistakeReviews = persisted('mistakeReviews', { cards: {} });
const addDays = (day, count) => { const date = new Date(day + 'T00:00'); date.setDate(date.getDate() + count); return localDay(date); };
function reviewCard(id) {
  const saved = mistakeReviews.get().cards[id];
  if (saved) return saved;
  const solved = ownPractice.get().solved[id];
  return solved ? { step: 0, due: addDays(localDay(new Date(solved)), REVIEW_GAPS[0]), reviews: 0, misses: 0 } : null;
}
/** Solved positions due today, the longest waiting first. */
export function dueReviews(items) {
  const today = localDay();
  return items.map(item => ({ item, card: item.mistake.kind === 'missedWin' ? null : reviewCard(item.id) }))
    .filter(({ card }) => card && card.step < REVIEW_GAPS.length && card.due <= today)
    .sort((a, b) => a.card.due.localeCompare(b.card.due)).map(({ item }) => item);
}
/** outcome: 'clean', 'hinted' or 'missed'. */
export function answerReview(id, outcome) {
  const card = { ...(reviewCard(id) ?? { step: 0, reviews: 0, misses: 0 }) };
  card.reviews++; card.last = outcome; card.answeredAt = new Date().toISOString();
  if (outcome === 'clean') card.step++;
  else if (outcome === 'hinted') card.step = Math.max(0, card.step - 1);
  else { card.step = 0; card.misses++; }
  if (card.step < REVIEW_GAPS.length) card.due = addDays(localDay(), REVIEW_GAPS[card.step]);
  mistakeReviews.set({ cards: { ...mistakeReviews.get().cards, [id]: card } });
}
/**
 * Practice courses and Road to 2000+: '<course>:<id>' → date solved (no help) or finished at all.
 * coins: Grandmasters' best coins per position. Course keys are the apps' allowance keys:
 * brilliant, looksNatural, openingTraps, sacrifices, master, decision, draw, road.
 */
export const courses = persisted('courses', { solved: {}, completed: {}, coins: {} });

/** A practice position takes one of today's free lessons at the learner's first move in it, as in the apps. */
export function permitsPractice(key) {
  if (pro.get().pro) return true;
  const c = courses.get();
  if (ledger.get().opened[key] || c.completed[key] || c.solved[key]) return true;
  return usedToday('lessons').length < limitOf('lessons');
}
export function openPractice(key) {
  if (!permitsPractice(key)) return false;
  if (pro.get().pro) return true;
  const record = ledger.get();
  if (!record.opened[key]) ledger.set({ ...record, opened: { ...record.opened, [key]: new Date().toISOString() } });
  return true;
}
export function finishPractice(key, { clean = false, coins = null } = {}) {
  const c = courses.get(), at = new Date().toISOString();
  const next = { ...c, completed: c.completed[key] ? c.completed : { ...c.completed, [key]: at } };
  if (clean && !c.solved[key]) next.solved = { ...c.solved, [key]: at };
  if (coins != null && !(c.coins?.[key] >= coins)) next.coins = { ...c.coins, [key]: coins };
  courses.set(next);
}
/** Videos: watched / saved / unsaved, each id → latest date. */
export const videos = persisted('watch', { saved: {}, watched: {}, unsaved: {}, unwatched: {}, playlists: [], favorites: {} });

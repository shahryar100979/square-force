// Why the player loses: every checked loss counts once, by its last clear mistake in a position that wasn't lost yet.
// A loss without one is left out and never blamed on anything. Pure functions over saved reviews.
import { Chess, applyUci, positionKey, replay } from './chess.js';
import { PIECE_WORD, mateMoves } from './insights.js';
import { localDay } from './lib.js';
import { readLocal, writeLocal } from './storage.js';

/** The four causes. `kinds` are the mistakes that belong to one, in every game, also a won one. */
export const CAUSES = [
  { id: 'danger', kinds: ['lostPiece'], title: 'Pieces in danger', plan: 'Save your pieces', help: 'course:beforeYouMove', theme: 'defensiveMove' },
  { id: 'mate', kinds: ['allowedMate'], title: 'Getting checkmated', plan: 'Guard your king', help: 'course:kingDefense', theme: 'mate' },
  { id: 'slip', kinds: ['missedWin', 'missedMate'], title: 'Letting a win slip', plan: 'Finish won games', help: 'lesson:two-rooks', theme: 'endgame' },
  { id: 'free', kinds: ['missedPiece'], title: 'Missing a free piece', plan: 'Win free pieces', help: 'lesson:pattern-hangingPiece', theme: 'hangingPiece' },
];
export const causeByID = id => CAUSES.find(c => c.id === id) ?? null;
export const causeOfKind = kind => CAUSES.find(c => c.kinds.includes(kind)) ?? null;

/** Why one checked loss was lost, or null. `onTime` says the clock ended it. */
export function causeOfLoss(game, review, onTime = false) {
  if (game.outcome !== 'loss' || !review?.complete) return null;
  const facts = review.areas?.own, mistakes = review.practice ?? [];
  const won = facts?.winning != null || mistakes.some(m => causeOfKind(m.kind)?.id === 'slip');
  // The clock decided a game that was still open on the board.
  if (onTime && facts?.losing == null) return won ? 'slip' : null;
  const clear = mistakes.filter(m => causeOfKind(m.kind));
  return causeOfKind(clear[clear.length - 1]?.kind)?.id ?? (won ? 'slip' : null);
}

const timed = game => /time/i.test(game.termination ?? '') && !/abandon/i.test(game.termination ?? '');
const DAY = 864e5;
const RECENT_LOSSES = 40;
/** What another cause has to lead by to take over from the one the coach named first today. */
const LEAD = 2;

/**
 * What costs the player games. `losses` are the newest checked ones, at most forty, and `capped` says there are more; `causes` holds each cause with
 * its count, the most frequent first; `month` compares the last thirty days with the thirty before, once both are checked.
 * `named` is the cause the coach named first today. It stays first until another leads it by two losses: the counts move while more
 * losses are checked, and a coach who says something else at every look isn't believed.
 */
export function lossReport(list, reviews, now = Date.now(), named = null) {
  const own = list.filter(g => g.outcome && ['w', 'b'].includes(g.color) && g.moves.length >= 2).sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));
  const checked = own.filter(g => reviews[g.id]?.complete);
  const cause = new Map(checked.filter(g => g.outcome === 'loss').map(g => [g.id, causeOfLoss(g, reviews[g.id], timed(g))]));
  const all = checked.filter(g => cause.has(g.id)), losses = all.slice(0, RECENT_LOSSES);
  const count = (games, id) => games.filter(g => cause.get(g.id) === id).length;
  const counted = CAUSES.map(c => ({ ...c, games: count(losses, c.id) })).filter(c => c.games).sort((a, b) => b.games - a.games);
  const held = counted.find(c => c.id === named);
  const causes = held && held.games >= 2 && counted[0].games - held.games < LEAD ? [held, ...counted.filter(c => c !== held)] : counted;
  const span = (from, to) => { const inside = g => { const t = Date.parse(g.date); return t > now - to * DAY && t <= now - from * DAY; };
    return { played: own.filter(inside).length, checked: checked.filter(inside).length, losses: all.filter(inside) }; };
  const present = span(0, 30), before = span(30, 60);
  const ready = p => p.played >= 5 && p.checked >= p.played * 0.8;
  const month = ready(present) && ready(before) && before.losses.length >= 3
    ? CAUSES.map(c => ({ ...c, before: count(before.losses, c.id), after: count(present.losses, c.id) })).filter(c => c.before || c.after).sort((a, b) => b.before - a.before || b.after - a.after) : null;
  // The newest checked games with none missing in between: the first losses are checked before the games around them.
  const start = own.findIndex(g => reviews[g.id]?.complete), gap = own.findIndex((g, i) => i > start && !reviews[g.id]?.complete);
  const run = start < 0 ? [] : own.slice(start, gap < 0 ? undefined : gap);
  return { checked, run, losses, capped: own.filter(g => g.outcome === 'loss').length > losses.length, causes, month, causeOf: id => cause.get(id) ?? null };
}

/** Enough losses to say what costs the most: three checked, and the first cause in two of them. */
export const clearReport = report => report.losses.length >= 3 && report.causes[0]?.games >= 2;
/**
 * The report the player's pages show: what was named first today stays first, and what leads now is today's name from here on.
 * Kept per account in this browser. An older count, in which today's cause has too few losses to lead, renames nothing.
 */
export function shownReport(list, reviews, now = Date.now()) {
  const day = localDay(new Date(now)), saved = readLocal('namedCause', null), before = saved?.day === day ? saved.cause : null;
  const report = lossReport(list, reviews, now, before), top = report.causes[0];
  if (!clearReport(report) || top.id === before) return report;
  const held = report.causes.find(c => c.id === before)?.games ?? 0;
  if (!before || top.games - held >= LEAD) writeLocal('namedCause', { day, cause: top.id });
  return report;
}
/** A cause in the player's own numbers: the count that is read first, and what it says. */
export function causeWords(cause, report) {
  const share = `${cause.games} of your ${report.capped ? 'last ' : ''}${report.losses.length} losses`;
  const rest = { danger: 'came from a piece left in danger', mate: 'were checkmates you could stop', slip: 'were games you were winning' }[cause.id] ?? 'had a free piece you didn’t take';
  return { share, rest };
}

const HAPPENED = {
  danger: ['You left a piece in danger', 'No piece left in danger'],
  mate: ['You allowed a checkmate', 'No checkmate allowed'],
  slip: ['You let a win slip', 'No win slipped'],
  free: ['You missed a free piece', 'No free piece missed'],
};
/** The answer above the strips: in how many of the newest games it happened, and in how many of the ten before. */
export function recentWords(id, { last, before }) {
  const count = last.filter(Boolean).length, was = before ? before.filter(Boolean).length : null, games = `your last ${last.length} games`;
  const now = count ? `${HAPPENED[id][0]} in ${count} of ${games}` : `${HAPPENED[id][1]} in ${games}`;
  if (was === null || !(was + count)) return now;
  return now + (was === count ? ', same as before' : `, ${count > was ? 'up' : 'down'} from ${was || 'none'}`);
}

/**
 * Whether each of the last ten games, and the ten before, had this kind of mistake: the piece it cost, or null.
 * No win slipped in a game that was won, whatever was missed on the way.
 */
export function recentMarks(report, reviews, cause) {
  const marks = report.run.slice(0, 20).map(game => {
    const found = cause.id === 'slip' && game.outcome === 'win' ? null : (reviews[game.id].practice ?? []).find(m => cause.kinds.includes(m.kind));
    return found ? (game.color === 'w') === (cause.id !== 'free') ? 'w' + (found.piece ?? 'k') : 'b' + (found.piece ?? 'k') : null;
  });
  return { last: marks.slice(0, 10).reverse(), before: marks.length >= 20 ? marks.slice(10, 20).reverse() : null };
}

// ---------------------------------------------------------------- One position in a picture

const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };

/** The same position with the other side to move, or null where that isn't legal. */
function passed(fen) {
  const parts = fen.split(' ');
  if (new Chess(fen).inCheck()) return null;
  parts[1] = parts[1] === 'w' ? 'b' : 'w'; parts[3] = '-';
  try { return new Chess(parts.join(' ')); } catch { return null; }
}

/** The opponent's move that wins this piece at once: the least attacker of one that isn't covered or is worth more. */
function captureOf(position, piece) {
  const takes = position.moves({ verbose: true }).filter(m => m.captured === piece);
  const wins = takes.filter(m => {
    if (VALUE[m.piece] < VALUE[piece]) return true;
    const after = new Chess(position.fen()); after.move(m);
    return !after.moves({ verbose: true }).some(r => r.to === m.to);
  });
  return wins.sort((a, b) => VALUE[a.piece] - VALUE[b.piece])[0] ?? null;
}

/**
 * What to draw on the player's own position: the threat that was already there, else the move from the game that
 * let it happen. A chance they missed shows nothing, since that would be the answer.
 */
export function dangerOf(item) {
  const { game, mistake } = item, fen = fenOf(item);
  if (!['lostPiece', 'allowedMate'].includes(mistake.kind)) return null;
  const other = passed(fen);
  const threat = other && (mistake.kind === 'lostPiece' ? captureOf(other, mistake.piece) : other.moves({ verbose: true }).find(m => m.san.endsWith('#')));
  if (threat) return { from: threat.from, to: threat.to, there: true };
  const played = game.moves[mistake.ply];
  return played ? { from: played.slice(0, 2), to: played.slice(2, 4), there: false } : null;
}

/**
 * The move in the opening the player gets wrong most: the same position, the same side, a mistake in at least two
 * checked games. `best` is what the reviews name most often there and `played` what the player chose most often.
 */
const OPENING_PLIES = 24;
export function openingSlip(list, reviews) {
  const spots = new Map();
  for (const game of list.filter(g => g.opening && reviews[g.id]?.complete).slice(0, 300)) {
    const grades = reviews[game.id].grades ?? {}, first = game.root.split(' ')[1] === game.color ? 0 : 1, seen = new Set();
    for (let ply = first; ply < Math.min(OPENING_PLIES, game.moves.length); ply += 2) {
      const grade = grades[ply + 1];
      if (!grade?.best || !['Mistake', 'Blunder'].includes(grade.label)) continue;
      // The position counts, so another move order leads to the same one.
      const fen = replay(game.root, game.moves.slice(0, ply)).fen(), key = positionKey(fen);
      if (seen.has(key)) continue;
      seen.add(key);
      const spot = spots.get(key) ?? { color: game.color, fen, ply, name: game.opening.split(':')[0], at: [], games: 0, best: {}, played: {} };
      spot.games++; spot.at.push(`${game.id}:${ply}`); spot.best[grade.best] = (spot.best[grade.best] ?? 0) + 1; spot.played[game.moves[ply]] = (spot.played[game.moves[ply]] ?? 0) + 1;
      spots.set(key, spot);
    }
  }
  const spot = [...spots.values()].filter(s => s.games >= 2).sort((a, b) => b.games - a.games || a.ply - b.ply)[0];
  if (!spot) return null;
  const top = counts => Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0];
  return { ...spot, best: top(spot.best), played: top(spot.played) };
}

const fens = new Map();
export function fenOf({ game, mistake }) {
  const key = game.id + ':' + mistake.ply;
  if (!fens.has(key)) fens.set(key, replay(game.root, game.moves.slice(0, mistake.ply)).fen());
  return fens.get(key);
}

/** What to do on a board from the player's own games, as a button or under its picture. */
export function taskOf(item, danger = null) {
  const { mistake, frame } = item, piece = PIECE_WORD[mistake.piece] ?? 'piece';
  switch (mistake.kind) {
    case 'lostPiece': return danger && !danger.there ? `Guard the ${piece}` : `Save the ${piece}`;
    case 'allowedMate': return danger && !danger.there ? 'Guard your king' : 'Stop the checkmate';
    case 'missedPiece': return `Win ${mistake.piece === 'q' ? 'the' : 'a'} ${piece}`;
    case 'missedMate': return frame?.best != null ? `Checkmate in ${mateMoves(frame.best)}` : 'Find checkmate';
    case 'missedWin': return 'Win this game';
    default: return 'Best move';
  }
}

/** A move in the words a coach uses: `verb` and the thing it is about. */
export function moveWords(fen, uci) {
  const names = { p: 'pawn', k: 'king', ...PIECE_WORD };
  const game = new Chess(fen), move = applyUci(game, uci);
  if (!move) return null;
  if (/[kq]/.test(move.flags)) return { verb: 'Castle', object: null };
  if (move.san.endsWith('#')) return { verb: 'Give', object: 'checkmate' };
  if (move.captured) return { verb: 'Take the', object: names[move.captured] };
  if (move.promotion) return { verb: 'Promote the', object: 'pawn' };
  // A new attack on something worth more, or on a piece nobody covers.
  const next = passed(game.fen()), earlier = new Set(new Chess(fen).moves({ verbose: true }).filter(m => m.from === move.from && m.captured).map(m => m.to));
  const target = next?.moves({ verbose: true }).filter(m => m.from === move.to && m.captured && m.captured !== 'p' && !earlier.has(m.to))
    .filter(m => VALUE[m.captured] > VALUE[move.piece] || !covered(next, m)).sort((a, b) => VALUE[b.captured] - VALUE[a.captured])[0];
  if (target) return { verb: 'Attack the', object: names[target.captured] };
  return { verb: 'Move the', object: names[move.piece] };
}
function covered(position, capture) {
  const after = new Chess(position.fen()); after.move(capture);
  return after.moves({ verbose: true }).some(r => r.to === capture.to);
}

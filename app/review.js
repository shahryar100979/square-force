// A game review with Arasan, graded the way the apps grade (`GameReview.arasanQuality`,
// `GameAccuracy`). Scores are White's view; every score in one review comes from one engine.
import { Chess, positions, applyUci, materialBalance, outcome, outcomeReason } from './chess.js';
import { search } from './engine.js';
import { ownMistakes, missedWin, areaFacts } from './insights.js';

export const REVIEW_VERSION = 'arasan-web-v1';
export const MATE = 1000000;

export function chance(score) { return 100 / (1 + Math.exp(-0.00368208 * Math.max(-2000, Math.min(2000, score)))); }
function moveAccuracy(best, loss) {
  const drop = Math.max(0, chance(best) - chance(best - loss));
  return Math.min(100, Math.max(0, 103.1668 * Math.exp(-0.04354 * drop) - 3.1669));
}
export function positionSeconds(moveCount) { return Math.min(0.3, Math.max(0.02, 24 / Math.max(1, moveCount + 1))); }

/** Searches every position of the game. `onFrame` sees each finished position. */
export async function analyse(root, moves, { priority = 0, signal, onFrame, seconds } = {}) {
  const fens = positions(root, moves);
  const time = (seconds ?? positionSeconds(moves.length)) * 1000;
  const frames = [];
  const game = new Chess(root);
  for (let ply = 0; ply < fens.length; ply++) {
    if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
    if (ply > 0) applyUci(game, moves[ply - 1]);
    const turn = game.turn();
    const legal = game.moves().length;
    let frame;
    const result = outcome(game);
    if (result && (game.isCheckmate() || game.isStalemate() || game.isInsufficientMaterial() || legal === 0)) {
      frame = { ply, turn, legal, result, reason: outcomeReason(game) };
    } else {
      const found = await search({ fen: root, moves: moves.slice(0, ply), turn, movetime: time, multipv: Math.min(2, legal) }, { priority, signal });
      if (!found.lines.length) throw new Error('The engine gave no answer.');
      frame = { ply, turn, legal, best: found.lines[0].score, depth: found.depth, lines: found.lines.map(l => ({ move: l.move, score: l.score, pv: l.pv.slice(0, 8) })) };
    }
    frames.push(frame);
    onFrame?.(frame);
  }
  return frames;
}

/** The grade of the move that led to `ply`, or null when it was not assessed. */
export function quality(frames, moves, ply) {
  const before = frames[ply - 1], after = frames[ply];
  if (!before || before.best == null) return null;
  const move = moves[ply - 1], sign = before.turn === 'w' ? 1 : -1, best = before.best;
  let chosen;
  const line = before.lines.find(l => l.move === move);
  if (line) chosen = line.score;
  else if (after?.best != null) chosen = after.best;
  else if (after?.result) chosen = after.result === '1/2-1/2' ? 0 : after.result === '1-0' ? MATE : -MATE;
  else return null;
  const loss = Math.max(0, (best - chosen) * sign);
  let label;
  if (best * sign >= 999000 && chosen * sign >= 999000) label = 'Best';
  else if (best * sign >= 600 && chosen * sign >= 600) label = loss <= 25 ? 'Best' : 'Good';
  else label = loss <= 10 ? 'Best' : loss <= 30 ? 'Great' : loss <= 80 ? 'Good' : loss <= 180 ? 'Inaccuracy' : loss <= 350 ? 'Mistake' : 'Blunder';
  return { label, loss, best: before.lines[0]?.move ?? null };
}

// A conservative sacrifice rule: a uniquely stronger best move with a deep enough line that gives
// at least two pawns of material to the reply in a favourable position.
function brilliant(root, moves, frames, ply, grade) {
  const before = frames[ply - 1];
  const sign = before.turn === 'w' ? 1 : -1;
  if (grade.label !== 'Best' || before.legal <= 1 || (before.depth ?? 0) < 12 || before.best * sign < 40) return false;
  const [first, second] = before.lines;
  if (!first || first.move !== moves[ply - 1] || first.pv.length < 4 || !second || (before.best - second.score) * sign < 50) return false;
  const game = new Chess(root);
  for (const m of moves.slice(0, ply - 1)) applyUci(game, m);
  const initial = materialBalance(game.fen()) * sign;
  for (const m of first.pv.slice(0, 2)) applyUci(game, m);
  return initial - materialBalance(game.fen()) * sign >= 2;
}

/** Everything the Library, the summary, For you and Stats read from one review. */
export function summarize(game, frames) {
  const { root, moves } = game;
  const grades = {};
  const counts = { w: {}, b: {} };
  const assessed = { w: 0, b: 0 };
  const values = { w: [], b: [] };
  for (let ply = 1; ply <= moves.length; ply++) {
    const before = frames[ply - 1];
    if (!before) continue;
    const side = before.turn;
    const grade = quality(frames, moves, ply);
    if (!grade) continue;
    if (brilliant(root, moves, frames, ply, grade)) grade.label = 'Brilliant';
    grades[ply] = grade;
    assessed[side]++;
    counts[side][grade.label] = (counts[side][grade.label] ?? 0) + 1;
    if (before.legal > 1) values[side].push(moveAccuracy(side === 'w' ? before.best : -before.best, grade.loss));
  }
  const complete = frames.length === moves.length + 1 && assessed.w + assessed.b === moves.length;
  const accuracy = {};
  for (const side of ['w', 'b']) {
    const list = values[side];
    // The harmonic half makes one terrible move count without erasing a good game.
    accuracy[side] = complete && list.length >= 5
      ? (list.reduce((a, b) => a + b, 0) / list.length + list.length / list.reduce((a, b) => a + 1 / Math.max(1, b), 0)) / 2
      : null;
  }
  const scores = frames.map(f => f.best ?? (f.result === '1-0' ? MATE : f.result === '0-1' ? -MATE : 0));
  const curve = scores.map(s => Math.round(chance(s)));
  // Positions the player can practise: their own mistakes, and a win that slipped away.
  const own = game.color;
  const mistakes = [];
  for (const [ply, grade] of Object.entries(grades)) {
    const before = frames[ply - 1];
    if (before.turn !== own || !['Mistake', 'Blunder'].includes(grade.label) || !grade.best) continue;
    mistakes.push({ ply: +ply, label: grade.label, loss: grade.loss, best: grade.best, score: before.best });
  }
  let slip = null;
  if (game.outcome && game.outcome !== 'win') {
    const sign = own === 'w' ? 1 : -1;
    for (let ply = 0; ply < moves.length; ply++) {
      const frame = frames[ply];
      if (frame?.turn !== own || frame.best == null) continue;
      if (frame.best * sign >= 300 && grades[ply + 1] && grades[ply + 1].loss >= 150) { slip = { ply: ply + 1, best: grades[ply + 1].best, score: frame.best }; break; }
    }
  }
  const depths = frames.filter(f => f.depth).map(f => f.depth);
  // The practice positions and area facts For you and Stats read, kept with the summary.
  const found = complete ? ownMistakes(game, frames, grades) : [];
  const win = complete ? missedWin(game, frames, grades, found) : null;
  const practice = win ? [...found, win].sort((a, b) => a.ply - b.ply) : found;
  const areas = complete && game.color ? areaFacts(game, scores.map(s => chance(s) / 100)) : null;
  const firstFrames = complete ? Object.fromEntries(practice.map(m => [m.ply, frames[m.ply]])) : {};
  return {
    version: REVIEW_VERSION, complete, grades, counts, accuracy, curve, mistakes, slip, practice, areas, positions: firstFrames,
    depth: depths.length ? Math.round(depths.reduce((a, b) => a + b, 0) / depths.length) : 0,
  };
}

export async function reviewGame(game, options = {}) {
  const frames = await analyse(game.root, game.moves, options);
  return { id: game.id, ...summarize(game, frames), frames, createdAt: new Date().toISOString() };
}

export const GRADE_ORDER = ['Brilliant', 'Best', 'Great', 'Good', 'Inaccuracy', 'Mistake', 'Blunder'];

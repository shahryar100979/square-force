// What one reviewed game teaches: the player's own mistakes worth trying again (`OwnMistakes.swift`)
// and the facts behind the areas on Stats (`PlayerAreas.swift`). Pure functions over the saved review.
import { Chess, applyUci, replay } from './chess.js';

const MATE = 1000000;
const VALUES = { p: 1, n: 3, b: 3, r: 5, q: 9 };
export const PIECE_WORD = { n: 'knight', b: 'bishop', r: 'rook', q: 'queen' };
export const mateMoves = score => Math.floor((MATE - Math.abs(score) + 1) / 2);

/** Moves as good as the best within 90 centipawns, and every forced mate when there is one. */
export function soundMoves(frame) {
  if (frame?.best == null) return [];
  const sign = frame.turn === 'w' ? 1 : -1, best = frame.best * sign;
  return frame.lines.filter(l => (best >= 999000 ? l.score * sign >= 999000 : best - l.score * sign <= 90)).map(l => l.move);
}

// What a line wins and loses: first until nothing is taken any more, then at its last quiet position.
function material(fen, line, side) {
  if (!line.length) return null;
  const game = new Chess(fen);
  const result = { net: 0, final: 0, won: [], lost: [], everLost: new Set() };
  let running = 0, settled = false;
  for (let index = 0; index < line.length; index++) {
    const own = game.turn() === side;
    const move = applyUci(game, line[index]);
    if (!move) return null;
    const quiet = index > 1 && !move.captured && !/[+#=]/.test(move.san);
    if (quiet) { if (!settled) { result.net = running; settled = true; } result.final = running; }
    if (!move.captured) continue;
    const value = VALUES[move.captured] ?? 0;
    running += own ? value : -value;
    if (move.captured === 'p') continue;
    if (!own) result.everLost.add(move.captured);
    if (!settled) (own ? result.won : result.lost).push(move.captured);
  }
  if (!settled) return null;
  const gained = (pieces, given) => {
    const rest = [...pieces];
    for (const p of given) { const i = rest.indexOf(p); if (i >= 0) rest.splice(i, 1); }
    return rest.sort((a, b) => (VALUES[b] ?? 0) - (VALUES[a] ?? 0));
  };
  const won = result.won, lost = result.lost;
  result.won = gained(won, lost); result.lost = gained(lost, won);
  return result;
}

/** The player's decisions with a clear lesson. Every other mistake stays in the game's own review. */
export function ownMistakes(game, frames, grades) {
  const side = game.color, sign = side === 'w' ? 1 : -1, list = [];
  if (!side) return list;
  for (let ply = 0; ply < game.moves.length; ply++) {
    const before = frames[ply], grade = grades[ply + 1];
    if (!before || before.turn !== side || before.best == null || !grade) continue;
    if (soundMoves(before).includes(game.moves[ply])) continue;
    const best = before.best * sign, loss = grade.loss, chosen = best - loss;
    if (best >= 999000) { if (chosen < 999000 && mateMoves(best) <= 4) list.push({ ply, kind: 'missedMate' }); continue; }
    if (!['Mistake', 'Blunder'].includes(grade.label) || best <= -300) continue;
    if (chosen <= -999000) { list.push({ ply, kind: 'allowedMate' }); continue; }
    const top = before.lines.find(l => l.score * sign === best) ?? before.lines[0];
    const fen = replay(game.root, game.moves.slice(0, ply)).fen();
    const reply = frames[ply + 1]?.lines?.[0];
    const better = material(fen, top.pv, side);
    const played = material(fen, [game.moves[ply], ...(reply?.pv ?? [])], side);
    if (better && played) {
      if (played.net <= -2 && played.final <= -2 && better.final > played.final + 1) {
        const piece = played.lost.find(p => !better.everLost.has(p));
        if (piece) { list.push({ ply, kind: 'lostPiece', piece }); continue; }
      }
      if (better.net >= 2 && better.final >= 2 && better.final > played.final + 1) {
        const piece = better.won.find(p => !played.won.includes(p));
        if (piece) { list.push({ ply, kind: 'missedPiece', piece }); continue; }
      }
    }
    const second = Math.max(...before.lines.filter(l => l.move !== top.move).map(l => l.score * sign), -Infinity);
    if (loss > 350 && best > -100 && second > -Infinity && best - second >= 120) list.push({ ply, kind: 'betterMove' });
  }
  return list;
}

/** A won position that slipped away in a drawn or lost game. */
export function missedWin(game, frames, grades, own) {
  if (!['draw', 'loss'].includes(game.outcome)) return null;
  const sign = game.color === 'w' ? 1 : -1;
  for (let ply = 0; ply < game.moves.length; ply++) {
    const frame = frames[ply];
    if (frame?.turn !== game.color || frame.best == null || own.some(m => m.ply === ply)) continue;
    if (frame.best * sign >= 300 && grades[ply + 1]?.loss >= 150) return { ply, kind: 'missedWin', advantage: frame.best * sign };
  }
  return null;
}

const target = piece => (piece === 'q' ? 'the ' : 'a ') + (PIECE_WORD[piece] ?? 'piece');
export function mistakeWords(mistake, game) {
  const name = PIECE_WORD[mistake.piece] ?? 'piece';
  switch (mistake.kind) {
    case 'missedWin': return { title: 'Win it again', headline: 'Win it again', solved: 'Won it again.',
      detail: mistake.advantage >= 999000 ? `Missed mate in ${mateMoves(mistake.advantage)}` : `${game?.outcome === 'draw' ? 'Drew' : 'Lost'} a won game` };
    case 'missedMate': return { title: 'Find checkmate', headline: 'You missed a checkmate', solved: 'That starts a forced checkmate.' };
    case 'allowedMate': return { title: 'Avoid checkmate', headline: 'You allowed a checkmate', solved: 'Your king stays safe.' };
    case 'lostPiece': return { title: 'Save your ' + name, headline: `Your ${name} was in danger`, solved: `Your ${name} is safe now.` };
    case 'missedPiece': return { title: 'Win ' + target(mistake.piece), headline: 'You could win ' + target(mistake.piece), solved: `That wins ${target(mistake.piece)}.` };
    default: return { title: 'Better move', headline: 'There was a better move', solved: 'That is the stronger move.' };
  }
}

// Areas: queens count four, rooks two and minor pieces one, of 24; minor pieces at home say the opening is on.
export function phaseOf(fen) {
  let weight = 0, home = 0;
  const rows = fen.split(' ')[0].split('/');
  rows.forEach((row, r) => {
    for (const ch of row.replace(/\d/g, d => '.'.repeat(+d))) {
      const p = ch.toLowerCase();
      if (p === 'q') weight += 4; else if (p === 'r') weight += 2;
      else if (p === 'n' || p === 'b') { weight += 1; if ((ch === p && r === 0) || (ch !== p && r === 7)) home++; }
    }
  });
  const activity = Math.min(1, weight / 24), opening = activity * Math.min(1, home / 8);
  const weights = { opening, middlegame: activity - opening, endgame: 1 - activity };
  return Object.entries(weights).sort((a, b) => b[1] - a[1])[0][0];
}

function baseSeconds(control) { const base = +String(control ?? '').split('+')[0]; return base > 0 ? base : null; }

/** Compact facts of one game for the areas; `shares` is White's winning chance (0–1) at each position. */
export function areaFacts(game, shares) {
  const side = () => ({ opening: null, drop: false, endDrop: false, winning: null, losing: null, high: 0, middle: 0, low: 0 });
  const facts = { own: side(), other: side(), endgame: false };
  const ownWhite = game.color === 'w';
  const whiteStarts = game.root.split(' ')[1] === 'w';
  if (shares.length > 24) {
    const opening = ownWhite ? shares[24] : 1 - shares[24];
    // True marks a bad opening: the side came out of it with 35% or less.
    facts.own.opening = opening <= 0.35;
    facts.other.opening = opening >= 0.65;
  }
  const endings = new Set();
  const game2 = new Chess(game.root);
  for (let ply = 0; ply <= game.moves.length; ply++) {
    if (ply) applyUci(game2, game.moves[ply - 1]);
    if (phaseOf(game2.fen()) === 'endgame') endings.add(ply);
  }
  facts.endgame = endings.size > 0;
  const base = baseSeconds(game.timeControl);
  for (let ply = 0; ply < shares.length - 1; ply++) {
    const white = (ply % 2 === 0) === whiteStarts;
    const share = i => (white ? shares[i] : 1 - shares[i]);
    const who = white === ownWhite ? facts.own : facts.other;
    const before = share(ply), after = share(ply + 1), previous = ply >= 2 ? share(ply - 2) : null;
    if (who.winning == null && before >= 0.85 && previous != null && previous >= 0.85) who.winning = ply - 2;
    if (who.losing == null && before <= 0.15 && previous != null && previous <= 0.15) who.losing = ply - 2;
    if (before < 0.25 || before - after < 0.25 - 1e-12) continue;
    who.drop = true;
    if (endings.has(ply)) who.endDrop = true;
    // The clock after this side's previous move is what they had for this one.
    const left = !base ? null : ply < 2 ? 1 : game.clocks?.[ply - 2] != null ? game.clocks[ply - 2] / base : null;
    if (left != null) { if (left <= 0.1) who.low++; else if (left <= 0.5) who.middle++; else who.high++; }
  }
  return facts;
}

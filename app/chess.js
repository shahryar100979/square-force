import { Chess } from './vendor/chess.mjs';
export { Chess };

export const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

export function uciOf(move) { return move.from + move.to + (move.promotion ?? ''); }

export function moveFromUci(uci) {
  return { from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci.length > 4 ? uci[4] : undefined };
}

/** A game from a root and UCI moves. Throws if any move is illegal. */
export function replay(root, moves = []) {
  const game = new Chess(root);
  for (const uci of moves) game.move(moveFromUci(uci));
  return game;
}

export function tryReplay(root, moves = []) {
  try { return replay(root, moves); } catch { return null; }
}

export function legalUci(game) { return game.moves({ verbose: true }).map(uciOf); }

export function applyUci(game, uci) {
  try { return game.move(moveFromUci(uci)); } catch { return null; }
}

/** Position identity without the move counters. */
export function positionKey(fen) { return fen.split(' ').slice(0, 4).join(' '); }

export function turnOf(fen) { return fen.split(' ')[1]; }

export function sanLine(root, moves) {
  const game = new Chess(root), result = [];
  for (const uci of moves) {
    const move = applyUci(game, uci);
    if (!move) break;
    result.push(move.san);
  }
  return result;
}

export function sanOf(fen, uci) {
  const game = new Chess(fen);
  return applyUci(game, uci)?.san ?? uci;
}

export function fenAfter(root, moves) { return replay(root, moves).fen(); }

/** Positions along a line: index 0 is the root. */
export function positions(root, moves) {
  const game = new Chess(root), list = [game.fen()];
  for (const uci of moves) { applyUci(game, uci); list.push(game.fen()); }
  return list;
}

export function outcome(game) {
  if (game.isCheckmate()) return game.turn() === 'w' ? '0-1' : '1-0';
  if (game.isDraw() || game.isStalemate() || game.isThreefoldRepetition() || game.isInsufficientMaterial()) return '1/2-1/2';
  return null;
}

export function outcomeReason(game) {
  if (game.isCheckmate()) return 'Checkmate';
  if (game.isStalemate()) return 'Stalemate';
  if (game.isInsufficientMaterial()) return 'Not enough material';
  if (game.isThreefoldRepetition()) return 'Repetition';
  if (game.isDraw()) return '50-move rule';
  return null;
}

const VALUES = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
/** Material balance from White's side, in pawns. */
export function materialBalance(fen) {
  let total = 0;
  for (const ch of fen.split(' ')[0]) {
    const lower = ch.toLowerCase();
    if (VALUES[lower] === undefined) continue;
    total += ch === lower ? -VALUES[lower] : VALUES[lower];
  }
  return total;
}

export function pieceCount(fen) {
  return [...fen.split(' ')[0]].filter(ch => /[nbrq]/i.test(ch)).length;
}

/** Parse one PGN into headers, root, UCI moves and the clock left after each move (seconds).
 * `complete` is false when a main-line move can't be played; `result` is the result written after the moves. */
export function parsePGN(text) {
  const headers = {};
  for (const match of text.matchAll(/\[(\w+)\s+"((?:[^"\\]|\\.)*)"\]/g)) headers[match[1]] = match[2];
  const body = text.replace(/\[(\w+)\s+"((?:[^"\\]|\\.)*)"\]\s*/g, '');
  const root = headers.FEN && headers.SetUp !== '0' ? headers.FEN : START;
  const game = new Chess(root);
  const moves = [], clocks = [];
  let complete = true, result = null;
  // Tokens: comments, variations (skipped), move numbers, results and SAN moves.
  let depth = 0;
  const tokens = body.match(/\{[^}]*\}|\(|\)|\$\d+|[^\s(){}]+/g) ?? [];
  for (const token of tokens) {
    if (token === '(') { depth++; continue; }
    if (token === ')') { depth--; continue; }
    if (depth > 0) continue;
    if (token.startsWith('{')) {
      const clock = token.match(/\[%clk\s+(\d+):(\d+):(\d+(?:\.\d+)?)\]/);
      if (clock && clocks.length === moves.length && moves.length) clocks[moves.length - 1] = +clock[1] * 3600 + +clock[2] * 60 + +clock[3];
      continue;
    }
    if (/^(1-0|0-1|1\/2-1\/2|\*)$/.test(token)) { result = token; continue; }
    if (/^\d+\.+$/.test(token) || token.startsWith('$')) continue;
    const san = token.replace(/^\d+\.+/, '').replace(/[!?]+$/, '');
    if (!san) continue;
    let move;
    try { move = game.move(san, { strict: false }); } catch { move = null; }
    if (!move) { complete = false; break; }
    moves.push(uciOf(move));
    clocks.length = moves.length;
  }
  return { headers, root, moves, clocks: clocks.map(c => c ?? null), complete, result };
}

export function toPGN({ root, moves, headers = {} }) {
  const game = new Chess(root);
  for (const [key, value] of Object.entries(headers)) if (value != null) game.setHeader(key, String(value));
  for (const uci of moves) applyUci(game, uci);
  return game.pgn();
}

export const PIECE_NAMES = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };

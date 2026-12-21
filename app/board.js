import { html, useState, useRef, useLayoutEffect, useMemo, useEffect, cx } from './lib.js';
import { Chess, legalUci } from './chess.js';
import { prefs, playSound } from './settings-store.js';

const FILES = 'abcdefgh';
const PIECE_URL = name => new URL(`./pieces/${name}.svg`, import.meta.url).href;

export function squareXY(square, orientation) {
  const file = FILES.indexOf(square[0]), rank = +square[1] - 1;
  return orientation === 'w' ? { x: file, y: 7 - rank } : { x: 7 - file, y: rank };
}
function squareAt(x, y, orientation) {
  if (x < 0 || x > 7 || y < 0 || y > 7) return null;
  return orientation === 'w' ? FILES[x] + (8 - y) : FILES[7 - x] + (y + 1);
}

function piecesOf(fen) {
  const rows = fen.split(' ')[0].split('/'), list = [];
  rows.forEach((row, r) => {
    let f = 0;
    for (const ch of row) {
      if (/\d/.test(ch)) { f += +ch; continue; }
      list.push({ square: FILES[f] + (8 - r), piece: (ch === ch.toUpperCase() ? 'w' : 'b') + ch.toLowerCase() });
      f++;
    }
  });
  return list;
}

const ARROW_COLORS = { hint: '#f2a93b', best: '#3b8062', own: '#6c91b3', threat: '#e2604a', reply: '#6c91b3' };
export const GRADE_COLORS = {
  Brilliant: '#19b5a5', Best: '#3b8062', Great: '#6c91b3', Good: '#78965c',
  Inaccuracy: '#d5a629', Mistake: '#ec8c3d', Miss: '#ed7160', Blunder: '#b55662',
};
export const GRADE_SYMBOLS = { Brilliant: '!!', Best: '★', Great: '!', Good: '✓', Inaccuracy: '?!', Mistake: '?', Miss: '×', Blunder: '??' };

/**
 * The one board. It never changes size while in use; everything it shows is drawn inside its square.
 * `movable` is the side that may move ('w', 'b', 'both') or null.
 */
export function Board({ fen, orientation = 'w', movable = null, onMove, lastMove, arrows = [], badge = null,
  highlights = {}, coordinates, premove = false, label, onRefused, sound = true }) {
  const settings = prefs.get();
  coordinates ??= settings.coordinates;
  const heard = useRef({ fen, lastMove, count: 0 });
  const ref = useRef(null);
  const [selected, setSelected] = useState(null);
  const [drag, setDrag] = useState(null);
  const [promotion, setPromotion] = useState(null);
  const dropped = useRef(null);
  const game = useMemo(() => { try { return new Chess(fen); } catch { return null; } }, [fen]);
  const legal = useMemo(() => (game ? legalUci(game) : []), [game]);
  const pieces = useMemo(() => piecesOf(fen), [fen]);
  const turn = fen.split(' ')[1];
  const canMove = movable && (movable === 'both' || movable === turn) && onMove;

  useEffect(() => { setSelected(null); setPromotion(null); }, [fen]);

  // Slide the last move's piece (and a castling rook) into place.
  useLayoutEffect(() => {
    if (!lastMove || !ref.current) return;
    const moves = [[lastMove.slice(0, 2), lastMove.slice(2, 4)]];
    const piece = pieces.find(p => p.square === lastMove.slice(2, 4));
    if (piece?.piece[1] === 'k' && Math.abs(FILES.indexOf(lastMove[0]) - FILES.indexOf(lastMove[2])) === 2) {
      const rank = lastMove[1], kingside = lastMove[2] === 'g';
      moves.push([(kingside ? 'h' : 'a') + rank, (kingside ? 'f' : 'd') + rank]);
    }
    if (dropped.current === lastMove) { dropped.current = null; moves.shift(); }
    if (sound && heard.current.fen !== fen && heard.current.lastMove !== lastMove) {
      const before = heard.current.fen.split(' ')[0].replace(/[^a-z]/gi, '').length, after = fen.split(' ')[0].replace(/[^a-z]/gi, '').length;
      playSound(after < before ? 'capture' : 'move');
    }
    heard.current = { fen, lastMove };
    if (!settings.animation || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    for (const [from, to] of moves) {
      const element = ref.current.querySelector(`[data-piece="${to}"]`);
      if (!element) continue;
      const a = squareXY(from, orientation), b = squareXY(to, orientation);
      element.style.transition = 'none';
      element.style.transform = `translate(${(a.x - b.x) * 100}%, ${(a.y - b.y) * 100}%)`;
      element.getBoundingClientRect();
      element.style.transition = 'transform 160ms ease-out';
      element.style.transform = '';
    }
  }, [fen, lastMove]);

  function attempt(from, to) {
    const candidates = legal.filter(m => m.startsWith(from + to));
    if (!candidates.length) return false;
    if (candidates.length > 1) { setPromotion({ from, to }); return true; }
    setSelected(null);
    onMove(candidates[0]);
    return true;
  }

  function pointSquare(event) {
    const rect = ref.current.getBoundingClientRect();
    const x = Math.floor(((event.clientX - rect.left) / rect.width) * 8);
    const y = Math.floor(((event.clientY - rect.top) / rect.height) * 8);
    return squareAt(x, y, orientation);
  }

  function ownPiece(square) {
    const piece = pieces.find(p => p.square === square);
    return piece && (movable === 'both' ? piece.piece[0] === turn : piece.piece[0] === movable) ? piece : null;
  }

  function down(event) {
    if (promotion || event.button > 0) return;
    const square = pointSquare(event);
    if (!square) return;
    if (!canMove) {
      const piece = pieces.find(p => p.square === square);
      if (piece && movable && onRefused) onRefused(piece.piece[0] !== turn ? 'turn' : 'locked');
      return;
    }
    if (selected && selected !== square && attempt(selected, square)) return;
    const piece = ownPiece(square);
    if (!piece) {
      if (selected) setSelected(null);
      else if (pieces.some(p => p.square === square) && onRefused) onRefused('turn');
      return;
    }
    if (piece.piece[0] !== turn) { onRefused?.('turn'); return; }
    setSelected(square);
    const rect = ref.current.getBoundingClientRect();
    setDrag({ square, x: event.clientX - rect.left, y: event.clientY - rect.top, moved: false, id: event.pointerId });
    ref.current.setPointerCapture?.(event.pointerId);
  }
  function move(event) {
    if (!drag || drag.id !== event.pointerId) return;
    const rect = ref.current.getBoundingClientRect();
    const x = event.clientX - rect.left, y = event.clientY - rect.top;
    const moved = drag.moved || Math.hypot(x - drag.x, y - drag.y) > rect.width / 64;
    setDrag({ ...drag, cx: x, cy: y, moved });
  }
  function up(event) {
    if (!drag || drag.id !== event.pointerId) return;
    const square = pointSquare(event);
    const from = drag.square;
    setDrag(null);
    if (drag.moved && square && square !== from) {
      const uci = legal.find(m => m.startsWith(from + square));
      if (uci && legal.filter(m => m.startsWith(from + square)).length === 1) dropped.current = uci;
      if (!attempt(from, square)) { setSelected(null); onRefused?.('illegal'); }
    }
  }

  const targets = selected && settings.legal ? legal.filter(m => m.startsWith(selected)).map(m => m.slice(2, 4)) : [];
  const occupied = new Set(pieces.map(p => p.square));
  const checkSquare = game?.inCheck() ? pieces.find(p => p.piece === turn + 'k')?.square : null;
  const squares = [];
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
    const square = squareAt(x, y, orientation);
    const dark = (FILES.indexOf(square[0]) + +square[1]) % 2 === 1;
    const last = lastMove && (lastMove.slice(0, 2) === square || lastMove.slice(2, 4) === square);
    squares.push(html`<div class=${cx('sq', dark ? 'dark' : 'light', last && 'last', selected === square && 'sel', checkSquare === square && 'check')}
      style=${highlights[square] ? `box-shadow: inset 0 0 0 100vmax ${highlights[square]}` : ''}>
      ${coordinates && x === 0 ? html`<span class="rank">${square[1]}</span>` : null}
      ${coordinates && y === 7 ? html`<span class="file">${square[0]}</span>` : null}
      ${targets.includes(square) ? html`<span class=${occupied.has(square) ? 'ring' : 'dot'}></span>` : null}
    </div>`);
  }

  return html`<div class=${cx('board', canMove && 'live')} ref=${ref} role="img" aria-label=${label ?? 'Chess board'}
      onPointerDown=${down} onPointerMove=${move} onPointerUp=${up} onPointerCancel=${() => setDrag(null)}>
    <div class="squares">${squares}</div>
    <div class="pieces">
      ${pieces.map(({ square, piece }) => {
        const { x, y } = squareXY(square, orientation);
        const dragging = drag?.square === square && drag.moved;
        const style = dragging
          ? `left:${x * 12.5}%;top:${y * 12.5}%;transform:translate(${drag.cx - (x + 0.5) * (ref.current.clientWidth / 8)}px, ${drag.cy - (y + 0.5) * (ref.current.clientHeight / 8)}px) scale(1.12);z-index:5;transition:none`
          : `left:${x * 12.5}%;top:${y * 12.5}%`;
        return html`<img key=${square + piece} data-piece=${square} class="piece" src=${PIECE_URL(piece)} style=${style} alt="" draggable="false" />`;
      })}
    </div>
    ${arrows.length ? html`<${Arrows} arrows=${arrows} orientation=${orientation} />` : null}
    ${badge ? html`<${Badge} ...${badge} orientation=${orientation} />` : null}
    ${promotion ? html`<${Promotion} ...${promotion} color=${turn} orientation=${orientation}
      onPick=${p => { setPromotion(null); setSelected(null); onMove(promotion.from + promotion.to + p); }}
      onCancel=${() => { setPromotion(null); setSelected(null); }} />` : null}
  </div>`;
}

function Arrows({ arrows, orientation }) {
  return html`<svg class="arrows" viewBox="0 0 800 800" aria-hidden="true">
    ${arrows.map(({ from, to, color = 'hint', opacity = 0.85 }, index) => {
      const a = squareXY(from, orientation), b = squareXY(to, orientation);
      const x1 = a.x * 100 + 50, y1 = a.y * 100 + 50, x2 = b.x * 100 + 50, y2 = b.y * 100 + 50;
      const angle = Math.atan2(y2 - y1, x2 - x1), length = Math.hypot(x2 - x1, y2 - y1);
      const fill = ARROW_COLORS[color] ?? color;
      const head = 34, width = 15, stem = length - head - 6;
      const points = [[12, -width / 2], [stem, -width / 2], [stem, -head / 1.3], [length - 6, 0], [stem, head / 1.3], [stem, width / 2], [12, width / 2]];
      const path = points.map(([px, py]) => [x1 + px * Math.cos(angle) - py * Math.sin(angle), y1 + px * Math.sin(angle) + py * Math.cos(angle)]);
      return html`<polygon key=${index} points=${path.map(p => p.join(',')).join(' ')} fill=${fill} opacity=${opacity} />`;
    })}
  </svg>`;
}

/** A grade on the square a move landed on. `words` shows it briefly as a label before it settles as an icon. */
function Badge({ square, grade, orientation, words }) {
  const { x, y } = squareXY(square, orientation);
  const background = `background:${GRADE_COLORS[grade] ?? '#777'}`;
  if (words) {
    const title = ['Brilliant', 'Best', 'Great', 'Good'].includes(grade) ? grade + ' move' : grade;
    // The label grows away from the nearer edge so it stays on the board.
    const place = x < 4 ? `left:calc(${x * 12.5}% + 1%)` : `right:calc(${(7 - x) * 12.5}% + 1%)`;
    return html`<div class="badge words" style=${`${place};top:calc(${y * 12.5}% - 1.6%);${background}`} role="status">${GRADE_SYMBOLS[grade] ?? ''} ${title}</div>`;
  }
  return html`<div class="badge" style=${`left:calc(${(x + 1) * 12.5}% - 3.4%);top:calc(${y * 12.5}% - 1.6%);${background}`}
    aria-label=${grade}>${GRADE_SYMBOLS[grade] ?? ''}</div>`;
}

function Promotion({ to, color, orientation, onPick, onCancel }) {
  const { x, y } = squareXY(to, orientation);
  const down = y === 0;
  return html`<div class="promotion" onPointerDown=${e => { e.stopPropagation(); if (e.target === e.currentTarget) onCancel(); }}>
    <div class="promotion-column" style=${`left:${x * 12.5}%;${down ? 'top:0' : 'bottom:0'}`}>
      ${['q', 'n', 'r', 'b'].map(p => html`<button key=${p} aria-label=${{ q: 'Queen', n: 'Knight', r: 'Rook', b: 'Bishop' }[p]}
        onPointerDown=${e => { e.stopPropagation(); onPick(p); }}><img src=${PIECE_URL(color + p)} alt="" /></button>`)}
    </div>
  </div>`;
}

/** A small static board for cards and lists. */
export function Thumb({ fen, orientation = 'w', lastMove, size }) {
  const pieces = piecesOf(fen);
  return html`<div class="thumb" style=${size ? `width:${size}px` : ''} aria-hidden="true">
    <div class="squares">${Array.from({ length: 64 }, (_, i) => {
      const x = i % 8, y = Math.floor(i / 8), square = squareAt(x, y, orientation);
      const last = lastMove && (lastMove.slice(0, 2) === square || lastMove.slice(2, 4) === square);
      return html`<div class=${cx('sq', (x + y) % 2 ? 'dark' : 'light', last && 'last')}></div>`;
    })}</div>
    <div class="pieces">${pieces.map(({ square, piece }) => {
      const { x, y } = squareXY(square, orientation);
      return html`<img class="piece" src=${PIECE_URL(piece)} style=${`left:${x * 12.5}%;top:${y * 12.5}%`} alt="" loading="lazy" />`;
    })}</div>
  </div>`;
}

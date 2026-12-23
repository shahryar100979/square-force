import { html, useState, useRef, useLayoutEffect, useMemo, useEffect, cx } from './lib.js';
import { Chess, START, legalUci } from './chess.js';
import { prefs, playSound, pieceURL } from './settings-store.js';

const FILES = 'abcdefgh';
const PIECE_URL = name => pieceURL(name);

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

/** The squares and moves a still board points at: red is danger, green is the good move. */
const MARKS = { red: 'var(--mark-bad)', green: 'var(--mark-good)' };
function BoldArrows({ arrows, orientation }) {
  return html`<svg class="arrows" viewBox="0 0 800 800" aria-hidden="true">${arrows.map(({ from, to, color }) => {
    const a = squareXY(from, orientation), b = squareXY(to, orientation);
    return html`<${BoldArrow} a=${[a.x * 100 + 50, a.y * 100 + 50]} b=${[b.x * 100 + 50, b.y * 100 + 50]} color=${color} />`;
  })}</svg>`;
}
function BoldArrow({ a, b, color }) {
  const angle = (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI, end = Math.hypot(b[0] - a[0], b[1] - a[1]) - 30;
  return html`<path class="bold-arrow" transform=${`translate(${a[0]} ${a[1]}) rotate(${angle})`} fill=${MARKS[color]}
    d=${`M30 -9H${end - 28}V-27L${end + 12} 0L${end - 28} 27V9H30Z`} />`;
}

/** A small static board for cards and lists. `marks` colors squares and `arrows` points: { from, to, color }. */
export function Thumb({ fen, orientation = 'w', lastMove, size, marks = {}, arrows = [], label }) {
  const pieces = piecesOf(fen);
  return html`<div class="thumb" style=${size ? `width:${size}px` : ''} role=${label ? 'img' : null} aria-label=${label} aria-hidden=${label ? null : 'true'}>
    <div class="squares">${Array.from({ length: 64 }, (_, i) => {
      const x = i % 8, y = Math.floor(i / 8), square = squareAt(x, y, orientation);
      const last = lastMove && (lastMove.slice(0, 2) === square || lastMove.slice(2, 4) === square);
      return html`<div class=${cx('sq', (x + y) % 2 ? 'dark' : 'light', last && 'last')} style=${marks[square] ? `box-shadow:inset 0 0 0 100vmax ${MARKS[marks[square]]}` : ''}></div>`;
    })}</div>
    <div class="pieces">${pieces.map(({ square, piece }) => {
      const { x, y } = squareXY(square, orientation);
      return html`<img class="piece" src=${PIECE_URL(piece)} style=${`left:${x * 12.5}%;top:${y * 12.5}%`} alt="" loading="lazy" />`;
    })}</div>
    ${arrows.length ? html`<${BoldArrows} arrows=${arrows} orientation=${orientation} />` : null}
  </div>`;
}

/**
 * A corner of a board as a picture: `pieces` are [x, y, piece, fallen], `red` and `green` squares are [x, y], and an
 * arrow is { from, to, color }. `shade` is 1 where the top left square is a dark one.
 */
export function Corner({ cols = 4, rows = 2, pieces, red = [], green = [], arrow, shade = 0 }) {
  const on = (list, x, y) => list.some(([a, b]) => a === x && b === y);
  return html`<span class="corner" style=${`aspect-ratio:${cols}/${rows}`} aria-hidden="true">
    <svg viewBox=${`0 0 ${cols * 100} ${rows * 100}`}>
      ${Array.from({ length: cols * rows }, (_, i) => {
        const x = i % cols, y = Math.floor(i / cols);
        const mark = on(red, x, y) ? MARKS.red : on(green, x, y) ? MARKS.green : null;
        const square = fill => html`<rect x=${x * 100} y=${y * 100} width="101" height="101" style=${`fill:${fill}`} />`;
        return html`${square((x + y + shade) % 2 ? 'var(--sq-dark)' : 'var(--sq-light)')}${mark ? square(mark) : null}`;
      })}
      ${pieces.map(([x, y, piece, fallen]) => html`<image href=${PIECE_URL(piece)} x=${x * 100 + 3} y=${y * 100 + 3} width="94" height="94"
        transform=${fallen ? `rotate(64 ${x * 100 + 50} ${y * 100 + 50})` : null} />`)}
      ${arrow ? html`<${BoldArrow} a=${arrow.from.map(n => n * 100 + 50)} b=${arrow.to.map(n => n * 100 + 50)} color=${arrow.color} />` : null}
    </svg></span>`;
}

/** The part of a position that says most: around one square, else the window with the most pieces away from home. */
export function CornerOf({ fen, orientation = 'w', cols = 4, rows = 2, around, mark = 'red' }) {
  const pieces = piecesOf(fen).map(p => ({ ...p, ...squareXY(p.square, orientation) }));
  const home = new Set(piecesOf(START).map(p => p.square + p.piece));
  let x0 = 2, y0 = 3;
  if (around) {
    const at = squareXY(around, orientation);
    x0 = Math.min(8 - cols, Math.max(0, at.x - Math.floor((cols - 1) / 2))); y0 = Math.min(8 - rows, Math.max(0, at.y - Math.floor((rows - 1) / 2)));
  } else {
    let best = -1;
    for (const y of [3, 4, 2]) for (const x of [2, 1, 3]) {
      const count = pieces.filter(p => p.x >= x && p.x < x + cols && p.y >= y && p.y < y + rows && !home.has(p.square + p.piece)).length;
      if (count > best) { best = count; x0 = x; y0 = y; }
    }
  }
  const at = around && squareXY(around, orientation);
  return html`<${Corner} cols=${cols} rows=${rows} shade=${(x0 + y0) % 2} pieces=${pieces.filter(p => p.x >= x0 && p.x < x0 + cols && p.y >= y0 && p.y < y0 + rows).map(p => [p.x - x0, p.y - y0, p.piece])}
    ...${{ [mark]: at ? [[at.x - x0, at.y - y0]] : [] }} />`;
}

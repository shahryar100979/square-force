// Play, as in the apps' new-game sheet: solo practice (both sides, with hints and analysis), a game against
// Arasan at the apps' levels (`ComputerLevel.swift`) or two players taking turns, untimed or on the apps'
// clocks (`TimeControl`), from the start or from a position. One game at a time, kept until it ends.
import { html, useState, useEffect, useRef, useStore, useStores, useInterval, plural, cx } from './lib.js';
import { Board, Thumb, GRADE_COLORS, GRADE_SYMBOLS } from './board.js';
import { Chess, START, replay, applyUci, legalUci, outcome, outcomeReason, sanOf, sanLine } from './chess.js';
import { Toggle, BoardStyleOptions } from './settings.js';
import { TitleBar, Coach, Menu, icons, chevron, go, showToast, openDialog, closeDialog } from './ui.js';
import { persisted, owner } from './storage.js';
import { search, newGame as engineNewGame } from './engine.js';
import { saveGame, games, holdCheck, keepReview, fullReview } from './games.js';
import { account, displayName } from './account.js';
import { proOffer } from './pro.js';
import { practiceItems, ownPractice } from './foryou.js';
import { mistakeWords } from './insights.js';
import { BoardFrame, MoveStrip } from './lesson.js';
import { playSound, prefs, feedbackStyle, chooseFeedback, FEEDBACK_STYLES } from './settings-store.js';
import { quality, reviewGame, summarize, GRADE_ORDER } from './review.js';

export const LEVELS = [
  { id: 'first', title: 'New', strength: 0 }, { id: 'beginner', title: 'Beginner', strength: 1000 },
  { id: 'casual', title: 'Casual', strength: 1300 }, { id: 'club', title: 'Club', strength: 1600 },
  { id: 'strong', title: 'Strong', strength: 2000 }, { id: 'full', title: 'Full', strength: 3450 },
];
const levelLabel = strength => (strength < 1000 ? 'First games' : strength >= 3450 ? 'Full strength' : `${strength.toLocaleString()} Elo`);

export const TIME_CONTROLS = [
  { id: 'none', minutes: 0, increment: 0, category: 'Untimed' }, { id: '1+0', minutes: 1, increment: 0, category: 'Bullet' },
  { id: '2+1', minutes: 2, increment: 1, category: 'Bullet' }, { id: '3+2', minutes: 3, increment: 2, category: 'Blitz' },
  { id: '5+0', minutes: 5, increment: 0, category: 'Blitz' }, { id: '10+0', minutes: 10, increment: 0, category: 'Rapid' },
  { id: '15+10', minutes: 15, increment: 10, category: 'Rapid' }, { id: '60+0', minutes: 60, increment: 0, category: 'Classical' },
];
const controlLabel = c => (c.minutes ? `${c.category} · ${c.minutes} + ${c.increment}` : 'Untimed');
const MODES = [
  { id: 'solo', title: 'Solo practice', hint: 'Both sides · hints and analysis' },
  { id: 'computer', title: 'Play computer', hint: '' },
  { id: 'two', title: 'Two players', hint: 'Take turns · no hints or evaluation' },
];

/** The game in progress (one at a time, as in the apps) and the choices made last. */
export const current = persisted('computerGame', { game: null, strength: 1000, color: 'w', mode: 'computer', clock: '10+0', allowUndo: true });
const rootOf = game => game?.root ?? START;
const modeOf = game => game?.mode ?? 'computer';
function opponentTitle(game) {
  const mode = modeOf(game);
  return mode === 'computer' ? `vs Computer ${levelLabel(game.strength)}` : mode === 'two' ? 'Two players' : 'Solo practice';
}

export function PlayHome() {
  useStores(current, games, account, ownPractice);
  const { game } = current.get();
  const user = account.get().user;
  const next = practiceItems().find(i => !ownPractice.get().solved[i.id]);
  return html`<div class="page">
    <h1 class="page-title">Play</h1>
    <div class="card feature">
      <${Thumb} fen=${game ? replay(rootOf(game), game.moves).fen() : START} orientation=${game?.color ?? 'w'} lastMove=${game?.moves.at(-1)} />
      <div class="text">
        <h3>${game ? 'Your game' : 'New game'}</h3>
        <p class="small muted">${game ? `${opponentTitle(game)} · Move ${Math.floor(game.moves.length / 2) + 1}` : 'Computer, solo or two players'}</p>
        ${game ? html`<a class="btn primary" href="#/play/computer">Continue</a><button class="btn" onClick=${() => openDialog(() => html`<${NewGame} />`)}>New game</button>`
          : html`<button class="btn primary" onClick=${() => openDialog(() => html`<${NewGame} />`)}>New game</button>`}
      </div>
    </div>
    ${next ? html`<a class="card pad row section" href=${'#/foryou/mistakes/' + encodeURIComponent(next.id)} style="text-decoration:none">
      <span class="coach-face">♞</span><div class="grow"><div class="small muted">From your games</div><strong>${mistakeWords(next.mistake, next.game).title}</strong></div>${chevron}</a>` : null}
    <a class="card pad row section" href="#/settings" style="text-decoration:none">
      <span class="avatar">${user ? (displayName(user)[0] ?? '?').toUpperCase() : icons.foryou}</span>
      <div class="grow"><strong>${user ? displayName(user) : 'Guest'}</strong><div class="small muted">${user ? 'Signed in' : 'Sign in to use your Square Force account'}</div></div>${chevron}
    </a>
    <div class="section">${proOffer('play')}</div>
  </div>`;
}

const SETUP_DEFAULTS = { mode: 'computer', strength: 1000, color: 'w', clock: '10+0', allowUndo: true, allowHints: true, root: START };
const MODE_ICONS = {
  solo: html`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-7.5 8-7.5s8 3.1 8 7.5"/></svg>`,
  computer: html`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4"/><rect x="9.5" y="9.5" width="5" height="5" fill="currentColor"/></svg>`,
  two: html`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.8 2.9-6.5 6.5-6.5s6.5 2.7 6.5 6.5"/><circle cx="17" cy="9" r="3"/><path d="M17 13.5c2.8 0 5 2.2 5 5.5"/></svg>`,
};
const CLOCK_TINTS = { Bullet: '#b77a3a', Blitz: '#c0623f', Rapid: '#3b8062', Classical: '#5a6f9a', Untimed: 'var(--muted)' };
const SETUP_TITLES = { solo: 'Solo Practice', computer: 'Play Computer', two: 'Two Players' };

/** Play a game, as the apps' setup page (`PlaySetupView.swift`). */
function NewGame({ fromFen = null } = {}) {
  const saved = current.get();
  const [mode, setMode] = useState(saved.mode ?? 'computer');
  const [strength, setStrength] = useState(saved.strength ?? 1000);
  const [color, setColor] = useState(saved.color ?? 'w');
  const [clock, setClock] = useState(saved.clock ?? '10+0');
  const [allowUndo, setAllowUndo] = useState(saved.allowUndo ?? true);
  const [allowHints, setAllowHints] = useState(saved.allowHints ?? true);
  const [root, setRoot] = useState(fromFen ?? saved.root ?? START);
  const [editing, setEditing] = useState(Boolean(fromFen));
  const [clockInfo, setClockInfo] = useState(false);
  const style = feedbackStyle(mode, useStore(prefs));
  const index = LEVELS.findIndex(l => l.strength === strength);
  const control = TIME_CONTROLS.find(c => c.id === clock) ?? TIME_CONTROLS[0];
  const timed = mode !== 'solo' && control.minutes > 0;
  if (editing) return html`<${PositionEditor} fen=${root} flipped=${mode !== 'solo' && color === 'b'} onCancel=${() => setEditing(false)} onDone=${fen => { setRoot(fen); setEditing(false); }} />`;
  function reset() {
    setMode(SETUP_DEFAULTS.mode); setStrength(SETUP_DEFAULTS.strength); setColor(SETUP_DEFAULTS.color); setClock(SETUP_DEFAULTS.clock);
    setAllowUndo(true); setAllowHints(true); setRoot(START);
  }
  function start() {
    const side = color === 'random' ? (Math.random() < 0.5 ? 'w' : 'b') : color;
    const ms = control.minutes * 60000;
    current.set({ strength, color, mode, clock, allowUndo, allowHints, root, game: { id: 'here-' + crypto.randomUUID(), mode, root, moves: [], color: mode === 'computer' ? side : 'w', bottom: mode === 'two' ? side : 'w', strength,
      started: new Date().toISOString(), hints: 0, takebacks: 0, allowUndo, allowHints: mode !== 'two' && allowHints,
      clock: timed ? { preset: control.id, w: ms, b: ms, increment: control.increment * 1000, since: null } : null } });
    if (mode === 'computer') engineNewGame().catch(() => {});
    closeDialog();
    go('/play/computer');
  }
  const order = ['words', 'icon', 'off'], next = order[(order.indexOf(style) + 1) % 3];
  const styleInfo = FEEDBACK_STYLES.find(f => f.id === style) ?? FEEDBACK_STYLES[0];
  const turn = root.split(' ')[1] === 'b' ? 'Black' : 'White';
  return html`<div class="stack play-setup">
    <div class="spread row"><h2>Play a game</h2><button class="btn small quiet" onClick=${reset} aria-label="Reset game setup">Reset</button></div>
    <div class="setup-card stack" style="gap:8px">
      <strong class="small">Play mode</strong>
      <div class="mode-tiles" role="group" aria-label="Play mode">${MODES.map(m => html`<button class=${'mode-tile' + (mode === m.id ? ' on' : '')} aria-pressed=${mode === m.id}
          title=${m.hint} onClick=${() => setMode(m.id)}><span class="mode-icon">${MODE_ICONS[m.id]}</span><span>${SETUP_TITLES[m.id]}</span></button>`)}</div>
      ${mode === 'solo' ? html`<p class="small muted center">Play both sides with hints and analysis</p>` : html`<div class="spread row" style="gap:12px">
        <strong class="small">${mode === 'computer' ? 'Your side' : 'Sides'}</strong>
        <div class="segmented" role="group" aria-label=${mode === 'computer' ? 'Your side' : 'Sides'} style="width:226px">
          ${[['w', 'White'], ['random', 'Random'], ['b', 'Black']].map(([id, name]) => html`<button aria-pressed=${color === id} onClick=${() => setColor(id)}
            title=${id === 'random' ? 'Chooses your side when the game starts' : `Places ${name} at the bottom of the board`}>${name}</button>`)}
        </div></div>`}
      ${mode === 'computer' ? html`<div class="stack" style="gap:4px"><div class="spread row"><strong class="small">Computer strength</strong><span class="small">${LEVELS[index]?.title} · ${levelLabel(strength)}</span></div>
        <input type="range" min="0" max=${LEVELS.length - 1} step="1" value=${index < 0 ? 1 : index} onInput=${e => setStrength(LEVELS[+e.target.value].strength)} aria-label="Computer level" /></div>` : null}
    </div>
    ${mode !== 'solo' ? html`<div class="setup-card stack" style="gap:10px">
      <div class="spread row"><strong class="small">Time control</strong>
        <span class="row" style="gap:2px"><span class="tiny muted" aria-label="Minutes per player plus seconds added after each move">min + sec/move</span>
          <button class="icon-btn small" aria-label="Explain clock notation" aria-expanded=${clockInfo} onClick=${() => setClockInfo(!clockInfo)}>${icons.info}</button></span></div>
      ${clockInfo ? html`<div class="clock-info small"><strong>Minutes + seconds</strong><span>10 + 0 = 10 minutes each, no extra time.</span><span>3 + 2 = 3 minutes each, plus 2 seconds after every move.</span>
        <button class="btn small" onClick=${() => setClockInfo(false)}>Got it</button></div>` : null}
      <div class="clock-tiles">${[...TIME_CONTROLS.filter(c => c.minutes), ...TIME_CONTROLS.filter(c => !c.minutes)].map(c => html`<button class=${'clock-tile' + (clock === c.id ? ' on' : '')}
          aria-pressed=${clock === c.id} onClick=${() => setClock(c.id)}
          aria-label=${c.minutes ? `${c.category}, ${plural(c.minutes, 'minute')} plus ${plural(c.increment, 'second')} per move` : 'Untimed'}>
        <span class="clock-dot" style=${`color:${CLOCK_TINTS[c.category]}`}>${c.category === 'Untimed' ? '∞' : '●'}</span>
        <span>${c.category}</span><span class="tiny">${c.minutes ? `${c.minutes} + ${c.increment}` : 'No clock'}</span></button>`)}</div>
    </div>` : null}
    <div class="assist-tiles">
      <button class="btn tile" onClick=${() => chooseFeedback(next, mode)} aria-label="Move feedback" aria-pressed=${style !== 'off'}>
        <span class=${'tile-icon feedback ' + style}>${icons['feedback' + styleInfo.title]}</span><span>Feedback<small>${styleInfo.title}</small></span></button>
      ${mode !== 'two' ? html`<button class="btn tile" onClick=${() => setAllowHints(!allowHints)} aria-label="Move hints" aria-pressed=${allowHints}>
        <span class="tile-icon">${icons.bulb}</span><span>Hints<small>${allowHints ? 'On' : 'Off'}</small></span></button>` : null}
      <button class="btn tile" onClick=${() => setAllowUndo(!allowUndo)} aria-label="Allow undo" aria-pressed=${allowUndo}>
        <span class="tile-icon">${icons.undo}</span><span>Undo<small>${allowUndo ? 'On' : 'Off'}</small></span></button>
    </div>
    <div class="setup-card row" style="gap:12px">
      <div style="width:52px;flex:none"><${Thumb} fen=${root} orientation=${mode !== 'solo' && color === 'b' ? 'b' : 'w'} /></div>
      <div class="grow"><strong class="small">Starting position</strong><div class="small muted">${root === START ? 'Standard position' : `Custom · ${turn} to move`}</div></div>
      <button class="btn small" onClick=${() => setEditing(true)} aria-label="Edit starting position" title="Arrange pieces or paste a position">${icons.edit} Edit</button>
    </div>
    <button class="btn primary wide" onClick=${start}>${mode === 'solo' ? 'Start practice' : 'Start game'}</button>
  </div>`;
}

/** The apps' confirmation alert: a title, one line, Cancel and the action. */
function Confirm({ title, text, action, onConfirm }) {
  return html`<div class="stack" role="alertdialog" aria-label=${title}>
    <h2>${title}</h2>${text ? html`<p class="muted">${text}</p>` : null}
    <div class="row" style="gap:8px"><button class="btn grow" onClick=${closeDialog}>Cancel</button>
      <button class="btn danger grow" onClick=${() => { closeDialog(); onConfirm(); }}>${action}</button></div>
  </div>`;
}

const pieceName = p => (p === p.toUpperCase() ? 'white ' : 'black ') + PIECE_NAMES[p.toLowerCase()];
function boardOf(fen) {
  const board = {};
  fen.split(' ')[0].split('/').forEach((row, r) => {
    let f = 0;
    for (const ch of row) { if (/\d/.test(ch)) f += +ch; else { board['abcdefgh'[f] + (8 - r)] = ch; f++; } }
  });
  return board;
}
function fenOf(board, turn, castling) {
  const rows = [];
  for (let r = 8; r >= 1; r--) {
    let row = '', gap = 0;
    for (const f of 'abcdefgh') { const p = board[f + r]; if (!p) gap++; else { if (gap) row += gap; gap = 0; row += p; } }
    rows.push(row + (gap ? gap : ''));
  }
  const rights = ['K', 'Q', 'k', 'q'].filter(c => castling.includes(c) && canCastle(board, c)).join('') || '-';
  return `${rows.join('/')} ${turn} ${rights} - 0 1`;
}
function canCastle(board, right) {
  const white = right === right.toUpperCase(), rank = white ? 1 : 8;
  return board['e' + rank] === (white ? 'K' : 'k') && board[(right.toLowerCase() === 'k' ? 'h' : 'a') + rank] === (white ? 'R' : 'r');
}
/** Why a position can't be played yet, in the order a player would fix it. */
function positionIssues(board, turn) {
  const pieces = Object.entries(board), count = p => pieces.filter(([, x]) => x === p).length;
  const issues = [];
  if (count('K') !== 1) issues.push(count('K') ? 'White has more than one king.' : 'White needs a king.');
  if (count('k') !== 1) issues.push(count('k') ? 'Black has more than one king.' : 'Black needs a king.');
  if (pieces.some(([sq, p]) => p.toLowerCase() === 'p' && (sq[1] === '1' || sq[1] === '8'))) issues.push('Pawns can’t stand on the first or last rank.');
  if (count('P') > 8 || count('p') > 8) issues.push('A side can have at most 8 pawns.');
  if (!issues.length) {
    try {
      const other = new Chess(fenOf(board, turn === 'w' ? 'b' : 'w', []));
      if (other.inCheck()) issues.push(`${turn === 'w' ? 'Black' : 'White'} is in check but it’s ${turn === 'w' ? 'White' : 'Black'}’s move.`);
      else { const g = new Chess(fenOf(board, turn, [])); if (outcome(g)) issues.push('This position is already over.'); }
    } catch (error) { issues.push('That isn’t a playable position.'); }
  }
  return issues;
}

/** The starting-position editor (`PositionSetupView.swift`): place, erase and move pieces, side to move, castling, FEN. */
function PositionEditor({ fen, flipped: startFlipped, onCancel, onDone }) {
  const [board, setBoard] = useState(() => boardOf(fen));
  const [turn, setTurn] = useState(fen.split(' ')[1] === 'b' ? 'b' : 'w');
  const [castling, setCastling] = useState(() => (fen.split(' ')[2] ?? '-').replace('-', ''));
  const [undo, setUndo] = useState([]);
  const [brush, setBrush] = useState(null);
  const [selected, setSelected] = useState(null);
  const [flipped, setFlipped] = useState(startFlipped);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [pasting, setPasting] = useState(false);
  const change = (next = {}) => {
    setUndo(u => [...u.slice(-39), { board, turn, castling }]);
    if (next.board) setBoard(next.board);
    if (next.turn) setTurn(next.turn);
    if (next.castling != null) setCastling(next.castling);
    setError(''); setCopied(false);
  };
  const load = text => {
    try { const g = new Chess(text.trim()); const f = g.fen(); change({ board: boardOf(f), turn: f.split(' ')[1], castling: f.split(' ')[2].replace('-', '') }); setBrush(null); setSelected(null); setPasting(false); }
    catch { setError('That isn’t a FEN position.'); }
  };
  function tap(square) {
    if (brush) {
      const next = { ...board };
      if (brush === '.') delete next[square]; else next[square] = brush;
      change({ board: next });
      return;
    }
    if (selected) {
      if (selected !== square && board[selected]) { const next = { ...board }; next[square] = next[selected]; delete next[selected]; change({ board: next }); }
      setSelected(null);
    } else if (board[square]) setSelected(square);
  }
  function choose(piece) {
    setBrush(piece);
    if (selected && piece) { const next = { ...board }; if (piece === '.') delete next[selected]; else next[selected] = piece; change({ board: next }); setSelected(null); }
  }
  const issues = positionIssues(board, turn);
  const instruction = brush ? (brush === '.' ? 'Tap a piece to erase it.' : `Place ${pieceName(brush)}.`) : selected ? `${selected} · Choose a piece to place, or tap a square to move it.` : 'Choose a piece, then tap a square. Tap a piece, then a square, to move it.';
  const orientation = flipped ? 'b' : 'w';
  const squares = [];
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) squares.push(orientation === 'w' ? 'abcdefgh'[x] + (8 - y) : 'abcdefgh'[7 - x] + (y + 1));
  const flagged = new Set(Object.entries(board).filter(([sq, p]) => p.toLowerCase() === 'p' && (sq[1] === '1' || sq[1] === '8')).map(([sq]) => sq));
  const tool = (label, icon, onClick, disabled = false) => html`<button class="btn small tool" onClick=${onClick} disabled=${disabled}>${icon}<span>${label}</span></button>`;
  return html`<div class="stack position-editor" data-testid="startingPositionEditor">
    <div class="spread row"><button class="btn small quiet" onClick=${onCancel}>Cancel</button><h2>Starting position</h2><span style="width:64px"></span></div>
    <div class="editor-tools">
      ${tool('Standard', '♙', () => { change({ board: boardOf(START), turn: 'w', castling: 'KQkq' }); setBrush(null); setSelected(null); })}
      ${tool('Clear', '⌫', () => { change({ board: {}, castling: '' }); setBrush(null); setSelected(null); })}
      ${tool('Undo', icons.undo, () => { const last = undo.at(-1); if (!last) return; setUndo(undo.slice(0, -1)); setBoard(last.board); setTurn(last.turn); setCastling(last.castling); setSelected(null); setError(''); }, !undo.length)}
      ${tool('Flip', icons.flip, () => setFlipped(!flipped))}
    </div>
    <div class="editor-main">
      <div class="stack" style="gap:6px;min-width:0">
        <div class="edit-board" role="grid" aria-label="Starting position board">${squares.map((square, i) => {
          const piece = board[square], dark = (Math.floor(i / 8) + (i % 8)) % 2 === 1;
          return html`<button class=${'edit-sq ' + (dark ? 'dark' : 'light') + (selected === square ? ' sel' : '') + (flagged.has(square) ? ' flag' : '')}
              aria-label=${square + (piece ? ', ' + pieceName(piece) : ', empty')} onClick=${() => tap(square)}>
            ${piece ? html`<img src=${new URL(`./pieces/${piece === piece.toUpperCase() ? 'w' : 'b'}${piece.toLowerCase()}.svg`, import.meta.url).href} alt="" draggable="false" />` : null}</button>`;
        })}</div>
        <p class="tiny muted">${instruction}</p>
      </div>
      <div class="palette" role="group" aria-label="Pieces">
        ${['K', 'Q', 'R', 'B', 'N', 'P'].map(p => [p, p.toLowerCase()]).flat().map(p => html`<button class=${'pal' + (brush === p ? ' on' : '')} aria-pressed=${brush === p}
            aria-label=${'Place ' + pieceName(p)} onClick=${() => choose(p)}><img src=${new URL(`./pieces/${p === p.toUpperCase() ? 'w' : 'b'}${p.toLowerCase()}.svg`, import.meta.url).href} alt="" /></button>`)}
        <button class=${'pal word' + (brush === '.' ? ' on' : '')} aria-pressed=${brush === '.'} onClick=${() => choose('.')}>Erase</button>
        <button class=${'pal word' + (brush == null ? ' on' : '')} aria-pressed=${brush == null} onClick=${() => { setBrush(null); setSelected(null); }}>Move</button>
      </div>
    </div>
    <div class="setup-card stack" style="gap:8px">
      <div class="spread row"><strong class="small">To move</strong>
        <div class="segmented" role="group" aria-label="Side to move" style="width:200px">${[['w', 'White'], ['b', 'Black']].map(([id, name]) => html`<button aria-pressed=${turn === id}
          onClick=${() => turn !== id && change({ turn: id })} title=${name + ' moves first'}>${name}</button>`)}</div></div>
      <hr />
      <strong class="small">Castling</strong>
      <div class="castling">${[['White', ['K', 'Q']], ['Black', ['k', 'q']]].map(([side, rights]) => html`<div><span class="tiny muted">${side}</span>
        <div class="segmented">${rights.map(right => { const on = castling.includes(right), available = canCastle(board, right) || on; return html`<button aria-pressed=${on} disabled=${!available}
          aria-label=${side + (right.toLowerCase() === 'k' ? ' kingside castling' : ' queenside castling')}
          onClick=${() => change({ castling: on ? castling.replace(right, '') : castling + right })}>${right.toLowerCase() === 'k' ? 'Kingside' : 'Queenside'}</button>`; })}</div></div>`)}</div>
    </div>
    <div class="editor-tools two">
      ${tool('Paste FEN', '⎘', async () => { try { const text = await navigator.clipboard.readText(); if (text.trim()) load(text); else setError('Copy a FEN position first.'); } catch { setPasting(true); } })}
      ${tool(copied ? 'Copied' : 'Copy FEN', copied ? icons.check : '⧉', async () => { try { await navigator.clipboard.writeText(fenOf(board, turn, castling)); setCopied(true); } catch { setError('Copying isn’t allowed here.'); } })}
    </div>
    ${pasting ? html`<input class="field" placeholder="Paste a FEN" aria-label="Starting position (FEN)" onChange=${e => load(e.target.value)} />` : null}
    <div class="issues" aria-live="polite">${error ? html`<p class="small warn">${error}</p>` : issues.slice(0, 2).map(text => html`<p class="small warn">${text}</p>`)}</div>
    <button class="btn primary wide" disabled=${issues.length > 0} onClick=${() => onDone(fenOf(board, turn, castling))}>Use this position</button>
  </div>`;
}

/** The computer's move: weakest levels play any legal move in almost half their turns. */
async function computerMove(root, moves, strength, signal) {
  const game = replay(root, moves);
  const legal = legalUci(game);
  if (strength < 1000) {
    const found = await search({ fen: root, moves, movetime: 150, elo: 1000 }, { priority: 2, signal });
    if (Math.random() < 0.45 && legal.length > 1) return legal[Math.floor(Math.random() * legal.length)];
    return found.best && legal.includes(found.best) ? found.best : legal[0];
  }
  const full = strength >= 3450;
  const found = await search({ fen: root, moves, movetime: full ? 1200 : 500 + Math.random() * 500, elo: full ? -1 : strength }, { priority: 2, signal });
  return found.best && legal.includes(found.best) ? found.best : legal[0];
}

// Draw offers, as in the apps: three per side, ten plies apart. The computer agrees only after 40 plies,
// when its own search says it has nothing to play for.
function drawUnavailable(draws, side, ply) {
  if (draws?.pending) return 'Draw offer pending';
  const mine = draws?.[side];
  if (mine?.count >= 3) return 'All 3 draw offers used';
  if (mine?.ply != null && ply - mine.ply < 10) return `Offer again in ${10 - Math.max(0, ply - mine.ply)} moves`;
  return null;
}
/** Whether a side still has material that could ever give checkmate. */
function canMate(position, side) {
  const own = position.board().flat().filter(p => p && p.color === side).map(p => p.type);
  return own.some(t => ['p', 'r', 'q'].includes(t)) || own.filter(t => t === 'b' || t === 'n').length >= 2;
}

const clockText = ms => {
  const total = Math.max(0, Math.ceil(ms / 1000)), m = Math.floor(total / 60), sec = total % 60;
  return ms < 10000 && ms > 0 ? (Math.max(0, ms) / 1000).toFixed(1) : `${m}:${String(sec).padStart(2, '0')}`;
};
/** Time left for a side, counting the running turn. */
function timeLeft(clock, side, turn, now = Date.now()) {
  if (!clock) return null;
  return clock[side] - (clock.since && turn === side ? now - clock.since : 0);
}

const PIECE_NAMES = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
/** A move in plain words, for players who do not read notation yet (the apps' `GameHint.spoken`). */
function spokenMove(fen, uci) {
  const position = new Chess(fen);
  const from = uci.slice(0, 2), to = uci.slice(2, 4), piece = position.get(from);
  if (!piece) return null;
  if (piece.type === 'k' && from[0] === 'e' && (to[0] === 'g' || to[0] === 'c') && from[1] === to[1]) return 'castling';
  const takes = !!position.get(to) || (piece.type === 'p' && from[0] !== to[0]);
  return PIECE_NAMES[piece.type] + (takes ? ' takes ' : ' to ') + to + (uci.length === 5 ? ', a new ' + PIECE_NAMES[uci[4]] : '');
}
const VALUES = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
/** The third hint step, from the rules alone (the apps' `GameHint.attack`): a check, what the move newly attacks, or the reply to expect. */
function hintAttack(fen, move, reply) {
  const before = new Chess(fen), after = new Chess(fen);
  const from = move.slice(0, 2), to = move.slice(2, 4), piece = before.get(from);
  if (!piece || !applyUci(after, move)) return null;
  const mine = piece.color, theirs = mine === 'w' ? 'b' : 'w', mover = after.get(to);
  if (after.isCheckmate()) return { links: [], text: 'Checkmate: the king has no escape' };
  if (after.inCheck()) return { links: [], text: 'Check: they must answer it first' };
  const targets = [];
  for (const row of after.board()) for (const cell of row) {
    if (!cell || cell.color !== theirs || cell.type === 'k') continue;
    const attackers = after.attackers(cell.square, mine);
    if (!attackers.includes(to) || before.attackers(cell.square, mine).includes(from)) continue;
    const defenders = after.attackers(cell.square, theirs);
    // A protected piece is only under pressure if it costs more than its attacker or is attacked more often than defended.
    if (defenders.length && VALUES[cell.type] <= VALUES[mover.type] && attackers.length <= defenders.length) continue;
    targets.push({ square: cell.square, victim: cell.type, defended: defenders.length > 0 });
  }
  targets.sort((a, b) => VALUES[b.victim] - VALUES[a.victim] || a.square.localeCompare(b.square));
  const name = type => PIECE_NAMES[type];
  if (targets.length > 1) return { links: [to + targets[0].square, to + targets[1].square], text: `Your ${name(mover.type)} attacks the ${name(targets[0].victim)} and the ${name(targets[1].victim)}` };
  if (targets.length) return { links: [to + targets[0].square], text: `Your ${name(mover.type)} attacks the ${targets[0].defended ? '' : 'undefended '}${name(targets[0].victim)} on ${targets[0].square}` };
  if (reply && legalUci(after).includes(reply)) {
    const san = sanOf(after.fen(), reply) ?? '';
    return { links: [reply.slice(0, 4)], text: 'They may reply ' + spokenMove(after.fen(), reply) + (san.endsWith('#') ? ', checkmate' : san.endsWith('+') ? ', check' : '') };
  }
  return null;
}

// How long a fresh grade stays in words before the computer replies (the apps' SearchBudget).
const FEEDBACK_SECONDS = { words: 1.2, icon: 0.6, better: 2.4 };
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

export function ComputerGame() {
  useStore(current);
  const { game } = current.get();
  const [thinking, setThinking] = useState(false);
  const [hint, setHint] = useState(null);
  const [analysis, setAnalysis] = useState(null);
  const [flipped, setFlipped] = useState(false);
  const [view, setView] = useState(null); // a ply being looked at, or null for the live position
  const [ended, setEnded] = useState(null);
  const [drawNotice, setDrawNotice] = useState(null);
  const [grading, setGrading] = useState(null); // the ply whose grade is on its way or still in words
  const [announced, setAnnounced] = useState(null); // the ply whose grade shows in words
  const [, tick] = useState(0);
  useStore(prefs);
  const abort = useRef(null);
  const searches = useRef(null);
  const mode = modeOf(game), root = rootOf(game);
  const position = game ? replay(root, game.moves) : null;
  const result = position ? outcome(position) : null;
  const turn = position?.turn();
  const computerTurn = mode === 'computer' && turn !== game?.color;
  const feedback = feedbackStyle(mode);
  /** One search of a position serves its analysis, its hint and the grade of the move played from it. */
  function positionSearch(moves) {
    const g = current.get().game, key = g.id + '|' + moves.join(' ');
    if (searches.current?.key !== key) {
      const promise = search({ fen: rootOf(g), moves, movetime: 800, multipv: 2 }, { priority: 1 });
      promise.catch(() => {});
      searches.current = { key, promise };
    }
    return searches.current.promise;
  }
  useEffect(() => {
    if (!game || result || ended || !computerTurn || grading != null) return;
    const controller = new AbortController();
    abort.current = controller;
    setThinking(true);
    computerMove(root, game.moves, game.strength, controller.signal).then(move => {
      if (controller.signal.aborted) return;
      play(move);
    }).catch(() => {}).finally(() => !controller.signal.aborted && setThinking(false));
    return () => controller.abort();
  }, [game?.id, game?.moves.length, ended, grading]);
  useEffect(() => { if (result && game && !ended) finish(result, outcomeReason(position)); }, [result]);
  // Solo practice shows the engine's view of the live position. With feedback on, the player's
  // position is searched while they think, so their move is graded at once.
  useEffect(() => {
    if (!game || result || ended || computerTurn || (mode !== 'solo' && feedback === 'off')) return;
    let live = true;
    setAnalysis(null);
    positionSearch(game.moves).then(found => live && setAnalysis(found)).catch(() => {});
    return () => { live = false; };
  }, [game?.id, game?.moves.length, mode, feedback]);
  // The clocks: the side to move loses on time.
  useInterval(() => {
    const g = current.get().game;
    if (!g?.clock?.since || ended) return;
    const side = replay(rootOf(g), g.moves).turn();
    if (timeLeft(g.clock, side, side) <= 0) {
      abort.current?.abort();
      finish(side === 'w' ? '0-1' : '1-0', 'Time out');
    } else tick(n => n + 1);
  }, game?.clock?.since && !ended ? 100 : null);
  function update(fields) { current.set({ ...current.get(), game: { ...current.get().game, ...fields } }); }
  /** Adds a move and runs the clocks: the mover's time stops, gains the increment, and the other side's starts. */
  function play(uci) {
    const g = current.get().game;
    const side = replay(rootOf(g), g.moves).turn();
    let clock = g.clock;
    if (clock) {
      const now = Date.now();
      clock = clock.since ? { ...clock, [side]: timeLeft(clock, side, side, now) + clock.increment, since: now } : { ...clock, since: now };
    }
    // A move by the other side passes over a pending offer.
    const draws = g.draws?.pending && g.draws.pending !== side ? { ...g.draws, pending: null } : g.draws;
    setDrawNotice(null);
    update({ moves: [...g.moves, uci], clock, draws });
  }
  async function finish(resultText, reason) {
    const g = current.get().game;
    const own = g.color, kind = modeOf(g);
    const outcomeWord = resultText === '*' ? null : resultText === '1/2-1/2' ? 'draw' : (resultText === '1-0') === (own === 'w') ? 'win' : 'loss';
    const name = displayName() ?? 'You';
    const computer = `Computer ${levelLabel(g.strength)}`;
    const control = g.clock ? TIME_CONTROLS.find(c => c.id === g.clock.preset) : null;
    const record = {
      id: g.id, source: 'here', color: own, outcome: outcomeWord, result: resultText, termination: reason,
      white: kind === 'computer' ? (own === 'w' ? name : computer) : kind === 'two' ? 'White' : name,
      black: kind === 'computer' ? (own === 'b' ? name : computer) : kind === 'two' ? 'Black' : name,
      whiteElo: kind === 'computer' && own === 'b' && g.strength >= 1000 ? g.strength : null, blackElo: kind === 'computer' && own === 'w' && g.strength >= 1000 ? g.strength : null,
      date: new Date().toISOString(), timeClass: control ? control.category.toLowerCase() : null, opening: null, root: rootOf(g), moves: g.moves, clocks: [], rated: false,
      engineOpponent: kind === 'computer', mode: kind,
    };
    const { openingOf } = await import('./openings.js');
    record.opening = rootOf(g) === START ? openingOf(START, g.moves)?.name ?? null : null;
    setEnded({ record, word: outcomeWord, reason, mode: kind, bottom: g.bottom });
    playSound('end');
    if (resultText !== '*') import('./music.js').then(m => m.playOutcome(kind === 'computer' ? outcomeWord : resultText === '1/2-1/2' ? 'draw' : 'win'));
    if (g.moves.length >= 2) await saveGame(record);
    current.set({ ...current.get(), game: null });
  }
  async function move(uci) {
    if (thinking || result || view != null || computerTurn) return;
    setHint(null);
    const before = game.moves, style = feedback;
    play(uci);
    if (style !== 'off') grade(before, uci, style);
  }
  /** Grades the move the way a review would, then holds the computer's reply while the grade is in words. */
  async function grade(before, uci, style) {
    const ply = before.length + 1, key = [...before, uci].join(' ');
    const stillHere = () => { const g = current.get().game; return g && g.moves.slice(0, ply).join(' ') === key; };
    setGrading(ply);
    try {
      const found = await positionSearch(before);
      const fen = replay(root, before).fen(), turnBefore = replay(root, before).turn();
      const first = { turn: turnBefore, best: found.lines[0]?.score, lines: found.lines };
      let second = null;
      if (first.best != null && !found.lines.some(l => l.move === uci)) {
        const after = replay(root, [...before, uci]);
        if (!after.moves().length) second = { result: after.isCheckmate() ? (turnBefore === 'w' ? '1-0' : '0-1') : '1/2-1/2' };
        else second = { best: (await search({ fen: root, moves: [...before, uci], movetime: 500 }, { priority: 2 })).lines[0]?.score };
      }
      const graded = first.best == null ? null : quality([first, second], [uci], 1);
      if (!graded || !stillHere()) return;
      const better = !['Brilliant', 'Best', 'Great'].includes(graded.label) && graded.best && graded.best !== uci ? graded.best : null;
      const g = current.get().game;
      update({ grades: { ...(g.grades ?? {}), [ply]: { label: graded.label, better, words: better ? spokenMove(fen, better) : null } } });
      if (!shown(graded.label, g)) return;
      let seconds = FEEDBACK_SECONDS[style];
      // The computer's own clock pays for this pause, so it never gambles its last seconds on it.
      if (better && graded.label !== 'Good' && (!g.clock || timeLeft(g.clock, turnBefore === 'w' ? 'b' : 'w', turnBefore === 'w' ? 'b' : 'w') > 30000)) seconds = Math.max(seconds, FEEDBACK_SECONDS.better);
      if (style === 'words') setAnnounced(ply);
      await sleep(seconds * 1000);
    } catch { /* an engine error leaves the move ungraded */ } finally {
      setGrading(p => (p === ply ? null : p));
      setAnnounced(p => (p === ply ? null : p));
    }
  }
  /** At the first level the computer only speaks up about moves that lose a lot. */
  function shown(label, g = game) { return !(modeOf(g) === 'computer' && g.strength < 1000) || label === 'Mistake' || label === 'Blunder'; }
  function takeback() {
    abort.current?.abort();
    setThinking(false);
    const moves = [...game.moves];
    moves.pop();
    if (mode === 'computer' && moves.length && replay(root, moves).turn() !== game.color) moves.pop();
    update({ moves, takebacks: (game.takebacks ?? 0) + 1 });
    setHint(null);
  }
  /** Hints come in three steps, as in the apps: the piece, then the move, then what it does. */
  async function showHint() {
    if (hint && hint.ply === game.moves.length) { if (hint.step < 3) setHint({ ...hint, step: hint.step + 1 }); return; }
    const ply = game.moves.length;
    const found = await positionSearch(game.moves);
    if (!found.best || current.get().game?.moves.length !== ply) return;
    const now = replay(root, game.moves).fen();
    const pv = found.lines[0]?.move === found.best ? found.lines[0].pv ?? [] : [];
    setHint({ ply, step: 1, move: found.best, words: spokenMove(now, found.best), piece: PIECE_NAMES[new Chess(now).get(found.best.slice(0, 2))?.type] ?? 'piece', attack: hintAttack(now, found.best, pv[1]) });
    update({ hints: (game.hints ?? 0) + 1 });
  }
  function resign() {
    const side = mode === 'computer' ? game.color : turn;
    openDialog(() => html`<${Confirm} title=${mode === 'computer' ? 'Resign this game?' : `Resign as ${side === 'w' ? 'White' : 'Black'}?`}
      text="Your moves and analysis will stay in your library." action="Resign" onConfirm=${() => resigned(side)} />`);
  }
  function resigned(side) {
    abort.current?.abort();
    const winner = side === 'w' ? 'b' : 'w';
    // A winner without mating material can't win: the game is drawn.
    if (!canMate(position, winner)) finish('1/2-1/2', 'Resignation · insufficient material');
    else finish(side === 'w' ? '0-1' : '1-0', 'Resignation');
  }
  const offering = mode === 'computer' ? game?.color : turn;
  const drawBlocked = game ? drawUnavailable(game.draws, offering, game.moves.length) : null;
  async function offerDraw() {
    if (drawBlocked) return;
    const ply = game.moves.length;
    const draws = { ...game.draws, [offering]: { count: (game.draws?.[offering]?.count ?? 0) + 1, ply }, pending: offering };
    update({ draws });
    if (mode !== 'computer') return; // the status line says the offer goes with this move
    let accepts = false;
    if (ply >= 40) {
      try {
        const found = await search({ fen: root, moves: game.moves, movetime: 700 }, { priority: 2 });
        const score = found.lines[0]?.score;
        accepts = score != null && (game.color === 'w' ? -score : score) <= 20;
      } catch { accepts = false; }
    }
    if (accepts) { abort.current?.abort(); finish('1/2-1/2', 'Draw by agreement'); return; }
    update({ draws: { ...draws, pending: null } });
    setDrawNotice('Draw declined. The computer plays on.');
  }
  function answerDraw(accept) {
    if (accept) { finish('1/2-1/2', 'Draw by agreement'); return; }
    update({ draws: { ...game.draws, pending: null } });
    setDrawNotice('Draw declined · keep playing');
  }
  if (ended) {
    const base = ended.mode === 'computer' ? ended.record.color : ended.mode === 'two' ? ended.bottom ?? 'w' : 'w';
    const orientation = flipped ? (base === 'w' ? 'b' : 'w') : base;
    return html`<${BoardFrame} title="Game over" backTo="/play"
      board=${html`<${Board} fen=${replay(ended.record.root, ended.record.moves).fen()} orientation=${orientation} lastMove=${ended.record.moves.at(-1)} sound=${false} />`}
      side=${html`<${ResultCard} ended=${ended} />`} />`;
  }
  if (!game) return html`<div class="page"><${TitleBar} title="Play" backTo="/play" /><div class="card pad stack"><p>No game in progress.</p><${NewGame} /></div></div>`;
  const base = mode === 'computer' ? game.color : mode === 'two' ? game.bottom ?? 'w' : 'w';
  const orientation = flipped ? (base === 'w' ? 'b' : 'w') : base;
  const shownMoves = view != null ? game.moves.slice(0, view) : game.moves;
  const fen = replay(root, shownMoves).fen();
  const top = orientation === 'w' ? 'b' : 'w', bottom = orientation;
  const label = side => mode === 'computer' ? (side === game.color ? displayName() ?? 'You' : `Computer · ${levelLabel(game.strength)}`) : side === 'w' ? 'White' : 'Black';
  const clockFor = side => {
    if (!game.clock) return null;
    const left = timeLeft(game.clock, side, turn);
    return html`<span class=${'clock' + (turn === side && game.clock.since ? ' running' : '') + (left < 20000 ? ' low' : '')}>${clockText(left)}</span>`;
  };
  const line = side => html`<div class="player-line spread row"><span>${label(side)}</span>${clockFor(side)}</div>`;
  const best = analysis?.lines?.[0];
  const score = best ? (Math.abs(best.score) >= 999000 ? `${best.score > 0 ? '' : '−'}M${Math.ceil((1000000 - Math.abs(best.score)) / 2)}` : `${best.score >= 0 ? '+' : ''}${(best.score / 100).toFixed(2)}`) : null;
  const canUndo = game.moves.length && view == null && game.allowUndo !== false;
  const canHint = mode !== 'two' && !thinking && !computerTurn && view == null && !result && (hint?.ply !== game.moves.length || hint.step < 3);
  // The grade feedback talks about: against the computer it stays with the player's own move while the reply is on the board.
  const feedbackPly = mode === 'computer' && game.moves.length && replay(root, game.moves.slice(0, -1)).turn() !== game.color ? game.moves.length - 1 : game.moves.length;
  const visible = feedback === 'off' ? {} : Object.fromEntries(Object.entries(game.grades ?? {}).filter(([, g]) => shown(g.label)));
  const shownPly = view ?? feedbackPly;
  const shownGrade = visible[shownPly];
  const badge = shownGrade && shownPly > 0 && (view ?? game.moves.length) >= shownPly
    ? { square: game.moves[shownPly - 1].slice(2, 4), grade: shownGrade.label, words: announced === shownPly && view == null } : null;
  const betterWords = shownGrade?.words ? (shownGrade.label === 'Good' ? 'Even better: ' : 'Better was ') + shownGrade.words : null;
  const shownAt = view ?? game.moves.length;
  const hintShown = hint && view == null && hint.ply === game.moves.length ? hint : null;
  const arrows = hintShown?.step >= 2 ? [{ from: hintShown.move.slice(0, 2), to: hintShown.move.slice(2, 4), color: 'hint' },
      ...(hintShown.step >= 3 ? (hintShown.attack?.links ?? []).map(l => ({ from: l.slice(0, 2), to: l.slice(2, 4), color: 'threat' })) : [])]
    : hintShown ? []
    : shownGrade?.better && shownAt === shownPly ? [{ from: shownGrade.better.slice(0, 2), to: shownGrade.better.slice(2, 4), color: 'best' }] : [];
  // One line for the hint, the draw offer or the grade, whichever matters now.
  const turnText = mode === 'computer' ? (computerTurn ? 'Computer is thinking…' : 'Your move') : turn === 'w' ? 'White to move' : 'Black to move';
  const status = view != null ? (betterWords ? { title: null, detail: betterWords } : null)
    : hintShown ? { title: hintShown.step < 2 ? 'Your move' : 'Try ' + hintShown.words, detail: hintShown.step < 2 ? 'Start with your ' + hintShown.piece : hintShown.step === 2 ? null : hintShown.attack?.text ?? 'Nothing is under attack after this move' }
    : game.draws?.pending && mode === 'two' ? { title: turnText, detail: `${game.draws.pending === 'w' ? 'White' : 'Black'} offers a draw${game.draws.pending === turn ? ' with this move' : ''}` }
    : drawNotice ? { title: turnText, detail: drawNotice }
    : { title: turnText, detail: betterWords, look: betterWords && shownAt !== shownPly };
  const nextFeedback = { words: 'icon', icon: 'off', off: 'words' }[feedback];
  const feedbackInfo = FEEDBACK_STYLES.find(f => f.id === feedback);
  const drawCaption = drawBlocked ?? '3 offers per player · 10 moves apart';
  const endMenu = mode !== 'solo' ? html`<${Menu} label="Resign or draw" icon=${icons.flag} items=${[
    { label: 'Offer draw', caption: drawCaption, icon: icons.draw, disabled: !game.moves.length || !!drawBlocked || computerTurn || view != null || !!game.draws?.pending, onSelect: offerDraw },
    { label: 'Resign', icon: icons.flag, danger: true, disabled: !game.moves.length, onSelect: resign },
  ]} />` : null;
  const gameMenu = html`<${Menu} label="Game menu" icon=${icons.more} items=${[
    { label: 'Flip board', icon: icons.flip, onSelect: () => setFlipped(!flipped) },
    { label: 'Edit board', icon: icons.edit, onSelect: () => openDialog(() => html`<${NewGame} fromFen=${fen} />`) },
    { label: 'Board & pieces', icon: icons.palette, onSelect: () => openDialog(() => html`<div class="stack"><h2>Board & pieces</h2><${BoardStyleOptions} /><button class="btn primary wide" onClick=${closeDialog}>Done</button></div>`) },
    mode === 'solo' ? 'divider' : null,
    mode === 'solo' ? { label: 'End practice', icon: icons.flag, danger: true, onSelect: () => openDialog(() => html`<${Confirm} title="End practice?" text="Your moves stay in your library." action="End practice" onConfirm=${() => finish('*', 'Ended')} />`) } : null,
  ]} />`;
  return html`<${BoardFrame} title=${MODES.find(m => m.id === mode)?.title ?? 'Play'} backTo="/play" right=${{ wide: true, content: html`${endMenu}${gameMenu}` }}
    board=${html`${line(top)}
      <${Board} fen=${fen} orientation=${orientation} movable=${view == null && !thinking && !computerTurn ? (mode === 'computer' ? game.color : 'both') : null} onMove=${move} lastMove=${shownMoves.at(-1)}
        arrows=${arrows} badge=${badge} highlights=${hintShown?.step === 1 ? { [hintShown.move.slice(0, 2)]: 'rgba(242, 169, 59, .55)' } : {}} label="Game board" />
      ${line(bottom)}`}
    side=${html`${mode === 'solo' && view == null ? html`<div class="card pad small">${best
        ? html`<strong>${score}</strong> <span class="muted">${sanLine(fen, (best.pv ?? [best.move]).slice(0, 6)).join(' ')}</span>`
        : html`<span class="muted">Analyzing…</span>`}</div>` : null}
      ${status ? html`<div class="game-status" aria-live="polite">${status.title ? html`<strong>${status.title}</strong>` : null}
        ${status.detail ? (status.look ? html`<button class="link small" onClick=${() => setView(shownPly)}>${status.detail}</button>` : html`<span class="small muted">${status.detail}</span>`) : null}</div>` : null}
      <${MoveStrip} root=${root} moves=${game.moves} ply=${view ?? game.moves.length} grades=${visible} onSelect=${p => setView(p >= game.moves.length ? null : p)} />
      ${view != null ? html`<button class="btn wide" onClick=${() => setView(null)}>Back to the game</button>` : null}
      ${mode === 'two' && game.draws?.pending && game.draws.pending !== turn && view == null
        ? html`<div class="board-actions"><button class="btn" onClick=${() => answerDraw(false)}>Decline</button><button class="btn primary" onClick=${() => answerDraw(true)}>Accept draw</button></div>`
        : html`<div class="board-actions">
        <button class="btn tile" onClick=${() => chooseFeedback(nextFeedback, mode)} aria-label="Move feedback" aria-pressed=${feedback !== 'off'}
          title=${feedbackInfo.explanation + '. Tap for ' + nextFeedback + '.'}><span class=${'tile-icon feedback ' + feedback}>${icons['feedback' + feedbackInfo.title]}</span><span>Feedback<small>${feedbackInfo.title}</small></span></button>
        ${mode !== 'two' && game.allowHints !== false ? html`<button class="btn tile" onClick=${showHint} disabled=${!canHint}><span class="tile-icon">${icons.bulb}</span><span>Hint${hintShown ? html`<small>${hintShown.step} of 3</small>` : null}</span></button>` : null}
        ${game.allowUndo !== false ? html`<button class="btn tile" onClick=${takeback} disabled=${!canUndo}><span class="tile-icon">${icons.undo}</span><span>Undo</span></button>` : null}
      </div>`}`} />`;
}

const NEAR_BEST = ['Brilliant', 'Best', 'Great', 'Good'];
const OUTCOME_TITLE = { win: 'You won', loss: 'You lost', draw: 'Draw' };

/** How each side played: grades and the near-best rate, from the moves checked so far. */
function sideFacts(record, frames, summary, side) {
  const startsWhite = (record.root ?? START).split(' ')[1] !== 'b';
  const facts = { total: 0, assessed: 0, counts: {}, first: {}, rate: null };
  let open = 0, near = 0;
  for (let ply = 1; ply <= record.moves.length; ply++) {
    if (((ply % 2 === 1) === startsWhite) !== (side === 'w')) continue;
    facts.total++;
    const grade = summary?.grades[ply];
    if (!grade) continue;
    facts.assessed++;
    facts.counts[grade.label] = (facts.counts[grade.label] ?? 0) + 1;
    facts.first[grade.label] ??= ply;
    // A forced move says nothing about the player, so it stays out of the rate.
    if (frames[ply - 1]?.legal > 1) { open++; if (NEAR_BEST.includes(grade.label)) near++; }
  }
  if (open) facts.rate = (100 * near) / open;
  return facts;
}

/** The end of a game, like the iPhone result card: the outcome, then how both sides played as the check fills it in. */
function ResultCard({ ended }) {
  const { record, mode, word, reason } = ended;
  const analysable = record.moves.length >= 2;
  const [frames, setFrames] = useState(null);
  const [done, setDone] = useState(false);
  const [error, setError] = useState(null);
  const [info, setInfo] = useState(false);
  useEffect(() => {
    if (!analysable) return;
    let live = true;
    const controller = new AbortController();
    const release = holdCheck(record.id);
    (async () => {
      const saved = await fullReview(record.id);
      if (!live) return;
      if (saved?.complete) { setFrames(saved.frames); setDone(true); return; }
      setFrames([]);
      try {
        const who = owner.get();
        const result = await reviewGame(record, { priority: 1, signal: controller.signal, onFrame: frame => live && setFrames(list => [...list, frame]) });
        if (!live) return;
        await keepReview(result, who);
        setDone(true);
      } catch (e) { if (live && e.name !== 'AbortError') setError('Checking stopped. Review the game to check it again.'); }
    })();
    return () => { live = false; controller.abort(); release(); };
  }, [record.id]);
  const r = record.result;
  const title = mode === 'computer' ? OUTCOME_TITLE[word] : r === '*' ? 'Practice ended' : r === '1/2-1/2' ? 'Draw' : r === '1-0' ? 'White wins' : 'Black wins';
  const tone = mode === 'computer' ? word : r === '1/2-1/2' ? 'draw' : r === '*' ? 'none' : 'win';
  const badge = r === '1/2-1/2' ? html`<span>♔</span><small>=</small><span>♚</span>` : r === '*' ? html`<span>♘</span>` : html`<span>${(mode === 'computer' ? record.color : r === '1-0' ? 'w' : 'b') === 'w' ? '♔' : '♚'}</span>`;
  const own = record.color ?? 'w';
  const sides = [own, own === 'w' ? 'b' : 'w'];
  const summary = frames ? summarize(record, frames) : null;
  const facts = Object.fromEntries(sides.map(side => [side, sideFacts(record, frames ?? [], summary, side)]));
  const loading = analysable && frames === null;
  const analyzing = analysable && !done && !error;
  const nameOf = side => mode === 'computer' ? (side === own ? 'You' : 'Computer') : side === 'w' ? record.white : record.black;
  const review = ply => go(`/library/game/${encodeURIComponent(record.id)}?ply=${ply}`);
  const details = async () => {
    const { EditGame } = await import('./library.js');
    const saved = games.get().list.find(g => g.id === record.id) ?? record;
    openDialog(() => html`<${EditGame} game=${saved} />`);
  };
  return html`<div class="card result-card" data-testid="gameResult">
    <div class="result-top">
      <div class=${cx('result-badge', tone)} aria-hidden="true">${badge}</div>
      <h2 data-testid="resultTitle">${title}</h2>
      ${r !== '*' && reason ? html`<p class="small muted">${reason}</p>` : null}
    </div>
    ${analysable ? html`
      <div class="rate-info">
        <button class="icon-btn small" aria-label="About near-best move rate" aria-expanded=${info} onClick=${() => setInfo(!info)}>${icons.info}</button>
      </div>
      ${info ? html`<div class="clock-info small" role="note">The share of non-forced moves graded Best, Great or Good. While analysis finishes, the percentage uses the moves analyzed so far. This is a move-quality rate, not a winning-chance score.
        <button class="btn small quiet" onClick=${() => setInfo(false)}>Got it</button></div>` : null}
      <div class="rate-row">
        ${sides.map(side => {
          const f = facts[side];
          const winner = r === (side === 'w' ? '1-0' : '0-1');
          const value = !loading && f.rate != null ? `${f.rate.toFixed(1)} percent${done ? '' : `, provisional, ${f.assessed} of ${f.total} moves analyzed`}` : loading ? 'Loading saved analysis' : `Not available, ${f.assessed} of ${f.total} moves analyzed`;
          return html`<div class="rate" role="group" aria-label=${`${nameOf(side)} near-best move rate: ${value}`} data-testid=${'resultRate-' + side}>
            <div class="rate-name"><span class="glyph" aria-hidden="true">${side === 'w' ? '♔' : '♚'}</span><span class="who">${nameOf(side)}</span>${winner ? html`<span class="crown" title="Winner">${icons.crown}</span>` : null}</div>
            <div class=${cx('rate-value', !done && 'provisional')} aria-hidden="true">${!loading && f.rate != null ? html`${f.rate.toFixed(1)}<small>%</small>` : '—'}</div>
          </div>`;
        })}
      </div>
      <div class=${cx('result-bar', (loading || analyzing) && 'busy')} role=${loading || analyzing ? 'progressbar' : null} aria-label=${loading || analyzing ? 'Preparing game insights' : null}><i></i></div>
      <div class="result-grades" data-testid="resultMoveQuality">
        ${GRADE_ORDER.map(label => html`<div class="result-grade">
          ${sides.map((side, i) => {
            const f = facts[side], n = f.counts[label] ?? 0;
            const count = html`<button class="grade-count" disabled=${loading || !n} onClick=${() => review(f.first[label])}
              aria-label=${`${nameOf(side)}, ${loading ? 'loading' : f.assessed ? n : 'not analyzed'} ${label.toLowerCase()} moves`} title=${n ? 'Review the first one' : null}>${!loading && f.assessed ? n : '—'}</button>`;
            return i === 0 ? html`${count}<span class="grade-name"><i style=${`color:${GRADE_COLORS[label]}`} aria-hidden="true">${GRADE_SYMBOLS[label]}</i>${label}</span>` : count;
          })}
        </div>`)}
      </div>` : null}
    ${error ? html`<p class="small muted">${error}</p>` : null}
    <div class="board-actions">
      ${analysable ? html`<button class="btn primary" onClick=${() => review(0)}>${icons.search} Review</button>
        <a class="btn icon-only" href="#/foryou/stats" aria-label="Progress" title="Progress">${icons.chart}</a>` : null}
    </div>
    <div class="row result-more">
      <button class="btn small quiet" onClick=${() => openDialog(() => html`<${NewGame} />`)}>New game</button>
      ${analysable ? html`<button class="btn small quiet" aria-label="Game details and collection" onClick=${details}>Details</button>` : null}
    </div>
  </div>`;
}

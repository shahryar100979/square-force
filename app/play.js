// Play, as in the apps' new-game sheet: solo practice (both sides, with hints and analysis), a game against
// Arasan at the apps' levels (`ComputerLevel.swift`) or two players taking turns, untimed or on the apps'
// clocks (`TimeControl`), from the start or from a position. One game at a time, kept until it ends.
import { html, useState, useEffect, useRef, useStore, useStores, useInterval, plural } from './lib.js';
import { Board, Thumb } from './board.js';
import { Chess, START, replay, applyUci, legalUci, outcome, outcomeReason, sanOf, sanLine } from './chess.js';
import { Toggle } from './settings.js';
import { TitleBar, Coach, icons, chevron, go, showToast, openDialog, closeDialog } from './ui.js';
import { persisted } from './storage.js';
import { search, newGame as engineNewGame } from './engine.js';
import { saveGame, games } from './games.js';
import { account, displayName } from './account.js';
import { proOffer } from './pro.js';
import { practiceItems, ownPractice } from './foryou.js';
import { mistakeWords } from './insights.js';
import { BoardFrame, MoveStrip } from './lesson.js';
import { playSound } from './settings-store.js';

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

function NewGame() {
  const saved = current.get();
  const [mode, setMode] = useState(saved.mode ?? 'computer');
  const [strength, setStrength] = useState(saved.strength ?? 1000);
  const [color, setColor] = useState(saved.color ?? 'w');
  const [clock, setClock] = useState(saved.clock ?? '10+0');
  const [allowUndo, setAllowUndo] = useState(saved.allowUndo ?? true);
  const [fen, setFen] = useState('');
  const index = LEVELS.findIndex(l => l.strength === strength);
  const root = fen.trim() ? (() => { try { const g = new Chess(fen.trim()); return outcome(g) ? null : g.fen(); } catch { return null; } })() : START;
  const control = TIME_CONTROLS.find(c => c.id === clock) ?? TIME_CONTROLS[0];
  const timed = mode !== 'solo' && control.minutes > 0;
  function start() {
    if (!root) return;
    const side = mode !== 'computer' ? 'w' : color === 'random' ? (Math.random() < 0.5 ? 'w' : 'b') : color;
    const ms = control.minutes * 60000;
    current.set({ strength, color, mode, clock, allowUndo, game: { id: 'here-' + crypto.randomUUID(), mode, root, moves: [], color: side, strength,
      started: new Date().toISOString(), hints: 0, takebacks: 0, allowUndo: mode !== 'two' || allowUndo,
      clock: timed ? { preset: control.id, w: ms, b: ms, increment: control.increment * 1000, since: null } : null } });
    if (mode === 'computer') engineNewGame().catch(() => {});
    closeDialog();
    go('/play/computer');
  }
  return html`<div class="stack">
    <h2>New game</h2>
    <div class="stack" style="gap:6px">
      <div class="segmented" role="group" aria-label="Play mode">
        ${MODES.map(m => html`<button aria-pressed=${mode === m.id} onClick=${() => setMode(m.id)}>${m.title}</button>`)}
      </div>
      ${MODES.find(m => m.id === mode).hint ? html`<span class="small muted">${MODES.find(m => m.id === mode).hint}</span>` : null}
    </div>
    ${mode === 'computer' ? html`
      <div class="stack" style="gap:6px"><div class="spread row"><strong>Computer</strong><span class="muted small">${LEVELS[index]?.title} · ${levelLabel(strength)}</span></div>
        <input type="range" min="0" max=${LEVELS.length - 1} step="1" value=${index < 0 ? 1 : index} onInput=${e => setStrength(LEVELS[+e.target.value].strength)} aria-label="Computer level" /></div>
      <div class="segmented" role="group" aria-label="Your color">
        ${[['w', 'White'], ['random', 'Random'], ['b', 'Black']].map(([id, name]) => html`<button aria-pressed=${color === id} onClick=${() => setColor(id)}>${name}</button>`)}
      </div>` : null}
    ${mode === 'two' ? html`<label class="spread row"><strong>Allow undo</strong><${Toggle} on=${allowUndo} onChange=${setAllowUndo} /></label>` : null}
    ${mode !== 'solo' ? html`<label class="spread row"><strong>Time control</strong>
      <select class="pill" value=${clock} onChange=${e => setClock(e.target.value)} aria-label="Time control">
        ${TIME_CONTROLS.map(c => html`<option value=${c.id}>${controlLabel(c)}</option>`)}</select></label>` : null}
    <details><summary class="small" style="cursor:pointer">Start from a position</summary>
      <input class="field" style="margin-top:8px;width:100%" placeholder="Paste a FEN" value=${fen} onInput=${e => setFen(e.target.value)} aria-label="Starting position (FEN)" />
      ${fen.trim() && !root ? html`<p class="small" style="color:var(--bad);margin-top:4px">That isn’t a playable position.</p>` : null}
      ${fen.trim() && root ? html`<div style="width:140px;margin-top:8px"><${Thumb} fen=${root} /></div>` : null}
    </details>
    <button class="btn primary wide" onClick=${start} disabled=${!root}>${mode === 'solo' ? 'Start' : 'Play'}</button>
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
  const [, tick] = useState(0);
  const abort = useRef(null);
  const mode = modeOf(game), root = rootOf(game);
  const position = game ? replay(root, game.moves) : null;
  const result = position ? outcome(position) : null;
  const turn = position?.turn();
  const computerTurn = mode === 'computer' && turn !== game?.color;
  useEffect(() => {
    if (!game || result || ended || !computerTurn) return;
    const controller = new AbortController();
    abort.current = controller;
    setThinking(true);
    computerMove(root, game.moves, game.strength, controller.signal).then(move => {
      if (controller.signal.aborted) return;
      play(move);
    }).catch(() => {}).finally(() => !controller.signal.aborted && setThinking(false));
    return () => controller.abort();
  }, [game?.id, game?.moves.length, ended]);
  useEffect(() => { if (result && game && !ended) finish(result, outcomeReason(position)); }, [result]);
  // Solo practice shows the engine's view of the live position.
  useEffect(() => {
    if (!game || mode !== 'solo' || result || ended) return;
    const controller = new AbortController();
    setAnalysis(null);
    search({ fen: root, moves: game.moves, movetime: 900 }, { priority: 1, signal: controller.signal })
      .then(found => !controller.signal.aborted && setAnalysis(found)).catch(() => {});
    return () => controller.abort();
  }, [game?.id, game?.moves.length, mode]);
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
    setEnded({ record, word: outcomeWord, reason, mode: kind });
    playSound('end');
    if (g.moves.length >= 2) await saveGame(record);
    current.set({ ...current.get(), game: null });
  }
  async function move(uci) {
    if (thinking || result || view != null || computerTurn) return;
    setHint(null);
    play(uci);
  }
  function takeback() {
    abort.current?.abort();
    setThinking(false);
    const moves = [...game.moves];
    moves.pop();
    if (mode === 'computer' && moves.length && replay(root, moves).turn() !== game.color) moves.pop();
    update({ moves, takebacks: (game.takebacks ?? 0) + 1 });
    setHint(null);
  }
  async function showHint() {
    const found = await search({ fen: root, moves: game.moves, movetime: 800 }, { priority: 2 });
    if (found.best) { setHint(found.best); update({ hints: (game.hints ?? 0) + 1 }); }
  }
  function resign() {
    const side = mode === 'computer' ? game.color : turn;
    if (!confirm(mode === 'computer' ? 'Resign this game?' : `${side === 'w' ? 'White' : 'Black'} resigns?`)) return;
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
    if (mode !== 'computer') { setDrawNotice(`${offering === 'w' ? 'White' : 'Black'} offers a draw. ${offering === 'w' ? 'Black' : 'White'} can accept after this move.`); return; }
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
  const won = { win: 'You won', loss: 'You lost', draw: 'Draw' };
  if (ended) {
    const base = ended.mode === 'computer' ? ended.record.color : 'w';
    const orientation = flipped ? (base === 'w' ? 'b' : 'w') : base;
    const r = ended.record.result;
    const title = ended.mode === 'computer' ? won[ended.word] : r === '*' ? 'Practice ended' : r === '1/2-1/2' ? 'Draw' : r === '1-0' ? 'White won' : 'Black won';
    return html`<${BoardFrame} title="Game over" backTo="/play"
      board=${html`<${Board} fen=${replay(ended.record.root, ended.record.moves).fen()} orientation=${orientation} lastMove=${ended.record.moves.at(-1)} sound=${false} />`}
      side=${html`<${Coach} title=${title} text=${r === '*' ? null : ended.reason} tone=${ended.mode === 'computer' && ended.word === 'win' ? 'good' : null} />
        <div class="board-actions">
          ${ended.record.moves.length >= 2 ? html`<a class="btn primary" href=${'#/library/game/' + encodeURIComponent(ended.record.id)}>Review</a>` : null}
          <button class="btn" onClick=${() => openDialog(() => html`<${NewGame} />`)}>New game</button>
        </div>`} />`;
  }
  if (!game) return html`<div class="page"><${TitleBar} title="Play" backTo="/play" /><div class="card pad stack"><p>No game in progress.</p><${NewGame} /></div></div>`;
  const base = mode === 'computer' ? game.color : 'w';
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
  const line = side => html`<div class="player-line spread row"><span>${label(side)}${thinking && mode === 'computer' && side !== game.color ? html` <span class="spinner" style="display:inline-block;vertical-align:middle;margin-left:6px"></span>` : null}</span>${clockFor(side)}</div>`;
  const best = analysis?.lines?.[0];
  const score = best ? (Math.abs(best.score) >= 999000 ? `${best.score > 0 ? '' : '−'}M${Math.ceil((1000000 - Math.abs(best.score)) / 2)}` : `${best.score >= 0 ? '+' : ''}${(best.score / 100).toFixed(2)}`) : null;
  const canUndo = game.moves.length && view == null && (mode !== 'two' || game.allowUndo);
  const canHint = mode !== 'two' && !thinking && !computerTurn && view == null && !result;
  return html`<${BoardFrame} title=${MODES.find(m => m.id === mode)?.title ?? 'Play'} backTo="/play" right=${html`<button class="btn small quiet" onClick=${() => setFlipped(!flipped)} aria-label="Flip board"><span style="width:20px;height:20px;display:inline-block">${icons.flip}</span></button>`}
    board=${html`${line(top)}
      <${Board} fen=${fen} orientation=${orientation} movable=${view == null && !thinking && !computerTurn ? (mode === 'computer' ? game.color : 'both') : null} onMove=${move} lastMove=${shownMoves.at(-1)}
        arrows=${hint && view == null ? [{ from: hint.slice(0, 2), to: hint.slice(2, 4), color: 'hint' }] : []} label="Game board" />
      ${line(bottom)}`}
    side=${html`${mode === 'solo' && view == null ? html`<div class="card pad small">${best
        ? html`<strong>${score}</strong> <span class="muted">${sanLine(fen, (best.pv ?? [best.move]).slice(0, 6)).join(' ')}</span>`
        : html`<span class="muted">Analyzing…</span>`}</div>` : null}
      <${MoveStrip} root=${root} moves=${game.moves} ply=${view ?? game.moves.length} onSelect=${p => setView(p >= game.moves.length ? null : p)} />
      ${view != null ? html`<button class="btn wide" onClick=${() => setView(null)}>Back to the game</button>` : null}
      <div class="board-actions">
        ${mode !== 'two' || game.allowUndo ? html`<button class="btn" onClick=${takeback} disabled=${!canUndo}><span style="width:20px;height:20px">${icons.undo}</span>Undo</button>` : null}
        ${mode !== 'two' ? html`<button class="btn" onClick=${showHint} disabled=${!canHint}><span style="width:20px;height:20px">${icons.bulb}</span>Hint</button>` : null}
        ${mode !== 'solo' && game.draws?.pending && mode === 'two' && game.draws.pending !== turn
          ? html`<button class="btn" onClick=${() => answerDraw(true)}>Accept draw</button><button class="btn" onClick=${() => answerDraw(false)}>Decline</button>`
          : mode !== 'solo' ? html`<button class="btn" onClick=${offerDraw} disabled=${!game.moves.length || !!drawBlocked || computerTurn} title=${drawBlocked ?? ''}>Offer draw</button>` : null}
        ${mode !== 'solo' ? html`<button class="btn" onClick=${resign} disabled=${!game.moves.length}>Resign</button>`
          : html`<button class="btn" onClick=${() => { if (confirm('End this practice game?')) finish('*', 'Ended'); }}>End</button>`}
      </div>
      ${hint ? html`<p class="small muted" style="text-align:center">Try ${sanOf(fen, hint)}.</p>` : null}
      ${drawNotice ? html`<p class="small muted" style="text-align:center">${drawNotice}</p>` : null}`} />`;
}

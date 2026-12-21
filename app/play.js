// Play: a game against Arasan at the apps' levels (`ComputerLevel.swift`), kept until it ends.
import { html, useState, useEffect, useRef, useStore, useStores, plural } from './lib.js';
import { Board, Thumb } from './board.js';
import { START, replay, applyUci, legalUci, outcome, outcomeReason, sanOf } from './chess.js';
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

/** The game in progress (one at a time, as in the apps) and the level chosen last. */
export const current = persisted('computerGame', { game: null, strength: 1000, color: 'w' });

export function PlayHome() {
  useStores(current, games, account, ownPractice);
  const { game } = current.get();
  const user = account.get().user;
  const next = practiceItems().find(i => !ownPractice.get().solved[i.id]);
  return html`<div class="page">
    <h1 class="page-title">Play</h1>
    <div class="card feature">
      <${Thumb} fen=${game ? replay(START, game.moves).fen() : START} orientation=${game?.color ?? 'w'} lastMove=${game?.moves.at(-1)} />
      <div class="text">
        <h3>${game ? 'Your game' : 'Play the computer'}</h3>
        <p class="small muted">${game ? `vs Computer ${levelLabel(game.strength)} · Move ${Math.floor(game.moves.length / 2) + 1}` : 'Choose a level and a color.'}</p>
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
  const [strength, setStrength] = useState(saved.strength ?? 1000);
  const [color, setColor] = useState(saved.color ?? 'w');
  const index = LEVELS.findIndex(l => l.strength === strength);
  function start() {
    const side = color === 'random' ? (Math.random() < 0.5 ? 'w' : 'b') : color;
    current.set({ strength, color, game: { id: 'here-' + crypto.randomUUID(), moves: [], color: side, strength, started: new Date().toISOString(), hints: 0, takebacks: 0 } });
    engineNewGame().catch(() => {});
    closeDialog();
    go('/play/computer');
  }
  return html`<div class="stack">
    <h2>New game</h2>
    <div class="stack" style="gap:6px"><div class="spread row"><strong>Computer</strong><span class="muted small">${LEVELS[index]?.title} · ${levelLabel(strength)}</span></div>
      <input type="range" min="0" max=${LEVELS.length - 1} step="1" value=${index < 0 ? 1 : index} onInput=${e => setStrength(LEVELS[+e.target.value].strength)} aria-label="Computer level" /></div>
    <div class="segmented" role="group" aria-label="Your color">
      ${[['w', 'White'], ['random', 'Random'], ['b', 'Black']].map(([id, name]) => html`<button aria-pressed=${color === id} onClick=${() => setColor(id)}>${name}</button>`)}
    </div>
    <button class="btn primary wide" onClick=${start}>Play</button>
  </div>`;
}

/** The computer's move: weakest levels play any legal move in almost half their turns. */
async function computerMove(moves, strength, signal) {
  const game = replay(START, moves);
  const legal = legalUci(game);
  if (strength < 1000) {
    const found = await search({ fen: START, moves, movetime: 150, elo: 1000 }, { priority: 2, signal });
    if (Math.random() < 0.45 && legal.length > 1) return legal[Math.floor(Math.random() * legal.length)];
    return found.best && legal.includes(found.best) ? found.best : legal[0];
  }
  const full = strength >= 3450;
  const found = await search({ fen: START, moves, movetime: full ? 1200 : 500 + Math.random() * 500, elo: full ? -1 : strength }, { priority: 2, signal });
  return found.best && legal.includes(found.best) ? found.best : legal[0];
}

export function ComputerGame() {
  useStore(current);
  const { game } = current.get();
  const [thinking, setThinking] = useState(false);
  const [hint, setHint] = useState(null);
  const [flipped, setFlipped] = useState(false);
  const [view, setView] = useState(null); // a ply being looked at, or null for the live position
  const [ended, setEnded] = useState(null);
  const abort = useRef(null);
  const position = game ? replay(START, game.moves) : null;
  const result = position ? outcome(position) : null;
  const turn = position?.turn();
  useEffect(() => {
    if (!game || result || ended || turn === game.color) return;
    const controller = new AbortController();
    abort.current = controller;
    setThinking(true);
    computerMove(game.moves, game.strength, controller.signal).then(move => {
      if (controller.signal.aborted) return;
      update({ moves: [...game.moves, move] });
    }).catch(() => {}).finally(() => !controller.signal.aborted && setThinking(false));
    return () => controller.abort();
  }, [game?.id, game?.moves.length, ended]);
  useEffect(() => { if (result && game && !ended) finish(result, outcomeReason(position)); }, [result]);
  if (!game) return html`<div class="page"><${TitleBar} title="Play" backTo="/play" /><div class="card pad stack"><p>No game in progress.</p><${NewGame} /></div></div>`;
  function update(fields) { current.set({ ...current.get(), game: { ...current.get().game, ...fields } }); }
  async function finish(resultText, reason) {
    const g = current.get().game;
    const own = g.color;
    const outcomeWord = resultText === '1/2-1/2' ? 'draw' : (resultText === '1-0') === (own === 'w') ? 'win' : 'loss';
    const name = displayName() ?? 'You';
    const record = {
      id: g.id, source: 'here', color: own, outcome: outcomeWord, result: resultText, termination: reason,
      white: own === 'w' ? name : `Computer ${levelLabel(g.strength)}`, black: own === 'b' ? name : `Computer ${levelLabel(g.strength)}`,
      whiteElo: own === 'b' && g.strength >= 1000 ? g.strength : null, blackElo: own === 'w' && g.strength >= 1000 ? g.strength : null,
      date: new Date().toISOString(), timeClass: null, opening: null, root: START, moves: g.moves, clocks: [], rated: false, engineOpponent: true,
    };
    const { openingOf } = await import('./openings.js');
    record.opening = openingOf(START, g.moves)?.name ?? null;
    setEnded({ record, word: outcomeWord, reason });
    playSound('end');
    if (g.moves.length >= 2) await saveGame(record);
    current.set({ ...current.get(), game: null });
  }
  async function move(uci) {
    if (thinking || result || turn !== game.color || view != null) return;
    setHint(null);
    update({ moves: [...game.moves, uci] });
  }
  function takeback() {
    abort.current?.abort();
    setThinking(false);
    const moves = [...game.moves];
    moves.pop();
    if (replay(START, moves).turn() !== game.color) moves.pop();
    update({ moves, takebacks: (game.takebacks ?? 0) + 1 });
    setHint(null);
  }
  async function showHint() {
    const found = await search({ fen: START, moves: game.moves, movetime: 800 }, { priority: 2 });
    if (found.best) { setHint(found.best); update({ hints: (game.hints ?? 0) + 1 }); }
  }
  function resign() {
    if (!confirm('Resign this game?')) return;
    abort.current?.abort();
    finish(game.color === 'w' ? '0-1' : '1-0', 'Resignation');
  }
  const orientation = flipped ? (game.color === 'w' ? 'b' : 'w') : game.color;
  const shownMoves = view != null ? game.moves.slice(0, view) : game.moves;
  const fen = replay(START, shownMoves).fen();
  const opponent = `Computer · ${levelLabel(game.strength)}`;
  if (ended) {
    return html`<${BoardFrame} title="Game over" backTo="/play"
      board=${html`<${Board} fen=${replay(START, ended.record.moves).fen()} orientation=${orientation} lastMove=${ended.record.moves.at(-1)} sound=${false} />`}
      side=${html`<${Coach} title=${{ win: 'You won', loss: 'You lost', draw: 'Draw' }[ended.word]} text=${ended.reason} tone=${ended.word === 'win' ? 'good' : null} />
        <div class="board-actions">
          ${ended.record.moves.length >= 2 ? html`<a class="btn primary" href=${'#/library/game/' + encodeURIComponent(ended.record.id)}>Review</a>` : null}
          <button class="btn" onClick=${() => openDialog(() => html`<${NewGame} />`)}>New game</button>
        </div>`} />`;
  }
  return html`<${BoardFrame} title="Play" backTo="/play" right=${html`<button class="btn small quiet" onClick=${() => setFlipped(!flipped)} aria-label="Flip board"><span style="width:20px;height:20px;display:inline-block">${icons.flip}</span></button>`}
    board=${html`<div class="player-line">${opponent}${thinking ? html` <span class="spinner" style="display:inline-block;vertical-align:middle;margin-left:6px"></span>` : null}</div>
      <${Board} fen=${fen} orientation=${orientation} movable=${view == null && !thinking ? game.color : null} onMove=${move} lastMove=${shownMoves.at(-1)}
        arrows=${hint && view == null ? [{ from: hint.slice(0, 2), to: hint.slice(2, 4), color: 'hint' }] : []} label="Game board" />
      <div class="player-line">${displayName() ?? 'You'}</div>`}
    side=${html`<${MoveStrip} root=${START} moves=${game.moves} ply=${view ?? game.moves.length} onSelect=${p => setView(p >= game.moves.length ? null : p)} />
      ${view != null ? html`<button class="btn wide" onClick=${() => setView(null)}>Back to the game</button>` : null}
      <div class="board-actions">
        <button class="btn" onClick=${takeback} disabled=${!game.moves.length || view != null}><span style="width:20px;height:20px">${icons.undo}</span>Undo</button>
        <button class="btn" onClick=${showHint} disabled=${thinking || turn !== game.color || view != null}><span style="width:20px;height:20px">${icons.bulb}</span>Hint</button>
        <button class="btn" onClick=${resign} disabled=${!game.moves.length}>Resign</button>
      </div>
      ${hint ? html`<p class="small muted" style="text-align:center">Try ${sanOf(fen, hint)}.</p>` : null}`} />`;
}

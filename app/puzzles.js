// Puzzles, Checkmates and Puzzle Rush. Rules follow the apps (`PuzzleProgress`, `PuzzleSprintModel`).
import { html, useState, useEffect, useRef, useMemo, useStore, loadJSON, useData, wait, cx, plural, localDay } from './lib.js';
import { Board, Thumb } from './board.js';
import { replay, applyUci, sanOf } from './chess.js';
import { TitleBar, Coach, icons, chevron, openDialog, closeDialog, go } from './ui.js';
import { puzzles as progress, puzzlesToday, recordPuzzle, notePuzzle, finishRush, rushRounds, rushBest, permitsNew, LIMITS } from './progress.js';
import { pro } from './account.js';
import { LimitPage } from './limits.js';
import { BoardFrame } from './lesson.js';

export const PATTERNS = [
  ['fork', 'Forks'], ['pin', 'Pins'], ['mate', 'Checkmates'], ['hangingPiece', 'Loose pieces'], ['skewer', 'Skewers'],
  ['discoveredAttack', 'Discovered attacks'], ['defensiveMove', 'Defense'], ['quietMove', 'Quiet moves'], ['sacrifice', 'Sacrifices'],
  ['deflection', 'Deflection'], ['attraction', 'Attraction'], ['trappedPiece', 'Trapped pieces'], ['mateIn1', 'Mate in one'],
  ['mateIn2', 'Mate in two'], ['mateIn3', 'Mate in three'], ['mateIn4', 'Mate in four'], ['mateIn5', 'Mate in five or more'],
  ['backRankMate', 'Back-rank mate'], ['promotion', 'Promotion'], ['endgame', 'Endgames'], ['pawnEndgame', 'Pawn endings'],
  ['rookEndgame', 'Rook endings'], ['zugzwang', 'Zugzwang'],
];
const DIFFICULTY = { Easy: 900, Medium: 1400, Hard: 1900, Expert: 2400 };
const BEST_MOVE = 'Find the best move';
export const puzzleList = () => loadJSON('./data/puzzles.json');

export function sessionTitle(theme) {
  if (theme === 'mate') return 'Checkmates';
  return PATTERNS.find(([id]) => id === theme)?.[1] ?? BEST_MOVE;
}

function mateMoves(puzzle) {
  const mating = puzzle.themes.includes('mate') || puzzle.themes.some(t => t.startsWith('mateIn'));
  return mating && puzzle.line.length % 2 === 1 ? (puzzle.line.length + 1) / 2 : null;
}
function introduction(puzzle, theme) {
  const moves = mateMoves(puzzle);
  const variant = [...puzzle.id].reduce((sum, c) => (sum + c.charCodeAt(0)) % 4, 0);
  if (moves === 1) return ['Can you find checkmate in one move?', 'Find the move that gives checkmate.', 'Can you spot checkmate in one move?', 'Checkmate is one move away. Take your time.'][variant];
  if (moves) {
    const distance = `${moves} moves`;
    return [`Can you find a mating line in ${distance}?`, `Look for a line that gives checkmate in ${distance}.`, `Can you spot a mating line in ${distance}?`, `Find a mating line in ${distance}. Take your time.`][variant];
  }
  return theme ? BEST_MOVE + '.' : null;
}

/** The next puzzle: near the chosen difficulty, fresh first, a missed one every fifth time. */
export function nextPuzzle(all, { difficulty = 'Adaptive', theme = null, excluding = [] } = {}) {
  const state = progress.get();
  const attempts = Object.keys(state.completed).length + Object.keys(state.failed).length;
  const skip = new Set(excluding);
  if (!theme && attempts < 3) {
    const first = all.filter(p => p.line.length === 1 && p.themes.includes('mateIn1') && p.fen.split(' ')[1] === 'w' && p.rating <= 1200 && !skip.has(p.id) && !state.recent.includes(p.id));
    if (first.length) return first[Math.floor(Math.random() * first.length)];
  }
  const target = DIFFICULTY[difficulty] ?? state.rating.value ?? 800;
  const matching = all.filter(p => (!theme || p.themes.includes(theme)) && !skip.has(p.id));
  const suitable = matching.filter(p => Math.abs(p.rating - target) < 300);
  const pool = suitable.length ? suitable : matching;
  const recent = new Set(state.recent), lastFive = new Set(state.recent.slice(-5));
  const review = pool.filter(p => state.review.includes(p.id) && !lastFive.has(p.id));
  if (attempts % 5 === 4 && review.length) return review[Math.floor(Math.random() * review.length)];
  const fresh = pool.filter(p => !recent.has(p.id) && !state.exposed[p.id]);
  const from = fresh.length ? fresh : pool;
  return from[Math.floor(Math.random() * from.length)] ?? null;
}

/**
 * One puzzle on the board. The setup move plays first; the learner plays the even moves of the line and
 * the replies come by themselves. Any move that gives checkmate solves a mating puzzle.
 */
function usePuzzle(puzzle, { single = false, onResolved } = {}) {
  // Moves belong to the puzzle they were played in: a late answer replay never lands on the next puzzle.
  const [held, setHeld] = useState({ id: null, list: [] });
  const moves = held.id === puzzle?.id ? held.list : [];
  const setMoves = list => setHeld({ id: puzzle?.id, list });
  const [showSetup, setShowSetup] = useState(Boolean(puzzle?.setup));
  const [phase, setPhase] = useState('intro');
  const [temp, setTemp] = useState(null);
  const [hint, setHint] = useState(0);
  const [message, setMessage] = useState(null);
  const flags = useRef({ clean: true, assisted: false, done: false });
  const live = useRef(true);
  useEffect(() => {
    if (!puzzle) return;
    live.current = true;
    flags.current = { clean: true, assisted: false, done: false };
    setMoves([]); setTemp(null); setHint(0); setMessage(null);
    setShowSetup(Boolean(puzzle.setup)); setPhase('intro');
    (async () => {
      if (puzzle.setup) { await wait(550); if (!live.current) return; setShowSetup(false); await wait(300); }
      if (live.current) setPhase('play');
    })();
    return () => { live.current = false; };
  }, [puzzle?.id]);
  if (!puzzle) return null;
  const side = puzzle.fen.split(' ')[1];
  const game = replay(puzzle.fen, moves);
  const fen = showSetup ? puzzle.setup.fen : temp ? (() => { const g = replay(puzzle.fen, moves); applyUci(g, temp); return g.fen(); })() : game.fen();
  const lastMove = showSetup ? null : temp ?? (moves.length ? moves[moves.length - 1] : puzzle.setup?.move ?? null);

  function finish(result) {
    if (flags.current.done) return;
    flags.current.done = true;
    onResolved?.({ ...flags.current, ...result });
  }
  async function playOut(from) {
    let current = from;
    for (let i = current.length; i < puzzle.line.length; i++) {
      await wait(650);
      if (!live.current) return;
      current = [...current, puzzle.line[i]];
      setMoves(current);
    }
  }
  async function move(uci) {
    if (phase !== 'play') return;
    const index = moves.length;
    const expected = puzzle.line[index];
    const test = replay(puzzle.fen, moves);
    applyUci(test, uci);
    const correct = uci === expected || (uci.length === 4 && expected?.startsWith(uci)) || test.isCheckmate();
    if (correct) {
      const now = [...moves, expected && (uci === expected || expected.startsWith(uci)) ? expected : uci];
      setMoves(now); setHint(0);
      if (test.isCheckmate() || now.length >= puzzle.line.length) {
        setPhase('solved');
        setMessage({ title: flags.current.clean && !flags.current.assisted ? 'Solved' : 'Done', text: test.isCheckmate() ? 'Checkmate.' : null, tone: 'good' });
        finish({ solved: true });
        return;
      }
      setPhase('reply');
      setMessage({ title: 'Correct', text: 'Keep going.', tone: 'good' });
      await wait(450);
      if (!live.current) return;
      setMoves([...now, puzzle.line[now.length]]);
      setPhase('play');
      return;
    }
    flags.current.clean = false;
    setTemp(uci); setPhase('wrong');
    if (single) {
      setMessage({ title: 'Missed', text: `The answer was ${sanOf(game.fen(), expected)}.`, tone: 'bad' });
      await wait(700);
      if (!live.current) return;
      setTemp(null);
      finish({ solved: false, remaining: puzzle.line.length - moves.length });
      await playOut(moves);
      return;
    }
    setMessage({ title: 'Not this one', text: 'Look again and try another move.', tone: 'bad' });
    await wait(900);
    if (!live.current) return;
    setTemp(null); setPhase('play');
  }
  function showHint() {
    if (phase !== 'play') return;
    flags.current.assisted = true;
    setHint(h => Math.min(2, h + 1));
  }
  async function showSolution() {
    if (phase !== 'play' && phase !== 'wrong') return;
    flags.current.assisted = true;
    setTemp(null); setPhase('solution'); setHint(0);
    notePuzzle(puzzle.id, { answer: true });
    setMessage({ title: 'Solution', text: null });
    await playOut(moves);
    if (!live.current) return;
    setPhase('solved');
    setMessage({ title: 'Solution shown', text: 'Try the next one on your own.' });
    finish({ solved: false, completed: false });
  }
  const expected = puzzle.line[moves.length];
  const highlights = hint >= 1 && phase === 'play' && expected ? { [expected.slice(0, 2)]: 'rgba(242, 169, 59, 0.55)' } : {};
  const arrows = hint >= 2 && phase === 'play' && expected ? [{ from: expected.slice(0, 2), to: expected.slice(2, 4), color: 'hint' }] : [];
  return { side, fen, lastMove, phase, message, move, showHint, showSolution, highlights, arrows, hint, moves };
}

const RESULT_THEMES = [['fork', 'Fork'], ['pin', 'Pin'], ['skewer', 'Skewer'], ['discoveredAttack', 'Discovered attack'], ['sacrifice', 'Sacrifice'],
  ['promotion', 'Promotion'], ['deflection', 'Deflection'], ['backRankMate', 'Back-rank mate'], ['mate', 'Checkmate'], ['endgame', 'Endgame']];
const themeName = puzzle => RESULT_THEMES.find(([id]) => puzzle.themes.includes(id))?.[1] ?? 'Practice';
const playLink = (theme, difficulty) => '#/learn/puzzles/play' + (theme || difficulty ? '?' + new URLSearchParams({ ...(theme ? { theme } : {}), ...(difficulty ? { difficulty } : {}) }) : '');

/** The Puzzles page, as in the apps: today's practice, patterns, and your progress. */
export function PuzzlesHome() {
  const { data: all } = useData('./data/puzzles.json');
  const state = useStore(progress);
  const [difficulty, setDifficulty] = useState('Adaptive');
  const today = puzzlesToday();
  const byId = useMemo(() => new Map((all ?? []).map(p => [p.id, p])), [all]);
  const previews = useMemo(() => Object.fromEntries(PATTERNS.map(([id]) => [id, (all ?? []).find(p => p.themes.includes(id))])), [all]);
  const solvedBy = useMemo(() => {
    const counts = {};
    for (const id of Object.keys(state.solved)) for (const theme of byId.get(id)?.themes ?? []) counts[theme] = (counts[theme] ?? 0) + 1;
    return counts;
  }, [state.solved, byId]);
  const history = state.history ?? [];
  const attempts = history.filter(a => !a.assisted && a.completed).slice(-60);
  const solved = Object.keys(state.solved).length;
  const helped = Object.keys(state.completed).filter(id => !state.solved[id]).length;
  const score = solved || attempts.length ? state.rating.value : null;
  const days = Array.from({ length: 7 }, (_, i) => { const d = new Date(); d.setDate(d.getDate() - (6 - i)); return d; });
  const played = d => Object.values(state.counts[localDay(d)] ?? {}).some(n => n > 0);
  return html`<div class="page">
    <${TitleBar} title="Puzzles" backTo="/learn" />
    <div class="card pad stack">
      <div class="row" style="gap:12px;flex-wrap:wrap">
        <strong class="grow">Daily practice</strong>
        <select class="pill" value=${difficulty} onChange=${e => setDifficulty(e.target.value)} aria-label="Puzzle difficulty">
          ${['Adaptive', 'Easy', 'Medium', 'Hard', 'Expert'].map(d => html`<option value=${d}>${d}</option>`)}</select>
        <div class="goal-today" aria-label=${`Daily practice: ${Math.min(today.solved, 5)} of 5 puzzles completed`}><${GoalRing} count=${today.solved} size=${46} /><span class="tiny muted">Today</span></div>
      </div>
      <a class="btn primary wide" href=${playLink(null, difficulty === 'Adaptive' ? null : difficulty)}>${today.solved >= LIMITS.puzzleGoal ? 'Keep practicing' : 'Start puzzles'}</a>
    </div>
    <div class="section card pad stack">
      <div class="row" style="gap:8px"><strong class="grow">Progress</strong>
        ${history.length ? html`<a class="btn small quiet" href="#/learn/puzzles/recent">Recent puzzles</a>` : null}</div>
      <div class="row" style="gap:16px;align-items:center">
        <div class="grow"><div class="score-big" aria-label=${'Practice score ' + (score ?? 'no unaided result')}>${score?.toLocaleString() ?? '—'}</div><span class="small muted">Practice score</span></div>
        ${attempts.length > 1 ? html`<${Trend} attempts=${attempts} />` : null}
      </div>
      <div class="row small" style="gap:16px"><span style="color:var(--good)">✓ ${solved.toLocaleString()} solved</span>${helped ? html`<span class="muted">${helped.toLocaleString()} with help or a retry</span>` : null}</div>
      <div class="week-row">${days.map((d, i) => html`<div class=${cx('day', played(d) && 'on', i === 6 && 'today')} aria-label=${d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) + (i === 6 ? ', today' : '') + (played(d) ? ', practiced' : ', no practice')}>
        <span class="dot">${played(d) ? '✓' : ''}</span><span class="tiny muted">${d.toLocaleDateString(undefined, { weekday: 'narrow' })}</span></div>`)}</div>
    </div>
    <div class="section"><div class="section-head"><h2>Patterns</h2></div>
      <div class="pattern-grid">${PATTERNS.filter(([id]) => previews[id]).map(([id, title]) => html`<a class="card pattern" href=${playLink(id, difficulty === 'Adaptive' ? null : difficulty)}>
        <${Thumb} fen=${previews[id].fen} orientation=${previews[id].fen.split(' ')[1]} />
        <strong>${title}</strong><span class="tiny muted">${solvedBy[id] ? `${solvedBy[id]} solved` : ''}</span></a>`)}</div>
    </div>
  </div>`;
}

function Trend({ attempts }) {
  const values = attempts.map(a => a.rating);
  const low = Math.max(400, Math.floor((Math.min(...values) - 50) / 100) * 100), high = Math.min(3000, Math.max(low + 200, Math.ceil((Math.max(...values) + 50) / 100) * 100));
  const w = 150, h = 40;
  const points = values.map((v, i) => [i / (values.length - 1) * w, (1 - (v - low) / (high - low)) * h]);
  const line = points.map(p => p.join(',')).join(' ');
  const change = Math.round(values.at(-1)) - Math.round(values[0]);
  return html`<div style="text-align:right">
    <svg viewBox=${`0 0 ${w} ${h}`} width=${w} height=${h} aria-label=${`Practice score trend: ${attempts.length} recent unaided attempts, change ${change}`}>
      <polygon points=${`0,${h} ${line} ${w},${h}`} fill="rgba(108,145,179,.15)" /><polyline points=${line} fill="none" stroke="#6c91b3" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" /></svg>
    <div class="tiny muted">${(change >= 0 ? '+' : '') + change} · ${attempts.length} attempts</div></div>`;
}

/** The last hundred puzzles; each opens its solution, and the saved result stays as it was. */
export function RecentPuzzles() {
  const { data: all } = useData('./data/puzzles.json');
  const state = useStore(progress);
  const [open, setOpen] = useState(null);
  const byId = useMemo(() => new Map((all ?? []).map(p => [p.id, p])), [all]);
  if (open) return html`<${RushReview} all=${all} entries=${[{ id: open.id, outcome: open.result }]} keepAll=${true} onClose=${() => setOpen(null)} />`;
  const recent = (state.history ?? []).slice().reverse().slice(0, 100);
  return html`<div class="page">
    <${TitleBar} title="Recent puzzles" backTo="/learn/puzzles" />
    <div class="card list">${recent.map(a => { const p = byId.get(a.id); return p
      ? html`<button class="row" onClick=${() => setOpen(a)}><span style=${'color:' + (a.result !== 'Unfinished' ? 'var(--good)' : 'var(--muted)')}>${a.result !== 'Unfinished' ? '✓' : '↺'}</span>
          <div class="grow"><div class="spread"><strong>${themeName(p)}</strong><span class="small muted">${p.rating.toLocaleString()}</span></div>
          <div class="small muted">${a.result} · ${new Date(a.at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</div></div>${chevron}</button>`
      : html`<div class="row"><div class="grow"><strong>Puzzle unavailable</strong><div class="small muted">${new Date(a.at).toLocaleDateString()}</div></div></div>`; })}</div>
  </div>`;
}

export function PuzzlesPage({ theme: initialTheme, difficulty: initialDifficulty, first }) {
  const { data: all, error } = useData('./data/puzzles.json');
  const [theme, setTheme] = useState(initialTheme || null);
  const [difficulty, setDifficulty] = useState(initialDifficulty || 'Adaptive');
  const [puzzle, setPuzzle] = useState(null);
  const [result, setResult] = useState(null);
  // Today's free puzzles are solved: the limit page stands where the next one would.
  const [limited, setLimited] = useState(false);
  const isPro = useStore(pro, p => p.pro);
  const today = useStore(progress, () => puzzlesToday());
  useEffect(() => { if (all) pick(); }, [all, theme, difficulty, isPro]);
  function pick() {
    if (!permitsNew('puzzles')) { setLimited(true); return; }
    setLimited(false);
    // For you opens one puzzle by name; the ones after it are chosen as usual.
    const next = (!puzzle && first && all.find(p => p.id === first)) || nextPuzzle(all, { difficulty, theme, excluding: puzzle ? [puzzle.id] : [] });
    setPuzzle(next); setResult(null);
    if (next) notePuzzle(next.id);
  }
  const player = usePuzzle(puzzle, {
    onResolved: outcome => {
      const { bonus } = recordPuzzle(puzzle, { clean: outcome.clean, assisted: outcome.assisted, completed: outcome.completed ?? true });
      setResult(outcome);
      if (bonus) openDialog(() => html`<${GoalDone} />`);
    },
  });
  const title = sessionTitle(theme);
  if (error) return html`<div class="page"><${TitleBar} title=${title} backTo="/learn/puzzles" /><p class="empty">Puzzles couldn’t load. Check your connection and try again.</p></div>`;
  if (limited) return html`<${LimitPage} kind="puzzles" title=${theme ? title : 'Puzzles'} onClose=${() => go('/learn/puzzles')} />`;
  if (!all || !player) return html`<div class="page"><${TitleBar} title=${title} backTo="/learn/puzzles" /><div class="spinner" style="margin:60px auto"></div></div>`;
  const intro = player.message ?? { title: `${player.side === 'w' ? 'White' : 'Black'} to move`, text: introduction(puzzle, theme) ?? 'Find the best move.' };
  const options = html`<button class="btn small quiet" onClick=${() => openDialog(() => html`<${PuzzleOptions} theme=${theme} difficulty=${difficulty}
    onPick=${(t, d) => { setTheme(t); setDifficulty(d); closeDialog(); }} />`)} aria-label="Puzzle options">Options</button>`;
  return html`<${BoardFrame} title=${title} backTo="/learn/puzzles" right=${options}
    board=${html`<${Board} fen=${player.fen} orientation=${player.side} movable=${player.phase === 'play' ? player.side : null}
      onMove=${player.move} lastMove=${player.lastMove} highlights=${player.highlights} arrows=${player.arrows} label="Puzzle board" />`}
    side=${html`<${Coach} title=${intro.title} text=${intro.text} tone=${intro.tone} />
      <div class="card pad row" style="gap:12px">
        <${GoalRing} count=${today.solved} />
        <div class="grow"><strong>${today.solved >= LIMITS.puzzleGoal ? 'Daily goal done' : 'Daily goal'}</strong><div class="small muted">${Math.min(today.solved, LIMITS.puzzleGoal)} of ${LIMITS.puzzleGoal} today</div></div>
      </div>
      <div class="board-actions">
        ${player.phase === 'solved'
          ? html`<button class="btn primary" onClick=${pick}>Next puzzle</button>`
          : html`<button class="btn" onClick=${player.showSolution} disabled=${player.phase !== 'play'}>Solution</button>
            <button class="btn" onClick=${player.showHint} disabled=${player.phase !== 'play' || player.hint >= 2}><span style="width:20px;height:20px">${icons.bulb}</span>Hint</button>
            <button class="btn" onClick=${() => { recordPuzzle(puzzle, { clean: false, completed: false }); pick(); }} disabled=${player.phase !== 'play'}>Skip</button>`}
      </div>`} />`;
}

export function GoalRing({ count, size = 40 }) {
  const parts = Array.from({ length: LIMITS.puzzleGoal }, (_, i) => i < count);
  const p = a => `${20 + 16 * Math.cos(a)} ${20 + 16 * Math.sin(a)}`;
  return html`<svg viewBox="0 0 40 40" width=${size} height=${size} aria-hidden="true">${parts.map((filled, i) => {
    const start = i / 5 * 2 * Math.PI - Math.PI / 2 + 0.1, end = (i + 1) / 5 * 2 * Math.PI - Math.PI / 2 - 0.1;
    return html`<path d=${`M${p(start)} A16 16 0 0 1 ${p(end)}`} stroke=${filled ? 'var(--progress)' : 'var(--line)'} stroke-width="5" fill="none" stroke-linecap="round" />`;
  })}<text x="20" y="24.5" text-anchor="middle" font-size="12" font-weight="600" fill="currentColor">${Math.min(count, 5)}</text></svg>`;
}

function GoalDone() {
  return html`<div class="stack" style="text-align:center;align-items:center">
    <${GoalRing} count=${5} size=${84} />
    <h2>Daily goal done</h2>
    <p class="muted">5 of 5 puzzles</p>
    <div class="card pad" style="width:100%"><strong style="font-size:24px;color:var(--primary)">+3</strong><div>3 more lessons today</div><div class="small muted">and 1 more game review</div></div>
    <button class="btn primary wide" onClick=${closeDialog}>Keep solving</button>
  </div>`;
}

function PuzzleOptions({ theme, difficulty, onPick }) {
  const [t, setT] = useState(theme);
  const [d, setD] = useState(difficulty);
  const { data: all } = useData('./data/puzzles.json');
  const counts = useMemo(() => {
    const result = {};
    for (const p of all ?? []) for (const name of p.themes) result[name] = (result[name] ?? 0) + 1;
    return result;
  }, [all]);
  return html`<div class="stack">
    <h2>Puzzles</h2>
    <div class="segmented" role="group" aria-label="Difficulty">${['Adaptive', 'Easy', 'Medium', 'Hard', 'Expert'].map(name => html`<button aria-pressed=${d === name} onClick=${() => setD(name)}>${name}</button>`)}</div>
    <div class="chips">
      <button class=${cx('chip', !t && 'on')} onClick=${() => setT(null)}>Any pattern</button>
      ${PATTERNS.filter(([id]) => counts[id]).map(([id, name]) => html`<button class=${cx('chip', t === id && 'on')} onClick=${() => setT(id)}>${name}</button>`)}
    </div>
    <button class="btn primary wide" onClick=${() => onPick(t, d)}>Start</button>
  </div>`;
}

// Puzzle Rush: 60 seconds, one try per puzzle, each one harder than the last.
const DURATION = 60;
export function RushPage() {
  const { data: all } = useData('./data/puzzles.json');
  const state = useStore(progress);
  const [phase, setPhase] = useState('ready'); // ready | countdown | running | finished
  const [count, setCount] = useState(3);
  const [remaining, setRemaining] = useState(DURATION);
  const [puzzle, setPuzzle] = useState(null);
  const [entries, setEntries] = useState([]);
  const [round, setRound] = useState(null);
  const run = useRef(null);
  const [review, setReview] = useState(null);
  const [limited, setLimited] = useState(false);

  const correct = entries.filter(e => e.outcome === 'Solved').length;
  const missed = entries.filter(e => e.outcome === 'Missed').length;

  function start() {
    if (!permitsNew('rush')) { setLimited(true); return; }
    run.current = { deadline: 0, pausedAt: 0, seen: new Set(), solving: 0, startedAt: 0, correct: 0, entries: [], over: false };
    setEntries([]); setRound(null); setRemaining(DURATION); setCount(3); setPhase('countdown');
  }
  useEffect(() => {
    if (phase !== 'countdown') return;
    if (count === 0) { run.current.deadline = performance.now() + DURATION * 1000; setPhase('running'); next(); return; }
    const id = setTimeout(() => setCount(count - 1), 1000);
    return () => clearTimeout(id);
  }, [phase, count]);
  useEffect(() => {
    if (phase !== 'running') return;
    const id = setInterval(() => {
      const r = run.current;
      const now = r.pausedAt || performance.now();
      const left = Math.max(0, Math.ceil((r.deadline - now) / 1000));
      setRemaining(left);
      if (now >= r.deadline) end('Time’s up');
    }, 100);
    return () => clearInterval(id);
  }, [phase]);
  function pause() { if (!run.current.pausedAt) run.current.pausedAt = performance.now(); }
  function resume() {
    const r = run.current;
    if (!r.pausedAt) return;
    const gap = performance.now() - r.pausedAt;
    r.deadline += gap; if (r.startedAt) r.startedAt += gap; r.pausedAt = 0;
  }
  function next() {
    const r = run.current;
    const recent = new Set(progress.get().rush.recent);
    const available = all.filter(p => !r.seen.has(p.id));
    const fresh = available.filter(p => !recent.has(p.id));
    const target = 500 + r.correct * 100;
    const near = fresh.filter(p => Math.abs(p.rating - target) < 200);
    const chosen = near.length ? near[Math.floor(Math.random() * near.length)] : fresh.sort((a, b) => Math.abs(a.rating - target) - Math.abs(b.rating - target))[0];
    if (!chosen) { end('All puzzles completed'); return; }
    r.seen.add(chosen.id);
    notePuzzle(chosen.id, { rush: true });
    r.entries = [...r.entries, { id: chosen.id, outcome: 'Unfinished' }];
    setEntries(r.entries);
    setPuzzle(chosen);
    resume();
    r.startedAt = performance.now();
  }
  function end(message) {
    const r = run.current;
    if (!r || r.over) return;
    r.over = true;
    const list = r.entries;
    const finished = { id: crypto.randomUUID(), date: new Date().toISOString(), correct: list.filter(e => e.outcome === 'Solved').length,
      missed: list.filter(e => e.outcome === 'Missed').length, solvingSeconds: Math.round(r.solving * 10) / 10, puzzles: list };
    const before = rushRounds(), best = rushBest();
    const shown = { ...finished, ending: message, isNewBest: finished.correct > best, first: before.length === 0, encouragement: encouragement(before, finished) };
    if (list.length) finishRush(finished);
    setRound(shown);
    setPhase('finished');
  }
  const player = usePuzzle(phase === 'running' || phase === 'finished' ? puzzle : null, {
    single: true,
    onResolved: async outcome => {
      const r = run.current;
      pause();
      if (outcome.solved) { r.correct++; r.solving += (performance.now() - r.startedAt) / 1000; }
      r.entries = r.entries.map((e, i) => i === r.entries.length - 1 ? { ...e, outcome: outcome.solved ? 'Solved' : 'Missed' } : e);
      setEntries(r.entries);
      await wait(outcome.solved ? 460 : 650 * outcome.remaining + 500);
      if (!r.over) next();
    },
  });

  if (limited) return html`<${LimitPage} kind="rush" title="Puzzle Rush" onClose=${() => setLimited(false)} />`;
  if (review) return html`<${RushReview} all=${all} entries=${review.entries ?? review} start=${review.start ?? 0} onClose=${() => setReview(null)} />`;
  if (phase === 'ready' || phase === 'countdown') {
    const rounds = rushRounds();
    return html`<div class="page">
      <${TitleBar} title="Puzzle Rush" backTo="/learn" />
      <div class="rush-ready">
        <div class="rush-clock"><span>${phase === 'countdown' ? count : DURATION}</span></div>
        <p class="muted">${phase === 'countdown' ? 'Get ready' : 'Solve as many as you can in 60 seconds. One try each; they get harder as you go.'}</p>
        <button class="btn primary wide" onClick=${start} disabled=${!all || phase === 'countdown'}>${all ? 'Start' : 'Loading…'}</button>
        ${rounds.length ? html`<div class="stat-grid" style="margin-top:18px">
          <div class="stat"><b>${rushBest()}</b><span>Best</span></div>
          <div class="stat"><b>${rounds.length}</b><span>${rounds.length === 1 ? 'Round' : 'Rounds'}</span></div>
          ${average(rounds) ? html`<div class="stat"><b>${average(rounds).toFixed(1)}s</b><span>Average solve</span></div>` : null}
        </div>` : null}
      </div>
      ${rounds.length ? html`<div class="section"><div class="section-head"><h2>Recent rounds</h2></div><div class="card list">
        ${rounds.slice(-10).reverse().map(r => html`<button onClick=${() => r.puzzles?.length && setReview(r.puzzles)}>
          <div class="grow"><strong>${plural(r.correct, 'solved', 'solved')}</strong><div class="small muted">${new Date(r.date).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}${r.missed ? ` · ${r.missed} missed` : ''}</div></div>${icons.next && html`<span class="chev">${icons.chevron}</span>`}</button>`)}
      </div></div>` : null}
    </div>`;
  }
  if (phase === 'finished' && round) {
    const decided = round.puzzles.filter(e => e.outcome !== 'Unfinished');
    const misses = round.puzzles.filter(e => e.outcome === 'Missed');
    const longest = round.puzzles.reduce((c, e) => { const run = e.outcome === 'Solved' ? c.run + 1 : e.outcome === 'Missed' ? 0 : c.run; return { run, best: Math.max(c.best, run) }; }, { run: 0, best: 0 }).best;
    const accuracyText = round.correct + round.missed ? Math.round(round.correct / (round.correct + round.missed) * 100) + '%' : '—';
    const per = round.correct ? (round.solvingSeconds / round.correct).toFixed(1) + ' s' : '—';
    const shownCards = misses.length ? misses : decided;
    const reviewFrom = id => setReview({ entries: round.puzzles, start: Math.max(0, decided.findIndex(e => e.id === id)) });
    return html`<div class="page">
      <${TitleBar} title="Puzzle Rush" backTo="/learn" />
      <div class="card pad rush-result">
        ${round.isNewBest ? html`<span class="record-pill">🏆 New best</span>` : html`<strong class="rush-ending">${round.ending === 'Time’s up' ? 'Time’s up' : 'Round ended'}</strong>`}
        <div class="rush-score">${round.correct}</div>
        <p class="small muted" style="margin-top:-6px">solved in ${DURATION} seconds</p>
        <div class="stat-grid"><div class="stat"><b>${accuracyText}</b><span>Accuracy</span></div><div class="stat"><b>${longest}</b><span>Longest run</span></div><div class="stat"><b>${per}</b><span>Per puzzle</span></div></div>
        ${round.isNewBest ? html`<p class="small muted">${round.first ? 'Your first personal best.' : 'New personal best.'}</p>` : round.encouragement ? html`<p class="small muted">${round.encouragement}</p>` : null}
        ${!['Time’s up', 'Round ended'].includes(round.ending) ? html`<p class="small muted">${round.ending}</p>` : null}
      </div>
      ${decided.length ? html`<div class="section">
        <div class="section-head spread"><h2>${misses.length === 0 ? 'No misses' : misses.length === 1 ? 'Fix this one' : `Fix these ${misses.length}`}</h2>
          <button class="btn small quiet" aria-label="Review all puzzles" onClick=${() => setReview({ entries: round.puzzles, start: 0 })}>Review ›</button></div>
        <div class="rush-cards">${shownCards.map(e => { const p = all.find(x => x.id === e.id); return p ? html`<button class="card rush-card" onClick=${() => reviewFrom(e.id)}>
          <${Thumb} fen=${p.fen} orientation=${p.fen.split(' ')[1]} /><strong>Puzzle ${round.puzzles.findIndex(x => x.id === e.id) + 1}</strong><span class="tiny muted">Rating ${p.rating.toLocaleString()}</span></button>` : null; })}</div>
      </div>` : null}
      <button class="btn primary wide section" onClick=${start}>Play again</button>
    </div>`;
  }
  if (!player) return null;
  const left = remaining / DURATION;
  return html`<${BoardFrame} title="Puzzle Rush" backTo="/learn"
    board=${html`<${Board} fen=${player.fen} orientation=${player.side} movable=${player.phase === 'play' ? player.side : null} onMove=${player.move} lastMove=${player.lastMove} label="Puzzle Rush board" />`}
    side=${html`<div class="card pad stack" style="gap:10px">
        <div class="spread"><strong style="font-size:28px;font-variant-numeric:tabular-nums">0:${String(remaining).padStart(2, '0')}</strong><span class="small muted">Puzzle ${entries.length}</span></div>
        <div class="progress"><i style=${`width:${left * 100}%;background:${remaining <= 10 ? 'var(--bad)' : 'var(--progress)'}`}></i></div>
        <div class="spread"><span><b style="color:var(--good)">${correct}</b> solved</span><span><b style="color:var(--bad)">${missed}</b> missed</span></div>
      </div>
      <${Coach} title=${player.message?.title ?? `${player.side === 'w' ? 'White' : 'Black'} to move`} text=${player.message?.text ?? null} tone=${player.message?.tone} />
      <div class="board-actions"><button class="btn" onClick=${() => end('Round ended')}>End round</button></div>`} />`;
}

function average(rounds) {
  const recent = rounds.slice(-10), solved = recent.reduce((s, r) => s + r.correct, 0);
  return solved ? recent.reduce((s, r) => s + r.solvingSeconds, 0) / solved : null;
}
function accuracy(rounds) {
  const recent = rounds.slice(-10), attempts = recent.reduce((s, r) => s + r.correct + r.missed, 0);
  return attempts ? recent.reduce((s, r) => s + r.correct, 0) / attempts : null;
}
function encouragement(rounds, round) {
  if (round.correct <= 0) return null;
  const after = [...rounds, round];
  const lines = [];
  const a0 = average(rounds), a1 = average(after);
  if (a0 && a1 && Math.round(a0 * 10) > Math.round(a1 * 10)) lines.push(`Your average solve is down to ${a1.toFixed(1)} seconds.`);
  const c0 = accuracy(rounds), c1 = accuracy(after);
  if (c0 != null && c1 != null && Math.round(c0 * 100) < Math.round(c1 * 100)) lines.push(`Accuracy is up to ${Math.round(c1 * 100)}%.`);
  return lines.length ? lines.join(' ') : null;
}

function RushReview({ all, entries, start = 0, keepAll = false, onClose }) {
  const list = keepAll ? entries : entries.filter(e => e.outcome !== 'Unfinished');
  const [index, setIndex] = useState(start);
  const entry = list[index];
  const puzzle = all.find(p => p.id === entry?.id);
  const [ply, setPly] = useState(0);
  useEffect(() => setPly(0), [index]);
  if (!puzzle) return html`<div class="page"><${TitleBar} title="Review" /><button class="btn" onClick=${onClose}>Done</button></div>`;
  const game = replay(puzzle.fen, puzzle.line.slice(0, ply));
  return html`<${BoardFrame} title=${list.length > 1 ? `${index + 1} of ${list.length}` : 'Puzzle review'} right=${html`<button class="btn small quiet" onClick=${onClose}>Done</button>`}
    board=${html`<${Board} fen=${game.fen()} orientation=${puzzle.fen.split(' ')[1]} lastMove=${ply ? puzzle.line[ply - 1] : puzzle.setup?.move} />`}
    side=${html`<${Coach} title=${entry.outcome} text=${`The answer: ${sanOf(puzzle.fen, puzzle.line[0])}.`} tone=${entry.outcome === 'Solved' ? 'good' : entry.outcome === 'Missed' ? 'bad' : null} />
      <div class="board-actions">
        <button class="btn" onClick=${() => setPly(Math.max(0, ply - 1))} disabled=${ply === 0} aria-label="Previous move">${icons.prev}</button>
        <button class="btn" onClick=${() => setPly(Math.min(puzzle.line.length, ply + 1))} disabled=${ply >= puzzle.line.length} aria-label="Next move">${icons.next}</button>
      </div>
      ${list.length > 1 ? html`<div class="board-actions">
        <button class="btn" onClick=${() => setIndex(index - 1)} disabled=${index === 0}>Previous puzzle</button>
        <button class="btn" onClick=${() => setIndex(index + 1)} disabled=${index >= list.length - 1}>Next puzzle</button>
      </div>` : null}`} />`;
}

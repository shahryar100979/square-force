import { html, useState, useEffect, useRef, useMemo, useData, useStore, cx, wait, plural, createContext, useContext } from './lib.js';
import { Board, Thumb } from './board.js';
import { Chess, START, replay, applyUci, sanLine, positionKey, outcome, outcomeReason, materialBalance, PIECE_NAMES, sanOf } from './chess.js';
import { TitleBar, Coach, icons, chevron, go, route as page, openDialog, closeDialog } from './ui.js';
import { lessons as lessonProgress, startLesson, finishLesson, watchedLesson, recallLesson, open as openAllowance, permits, openingRecord, chooseOpeningSide, completeOpeningRoute } from './progress.js';
import { games } from './games.js';
import { LimitPage } from './limits.js';
import { lessonSide, PHASES } from './learn.js';

const REPLY_MS = 650;

export function LessonPage({ id }) {
  // An opening from the player's own games comes with the side they play.
  const side = useStore(page).query.side;
  const { data: list, error } = useData('./data/lessons.json');
  const { data: alternatives } = useData('./data/alternatives.json');
  const [allowed, setAllowed] = useState(null);
  const [trying, setTrying] = useState(false);
  const [round, setRound] = useState(0);
  const lesson = list?.find(l => l.id === id);
  useEffect(() => {
    if (!lesson) return;
    setAllowed(permits('lessons', lesson.id, { basics: lesson.phase === 'Fundamentals' }));
  }, [lesson?.id]);
  if (error) return html`<div class="page"><${TitleBar} title="Lesson" backTo="/learn" /><p class="empty">This lesson couldn’t open. Check your connection and try again.</p></div>`;
  if (!list) return html`<div class="page"><${TitleBar} title="Lesson" backTo="/learn" /></div>`;
  if (!lesson) return html`<div class="page"><${TitleBar} title="Lesson" backTo="/learn" /><p class="empty">This lesson isn’t available.</p></div>`;
  if (allowed === false) return html`<${LimitPage} kind="lessons" title=${lesson.title} onClose=${() => go('/learn')} />`;
  if (allowed === null) return null;
  const index = list.indexOf(lesson);
  const next = list.slice(index + 1).find(l => l.phase === lesson.phase) ?? null;
  const backTo = side ? '/foryou/openings' : '/learn/phase/' + lesson.phase;
  // As in the apps, opening a lesson spends nothing: the learner's first move starts it.
  const spend = () => {
    if (!openAllowance('lessons', lesson.id, { basics: lesson.phase === 'Fundamentals' })) { setAllowed(false); return false; }
    startLesson(lesson.id);
    return true;
  };
  return html`<${SpendContext.Provider} value=${spend}>${lessonBody()}<//>`;
  function lessonBody() {
  if (lesson.phase === 'Opening') return html`<${OpeningLesson} key=${lesson.id} lesson=${lesson} known=${side} next=${next} backTo=${backTo} alternatives=${alternatives ?? {}} />`;
  const onTry = canRecall(lesson) && !lessonProgress.get().recalled?.[lesson.id] ? () => setTrying(true) : null;
  if (trying) return lesson.recall
    ? html`<${TaskLesson} key=${'recall-' + lesson.id} lesson=${lesson} tasks=${[lesson.recall]} recall=${true} next=${next} backTo=${backTo} onBack=${() => setTrying(false)} />`
    : html`<${LineRecall} key=${'recall-' + lesson.id} lesson=${lesson} next=${next} backTo=${backTo} alternatives=${alternatives ?? {}} onBack=${() => setTrying(false)} />`;
  return lesson.tasks
    ? html`<${TaskLesson} key=${lesson.id + round} lesson=${lesson} next=${next} backTo=${backTo} onTry=${onTry} onRestart=${() => setRound(round + 1)} />`
    : html`<${LineLesson} key=${lesson.id + round} lesson=${lesson} next=${next} backTo=${backTo} alternatives=${alternatives ?? {}} onTry=${onTry} onRestart=${() => setRound(round + 1)} />`;
  }
}
const SpendContext = createContext(() => true);
/** Spends today's lesson at the learner's first move on this board; false when today's lessons are used. */
function useFirstMove() {
  const spend = useContext(SpendContext);
  const spent = useRef(false);
  return () => { if (spent.current) return true; spent.current = spend(); return spent.current; };
}

// "Try alone", as on iPhone: once a lesson is finished the first time, the learner answers one position without
// the lesson's help: its own recall task, or a move of their side from the lesson's line.
function recallPlies(lesson) {
  const line = lesson.example ?? [];
  if (!line.length) return [];
  const first = lesson.fen.split(' ')[1] === lessonSide(lesson) ? 0 : 1;
  const available = [];
  for (let ply = first; ply < line.length; ply += 2) available.push(ply);
  return lesson.recallPlies ? lesson.recallPlies.filter(p => available.includes(p)) : available;
}
export const canRecall = lesson => Boolean(lesson.recall) || recallPlies(lesson).length > 0;

function RecallDone({ lesson, next, backTo, fen, orientation, text, onBack }) {
  return html`<${BoardFrame} title="Try alone" backTo=${backTo}
    board=${html`<${Board} fen=${fen} orientation=${orientation} label=${lesson.title + ' board'} />`}
    side=${html`<${Coach} title="Practice finished" text=${text} tone="good" />
      <div class="board-actions"><button class="btn" onClick=${onBack}>Back to lesson</button>
      ${next ? html`<a class="btn primary" href=${'#/learn/lesson/' + next.id}>Next lesson</a>` : html`<a class="btn primary" href=${'#' + backTo}>Done</a>`}</div>`} />`;
}

function LineRecall({ lesson, next, backTo, alternatives, onBack }) {
  const line = lesson.example;
  const [ply] = useState(() => { const plies = recallPlies(lesson); return plies[Math.floor(Math.random() * plies.length)]; });
  const root = replay(lesson.fen, line.slice(0, ply));
  const before = root.fen(), expected = line[ply], side = root.turn();
  const [shown, setShown] = useState(null); // a wrong move shown for a moment
  const [solved, setSolved] = useState(null);
  const [hint, setHint] = useState(0);
  const [assisted, setAssisted] = useState(false);
  const [coach, setCoach] = useState({ title: lesson.title, text: 'Recall the next move from this lesson.' });
  const firstMove = useFirstMove();
  async function move(uci) {
    if (solved || shown || !firstMove()) return;
    const after = replay(before, [uci]);
    if (uci === expected || (uci.length === 4 && expected.startsWith(uci)) || (alternatives[positionKey(before)] ?? []).includes(uci) || after.isCheckmate()) {
      setSolved(uci);
      recallLesson(lesson.id, assisted || hint > 0);
      setCoach({ title: 'Correct', text: after.isCheckmate() ? 'Checkmate. The king is attacked and has no legal escape.' : uci === expected || expected.startsWith(uci) ? lesson.exampleNotes?.[String(ply + 1)] ?? 'You recalled this move from the lesson.' : `${sanOf(before, uci)} works here too. The lesson played ${sanOf(before, expected)}.`, tone: 'good' });
      return;
    }
    setShown(uci); setAssisted(true);
    setCoach({ title: 'Not this one', text: 'Look again and try another move.', tone: 'bad' });
    await wait(1100);
    setShown(null);
  }
  if (solved && coach.title === 'Done') return html`<${RecallDone} lesson=${lesson} next=${next} backTo=${backTo} fen=${replay(before, [solved]).fen()} orientation=${side} text="Review the lesson or continue learning." onBack=${onBack} />`;
  const fen = solved ? replay(before, [solved]).fen() : shown ? replay(before, [shown]).fen() : before;
  const arrows = hint >= 2 && !solved && !shown ? [{ from: expected.slice(0, 2), to: expected.slice(2, 4), color: 'hint' }] : [];
  const highlights = hint === 1 && !solved && !shown ? { [expected.slice(0, 2)]: 'rgba(242, 169, 59, 0.55)' } : {};
  return html`<${BoardFrame} title="Try alone" backTo=${backTo}
    board=${html`<${Board} fen=${fen} orientation=${side} movable=${solved || shown ? null : side} onMove=${move}
      lastMove=${solved ?? shown ?? line[ply - 1] ?? null} arrows=${arrows} highlights=${highlights} label=${lesson.title + ' board'} />`}
    side=${html`<${Coach} title=${coach.title} text=${coach.text} tone=${coach.tone} />
      <div class="board-actions">
        ${solved ? html`<button class="btn primary" onClick=${() => setCoach({ title: 'Done' })}>Continue</button>`
          : html`<button class="btn" onClick=${() => setHint(h => Math.min(2, h + 1))} disabled=${hint >= 2 || shown}><span style="width:20px;height:20px">${icons.bulb}</span>Hint</button>`}
      </div>
      <p class="tiny muted" style="text-align:center">${PHASES.find(p => p.id === lesson.phase)?.title} · ${lesson.category}</p>`} />`;
}

/** The frame every board page shares: the board, then the coach and controls in fixed slots. */
const restartButton = onRestart => onRestart ? html`<button class="icon-btn" aria-label="Restart lesson" title="Restart lesson" onClick=${onRestart}>${icons.undo}</button>` : null;

export function BoardFrame({ title, backTo, board, side, right }) {
  return html`<div class="page wide">
    <${TitleBar} title=${title} backTo=${backTo} right=${right} />
    <div class="board-page">
      <div class="board-wrap">${board}</div>
      <div class="board-side">${side}</div>
    </div>
  </div>`;
}

export function MoveStrip({ root, moves, ply = moves.length, onSelect, grades }) {
  const sans = useMemo(() => sanLine(root, moves), [root, moves.join(' ')]);
  const ref = useRef(null);
  const whiteFirst = root.split(' ')[1] === 'w';
  const startNumber = +root.split(' ')[5] || 1;
  useEffect(() => { ref.current?.querySelector('[aria-current=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, [ply]);
  if (!sans.length) return html`<div class="card moves" ref=${ref} style="min-height:44px"><span class="muted small">No moves yet</span></div>`;
  return html`<div class="card moves" ref=${ref}>
    ${sans.map((san, i) => {
      const white = (i % 2 === 0) === whiteFirst;
      const number = startNumber + Math.floor((i + (whiteFirst ? 0 : 1)) / 2);
      const grade = grades?.[i + 1];
      return html`${white || i === 0 ? html`<span class="num">${number}.${white ? '' : '..'}</span>` : null}
        <button aria-current=${ply === i + 1} onClick=${() => onSelect?.(i + 1)} disabled=${!onSelect}>
          ${grade ? html`<span class="grade-dot" style=${`background:${gradeColor(grade.label)}`}></span>` : null}${san}</button>`;
    })}
  </div>`;
}
import { GRADE_COLORS } from './board.js';
function gradeColor(label) { return GRADE_COLORS[label] ?? '#999'; }

function LineLesson({ lesson, next, backTo, alternatives, onTry, onRestart, context, right, onComplete, doneActions }) {
  const root = lesson.fen, line = lesson.example ?? [], side = lessonSide(lesson);
  const [ply, setPly] = useState(0);
  const [temp, setTemp] = useState(null); // a move shown for a moment: {move, kind}
  const [coach, setCoach] = useState({ title: null, text: lesson.focus });
  const [hint, setHint] = useState(false);
  const [misses, setMisses] = useState(0);
  const [playing, setPlaying] = useState(false);
  const watched = useRef(false);
  const done = ply >= line.length;
  const turnAt = p => replay(root, line.slice(0, p)).turn();
  const learnerTurn = !done && turnAt(ply) === side;
  const fen = useMemo(() => {
    const game = replay(root, line.slice(0, ply));
    if (temp) applyUci(game, temp.move);
    return game.fen();
  }, [ply, temp]);
  const note = p => lesson.exampleNotes?.[String(p)] ?? null;

  const firstMove = useFirstMove();
  // The other side's moves play by themselves.
  useEffect(() => {
    if (done || learnerTurn || temp) return;
    const timer = setTimeout(() => {
      setPly(p => p + 1);
      setCoach({ title: ply + 1 >= line.length ? null : 'Your move', text: note(ply + 1) ?? (ply === 0 ? lesson.focus : null) });
    }, ply === 0 ? 900 : REPLY_MS);
    return () => clearTimeout(timer);
  }, [ply, temp, done]);
  useEffect(() => {
    if (!done) return;
    if (!watched.current) (onComplete ?? (() => finishLesson(lesson.id)))(); else watchedLesson(lesson.id);
    setCoach({ title: watched.current ? 'Solution shown' : onComplete ? 'Line complete' : 'Lesson complete',
      text: note(line.length) ?? (watched.current ? 'Play it yourself to finish the lesson.' : lesson.conclusion ?? 'Well played.'), tone: 'good' });
  }, [done]);
  // A watched solution plays the rest of the line, one move at a time.
  useEffect(() => {
    if (!playing || done) return;
    const timer = setTimeout(() => setPly(p => p + 1), 750);
    return () => clearTimeout(timer);
  }, [playing, ply]);

  async function move(uci) {
    if (!learnerTurn || temp || playing || !firstMove()) return;
    const expected = line[ply];
    const before = replay(root, line.slice(0, ply)).fen();
    if (uci === expected || (uci.length === 4 && expected.startsWith(uci))) {
      setHint(false); setMisses(0);
      setPly(ply + 1);
      setCoach({ title: 'Correct', text: note(ply + 1), tone: 'good' });
      return;
    }
    if ((alternatives[positionKey(before)] ?? []).includes(uci)) {
      setTemp({ move: uci });
      setCoach({ title: 'Also strong', text: `${sanOf(before, uci)} works here too. The lesson continues with ${sanOf(before, expected)}.`, tone: 'good' });
      await wait(1600);
      setTemp(null); setPly(ply + 1);
      return;
    }
    setTemp({ move: uci });
    const tries = misses + 1;
    setMisses(tries);
    setCoach({ title: 'Not this one', text: tries >= 2 ? 'Follow the arrow to see the idea.' : 'Look again and try another move.', tone: 'bad' });
    await wait(900);
    setTemp(null);
    if (tries >= 2) setHint(true);
  }

  const arrows = hint && learnerTurn && !temp ? [{ from: line[ply].slice(0, 2), to: line[ply].slice(2, 4), color: 'hint' }] : [];
  const lastMove = temp ? temp.move : ply ? line[ply - 1] : null;
  const again = () => { watched.current = false; setPly(0); setPlaying(false); setCoach({ title: null, text: lesson.focus }); };
  const actions = done && doneActions ? doneActions({ again, watched: watched.current })
    : done
    ? html`<div class="board-actions">
        <button class="btn" onClick=${again}>Again</button>
        ${onTry && !watched.current ? html`<button class="btn primary" onClick=${onTry}>Try alone</button>`
          : next ? html`<a class="btn primary" href=${'#/learn/lesson/' + next.id}>Next lesson</a>` : html`<a class="btn primary" href=${'#' + backTo}>Done</a>`}
      </div>`
    : html`<div class="board-actions">
        <button class="btn" onClick=${() => setHint(true)} disabled=${!learnerTurn || hint}><span style="width:20px;height:20px">${icons.bulb}</span>Hint</button>
        <button class="btn" onClick=${() => { watched.current = true; setPlaying(true); }} disabled=${playing}>Solution</button>
      </div>`;
  return html`<${BoardFrame} title=${lesson.title} backTo=${backTo} right=${right ?? restartButton(onRestart)}
    board=${html`<div style="position:relative"><${Board} fen=${fen} orientation=${side} movable=${learnerTurn && !temp && !playing ? side : null}
      onMove=${move} lastMove=${lastMove} arrows=${arrows} label=${lesson.title + ' board'} />
      ${!learnerTurn && !done ? html`<span class="turn-note">${turnAt(ply) === 'w' ? 'White' : 'Black'} to move</span>` : null}</div>`}
    side=${html`${context}<${Coach} title=${coach.title} text=${coach.text} tone=${coach.tone} />
      <${MoveStrip} root=${root} moves=${line.slice(0, ply)} />
      ${actions}
      <p class="tiny muted" style="text-align:center">${PHASES.find(p => p.id === lesson.phase)?.title} · ${lesson.category}</p>`} />`;
}

// Basics: short tasks, each with one goal checked by the rules.
const PIECE_LETTERS = { P: 'pawn', N: 'knight', B: 'bishop', R: 'rook', Q: 'queen', K: 'king' };
function checkTask(task, before, move, after, reply) {
  const piece = before.get(move.from);
  const letter = piece ? piece.type.toUpperCase() : '';
  const wanted = task.piece?.toUpperCase();
  const geometry = ['row', 'column', 'diagonal', 'move', 'capture', 'pawnStep', 'pawnDouble', 'reach', 'enPassant', 'promote', 'promoteTo', 'notation'];
  if (wanted && geometry.includes(task.goal) && letter !== wanted) return { ok: false, text: `Move your ${PIECE_LETTERS[wanted] ?? 'piece'}.` };
  const fx = move.from.charCodeAt(0), fy = +move.from[1], tx = move.to.charCodeAt(0), ty = +move.to[1];
  const final = reply ?? after;
  const resultText = game => {
    if (game.isCheckmate()) return 'Checkmate. The king is attacked and has no legal escape.';
    if (game.isStalemate()) return 'Stalemate: the king is not in check and has no legal move. The game is drawn.';
    if (game.isInsufficientMaterial()) return 'Neither side has enough material for checkmate: a draw.';
    return null;
  };
  switch (task.goal) {
    case 'row': return { ok: fy === ty, text: 'Stay on the same row.' };
    case 'column': return { ok: fx === tx, text: 'Stay in the same column.' };
    case 'diagonal': return { ok: Math.abs(fx - tx) === Math.abs(fy - ty), text: 'Move along a diagonal.' };
    case 'move': return { ok: true };
    case 'capture': return { ok: Boolean(move.captured), text: 'Capture a piece: land on its square.' };
    case 'pawnStep': return { ok: Math.abs(ty - fy) === 1 && fx === tx, text: 'Move the pawn one square forward.' };
    case 'pawnDouble': return { ok: Math.abs(ty - fy) === 2, text: 'Move the pawn two squares forward.' };
    case 'reach': return { ok: move.to === task.arg, text: task.prompt };
    case 'escapeCheck': return { ok: before.inCheck() && letter === 'K', text: 'Move your king out of check.' };
    case 'blockCheck': return { ok: before.inCheck() && letter !== 'K' && !move.captured, text: 'Put a piece between the checking piece and your king.' };
    case 'captureChecker': return { ok: before.inCheck() && Boolean(move.captured) && letter !== 'K', text: 'Capture the piece that gives check.' };
    case 'promote': case 'avoidPromotionDraw': {
      if (!move.promotion) return { ok: false, text: task.prompt };
      if (task.goal === 'avoidPromotionDraw' && outcome(after)) return { ok: false, text: resultText(after) ?? 'This promotion ends the game in a draw.' };
      return { ok: true };
    }
    case 'promoteTo': return { ok: Boolean(move.promotion) && task.arg.includes(move.promotion), text: resultText(after) ?? 'Your new piece changes the threats. Check their reply before continuing.' };
    case 'enPassant': return { ok: move.flags.includes('e'), text: 'Capture en passant: land on the square the pawn passed.' };
    case 'check': return { ok: after.inCheck(), text: after.isCheckmate() ? 'Checkmate.' : 'The king is not in check.' };
    case 'notation': return { ok: move.san === task.arg, text: `Played ${move.san}. This task asks for ${task.arg}.` };
    case 'gainMaterial': {
      const sign = before.turn() === 'w' ? 1 : -1;
      const change = (materialBalance(final.fen()) - materialBalance(before.fen())) * sign;
      return { ok: change > 0, text: change < 0 ? `After their recapture, you lost ${-change} material ${change === -1 ? 'point' : 'points'}. Count both sides of the exchange.` : 'After both captures, you haven’t gained material. Look for an exchange that gains more than it gives up.' };
    }
    case 'outcome': {
      const result = outcome(final), reason = outcomeReason(final);
      const reasons = { 'Insufficient material': 'Not enough material' };
      const ok = result === task.result && reason === (reasons[task.reason] ?? task.reason);
      return { ok, text: resultText(final) ?? `The game continues. ${task.prompt}` };
    }
    case 'claimDraw': {
      if (task.arg === 'Fifty moves') return { ok: +after.fen().split(' ')[4] >= 99, text: 'That move does not make this draw claim available.' };
      return { ok: (reply ?? after).isThreefoldRepetition(), text: 'That move does not make this draw claim available.' };
    }
    default: return { ok: move.from + move.to === task.hint?.slice(0, 4), text: task.prompt };
  }
}

function TaskLesson({ lesson, next, backTo, onTry, onBack, onRestart, tasks = lesson.tasks, recall = false }) {
  const [index, setIndex] = useState(0);
  const [history, setHistory] = useState(null); // {root, moves}
  const [phase, setPhase] = useState('setup'); // setup | move | wrong | solved
  const [coach, setCoach] = useState({});
  const [hint, setHint] = useState(false);
  const [misses, setMisses] = useState(0);
  const [assisted, setAssisted] = useState(false);
  const task = tasks[Math.min(index, tasks.length - 1)];
  const side = task.fen.split(' ')[1];
  const complete = index >= tasks.length;

  const firstMove = useFirstMove();
  useEffect(() => {
    if (complete) return;
    let live = true;
    setHint(false); setMisses(0);
    const setup = task.setup;
    (async () => {
      if (setup?.moves?.length) {
        setPhase('setup');
        setHistory({ root: setup.fen, moves: [] });
        setCoach({ title: recall ? 'Try alone' : index === 0 ? lesson.title : null, text: task.prompt });
        for (let i = 1; i <= setup.moves.length; i++) { await wait(700); if (!live) return; setHistory({ root: setup.fen, moves: setup.moves.slice(0, i) }); }
      } else setHistory({ root: task.fen, moves: [] });
      if (!live) return;
      setPhase('move');
      setCoach({ title: recall ? 'Try alone' : index === 0 && !setup ? lesson.title : 'Your move', text: task.prompt });
    })();
    return () => { live = false; };
  }, [index]);
  useEffect(() => { if (complete) recall ? recallLesson(lesson.id, assisted) : finishLesson(lesson.id); }, [complete]);

  if (complete && recall) return html`<${RecallDone} lesson=${lesson} next=${next} backTo=${backTo} fen=${history ? replay(history.root, history.moves).fen() : task?.fen ?? tasks[0].fen}
    orientation=${tasks[0].fen.split(' ')[1]} text="Review the lesson or continue learning." onBack=${onBack} />`;
  if (complete) {
    const last = tasks[tasks.length - 1];
    return html`<${BoardFrame} title=${lesson.title} backTo=${backTo} right=${restartButton(onRestart)}
      board=${html`<${Board} fen=${history ? replay(history.root, history.moves).fen() : last.fen} orientation=${last.fen.split(' ')[1]} />`}
      side=${html`<${Coach} title="Lesson complete" text=${lesson.focus} tone="good" />
        <div class="board-actions"><button class="btn" onClick=${() => setIndex(0)}>Again</button>
        ${onTry ? html`<button class="btn primary" onClick=${onTry}>Try alone</button>`
          : next ? html`<a class="btn primary" href=${'#/learn/lesson/' + next.id}>Next lesson</a>` : html`<a class="btn primary" href=${'#' + backTo}>Done</a>`}</div>`} />`;
  }

  const game = history ? replay(history.root, history.moves) : new Chess(task.fen);
  async function move(uci) {
    if (phase !== 'move' || !firstMove()) return;
    const before = replay(history.root, history.moves);
    const after = replay(history.root, history.moves);
    const played = applyUci(after, uci);
    let reply = null, replyMove = task.replies?.[uci] ?? (uci === task.hint || !task.replies ? task.reply : null);
    if (!replyMove && task.goal === 'claimDraw' && task.arg !== 'Fifty moves') {
      replyMove = after.moves({ verbose: true }).map(m => m.from + m.to + (m.promotion ?? '')).find(m => { const g = new Chess(); g.loadPgn(after.pgn()); applyUci(g, m); return g.isThreefoldRepetition(); });
    }
    const assessReply = ['gainMaterial', 'outcome', 'claimDraw'].includes(task.goal);
    if (replyMove && assessReply) { reply = new Chess(); reply.loadPgn(after.pgn()); if (!applyUci(reply, replyMove)) reply = null; }
    const verdict = checkTask(task, before, played, after, reply);
    const moves = [...history.moves, uci];
    setHistory({ root: history.root, moves });
    if (verdict.ok) {
      setPhase('solved');
      setCoach({ title: index === tasks.length - 1 ? 'Well done' : 'Correct', text: task.explanation, tone: 'good' });
      setHint(false);
      const extra = [];
      if (replyMove && !outcome(after)) extra.push(replyMove);
      if (task.continuation?.[0] === uci) extra.splice(0, extra.length, ...task.continuation.slice(1));
      let current = moves;
      for (const m of extra) {
        await wait(REPLY_MS);
        const check = replay(history.root, current);
        if (!applyUci(check, m)) break;
        current = [...current, m];
        setHistory({ root: history.root, moves: current });
      }
      return;
    }
    setPhase('wrong');
    setAssisted(true);
    const tries = misses + 1;
    setMisses(tries);
    if (replyMove && !outcome(after)) { await wait(REPLY_MS); setHistory({ root: history.root, moves: [...moves, replyMove] }); }
    setCoach({ title: 'Not quite', text: verdict.text, tone: 'bad' });
    await wait(1400);
    setHistory(h => ({ root: h.root, moves: h.moves.slice(0, history.moves.length) }));
    setPhase('move');
    if (tries >= 2) setHint(true);
  }

  const arrows = hint && phase === 'move' && task.hint ? [{ from: task.hint.slice(0, 2), to: task.hint.slice(2, 4) }] : [];
  const last = history?.moves.length ? history.moves[history.moves.length - 1] : null;
  return html`<${BoardFrame} title=${lesson.title} backTo=${backTo} right=${restartButton(onRestart)}
    board=${html`<${Board} fen=${game.fen()} orientation=${side} movable=${phase === 'move' ? side : null} onMove=${move} lastMove=${last} arrows=${arrows} label=${lesson.title + ' board'} />`}
    side=${html`<${Coach} title=${coach.title} text=${coach.text} tone=${coach.tone} />
      <div class="row" style="justify-content:center;gap:6px" aria-label=${`Step ${index + 1} of ${tasks.length}`}>
        ${tasks.map((_, i) => html`<span style=${`width:${i === index ? 22 : 8}px;height:8px;border-radius:4px;background:${i <= index ? 'var(--primary)' : 'var(--line)'};transition:width .2s`}></span>`)}
      </div>
      <div class="board-actions">
        ${phase === 'solved'
          ? html`<button class="btn primary" onClick=${() => setIndex(index + 1)}>${index === tasks.length - 1 ? 'Finish' : 'Next'}</button>`
          : html`<button class="btn" onClick=${() => { setHint(true); setAssisted(true); }} disabled=${phase !== 'move' || hint || !task.hint}><span style="width:20px;height:20px">${icons.bulb}</span>Hint</button>`}
      </div>`} />`;
}

// ---------- Opening lessons: choose a side, then practise the course's lines, as in the apps ----------

const SIDE_NAME = { w: 'White', b: 'Black' };
const plain = text => text.replace(/’/g, "'");
/** A line's name inside its course: "Italian Game: Two Knights Defense" reads "Two Knights Defense". */
function displayTitle(route, courseTitle) {
  const prefix = courseTitle + ': ';
  const value = plain(route.title).startsWith(plain(prefix)) ? route.title.slice(prefix.length) : route.title;
  return value.endsWith(', Main Line') ? value.slice(0, -11) : value;
}
/** The last part of a book name; the page already says the rest. */
function lineName(name) {
  const at = name.indexOf(': ');
  const variation = at >= 0 ? name.slice(at + 2) : name;
  const parts = variation.split(', ');
  const index = parts.findLastIndex(p => p !== 'Main Line');
  if (index < 0) return variation;
  return index > 0 && parts[index].startsWith('with ') ? parts[index - 1] + ', ' + parts[index] : parts[index];
}
const essentialRoutes = routes => { const core = routes.filter(r => r.core); return core.length ? [...core].sort((a, b) => (a.coreOrder ?? 1e9) - (b.coreOrder ?? 1e9)) : routes; };
/** The order lines are studied in: the essential plans, then the rest; lines related to the current one first. */
function studyOrder(routes, current) {
  const ordered = [...essentialRoutes(routes), ...routes.filter(r => !r.core)];
  const seen = new Set(current ? [current.line.join(' ')] : []);
  const related = current ? ordered.filter(r => r.group === current.group && !!r.adjacent === !!current.adjacent) : [];
  return [...related, ...ordered.filter(r => !r.adjacent), ...ordered.filter(r => r.adjacent)]
    .filter(r => { const key = r.line.join(' '); if (!r.complete || seen.has(key)) return false; seen.add(key); return true; });
}
const THEMES = [['Sacrifice', /\bsacrifice\b/], ['Gambit', /\bgambit\b/], ['Attack', /\b(attack|attacking)\b/], ['Fianchetto', /\bfianchetto\b/]];
const themesOf = title => THEMES.filter(([, re]) => re.test(title.toLowerCase())).map(([name]) => name);
const badgeOf = route => (route.main && !route.adjacent ? 'Main line' : themesOf(route.title)[0] ?? 'Variation');
const LINE_FILTERS = [
  { id: 'all', title: 'All' },
  { id: 'main', title: 'Main lines', test: r => r.main && !r.adjacent },
  { id: 'popular', title: 'Your games', detail: 'Lines you’ve played in your recent saved games.' },
  { id: 'gambits', title: 'Gambits', detail: 'Named gambit variations, including accepted and declined lines.', test: r => themesOf(r.title).includes('Gambit') },
  { id: 'attacks', title: 'Attacks', detail: 'Named attacks and sacrifice variations.', test: r => themesOf(r.title).some(t => t === 'Attack' || t === 'Sacrifice') },
  { id: 'fianchetto', title: 'Fianchetto', detail: 'Variations named for a fianchetto setup.', test: r => themesOf(r.title).includes('Fianchetto') },
];

function OpeningLesson({ lesson, known, next, backTo, alternatives }) {
  const { data: course, error } = useData(`./data/openings/${lesson.id}.json`);
  const value = useStore(lessonProgress);
  const record = openingRecord(lesson.id, value);
  const [side, setSide] = useState(null);
  const [routeID, setRouteID] = useState(null);
  const [round, setRound] = useState(0);
  const starts = !side && course?.routes[known]?.length > 0;
  useEffect(() => { if (starts) begin(known); }, [starts]);
  if (error) return html`<div class="page"><${TitleBar} title=${lesson.title} backTo=${backTo} /><p class="empty">This opening course couldn’t load. Check your connection and try again.</p></div>`;
  if (!course) return html`<div class="page"><${TitleBar} title=${lesson.title} backTo=${backTo} /><div class="spinner" style="margin:40px auto"></div></div>`;
  const finished = color => new Set(record.routes.filter(k => k.startsWith(color + ':')).map(k => k.slice(2)));
  const nextRoute = (color, after) => {
    const done = finished(color), list = course.routes[color] ?? [];
    const lines = new Set(list.filter(r => done.has(r.id)).map(r => r.line.join(' ')));
    return studyOrder(list, after).find(r => !lines.has(r.line.join(' '))) ?? null;
  };
  function begin(color, id) { chooseOpeningSide(lesson.id, color); setSide(color); setRouteID(id ?? (nextRoute(color) ?? course.routes[color]?.find(r => !r.adjacent) ?? course.routes[color]?.[0])?.id); setRound(r => r + 1); }
  if (starts) return null;
  if (!side) return html`<${OpeningStart} lesson=${lesson} course=${course} backTo=${backTo} saved=${record.side} onChoose=${begin} />`;
  const routes = course.routes[side] ?? [];
  const route = routes.find(r => r.id === routeID) ?? routes[0];
  const done = finished(side);
  const other = side === 'w' ? 'b' : 'w';
  const otherRoutes = course.routes[other] ?? [];
  const otherRoute = otherRoutes.find(r => r.id === route.id) ?? otherRoutes.find(r => !r.adjacent);
  const following = nextRoute(side, route);
  const practice = { ...lesson, fen: START, example: route.line, practiceSide: side, focus: route.introduction ?? 'Develop your pieces and respond to their plan.',
    exampleNotes: route.cue && route.cuePly ? { [route.cuePly]: route.cue } : {}, conclusion: route.conclusion };
  const openLines = () => openDialog(() => html`<${OpeningLinePicker} lesson=${lesson} course=${course} side=${side} currentID=${route.id} done=${done}
    onChoose=${id => { closeDialog(); setRouteID(id); setRound(r => r + 1); }} />`);
  const changeSide = () => openDialog(() => html`<div class="stack">
    <h2>Change to ${SIDE_NAME[other]}?</h2>
    <p class="muted">Your current practice is kept. The new side starts from the beginning.</p>
    <div class="board-actions"><button class="btn" onClick=${closeDialog}>Cancel</button>
      <button class="btn primary" onClick=${() => { closeDialog(); begin(other, otherRoute.id); }}>Change side</button></div>
  </div>`);
  const right = html`<button class="icon-btn" aria-label="Restart practice" title="Restart practice" onClick=${() => setRound(r => r + 1)}>${icons.undo}</button>
    ${otherRoute ? html`<button class="icon-btn" aria-label=${`Change to ${SIDE_NAME[other]}`} title=${`Change to ${SIDE_NAME[other]}`} onClick=${changeSide}>${icons.flip}</button>` : null}`;
  const context = html`<button class="card opening-context" onClick=${openLines} aria-label=${`Opening lines: ${route.title}`}>
    <span class="grow"><span class="tiny muted">${SIDE_NAME[side]} · ${plural(done.size, 'line')} studied</span><strong>${lineName(route.title)}</strong></span>${chevron}</button>`;
  const doneActions = ({ again, watched }) => html`<div class="board-actions">
    <button class="btn" onClick=${again}>Again</button>
    ${following ? html`<button class="btn primary" onClick=${() => { setRouteID(following.id); setRound(r => r + 1); }}>Next line</button>`
      : next ? html`<a class="btn primary" href=${'#/learn/lesson/' + next.id}>Next lesson</a>` : html`<a class="btn primary" href=${'#' + backTo}>Done</a>`}
  </div>`;
  return html`<${LineLesson} key=${side + route.id + round} lesson=${practice} next=${next} backTo=${backTo} alternatives=${alternatives}
    context=${context} right=${right} doneActions=${doneActions}
    onComplete=${() => { if (route.complete) completeOpeningRoute(lesson.id, side, route.id, essentialRoutes(routes).map(r => r.id)); }} />`;
}

function OpeningStart({ lesson, course, backTo, saved, onChoose }) {
  return html`<${BoardFrame} title=${lesson.title} backTo=${backTo}
    board=${html`<div class="opening-start-board"><${Board} fen=${START} orientation=${saved ?? 'w'} sound=${false} label=${lesson.title + ' board'} /></div>`}
    side=${html`<div class="card pad opening-start" data-testid="openingChooseSide">
      <h2>Choose your side</h2>
      <div class="side-choices">${['w', 'b'].map(color => {
        const available = (course.routes[color] ?? []).length > 0;
        return html`<button class=${cx('side-choice', saved === color && 'last')} disabled=${!available} aria-label=${'Learn as ' + SIDE_NAME[color]} onClick=${() => onChoose(color)}>
          <span class="glyph" aria-hidden="true">${color === 'w' ? '♔' : '♚'}</span><strong>${SIDE_NAME[color]}</strong>
          ${!available ? html`<span class="tiny muted">${course.unavailable?.[color] ?? 'No lines available'}</span>` : null}
        </button>`;
      })}</div>
    </div>`} />`;
}

function OpeningLinePicker({ lesson, course, side, currentID, done, onChoose }) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const library = useStore(games);
  const all = course.routes[side] ?? [];
  const ordered = [...all.filter(r => r.core && !r.adjacent), ...all.filter(r => !r.core && !r.adjacent), ...all.filter(r => r.adjacent)];
  const q = query.trim().toLowerCase();
  const items = q ? ordered.filter(r => `${r.title} ${r.group ?? ''}`.toLowerCase().includes(q)) : ordered;
  const popularity = useMemo(() => {
    const mine = library.list.filter(g => (g.root ?? START) === START && g.color === side);
    return Object.fromEntries(all.filter(r => !r.adjacent).map(r => [r.id, mine.filter(g => r.line.every((m, i) => g.moves[i] === m)).length]).filter(([, n]) => n > 0));
  }, [library.list, side]);
  const chosen = LINE_FILTERS.find(f => f.id === filter);
  const visible = filter === 'all' ? items : filter === 'popular'
    ? items.filter(r => popularity[r.id]).sort((a, b) => (popularity[b.id] - popularity[a.id]) || a.title.localeCompare(b.title))
    : items.filter(chosen.test);
  return html`<div class="stack line-picker" data-testid="openingLinePicker">
    <div class="spread"><h2>${lesson.title}</h2><button class="btn small quiet" onClick=${closeDialog}>Done</button></div>
    <label class="search"><span style="width:20px;height:20px;color:var(--muted)">${icons.search}</span>
      <input type="search" placeholder="Find a variation" aria-label="Find a variation" value=${query} onInput=${e => setQuery(e.target.value)} /></label>
    <div class="chips" role="group" aria-label="Variation filter">${LINE_FILTERS.map(f => html`<button class=${cx('chip', filter === f.id && 'on')} aria-pressed=${filter === f.id}
      onClick=${() => setFilter(f.id)}>${f.id === 'all' ? `All (${items.length})` : f.title}</button>`)}</div>
    ${chosen.detail ? html`<p class="small muted">${chosen.detail}</p>` : null}
    ${visible.length ? html`<div class="line-grid">${visible.map(r => html`<button class=${cx('card line-card', r.id === currentID && 'on')} onClick=${() => onChoose(r.id)}
        aria-label=${`${displayTitle(r, lesson.title)}${r.id === currentID ? ', selected' : ''}, ${done.has(r.id) ? 'studied' : 'not studied'}`}>
        <${Thumb} fen=${replay(START, r.line).fen()} orientation=${side} lastMove=${r.line.at(-1)} />
        <span class="tiny badge-tag">${badgeOf(r)}</span>
        <strong>${displayTitle(r, lesson.title)}</strong>
        ${done.has(r.id) ? html`<span class="studied" aria-hidden="true">${icons.check}</span>` : null}
      </button>`)}</div>`
      : html`<div class="empty stack" style="align-items:center">
        <span>${q ? 'No matching variations' : filter === 'popular' ? 'No matching variations in your recent games.' : filter !== 'all' ? 'No variations in this category.' : course.unavailable?.[side] ?? 'No variations available'}</span>
        ${filter !== 'all' || q ? html`<button class="btn small" onClick=${() => { setFilter('all'); setQuery(''); }}>Show all variations</button>` : null}
      </div>`}
  </div>`;
}

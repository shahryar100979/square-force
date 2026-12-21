import { html, useState, useEffect, useRef, useMemo, useData, useStore, cx, wait } from './lib.js';
import { Board } from './board.js';
import { Chess, replay, applyUci, sanLine, positionKey, outcome, outcomeReason, materialBalance, PIECE_NAMES, sanOf } from './chess.js';
import { TitleBar, Coach, icons, go } from './ui.js';
import { lessons as lessonProgress, startLesson, finishLesson, watchedLesson, recallLesson, open as openAllowance, permits } from './progress.js';
import { LimitPage } from './limits.js';
import { lessonSide, PHASES } from './learn.js';

const REPLY_MS = 650;

export function LessonPage({ id }) {
  const { data: list, error } = useData('./data/lessons.json');
  const { data: alternatives } = useData('./data/alternatives.json');
  const [allowed, setAllowed] = useState(null);
  const [trying, setTrying] = useState(false);
  const [round, setRound] = useState(0);
  const lesson = list?.find(l => l.id === id);
  useEffect(() => {
    if (!lesson) return;
    const basics = lesson.phase === 'Fundamentals';
    setAllowed(permits('lessons', lesson.id, { basics }) && openAllowance('lessons', lesson.id, { basics }));
  }, [lesson?.id]);
  if (error) return html`<div class="page"><${TitleBar} title="Lesson" backTo="/learn" /><p class="empty">This lesson couldn’t open. Check your connection and try again.</p></div>`;
  if (!list) return html`<div class="page"><${TitleBar} title="Lesson" backTo="/learn" /></div>`;
  if (!lesson) return html`<div class="page"><${TitleBar} title="Lesson" backTo="/learn" /><p class="empty">This lesson isn’t available.</p></div>`;
  if (allowed === false) return html`<${LimitPage} kind="lessons" title=${lesson.title} onClose=${() => go('/learn')} />`;
  if (allowed === null) return null;
  const index = list.indexOf(lesson);
  const next = list.slice(index + 1).find(l => l.phase === lesson.phase) ?? null;
  const backTo = '/learn/phase/' + lesson.phase;
  const onTry = canRecall(lesson) && !lessonProgress.get().recalled?.[lesson.id] ? () => setTrying(true) : null;
  if (trying) return lesson.recall
    ? html`<${TaskLesson} key=${'recall-' + lesson.id} lesson=${lesson} tasks=${[lesson.recall]} recall=${true} next=${next} backTo=${backTo} onBack=${() => setTrying(false)} />`
    : html`<${LineRecall} key=${'recall-' + lesson.id} lesson=${lesson} next=${next} backTo=${backTo} alternatives=${alternatives ?? {}} onBack=${() => setTrying(false)} />`;
  return lesson.tasks
    ? html`<${TaskLesson} key=${lesson.id + round} lesson=${lesson} next=${next} backTo=${backTo} onTry=${onTry} onRestart=${() => setRound(round + 1)} />`
    : html`<${LineLesson} key=${lesson.id + round} lesson=${lesson} next=${next} backTo=${backTo} alternatives=${alternatives ?? {}} onTry=${onTry} onRestart=${() => setRound(round + 1)} />`;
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
  async function move(uci) {
    if (solved || shown) return;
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

function LineLesson({ lesson, next, backTo, alternatives, onTry, onRestart }) {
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

  useEffect(() => { startLesson(lesson.id); }, []);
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
    if (!watched.current) finishLesson(lesson.id); else watchedLesson(lesson.id);
    setCoach({ title: watched.current ? 'Solution shown' : 'Lesson complete', text: note(line.length) ?? (watched.current ? 'Play it yourself to finish the lesson.' : 'Well played.'), tone: 'good' });
  }, [done]);
  // A watched solution plays the rest of the line, one move at a time.
  useEffect(() => {
    if (!playing || done) return;
    const timer = setTimeout(() => setPly(p => p + 1), 750);
    return () => clearTimeout(timer);
  }, [playing, ply]);

  async function move(uci) {
    if (!learnerTurn || temp || playing) return;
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
  const actions = done
    ? html`<div class="board-actions">
        <button class="btn" onClick=${() => { watched.current = false; setPly(0); setPlaying(false); setCoach({ title: null, text: lesson.focus }); }}>Again</button>
        ${onTry && !watched.current ? html`<button class="btn primary" onClick=${onTry}>Try alone</button>`
          : next ? html`<a class="btn primary" href=${'#/learn/lesson/' + next.id}>Next lesson</a>` : html`<a class="btn primary" href=${'#' + backTo}>Done</a>`}
      </div>`
    : html`<div class="board-actions">
        <button class="btn" onClick=${() => setHint(true)} disabled=${!learnerTurn || hint}><span style="width:20px;height:20px">${icons.bulb}</span>Hint</button>
        <button class="btn" onClick=${() => { watched.current = true; setPlaying(true); }} disabled=${playing}>Solution</button>
      </div>`;
  return html`<${BoardFrame} title=${lesson.title} backTo=${backTo} right=${restartButton(onRestart)}
    board=${html`<div style="position:relative"><${Board} fen=${fen} orientation=${side} movable=${learnerTurn && !temp && !playing ? side : null}
      onMove=${move} lastMove=${lastMove} arrows=${arrows} label=${lesson.title + ' board'} />
      ${!learnerTurn && !done ? html`<span class="turn-note">${turnAt(ply) === 'w' ? 'White' : 'Black'} to move</span>` : null}</div>`}
    side=${html`<${Coach} title=${coach.title} text=${coach.text} tone=${coach.tone} />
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

  useEffect(() => { if (!recall) startLesson(lesson.id); }, []);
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
    if (phase !== 'move') return;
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

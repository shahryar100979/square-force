import { html, useState, useMemo, useData, useStore, plural, cx } from './lib.js';
import { Thumb } from './board.js';
import { lessons as lessonProgress, puzzlesToday, puzzles, LIMITS, streakDays, rushBest, markStudied, resetStudy } from './progress.js';
import { pro } from './account.js';
import { games } from './games.js';
import { icons, chevron, CoachFace, TitleBar, Menu } from './ui.js';
import { pieceURL } from './settings-store.js';
import { PracticeSection, COURSES } from './practice.js';
import { shownReport, clearReport, causeWords } from './causes.js';
import { CausePicture } from './stage.js';

export const PHASES = [
  { id: 'Fundamentals', title: 'Basics', piece: 'wp' },
  { id: 'Opening', title: 'Opening', piece: 'wn' },
  { id: 'Middlegame', title: 'Middlegame', piece: 'wr' },
  { id: 'Endgame', title: 'Endgame', piece: 'wk' },
];

export function lessonRoot(lesson) { return lesson.fen; }
export function lessonSide(lesson) { return lesson.practiceSide ?? lesson.fen.split(' ')[1]; }

/** The next lesson for this player: Basics first for a new player, then the openings they play. */
export function nextLesson(list, done, played = []) {
  const open = list.filter(l => !done[l.id]);
  const basics = open.filter(l => l.phase === 'Fundamentals');
  if (!played.length && basics.length) return basics[0];
  for (const name of played) {
    const match = open.find(l => l.phase === 'Opening' && name.toLowerCase().includes(l.title.toLowerCase().replace(/’/g, "'").split(' ')[0]));
    if (match) return match;
  }
  return open.find(l => l.phase !== 'Fundamentals') ?? open[0] ?? null;
}

export function LearnHome() {
  const { data: list } = useData('./data/lessons.json');
  const progress = useStore(lessonProgress);
  const today = puzzlesToday();
  useStore(puzzles);
  const isPro = useStore(pro, p => p.pro);
  const library = useStore(games);
  const [query, setQuery] = useState('');
  const played = useMemo(() => topOpenings(library.list).map(o => o.name), [library.list]);
  const studied = useMemo(() => Object.fromEntries((list ?? []).filter(l => isStudied(progress, l.id)).map(l => [l.id, true])), [list, progress]);
  const next = list ? nextLesson(list, studied, played) : null;
  const streak = streakDays();
  // What costs the player most games, once enough losses are checked to say. For you goes on from there with its board.
  const report = useMemo(() => shownReport(library.list, library.reviews), [library.list, library.reviews]);
  const cause = clearReport(report) ? report.causes[0] : null;
  const words = cause ? causeWords(cause, report) : null;
  // Only for someone who hasn't learned anything yet, and only when the plan card isn't already a Basics lesson.
  const offersBasics = !Object.keys(studied).length && !library.list.length && next?.phase !== 'Fundamentals';
  const found = query.trim() && list ? list.filter(l => [l.title, l.category, l.focus, PHASES.find(p => p.id === l.phase)?.title].join(' ').toLowerCase().includes(query.trim().toLowerCase())) : null;

  return html`<div class="page">
    <h1 class="page-title">Learn${streak > 0 ? html` <span class="small" style="color:var(--streak);font-weight:600;vertical-align:middle">${icons.flame && html`<span style="display:inline-block;width:16px;height:16px;vertical-align:-2px">${icons.flame}</span>`} ${streak}</span>` : null}</h1>
    <label class="search"><span style="width:20px;height:20px;color:var(--muted)">${icons.search}</span>
      <input type="search" placeholder="Find a topic" value=${query} onInput=${e => setQuery(e.target.value)} aria-label="Find a topic" /></label>
    ${found ? html`<div class="card list section">${found.length ? found.slice(0, 40).map(l => html`<${LessonRow} lesson=${l} done=${studied[l.id]} />`) : html`<div class="empty">No lesson matches “${query.trim()}”.</div>`}</div>` : html`
    ${cause ? html`<div class="section"><div class="card rows"><a class="picture-row" href="#/foryou" data-testid="learnCause">
      <${CausePicture} id=${cause.id} /><span class="grow">${cause.plan}<small>${words.share} ${words.rest}</small></span>${chevron}</a></div></div>` : null}
    ${next ? html`<div class="section"><a class="card feature" href=${'#/learn/lesson/' + next.id} style="text-decoration:none">
      <${Thumb} fen=${lessonRoot(next)} orientation=${lessonSide(next)} />
      <div class="text">
        <div class="eyebrow"><${CoachFace} size=${32} />${Object.keys(studied).length ? 'From your plan' : 'Start here'}</div>
        <h3>${next.title}</h3>
        <p class="small muted">${next.focus}</p>
        <span class="btn primary">Start</span>
      </div></a>
    </div>` : null}
    <div class="tiles section">
      <a class="card tile" href="#/learn/puzzles"><span class="icon">♞</span><strong>Puzzles</strong><span>${Math.min(today.solved, LIMITS.puzzleGoal)} of ${LIMITS.puzzleGoal} today</span></a>
      <a class="card tile" href="#/learn/rush"><span class="icon" style="color:#e07b39">⏱</span><strong>Puzzle Rush</strong><span>${rushBest() ? `Best ${rushBest()}` : '60 seconds'}</span></a>
      <a class="card tile" href="#/learn/watch"><span class="icon" style="color:#d9534f">▶</span><strong>Watch</strong><span>340 videos</span></a>
    </div>
    <div class="section">
      <div class="section-head"><h2>Lessons</h2></div>
      <div class="card">
        ${offersBasics ? html`<a class="list" href="#/learn/lesson/rook-moves" style="text-decoration:none"><span style="padding:16px 18px;display:flex;align-items:center;width:100%">New to chess? Start with the pieces ${chevron}</span></a>` : null}
        <div class="phase-row" style=${offersBasics ? 'border-top:1px solid var(--line)' : ''}>
          ${PHASES.map(p => html`<a class="phase" href=${'#/learn/phase/' + p.id}><span class="disc"><img src=${pieceURL(p.piece)} alt="" /></span>${p.title}</a>`)}
        </div>
      </div>
      <a class="card road" href="#/learn/road" style="margin-top:12px">
        <h3>Road to 2000+</h3>
        <p class="muted">Openings, calculation & plans</p>
        <p style="margin-top:22px;font-weight:650">View training →</p>
      </a>
    </div>`}
    <${PracticeSection} query=${query} />
  </div>`;
}

function LessonRow({ lesson, done }) {
  return html`<a href=${'#/learn/lesson/' + lesson.id}>
    <div class="grow"><div style="font-weight:600">${lesson.title}</div><div class="small muted">${lesson.focus}</div></div>
    ${done ? html`<span style="color:var(--good);width:22px;height:22px;flex:none" aria-label="Done">${icons.check}</span>` : chevron}
  </a>`;
}

// The apps' topic filters (`StudyTopicFilter`): authored categories, never a guessed playing style.
const TOPICS = {
  Middlegame: [['all', 'All'], ['tactics', 'Tactics', ['Tactics', 'Fundamental tactics', 'Advanced tactics']], ['kingAttacks', 'King attacks', ['King attacks']],
    ['defense', 'Defense', ['Defense']], ['strategy', 'Strategy', ['Strategy', 'Pawn structures', 'Piece activity', 'Planning']],
    ['calculation', 'Calculation', ['Calculation']], ['checkmates', 'Checkmates', ['Mate patterns', 'Checkmates']]],
  Endgame: [['all', 'All'], ['pawns', 'Kings & pawns', ['Kings & pawns', 'Pawn technique']], ['rooks', 'Rooks', ['Rook endings']],
    ['minorPieces', 'Minor pieces', ['Minor-piece endings']], ['queens', 'Queens', ['Queen endings']], ['checkmates', 'Checkmates', ['Mate patterns', 'Checkmates']]],
};
const ORDERS = [[null, 'Course'], ['ascending', 'A–Z'], ['descending', 'Z–A'], ['studied', 'Studied'], ['unstudied', 'To study']];
const topicMatches = (topic, lesson) => !topic || topic[0] === 'all' || topic[2].includes(lesson.category);
const searchMatches = (query, lesson) => !query || [lesson.title, lesson.category, lesson.focus].join(' ').toLowerCase().includes(query);

export function PhasePage({ phase }) {
  const { data: list } = useData('./data/lessons.json');
  const progress = useStore(lessonProgress);
  const [query, setQuery] = useState('');
  const [topicId, setTopic] = useState('all');
  const [order, setOrder] = useState(null);
  const info = PHASES.find(p => p.id === phase) ?? PHASES[0];
  const items = (list ?? []).filter(l => l.phase === info.id);
  const topics = TOPICS[info.id] ?? null;
  const topic = topics?.find(t => t[0] === topicId) ?? null;
  const q = query.trim().toLowerCase();
  const done = id => isStudied(progress, id);
  let matches = items.filter(l => searchMatches(q, l) && topicMatches(topic, l));
  if (info.id === 'Opening' && order) {
    matches = matches.map((l, i) => [l, i]).sort(([a, i], [b, j]) => {
      if (order === 'ascending' || order === 'descending') { const c = a.title.localeCompare(b.title); return c === 0 ? i - j : order === 'ascending' ? c : -c; }
      const x = done(a.id), y = done(b.id);
      return x === y ? i - j : (order === 'studied' ? (x ? -1 : 1) : (x ? 1 : -1));
    }).map(([l]) => l);
  }
  const groups = [];
  if (info.id === 'Opening' && order) groups.push({ name: null, lessons: matches });
  else for (const lesson of matches) {
    let group = groups.find(g => g.name === lesson.category);
    if (!group) groups.push(group = { name: lesson.category, lessons: [] });
    group.lessons.push(lesson);
  }
  const studied = items.filter(l => done(l.id)).length;
  return html`<div class="page">
    <${TitleBar} title=${info.title} backTo="/learn" />
    <label class="search"><span style="width:20px;height:20px;color:var(--muted)">${icons.search}</span>
      <input type="search" placeholder="Find a lesson" value=${query} onInput=${e => setQuery(e.target.value)} aria-label="Find a lesson" /></label>
    ${topics ? html`<div class="chips filters" role="group" aria-label="Topics">${topics.map(t => {
      const count = items.filter(l => searchMatches(q, l) && topicMatches(t, l)).length;
      return html`<button class=${cx('chip', topicId === t[0] && 'on')} aria-pressed=${topicId === t[0]} onClick=${() => setTopic(t[0])}>${t[0] === 'all' ? `All (${count})` : t[1]}</button>`;
    })}</div>` : null}
    ${info.id === 'Opening' ? html`<div class="segmented section-tight" role="group" aria-label="Order">${ORDERS.map(([id, label]) => html`<button aria-pressed=${order === id} onClick=${() => setOrder(id)}>${label}</button>`)}</div>` : null}
    ${!q && studied ? html`<p class="muted small" style="text-align:center;margin:10px 0 0">${studied} of ${items.length} studied</p>` : null}
    ${list && !matches.length ? html`<div class="empty section"><strong>No matching lessons</strong><p class="small muted">Try another topic or search.</p>
      <button class="btn small" onClick=${() => { setTopic('all'); setQuery(''); }}>Show all lessons</button></div>` : null}
    ${groups.map(g => html`<div class="section">
      ${g.name ? html`<div class="section-head"><h2>${g.name}</h2></div>` : null}
      <div class="lesson-grid">${g.lessons.map(l => html`<${LessonCard} key=${l.id} lesson=${l} done=${done(l.id)} />`)}</div>
    </div>`)}
  </div>`;
}

/** Studied: finished in a lesson or marked by hand, unless marked as not studied (the apps' `markedStudied`). */
export function isStudied(progress, id) {
  const mark = progress.marked?.[id];
  return mark === false ? false : mark === true || !!progress.done[id];
}

function LessonCard({ lesson, done }) {
  const [confirming, setConfirming] = useState(false);
  return html`<div class="card lesson-card">
    <a href=${'#/learn/lesson/' + lesson.id} aria-label=${lesson.title + (done ? ', studied' : '')}>
      <${Thumb} fen=${lessonRoot(lesson)} orientation=${lessonSide(lesson)} />
      <span class="lesson-card-title"><strong>${lesson.title}</strong>${done ? html`<span class="done-mark" aria-hidden="true">${icons.check}</span>` : null}</span>
      ${lesson.category === 'Save a draw' ? null : html`<span class="tiny muted">${lesson.focus}</span>`}
    </a>
    <${Menu} label=${'Options for ' + lesson.title} icon=${icons.more} items=${[
      { label: done ? 'Mark as not studied' : 'Mark as studied', icon: icons.check, onSelect: () => markStudied(lesson.id, !done) },
      { label: 'Reset study', icon: icons.undo, onSelect: () => setConfirming(true) },
    ]} />
    ${confirming ? html`<div class="confirm" role="alertdialog" aria-label=${'Reset “' + lesson.title + '”?'}>
      <strong>Reset “${lesson.title}”?</strong>
      <span class="small muted">Start this lesson from the beginning. Your practice scores are kept.</span>
      <div class="row" style="gap:8px"><button class="btn small" onClick=${() => setConfirming(false)}>Cancel</button>
        <button class="btn small danger" onClick=${() => { resetStudy(lesson.id); setConfirming(false); }}>Reset study</button></div>
    </div>` : null}
  </div>`;
}

/** The openings a player meets most, from their own games (first 12 moves). */
export function topOpenings(list) {
  const counts = new Map();
  for (const game of list) {
    if (!game.opening) continue;
    const name = game.opening.split(':')[0];
    const key = name + '|' + game.color;
    const entry = counts.get(key) ?? { name, color: game.color, games: 0, wins: 0, losses: 0, draws: 0, sample: game };
    entry.games++;
    if (game.outcome === 'win') entry.wins++; else if (game.outcome === 'loss') entry.losses++; else entry.draws++;
    counts.set(key, entry);
  }
  return [...counts.values()].sort((a, b) => b.games - a.games);
}

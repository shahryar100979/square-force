import { html, useState, useMemo, useData, useStore, plural, cx } from './lib.js';
import { Thumb } from './board.js';
import { lessons as lessonProgress, puzzlesToday, puzzles, remaining, LIMITS, streakDays, rushBest } from './progress.js';
import { pro } from './account.js';
import { games } from './games.js';
import { icons, chevron, TitleBar } from './ui.js';
import { PracticeSection, COURSES } from './practice.js';

export const PHASES = [
  { id: 'Fundamentals', title: 'Basics', piece: 'wp' },
  { id: 'Opening', title: 'Opening', piece: 'wn' },
  { id: 'Middlegame', title: 'Middlegame', piece: 'wr' },
  { id: 'Endgame', title: 'Endgame', piece: 'wk' },
];
const pieceURL = name => new URL(`./pieces/${name}.svg`, import.meta.url).href;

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
  const next = list ? nextLesson(list, progress.done, played) : null;
  const left = remaining('lessons');
  const streak = streakDays();
  // Only for someone who hasn't learned anything yet, and only when the plan card isn't already a Basics lesson.
  const offersBasics = !Object.keys(progress.done).length && !library.list.length && next?.phase !== 'Fundamentals';
  const found = query.trim() && list ? list.filter(l => [l.title, l.category, l.focus, PHASES.find(p => p.id === l.phase)?.title].join(' ').toLowerCase().includes(query.trim().toLowerCase())) : null;

  return html`<div class="page">
    <h1 class="page-title">Learn${streak > 0 ? html` <span class="small" style="color:var(--streak);font-weight:600;vertical-align:middle">${icons.flame && html`<span style="display:inline-block;width:16px;height:16px;vertical-align:-2px">${icons.flame}</span>`} ${streak}</span>` : null}</h1>
    <label class="search"><span style="width:20px;height:20px;color:var(--muted)">${icons.search}</span>
      <input type="search" placeholder="Find a topic" value=${query} onInput=${e => setQuery(e.target.value)} aria-label="Find a topic" /></label>
    ${found ? html`<div class="card list section">${found.length ? found.slice(0, 40).map(l => html`<${LessonRow} lesson=${l} done=${progress.done[l.id]} />`) : html`<div class="empty">No lesson matches “${query.trim()}”.</div>`}</div>` : html`
    ${next ? html`<div class="section"><a class="card feature" href=${'#/learn/lesson/' + next.id} style="text-decoration:none">
      <${Thumb} fen=${lessonRoot(next)} orientation=${lessonSide(next)} />
      <div class="text">
        <div class="eyebrow"><span class="coach-face">♞</span>${Object.keys(progress.done).length ? 'From your plan' : 'Start here'}</div>
        <h3>${next.title}</h3>
        <p class="small muted">${next.focus}</p>
        <span class="btn primary">Start</span>
      </div></a>
      ${!isPro && left > 0 && left <= LIMITS.warnAt ? html`<p class="small muted" style="text-align:center;margin-top:8px">${left === 1 ? '1 new lesson left today' : `${left} new lessons left today`}</p>` : null}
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

export function PhasePage({ phase }) {
  const { data: list } = useData('./data/lessons.json');
  const progress = useStore(lessonProgress);
  const info = PHASES.find(p => p.id === phase) ?? PHASES[0];
  const items = (list ?? []).filter(l => l.phase === info.id);
  const groups = [];
  for (const lesson of items) {
    let group = groups.find(g => g.name === lesson.category);
    if (!group) groups.push(group = { name: lesson.category, lessons: [] });
    group.lessons.push(lesson);
  }
  const done = items.filter(l => progress.done[l.id]).length;
  return html`<div class="page">
    <${TitleBar} title=${info.title} backTo="/learn" />
    <p class="muted small" style="text-align:center;margin-bottom:8px">${items.length ? `${done} of ${items.length} done` : ''}</p>
    ${groups.map(g => html`<div class="section">
      <div class="section-head"><h2>${g.name}</h2></div>
      <div class="card list">${g.lessons.map(l => html`<${LessonRow} lesson=${l} done=${progress.done[l.id]} />`)}</div>
    </div>`)}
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

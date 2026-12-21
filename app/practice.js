// Practice courses, as in the apps' Learn tab: Grandmasters, Brilliant Moves, Looks Natural, Crush the Opening,
// Winning Sacrifices, Exchange Decisions, Defend Your King, Before You Move, Checkmates and Save a Draw.
// The positions and their checked answers come from the apps' catalogues (tools/build_practice_data.py); a move the
// catalogue doesn't rate is checked by Arasan, as the apps check it with their engine.
import { html, useState, useEffect, useRef, useMemo, useData, useStore, cx, wait, plural, createContext, useContext } from './lib.js';
import { Board, Thumb } from './board.js';
import { Chess, START, replay, applyUci, sanOf, turnOf, PIECE_NAMES } from './chess.js';
import { TitleBar, Coach, Menu, icons, chevron, go } from './ui.js';
import { games } from './games.js';
import { openingOf, openingsReady } from './openings.js';
import { courses, puzzles, permitsPractice, openPractice, finishPractice } from './progress.js';
import { LimitPage } from './limits.js';
import { BoardFrame, MoveStrip } from './lesson.js';
import { search } from './engine.js';
import { playSound } from './settings-store.js';

/** Each course: its name and promise on Learn, its artwork, the player it uses and its key in progress and the allowance. */
export const COURSES = {
  brilliant: { title: 'Brilliant Moves', promise: 'Famous attacks', kind: 'moment', file: 'brilliant', key: 'brilliant' },
  sacrifices: { title: 'Winning Sacrifices', promise: 'Give to win', kind: 'moment', file: 'sacrifices', key: 'sacrifices' },
  checkmates: { title: 'Checkmates', promise: 'Finish the game', kind: 'puzzles' },
  opening: { title: 'Crush the Opening', promise: 'Punish early errors', kind: 'moment', file: 'opening', key: 'openingTraps' },
  kingDefense: { title: 'Defend Your King', promise: 'Stay safe', kind: 'decision', file: 'king-defense', key: 'decision' },
  draws: { title: 'Save a Draw', promise: 'Rescue lost games', kind: 'draw', file: 'draws', key: 'draw' },
  beforeYouMove: { title: 'Before You Move', promise: 'Stop blunders', kind: 'decision', file: 'before-you-move', key: 'decision' },
  masters: { title: 'Grandmasters', promise: 'Pick their move', kind: 'master', key: 'master' },
  natural: { title: 'Looks Natural', promise: 'Spot the mistake', kind: 'moment', file: 'natural', key: 'looksNatural' },
  exchanges: { title: 'Exchange Decisions', promise: 'Trade or keep?', kind: 'decision', file: 'exchanges', key: 'decision' },
};
export const GROUPS = [
  { title: 'Attack', tint: '#e07b39', courses: ['brilliant', 'sacrifices', 'checkmates', 'opening'] },
  { title: 'Defend', tint: '#3b8062', courses: ['kingDefense', 'draws', 'beforeYouMove'] },
  { title: 'Think like a master', tint: '#6c5ba7', courses: ['masters', 'natural', 'exchanges'] },
];
const ART = { brilliant: 'brilliant', sacrifices: 'sacrifices', checkmates: 'checkmates', opening: 'opening', kingDefense: 'king-defense',
  draws: 'draws', beforeYouMove: 'before-you-move', masters: 'masters', natural: 'natural', exchanges: 'exchanges' };
export const artURL = id => new URL(`./art/${ART[id] ?? id}.webp`, import.meta.url).href;
const MARK = 'rgba(242, 169, 59, 0.55)', CUE = 'rgba(108, 145, 179, 0.45)';
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const startsWith = (line, prefix) => prefix.every((x, i) => line[i] === x);

/** Completed positions of a course, from the progress keys. Decision courses share one key, so their ids tell them apart. */
export function completedIn(id, value = courses.get()) {
  const course = COURSES[id];
  if (id === 'checkmates') return null;
  const prefix = course.key + ':';
  const keys = Object.keys(value.completed).filter(k => k.startsWith(prefix));
  if (course.key !== 'decision') return keys.length;
  const ids = { kingDefense: 'decision:king-defense-v1-', beforeYouMove: 'decision:before-you-move-v1-', exchanges: 'decision:exchange-v3-' };
  return keys.filter(k => k.startsWith(ids[id])).length;
}

/** Learn's course cards, grouped by what a learner wants to get better at. */
export function PracticeSection({ query = '' }) {
  const { data: totals } = useData('./data/practice/index.json');
  const value = useStore(courses);
  useStore(puzzles);
  const match = id => !query.trim() || [COURSES[id].title, COURSES[id].promise].join(' ').toLowerCase().includes(query.trim().toLowerCase());
  return GROUPS.map(group => {
    const list = group.courses.filter(match);
    if (!list.length) return null;
    return html`<div class="section">
      <div class="section-head"><h2>${group.title}</h2></div>
      <div class="hscroll">${list.map(id => html`<${CourseCard} id=${id} tint=${group.tint} total=${totals?.[id]} done=${id === 'checkmates' ? mateCount(totals?.mateIds) : completedIn(id, value)} />`)}</div>
    </div>`;
  });
}
/** Checkmates is the puzzles' mate pattern: its count is the mate puzzles finished. */
function mateCount(ids) {
  if (!ids) return 0;
  const done = puzzles.get().completed;
  return ids.filter(id => done[id]).length;
}

function CourseCard({ id, tint, total, done }) {
  const course = COURSES[id];
  const href = id === 'checkmates' ? '#/learn/puzzles/play?theme=mate' : '#/learn/practice/' + id;
  const share = total ? Math.min(1, done / total) : 0;
  return html`<a class="card course-card" href=${href} style=${`--tint:${tint}`}>
    <span class="art"><img src=${artURL(id)} alt="" loading="lazy" /></span>
    <strong>${course.title}</strong>
    <span class="small muted">${done ? `${done.toLocaleString()} / ${(total ?? 0).toLocaleString()}` : course.promise}</span>
    <span class="meter" aria-hidden="true"><i style=${`width:${share * 100}%`}></i></span>
  </a>`;
}

/** /learn/practice: every course on one page. */
export function PracticeHome() {
  return html`<div class="page">
    <${TitleBar} title="Practice" backTo="/learn" />
    <${PracticeSection} />
  </div>`;
}

/** /learn/practice/:course[/:item] */
export function PracticePage({ course: id, item }) {
  const course = COURSES[id];
  useEffect(() => { if (id === 'checkmates') go('/learn/puzzles/play?theme=mate', true); }, [id]);
  if (!course || id === 'checkmates') return html`<div class="page"><${TitleBar} title="Practice" backTo="/learn" /><p class="empty">This course isn’t available.</p></div>`;
  if (course.kind === 'master') return item ? html`<${MasterRound} master=${item} key=${item} />` : html`<${MastersHome} />`;
  return html`<${Course} id=${id} course=${course} item=${item} />`;
}

function Course({ id, course, item }) {
  const { data, error } = useData(`./data/practice/${course.file}.json`);
  const backTo = '/learn/practice/' + id;
  if (error) return html`<div class="page"><${TitleBar} title=${course.title} backTo="/learn" /><p class="empty">This course couldn’t load. Check your connection and try again.</p></div>`;
  if (!data) return html`<div class="page"><${TitleBar} title=${course.title} backTo="/learn" /><div class="spinner" style="margin:40px auto"></div></div>`;
  if (!item) return course.kind === 'draw' ? html`<${DrawList} id=${id} course=${course} data=${data} />` : html`<${CourseList} id=${id} course=${course} data=${data} />`;
  const index = data.items.findIndex(x => x.id === item);
  if (index < 0) return html`<div class="page"><${TitleBar} title=${course.title} backTo=${backTo} /><p class="empty">This position isn’t in the course.</p></div>`;
  const entry = data.items[index];
  const scope = course.kind === 'draw' ? data.items.filter(x => x.group === entry.group) : data.items;
  const at = scope.indexOf(entry);
  const nav = {
    label: `${at + 1} of ${scope.length.toLocaleString()}`,
    previous: at > 0 ? `${backTo}/${scope[at - 1].id}` : null,
    next: at + 1 < scope.length ? `${backTo}/${scope[at + 1].id}` : null,
    backTo,
  };
  const key = `${course.key}:${entry.id}`;
  const props = { key: entry.id, entry, progressKey: key, title: course.title, nav, players: data.players, id };
  return html`<${Allowance} progressKey=${key} title=${course.title} backTo=${backTo}>${
    course.kind === 'moment' ? html`<${MomentPlayer} ...${props} />`
      : course.kind === 'decision' ? html`<${DecisionPlayer} ...${props} />`
        : html`<${DrawPlayer} ...${props} />`}<//>`;
}

/** A position takes a free lesson at the first move; one opened today, started before or finished stays open. */
export function Allowance({ progressKey, title, backTo, children }) {
  const [limited, setLimited] = useState(() => !permitsPractice(progressKey));
  useEffect(() => setLimited(!permitsPractice(progressKey)), [progressKey]);
  if (limited) return html`<${LimitPage} kind="lessons" title=${title} onClose=${() => go(backTo)} />`;
  return html`<${AllowanceContext.Provider} value=${() => { const ok = openPractice(progressKey); if (!ok) setLimited(true); return ok; }}>${children}<//>`;
}
const AllowanceContext = createContext(() => true);
/** Call at the learner's first move: false means today's free lessons are used. */
function useStart() {
  const start = useContext(AllowanceContext), started = useRef(false);
  return () => started.current || (started.current = start());
}

/** Cancels pending steps when the position closes. */
function useLife() {
  const controller = useMemo(() => new AbortController(), []);
  useEffect(() => () => controller.abort(), []);
  return { pause: ms => wait(ms, controller.signal), signal: controller.signal };
}
const quiet = error => { if (error?.name !== 'AbortError') throw error; };

// What a famous position's answer achieves, in the words of its checked explanation: the goal, never the move.
const PIECE_WORDS = '(?:queen|rook|bishop|knight|pawn)s?';
const GAIN = new RegExp(`\\b[Ww]ins? ((?:an?|the|their|two|2|three|3) ${PIECE_WORDS}(?: and (?:a |2 |3 )?${PIECE_WORDS})*(?: for (?:an?|2|3) ${PIECE_WORDS})?)`);
const TARGET = /take their (queen|rook|bishop|knight|pawn)\b/;
function ideaOf(item) {
  const answer = item.answers?.find(a => a.move === item.historicalMove) ?? item.answers?.[0];
  if (answer?.mate > 0) return `Checkmate in ${answer.mate}`;
  const summary = item.summary ?? '', text = `${summary} ${item.explanation ?? ''}`;
  if (answer?.endsInMate || answer?.san?.at(-1)?.endsWith('#') || summary.includes('mating net')) return 'Force checkmate';
  let phrase = summary.match(GAIN)?.[1] ?? text.match(GAIN)?.[1];
  if (phrase) {
    if (['a rook for a bishop', 'a rook for a knight'].includes(phrase)) return 'Win the exchange';
    if (phrase.length > 22) phrase = phrase.split(' for ')[0];
    if (phrase.length > 22) phrase = phrase.split(' and ')[0];
    return 'Win ' + phrase;
  }
  const target = text.match(TARGET)?.[1];
  return target ? 'Go after the ' + target : 'Keep the attack going';
}
const yearOf = item => { const year = (item.date ?? '').slice(0, 4); return /^\d{4}$/.test(year) ? +year : null; };
function playersOf(item, players) { return item.white ? `${players?.[item.white]?.name ?? item.white} · ${players?.[item.black]?.name ?? item.black}` : ''; }
function itemTitle(id, item, players) {
  if (item.white) return ideaOf(item);
  return item.title ?? item.prompt;
}
/** Where a position comes from: its players and event, or the side you play in a teaching position. */
function itemDetail(id, item, players) {
  if (item.white) {
    const names = playersOf(item, players);
    if (/(^| )You( ·|$)/.test(names)) return [`You play ${turnOf(item.fen) === 'w' ? 'White' : 'Black'}`];
    const year = yearOf(item), event = item.event ?? '';
    const context = year && !event.includes(String(year)) ? (event ? `${event} · ${year}` : String(year)) : event;
    return [names, context].filter(Boolean);
  }
  return [item.topic].filter(Boolean);
}

// The same titles the apps give for positions solved in a collection, scaled to its size.
const TITLES = [['Learner', 0], ['Apprentice', 5], ['Tactician', 20], ['Strategist', 50], ['Mastermind', 100], ['Legend', 200]];
function titlesFor(count) {
  const total = Math.max(1, Math.min(200, count));
  return TITLES.map(([name, n]) => ({ name, at: Math.ceil((n * total) / 200) }));
}
const SHOW = [['all', 'All'], ['todo', 'To do'], ['solved', 'Solved']];
const ORDERS = [['year', 'Year'], ['moves', 'Moves'], ['name', 'A–Z']];

/** The openings this player plays most, from their games, as move lines. */
function ownOpeningLines(list) {
  const counts = new Map();
  for (const game of list) {
    if (!game.color || (game.root && game.root.split(' ')[0] !== START.split(' ')[0])) continue;
    const found = openingOf(START, game.moves.slice(0, 8));
    if (!found || found.plies < 2) continue;
    const moves = game.moves.slice(0, found.plies), key = moves.join(' ');
    const entry = counts.get(key) ?? { title: found.name, moves, games: 0 };
    entry.games++;
    counts.set(key, entry);
  }
  return [...counts.values()].sort((a, b) => b.games - a.games).slice(0, 6);
}

function CourseList({ id, course, data }) {
  const value = useStore(courses);
  const library = useStore(games);
  const [query, setQuery] = useState('');
  const [shown, setShown] = useState(60);
  const [show, setShow] = useState('all');
  const [order, setOrder] = useState(null);
  const [ascending, setAscending] = useState(true);
  const [openingsLoaded, setOpeningsLoaded] = useState(false);
  useEffect(() => { openingsReady.then(() => setOpeningsLoaded(true)); }, []);
  const done = x => !!value.completed[`${course.key}:${x.id}`];
  const finished = data.items.filter(done).length;
  const next = data.items.find(x => !done(x)) ?? data.items[0];
  const recorded = data.items.some(x => x.white);
  const ranked = course.kind === 'moment' || id === 'exchanges';
  const q = query.trim().toLowerCase();
  const list = useMemo(() => {
    let items = show === 'all' ? data.items : data.items.filter(x => done(x) === (show === 'solved'));
    if (q) items = items.filter(x => [itemTitle(id, x, data.players), ...itemDetail(id, x, data.players), x.opening, x.prompt, x.topic].join(' ').toLowerCase().includes(q));
    if (order) {
      const key = order === 'year' ? x => yearOf(x) : order === 'moves' ? x => Math.floor((x.history?.length ?? 0) / 2) + 1 : null;
      const names = x => playersOf(x, data.players);
      items = [...items].sort((a, b) => {
        let c = 0;
        if (key) {
          const left = key(a), right = key(b);
          // Positions without a year go last either way.
          if (left == null || right == null) return left == null && right == null ? names(a).localeCompare(names(b)) : left == null ? 1 : -1;
          c = left - right;
        } else c = names(a).localeCompare(names(b), undefined, { numeric: true });
        if (c) return ascending ? c : -c;
        return names(a).localeCompare(names(b)) || a.id.localeCompare(b.id);
      });
    }
    return items;
  }, [data, value, show, q, order, ascending]);
  // The first open positions from the openings this player plays most.
  const own = useMemo(() => {
    if (!recorded || q || show === 'solved' || order || !openingsLoaded) return [];
    const rows = [];
    const open = (x, moves) => !done(x) && !rows.some(r => r.item.id === x.id) && moves.every((m, i) => x.history?.[i] === m);
    for (const line of ownOpeningLines(library.list)) {
      // The deepest named part of the line that the course has open positions for.
      for (let n = line.moves.length; n >= 3 && rows.length < 8; n--) {
        const moves = line.moves.slice(0, n), named = openingOf(START, moves);
        if (named?.plies !== n) continue;
        const found = data.items.filter(x => open(x, moves)).slice(0, Math.min(4, 8 - rows.length));
        if (!found.length) continue;
        rows.push(...found.map(item => ({ item, opening: named.name })));
        break;
      }
    }
    return rows;
  }, [data, value, library.list, q, show, order, openingsLoaded]);
  const titles = ranked ? titlesFor(data.items.length) : null;
  const rank = titles ? titles.findLastIndex(t => t.at <= finished) : -1;
  const nextTitle = titles?.[rank + 1];
  const orderLabel = order ? ORDERS.find(o => o[0] === order)[1] + (ascending ? '' : ' ↓') : null;
  const filterLabel = [show !== 'all' ? SHOW.find(o => o[0] === show)[1] : null, orderLabel].filter(Boolean).join(', ');
  const menu = [
    ...SHOW.map(([key, label]) => ({ label, icon: show === key ? icons.check : null, onSelect: () => { setShow(key); setShown(60); } })),
    ...(recorded ? ['divider', { label: 'Course order', icon: !order ? icons.check : null, onSelect: () => setOrder(null) },
      ...ORDERS.map(([key, label]) => ({ label, icon: order === key ? icons.check : null, onSelect: () => { setOrder(key); setAscending(key !== 'year'); } })),
      ...(order ? [{ label: 'Reverse order', icon: icons.sort, onSelect: () => setAscending(!ascending) }] : [])] : []),
  ];
  const row = (x, opening) => {
    const lines = [opening, ...itemDetail(id, x, data.players).slice(0, opening ? 1 : 2)].filter(Boolean);
    return html`<a class="position-row" href=${`#/learn/practice/${id}/${x.id}`} data-testid=${'practiceMoment-' + x.id}>
      ${x.fen ? html`<${Thumb} fen=${x.fen} orientation=${turnOf(x.fen)} size=${64} />` : null}
      <div class="grow"><div class="title">${itemTitle(id, x, data.players)}</div>${lines.map(line => html`<div class="small muted">${line}</div>`)}</div>
      ${done(x) ? html`<span class="solved" aria-label="Solved">${icons.check}</span>` : chevron}
    </a>`;
  };
  return html`<div class="page">
    <${TitleBar} title=${course.title} backTo="/learn" />
    <div class="card pad course-head">
      <img src=${artURL(id)} alt="" />
      ${titles ? html`<div class="grow">
          <div class="spread"><strong>${titles[rank].name}</strong><span class="small muted">${finished.toLocaleString()} solved</span></div>
          <span class="meter" role="progressbar" aria-label="Positions toward the next title" aria-valuenow=${nextTitle ? finished - titles[rank].at : 1} aria-valuemax=${nextTitle ? nextTitle.at - titles[rank].at : 1}>
            <i style=${`width:${nextTitle ? ((finished - titles[rank].at) / (nextTitle.at - titles[rank].at)) * 100 : 100}%`}></i></span>
          <span class="small muted">${nextTitle ? `${(nextTitle.at - finished).toLocaleString()} to ${nextTitle.name}` : html`Legend <span class="seal" aria-hidden="true">${icons.check}</span>`}</span>
        </div>`
        : html`<div class="grow"><strong>${finished ? `${finished.toLocaleString()} of ${data.items.length.toLocaleString()} done` : course.promise}</strong>
        <span class="meter" aria-hidden="true"><i style=${`width:${finished / data.items.length * 100}%`}></i></span></div>`}
      <a class="btn primary" href=${`#/learn/practice/${id}/${next.id}`}>${finished ? 'Continue' : 'Start'}</a>
    </div>
    <label class="search section"><span style="width:20px;height:20px;color:var(--muted)">${icons.search}</span>
      <input type="search" placeholder=${course.kind === 'moment' ? 'Idea, player or event' : 'Find an idea'} value=${query} onInput=${e => { setQuery(e.target.value); setShown(60); }} aria-label="Search this course" /></label>
    ${own.length ? html`<h3 class="list-heading">From your openings</h3>
      <div class="card list positions">${own.map(r => row(r.item, r.opening))}</div>
      <h3 class="list-heading">All positions</h3>` : null}
    <div class="spread list-count">
      <span class="small muted">${plural(list.length, 'position')}</span>
      <span class=${cx('filter-chip', filterLabel && 'on')}><${Menu} label=${filterLabel ? `Filter: ${filterLabel}` : 'Filter'} icon=${html`${icons.filter}${filterLabel ? html`<span>${filterLabel}</span>` : null}`} items=${menu} /></span>
    </div>
    <div class="card list positions">
      ${list.length ? list.slice(0, shown).map(x => row(x)) : html`<div class="empty">${q ? 'No matching positions.' : show === 'solved' ? 'Solved positions stay here.' : 'Everything is solved.'}</div>`}
    </div>
    ${list.length > shown ? html`<button class="btn quiet section" style="width:100%" onClick=${() => setShown(shown + 120)}>Show more</button>` : null}
  </div>`;
}

// ---------- The shared board page ----------

function PracticeFrame({ title, nav, fen, side, movable, onMove, lastMove, arrows, highlights, coach, info, actions, root, moves, below }) {
  return html`<${BoardFrame} title=${title} backTo=${nav.backTo}
    board=${html`<${Board} fen=${fen} orientation=${side} movable=${movable ? side : null} onMove=${onMove} lastMove=${lastMove}
      arrows=${arrows ?? []} highlights=${highlights ?? {}} label=${title + ' board'} />`}
    side=${html`<div class="spread row small muted">
        <a class=${cx('btn small quiet', !nav.previous && 'disabled')} href=${nav.previous ? '#' + nav.previous : undefined} aria-disabled=${!nav.previous}>Previous</a>
        <span>${nav.label}</span>
        <a class=${cx('btn small quiet', !nav.next && 'disabled')} href=${nav.next ? '#' + nav.next : undefined} aria-disabled=${!nav.next}>Next</a></div>
      <${Coach} title=${coach?.title} text=${coach?.text} tone=${coach?.tone}>${coach?.more ? html`<p class="small muted" style="margin-top:6px">${coach.more}</p>` : null}<//>
      ${root ? html`<${MoveStrip} root=${root} moves=${moves} />` : null}
      ${actions}
      ${below}
      ${info ? html`<p class="tiny muted" style="text-align:center">${info}</p>` : null}`} />`;
}

function hintWords(step, fen, uci) {
  const game = new Chess(fen), piece = game.get(uci.slice(0, 2));
  const name = piece ? PIECE_NAMES[piece.type] : 'piece';
  return step === 1 ? `Look at your ${name} on ${uci.slice(0, 2)}.` : `Move your ${name} to ${uci.slice(2, 4)}.`;
}
function hintMarks(step, uci) {
  if (!uci || !step) return { highlights: {}, arrows: [] };
  return step === 1 ? { highlights: { [uci.slice(0, 2)]: MARK }, arrows: [] } : { highlights: {}, arrows: [{ from: uci.slice(0, 2), to: uci.slice(2, 4), color: 'hint' }] };
}
function Actions({ playing, done, hint, canHint, onHint, onSolution, onAgain, next, extra }) {
  if (done) return html`<div class="board-actions">
    <button class="btn" onClick=${onAgain}>Again</button>${extra}
    ${next ? html`<a class="btn primary" href=${'#' + next}>Next</a>` : null}</div>`;
  return html`<div class="board-actions">
    <button class="btn" onClick=${onHint} disabled=${!canHint || playing}><span style="width:20px;height:20px">${icons.bulb}</span>${hint ? 'More help' : 'Hint'}</button>
    <button class="btn" onClick=${onSolution} disabled=${playing}>Solution</button></div>`;
}

// ---------- Brilliant Moves, Looks Natural, Crush the Opening, Winning Sacrifices ----------

function teachingPrompt(item, answer, fen) {
  if (new Chess(fen).inCheck()) return 'Deal with the check first. Which reply leaves your king safe?';
  if (item.prompt) return item.prompt;
  if (answer.endsInMate || answer.mate > 0) return 'Look for a forcing attack on their king. Consider checks and sacrifices.';
  return 'Look for a forcing idea. Compare checks, captures, and threats.';
}
function missedChance(item, answer) {
  if (answer.mate > 0) return 'You missed a chance to force checkmate. Can you find it?';
  if (item.materialPayoff) return `You missed a chance to ${item.materialPayoff}. Find a stronger move.`;
  if (item.summary?.startsWith('You win ')) return `You missed a chance to win ${item.summary.slice(8).replace(/[. ]+$/, '')}. Find a stronger move.`;
  return 'There’s a stronger move. Can you find it?';
}
function finishWords(item, answer, line, mate) {
  if (mate) return same(line, answer.line) ? 'Checkmate. ' + item.takeaway : 'Checkmate. You found the winning combination.';
  if (line[0] !== item.historicalMove) return 'You found another winning combination.';
  const text = item.summary ?? item.takeaway;
  return text.startsWith('You win ') ? 'You won ' + text.slice(8) : text;
}

function MomentPlayer({ id, entry: item, progressKey, title, nav, players }) {
  const { pause } = useLife();
  const start = useStart();
  const historical = item.answers.find(a => a.move === item.historicalMove) ?? item.answers[0];
  const side = turnOf(item.fen);
  const [intro, setIntro] = useState(true);
  const [moves, setMoves] = useState([]);
  const [answer, setAnswer] = useState(null);
  const [temp, setTemp] = useState([]);
  const [busy, setBusy] = useState(false);
  const [hint, setHint] = useState(0);
  const [done, setDone] = useState(false);
  const help = useRef({ hinted: false, missed: false, shown: false });
  const current = answer ?? historical;
  const opening = () => {
    if (id === 'natural') return { title: `They played ${item.opponentSAN}`, text: `${item.temptation} ${teachingPrompt(item, current, item.fen)}` };
    return { title: 'Your move', text: teachingPrompt(item, current, item.fen) };
  };
  const [coach, setCoach] = useState(opening);
  const history = intro ? item.history.slice(0, -1) : item.history;
  const fen = useMemo(() => replay(item.root, [...history, ...moves, ...temp]).fen(), [intro, moves.join(), temp.join()]);
  const all = [...history, ...moves, ...temp];
  // The opponent's last move plays on the board, so the position arrives the way it did in the game.
  useEffect(() => { pause(700).then(() => setIntro(false), quiet); }, []);
  const turn = turnOf(fen);
  const playable = !intro && !busy && !done && !temp.length && turn === side;
  const expected = playable ? current.line[moves.length] : null;

  async function move(uci) {
    if (!playable || !start()) return;
    const ply = moves.length, after = replay(item.root, [...item.history, ...moves, uci]);
    const won = after.isCheckmate();
    const chosen = ply === 0 ? item.answers.find(a => a.move === uci) : answer;
    const accepted = ply === 0 ? Boolean(chosen) : uci === answer.line[ply];
    try {
      if (accepted || won) {
        const line = [...moves, uci], use = chosen ?? current;
        setMoves(line); if (chosen) setAnswer(chosen); setHint(0);
        if (won || line.length >= use.line.length) return complete(use, line, after);
        setCoach({ title: 'Correct', text: null, tone: 'good' });
        setBusy(true);
        await pause(700);
        const reply = use.line[line.length], replied = [...line, reply];
        setMoves(replied);
        const game = replay(item.root, [...item.history, ...replied]);
        if (game.isGameOver() || replied.length >= use.line.length) return complete(use, replied, game);
        setCoach({ title: 'Your move', text: game.inCheck() ? 'Deal with the check first. Which reply leaves your king safe?' : null });
        setBusy(false);
        return;
      }
      // Not the move: say what it misses, show their answer, then go back.
      help.current.missed = true;
      const decision = item.decisions?.find(d => same(d.line, moves));
      const saved = decision?.replies.find(r => r.move === uci);
      let text, costly = true;
      if (saved?.mate > 0) { text = 'That can also lead to mate. Let’s follow this combination.'; costly = false; }
      else if (saved?.cp >= 200) { text = 'That keeps a strong position too. Let’s look for the forcing combination.'; costly = false; }
      else if (saved || decision?.unique) text = missedChance(item, current);
      else { text = 'Let’s go back and look for the forcing move in this position.'; costly = false; }
      setBusy(true); setTemp([uci]);
      setCoach({ title: costly ? 'Not this one' : 'Try another idea', text, tone: costly ? 'bad' : null });
      if (costly && saved?.reply && !after.isGameOver()) { await pause(650); setTemp([uci, saved.reply]); await pause(1500); }
      else await pause(1000);
      setTemp([]); setBusy(false);
    } catch (error) { quiet(error); }
  }
  function complete(use, line, game) {
    setBusy(false); setDone(true);
    const own = !help.current.shown;
    if (own) finishPractice(progressKey, { clean: !help.current.hinted && !help.current.missed });
    setCoach({ title: own ? 'Solved' : 'Solution', text: finishWords(item, use, line, game.isCheckmate()), tone: own ? 'good' : null,
      more: item.explanation && !finishWords(item, use, line, game.isCheckmate()).includes(item.explanation) ? item.explanation : null });
    playSound(own ? 'end' : 'move');
  }
  async function solution() {
    help.current.shown = true; setHint(0); setBusy(true);
    const use = moves.length && startsWith(current.line, moves) ? current : historical;
    let line = use === current ? moves : [];
    if (!line.length) setMoves([]);
    setAnswer(use);
    setCoach({ title: 'Solution', text: null });
    try {
      while (line.length < use.line.length) {
        await pause(750);
        line = use.line.slice(0, line.length + 1);
        setMoves(line);
      }
      complete(use, line, replay(item.root, [...item.history, ...line]));
    } catch (error) { quiet(error); }
  }
  function again() {
    help.current = { hinted: false, missed: false, shown: false };
    setMoves([]); setAnswer(null); setDone(false); setHint(0); setCoach(opening());
  }
  const marks = hintMarks(hint, expected);
  const info = [id === 'opening' ? item.opening : null, ...itemDetail(id, item, players)].filter(Boolean).join(' · ');
  return html`<${PracticeFrame} title=${title} nav=${nav} fen=${fen} side=${side} movable=${playable} onMove=${move}
    lastMove=${all[all.length - 1]} arrows=${marks.arrows} highlights=${marks.highlights} coach=${coach} info=${info}
    actions=${html`<${Actions} playing=${busy || intro} done=${done} hint=${hint} canHint=${Boolean(expected) && hint < 2}
      onHint=${() => { help.current.hinted = true; const step = hint + 1; setHint(step); setCoach({ title: 'Hint', text: hintWords(step, fen, expected) }); }}
      onSolution=${solution} onAgain=${again} next=${nav.next} />`} />`;
}

// ---------- Exchange Decisions, Defend Your King, Before You Move, and Road to 2000+ ----------

function preferred(entry, prefix) {
  const matching = entry.answers.filter(a => startsWith(a.line, prefix));
  return matching.find(a => a.consequence?.kind === 'mate' && a.mate > 0) ?? matching[0] ?? null;
}
function cueMarks(cue) {
  const highlights = {};
  for (const square of cue?.squares ?? []) highlights[square] = CUE;
  const arrows = (cue?.links ?? []).map(link => ({ from: link.slice(0, 2), to: link.slice(2, 4), color: 'own', opacity: 0.6 }));
  return { highlights, arrows };
}

export function DecisionPlayer({ entry, progressKey, title, nav, roadmap = false, onSolved }) {
  const { pause } = useLife();
  const start = useStart();
  const side = turnOf(entry.fen);
  const lead = entry.history.length ? { root: entry.root, moves: entry.history } : entry.arrival ? { root: entry.arrival.root, moves: entry.arrival.history } : null;
  const [intro, setIntro] = useState(Boolean(lead?.moves.length));
  const [moves, setMoves] = useState([]);
  const [line, setLine] = useState(() => preferred(entry, []));
  const [temp, setTemp] = useState([]);
  const [busy, setBusy] = useState(false);
  const [hint, setHint] = useState(0);
  const [done, setDone] = useState(false);
  const help = useRef({ hinted: false, missed: false, shown: false });
  const teaching = step => entry.teaching?.find(t => t.ply === step);
  const opening = () => ({ title: teaching(0)?.title ?? entry.title ?? entry.topic, text: entry.prompt });
  const [coach, setCoach] = useState(opening);
  const [cue, setCue] = useState(null);
  const shownRoot = intro ? lead.root : entry.root;
  const before = intro ? lead.moves.slice(0, -1) : entry.history;
  const fen = useMemo(() => replay(shownRoot, [...before, ...moves, ...temp]).fen(), [intro, moves.join(), temp.join()]);
  const all = [...before, ...moves, ...temp];
  useEffect(() => { if (intro) pause(700).then(() => setIntro(false), quiet); }, []);
  const playable = !intro && !busy && !done && !temp.length && turnOf(fen) === side;
  const expected = playable ? (line ?? preferred(entry, moves))?.line[moves.length] : null;

  async function move(uci) {
    if (!playable || !start()) return;
    const next = [...moves, uci];
    const after = replay(entry.root, [...entry.history, ...next]);
    const use = preferred(entry, next);
    try {
      if (use || (after.isCheckmate() && after.turn() !== side)) {
        const path = use ?? line;
        setMoves(next); setLine(path); setHint(0);
        if (after.isGameOver() || !use || next.length >= path.line.length) return complete(path, next);
        setCue(path.cues[next.length]);
        setCoach({ title: 'Correct', text: path.cues[next.length]?.text, tone: 'good' });
        setBusy(true);
        await pause(900);
        const replied = [...next, path.line[next.length]];
        setMoves(replied);
        if (replied.length >= path.line.length) return complete(path, replied);
        const step = teaching(replied.length);
        setCue(path.cues[replied.length]);
        setCoach({ title: step?.title ?? 'Your move', text: step?.text ?? path.cues[replied.length]?.text });
        setBusy(false);
        return;
      }
      help.current.missed = true;
      const comparison = moves.length === 0 ? entry.comparisons.find(c => c.line[0] === uci) : null;
      if (comparison) return await demonstrate(comparison, true);
      setBusy(true); setTemp([uci]);
      setCoach({ title: 'Try another idea', text: (roadmap ? 'This lesson looks at a different move. ' : 'Look for the plan in this position. ') + 'Choose another move, or use Hint.' });
      await pause(1000);
      setTemp([]); setBusy(false);
    } catch (error) { quiet(error); }
  }
  /** Plays a costlier choice on the board, says what it costs, then returns to the decision. */
  async function demonstrate(comparison, costly) {
    setBusy(true);
    for (let i = 1; i <= comparison.line.length; i++) {
      setTemp(comparison.line.slice(0, i));
      setCue(comparison.cues[i]);
      setCoach({ title: costly ? 'Costly alternative' : 'Compare', text: comparison.cues[i]?.text, tone: costly ? 'bad' : null });
      await pause(i === 1 ? 900 : 1100);
    }
    await pause(600);
    setTemp([]); setCue(null); setBusy(false);
    setCoach({ title: costly ? 'Costly alternative' : 'Compare', text: comparison.why + (costly ? ' Try again.' : ''), tone: costly ? 'bad' : null });
  }
  function complete(path, played) {
    setBusy(false); setDone(true); setCue(null);
    const own = !help.current.shown;
    if (own) { finishPractice(progressKey, { clean: !help.current.hinted && !help.current.missed }); onSolved?.(); }
    const last = path?.cues[played.length]?.text ?? '';
    const extra = [path?.why, entry.success].filter(t => t && !last.includes(t));
    setCoach({ title: own ? 'Solved' : 'Solution', text: [last, ...extra].filter(Boolean).join(' '), tone: own ? 'good' : null });
    playSound(own ? 'end' : 'move');
  }
  async function solution() {
    help.current.shown = true; setHint(0); setBusy(true);
    const use = preferred(entry, moves) ?? preferred(entry, []);
    let played = startsWith(use.line, moves) ? moves : [];
    setMoves(played); setLine(use);
    try {
      while (played.length < use.line.length) {
        await pause(900);
        played = use.line.slice(0, played.length + 1);
        setMoves(played); setCue(use.cues[played.length]);
        setCoach({ title: 'Solution', text: use.cues[played.length]?.text });
      }
      complete(use, played);
    } catch (error) { quiet(error); }
  }
  function again() {
    help.current = { hinted: false, missed: false, shown: false };
    setMoves([]); setLine(preferred(entry, [])); setDone(false); setHint(0); setCue(null); setCoach(opening());
  }
  function askHint() {
    help.current.hinted = true;
    const step = hint + 1; setHint(step);
    const words = teaching(moves.length)?.hint ?? (moves.length === 0 ? entry.hint : null);
    setCoach({ title: 'Hint', text: step === 1 && words ? words : hintWords(step, fen, expected) });
  }
  const marks = hint ? hintMarks(hint, expected) : cueMarks(cue ?? (moves.length === 0 && !done ? line?.cues[0] : null));
  const comparison = entry.comparisons[0];
  return html`<${PracticeFrame} title=${title} nav=${nav} fen=${fen} side=${side} movable=${playable} onMove=${move}
    lastMove=${all[all.length - 1]} arrows=${marks.arrows} highlights=${marks.highlights} coach=${coach}
    info=${roadmap ? null : entry.topic}
    actions=${html`<${Actions} playing=${busy || intro} done=${done} hint=${hint} canHint=${Boolean(expected) && hint < 2}
      onHint=${askHint} onSolution=${solution} onAgain=${again} next=${nav.next}
      extra=${comparison ? html`<button class="btn" disabled=${busy} onClick=${() => { const kept = moves; setMoves([]); demonstrate(comparison, false).then(() => setMoves(kept), quiet); }}>Compare</button>` : null} />`} />`;
}

// ---------- Save a Draw ----------

export const DRAW_CATEGORIES = [
  { title: 'Saving tricks', groups: ['stalemate', 'material', 'checks'] },
  { title: 'Kings & pawns', groups: ['king-pawn', 'pawn-race', 'rook-pawn-corner', 'blocked-pawns', 'connected-passers', 'separated-passers'] },
  { title: 'Rooks', groups: ['rook', 'rook-checking-distance', 'rook-third-rank', 'rook-pawn'] },
  { title: 'Minor pieces', groups: ['bishop', 'knight', 'wrong-bishop', 'opposite-bishops', 'minor-against-rook'] },
  { title: 'Queens', groups: ['queen-pawn', 'queen-counterchecks'] },
];
function drawWords(reason) {
  const detail = { Stalemate: 'Stalemate: the side to move has no legal move and is not in check.',
    'Insufficient material': 'There isn’t enough material left for checkmate.',
    'Threefold repetition': 'The same position repeated with the same player to move.',
    'Fivefold repetition': 'The same position repeated with the same player to move.' }[reason];
  return detail ? 'Draw. ' + detail : 'Draw held. The position remains drawn with accurate play.';
}

function DrawList({ id, course, data }) {
  const value = useStore(courses);
  const done = x => value.completed[`draw:${x.id}`];
  const groups = useMemo(() => {
    const map = new Map();
    for (const x of data.items) { if (!map.has(x.group)) map.set(x.group, []); map.get(x.group).push(x); }
    return map;
  }, [data]);
  const finished = data.items.filter(done).length;
  return html`<div class="page">
    <${TitleBar} title=${course.title} backTo="/learn" />
    <div class="card pad course-head">
      <img src=${artURL(id)} alt="" />
      <div class="grow"><strong>${finished ? `${finished.toLocaleString()} of ${data.items.length.toLocaleString()} done` : course.promise}</strong>
        <span class="meter" aria-hidden="true"><i style=${`width:${finished / data.items.length * 100}%`}></i></span></div>
    </div>
    ${DRAW_CATEGORIES.map(category => html`<div class="section">
      <div class="section-head"><h2>${category.title}</h2></div>
      <div class="card list">${category.groups.filter(g => groups.has(g)).map(g => {
        const items = groups.get(g), count = items.filter(done).length, next = items.find(x => !done(x)) ?? items[0];
        return html`<a href=${`#/learn/practice/${id}/${next.id}`}>
          <${Thumb} fen=${next.fen} orientation=${turnOf(next.fen)} size=${52} />
          <div class="grow"><div style="font-weight:600">${items[0].title}</div><div class="small muted">${count ? `${count} of ${items.length} done` : plural(items.length, 'position')}</div></div>
          ${chevron}</a>`;
      })}</div></div>`)}
  </div>`;
}

function DrawPlayer({ entry: item, progressKey, title, nav }) {
  const { pause } = useLife();
  const start = useStart();
  const side = turnOf(item.fen);
  const [intro, setIntro] = useState(Boolean(item.setup));
  const [moves, setMoves] = useState([]);
  const [busy, setBusy] = useState(false);
  const [hint, setHint] = useState(0);
  const [done, setDone] = useState(false);
  const help = useRef({ hinted: false, missed: false, shown: false });
  const [coach, setCoach] = useState({ title: item.title, text: item.prompt });
  const root = intro ? item.setup.fen : item.fen;
  const fen = useMemo(() => replay(root, moves).fen(), [intro, moves.join()]);
  useEffect(() => { if (intro) pause(700).then(() => setIntro(false), quiet); }, []);
  const playable = !intro && !busy && !done && moves.length === 0;
  const lastMove = intro ? null : moves.length ? moves[moves.length - 1] : item.setup?.move;

  async function play(line, words) {
    for (let i = 1; i <= line.length; i++) { setMoves(line.slice(0, i)); await pause(i === line.length ? 400 : 800); }
    return words;
  }
  async function move(uci) {
    if (!playable || !start()) return;
    setBusy(true);
    try {
      if (item.moves?.[uci] === 0) {
        const alternative = item.drawAlternatives?.[uci];
        const line = alternative?.line ?? (item.drawLine?.[0] === uci ? item.drawLine : [uci, item.replies?.[uci]].filter(Boolean));
        setCoach({ title: 'Correct', text: null, tone: 'good' });
        await play(line);
        return complete(alternative?.reason ?? item.drawReason);
      }
      help.current.missed = true;
      const refutation = item.refutations?.[uci];
      const words = (refutation?.message ?? 'This loses. The drawing position is lost.')
        .replace('Their best reply wins material. The drawing position is lost.', 'This continuation loses material. The drawing position is lost.');
      setCoach({ title: 'Not this one', text: words, tone: 'bad' });
      await play(refutation?.line ?? [uci]);
      await pause(900);
      setMoves([]); setBusy(false);
      setCoach({ title: 'Not this one', text: words + ' Try again.', tone: 'bad' });
    } catch (error) { quiet(error); }
  }
  function complete(reason) {
    setBusy(false); setDone(true);
    const own = !help.current.shown;
    if (own) finishPractice(progressKey, { clean: !help.current.hinted && !help.current.missed });
    setCoach({ title: own ? 'Draw held' : 'Solution', text: drawWords(reason), tone: own ? 'good' : null });
    playSound(own ? 'end' : 'move');
  }
  async function solution() {
    help.current.shown = true; setHint(0); setBusy(true); setMoves([]);
    try { await pause(300); await play(item.drawLine ?? item.line); complete(item.drawReason); } catch (error) { quiet(error); }
  }
  const marks = hintMarks(hint, playable ? item.hint : null);
  return html`<${PracticeFrame} title=${title} nav=${nav} fen=${fen} side=${side} movable=${playable} onMove=${move}
    lastMove=${lastMove} arrows=${marks.arrows} highlights=${marks.highlights} coach=${coach} info=${item.title}
    actions=${html`<${Actions} playing=${busy || intro} done=${done} hint=${hint} canHint=${playable && hint < 2}
      onHint=${() => { help.current.hinted = true; const step = hint + 1; setHint(step); setCoach({ title: 'Hint', text: hintWords(step, fen, item.hint) }); }}
      onSolution=${solution} onAgain=${() => { help.current = { hinted: false, missed: false, shown: false }; setMoves([]); setDone(false); setHint(0); setCoach({ title: item.title, text: item.prompt }); }}
      next=${nav.next} />`} />`;
}

// ---------- Grandmasters ----------

const CAPS = [10, 5, 3, 1];
/** The apps' scoring: 10 for the best move (within 35 centipawns), 7 for a good one (within 90), else 0. */
function baseCoins(lesson, score) {
  const best = lesson.scores[0];
  if (!score) return null;
  if (lesson.kind === 'finish') return score.mate === 1 ? 10 : 0;
  if (best.mate > 0) return score.mate > 0 ? (score.mate === best.mate ? 10 : 7) : 0;
  if (best.cp != null && score.cp != null) { const loss = Math.max(0, best.cp - score.cp); return loss <= 35 ? 10 : loss <= 90 ? 7 : 0; }
  return score.mate === best.mate ? 7 : 0;
}
const coinsFor = (base, hints, mistakes) => Math.min(base, mistakes > 0 ? Math.min(CAPS[Math.min(hints, 3)], 5) : CAPS[Math.min(hints, 3)]);
const masterOf = id => id.replace(/-[0-9a-f]{16}$/, '');

function useMasters() { return useData('./data/practice/masters/index.json'); }
function coinBalance(value, master) {
  return Object.entries(value.coins ?? {}).filter(([key]) => key.startsWith('master:') && (!master || masterOf(key.slice(7)) === master)).reduce((sum, [, n]) => sum + n, 0);
}

function MastersHome() {
  const { data: masters } = useMasters();
  const value = useStore(courses);
  const balance = coinBalance(value);
  return html`<div class="page">
    <${TitleBar} title="Grandmasters" backTo="/learn" />
    <div class="spread row" style="margin:4px 2px 14px"><span class="muted">Pick a move. See theirs.</span>
      <span class="coins" aria-label=${`Practice coins: ${balance}`}><i aria-hidden="true"></i>${balance.toLocaleString()}</span></div>
    <div class="masters">${(masters ?? []).map(m => {
      const done = Object.keys(value.completed).filter(k => k.startsWith('master:' + m.id + '-')).length;
      return html`<a class="master-card" href=${'#/learn/practice/masters/' + m.id} style=${`--tint:${m.tint};--shade:${m.shade}`}>
        <span class="first">${m.first}</span><span class="last">${m.last}</span>
        <span class="count">${done ? `${done.toLocaleString()} of ${m.count.toLocaleString()} positions` : `${m.count.toLocaleString()} positions`}</span>
        <span class="go">${done >= m.count ? 'Practice again' : done ? 'Continue' : 'Practice'} →</span>
        <span class="monogram" aria-hidden="true">${m.first[0]}${m.last[0]}</span>
      </a>`;
    })}</div>
  </div>`;
}

function MasterRound({ master }) {
  const { data: masters } = useMasters();
  const { data, error } = useData(`./data/practice/masters/${master}.json`);
  const value = useStore(courses);
  const info = masters?.find(m => m.id === master);
  const [index, setIndex] = useState(null);
  useEffect(() => {
    if (!data || index != null) return;
    const open = data.items.findIndex(l => !value.completed['master:' + l.id]);
    setIndex(open < 0 ? 0 : open);
  }, [data]);
  const backTo = '/learn/practice/masters';
  if (error) return html`<div class="page"><${TitleBar} title="Grandmasters" backTo=${backTo} /><p class="empty">These positions couldn’t load. Check your connection and try again.</p></div>`;
  if (!data || index == null) return html`<div class="page"><${TitleBar} title="Grandmasters" backTo=${backTo} /><div class="spinner" style="margin:40px auto"></div></div>`;
  const lesson = data.items[index];
  const name = info ? `${info.first} ${info.last}` : 'The grandmaster';
  const nav = { label: `${index + 1} of ${data.items.length.toLocaleString()}`, backTo, previous: null, next: null,
    onPrevious: index > 0 ? () => setIndex(index - 1) : null, onNext: index + 1 < data.items.length ? () => setIndex(index + 1) : null };
  return html`<${Allowance} progressKey=${'master:' + lesson.id} title="Grandmasters" backTo=${backTo} key=${lesson.id}>
    <${MasterPosition} lesson=${lesson} name=${name} first=${info?.first ?? name} nav=${nav} balance=${coinBalance(value, master)} /><//>`;
}

function MasterPosition({ lesson, name, first, nav, balance }) {
  const { pause } = useLife();
  const start = useStart();
  const side = lesson.side;
  const progressKey = 'master:' + lesson.id;
  const [moves, setMoves] = useState([]);
  const [phase, setPhase] = useState('choose'); // choose · checking · wrong · revealed
  const [hints, setHints] = useState(0);
  const [mistakes, setMistakes] = useState(0);
  const [earned, setEarned] = useState(null);
  const opening = () => ({ title: lesson.title, text: `${lesson.prompt} You play ${side === 'w' ? 'White' : 'Black'}.` });
  const [coach, setCoach] = useState(opening);
  const [arrows, setArrows] = useState([]);
  const fen = useMemo(() => replay(lesson.rootFEN, [...lesson.prefix, ...moves]).fen(), [moves.join()]);
  const playable = phase === 'choose' && moves.length === 0;
  const master = lesson.history.find(h => h.move === lesson.historicalMove);

  async function judge(uci) {
    const known = lesson.scores.find(s => s.move === uci);
    const after = replay(lesson.rootFEN, [...lesson.prefix, uci]);
    if (lesson.kind === 'finish') return { base: after.isCheckmate() ? 10 : 0, score: known };
    if (after.isCheckmate()) return { base: 10, score: known };
    if (known) return { base: baseCoins(lesson, known), score: known };
    // A move the saved analysis doesn't list earns nothing, as in the apps: Arasan only says whether it is sound.
    const found = await search({ fen: lesson.fen, moves: [uci], movetime: 900 }, { priority: 2 });
    const raw = (found.lines[0]?.score ?? 0) * (side === 'w' ? 1 : -1), best = lesson.scores[0];
    const sound = best.mate > 0 ? raw >= 999000 : Math.abs(raw) < 999000 && best.cp != null && best.cp - raw <= 90;
    return { base: 0, score: null, sound };
  }
  async function move(uci) {
    if (!playable || !start()) return;
    setMoves([uci]); setPhase('checking'); setArrows([]);
    try {
      const { base, score, sound } = await judge(uci);
      if (base > 0) {
        const coins = coinsFor(base, hints, mistakes);
        reveal(coins, base === 10 ? 'Best move' : 'Good move', score?.explanation, uci);
        return;
      }
      if (!sound) setMistakes(m => m + 1);
      setPhase('wrong');
      setCoach(sound ? { title: 'Try another idea', text: 'That’s a sound alternative. Let’s go back and find the move this example explores.' }
        : { title: 'There’s a stronger move', text: score?.explanation ?? lesson.hints[0], tone: 'bad' });
      const line = score?.pv?.slice(0, Math.min(score.practicePlies ?? 4, 4)) ?? [uci];
      for (let i = 2; i <= line.length; i++) { await pause(800); setMoves(line.slice(0, i)); }
      await pause(1200);
      setMoves([]); setPhase('choose');
    } catch (error) {
      quiet(error);
      if (error?.name !== 'AbortError') { setMoves([]); setPhase('choose'); setCoach({ title: 'Try again', text: 'That move couldn’t be checked. Try again.' }); }
    }
  }
  function reveal(coins, title, explanation, uci) {
    setPhase('revealed'); setEarned(coins);
    finishPractice(progressKey, { clean: coins === 10, coins });
    const san = master?.san ?? sanOf(lesson.fen, lesson.historicalMove);
    const record = master ? ` ${first} played it in ${plural(master.games, 'game')}: ${master.wins} won, ${master.draws} drawn, ${master.losses} lost.` : '';
    const same = uci === lesson.historicalMove;
    setCoach({ title: `${title} · +${coins}`, text: [explanation, same ? `${san} is ${first}’s move too.${record}` : `${first} chose ${san}.${record}`].filter(Boolean).join(' '),
      tone: 'good', more: lesson.takeaway ?? lesson.idea });
    if (!same) setArrows([{ from: lesson.historicalMove.slice(0, 2), to: lesson.historicalMove.slice(2, 4), color: 'best' }]);
    playSound('good');
  }
  function seeTheirs() {
    setMoves([]);
    reveal(1, 'Their move', null, lesson.historicalMove);
    setMoves([lesson.historicalMove]); setArrows([]);
  }
  function askHint() {
    if (hints >= lesson.hints.length) return;
    setCoach({ title: 'Hint', text: lesson.hints[hints] });
    setHints(hints + 1);
  }
  return html`<${BoardFrame} title="Grandmasters" backTo=${nav.backTo}
    board=${html`<${Board} fen=${fen} orientation=${side} movable=${playable ? side : null} onMove=${move}
      lastMove=${moves.length ? moves[moves.length - 1] : lesson.prefix[lesson.prefix.length - 1]} arrows=${arrows} label="Grandmasters board" />`}
    side=${html`<div class="spread row small muted">
        <button class="btn small quiet" onClick=${nav.onPrevious} disabled=${!nav.onPrevious}>Previous</button><span>${nav.label}</span>
        <span class="coins small" aria-label=${`Coins for ${name}: ${balance}`}><i aria-hidden="true"></i>${balance.toLocaleString()}</span></div>
      <${Coach} title=${coach.title} text=${coach.text} tone=${coach.tone}>${coach.more ? html`<p class="small muted" style="margin-top:6px">${coach.more}</p>` : null}<//>
      <div class="board-actions">
        ${phase === 'revealed'
          ? html`<button class="btn" onClick=${() => { setMoves([]); setPhase('choose'); setEarned(null); setArrows([]); setHints(0); setMistakes(0); setCoach(opening()); }}>Again</button>
            ${nav.onNext ? html`<button class="btn primary" onClick=${nav.onNext}>Next position</button>` : null}`
          : html`<button class="btn" onClick=${askHint} disabled=${phase !== 'choose' || hints >= lesson.hints.length}><span style="width:20px;height:20px">${icons.bulb}</span>Hint</button>
            <button class="btn" onClick=${seeTheirs} disabled=${phase === 'checking'}>See their move</button>`}
      </div>
      <p class="tiny muted" style="text-align:center">${[lesson.sourceWhite, lesson.sourceBlack].filter(Boolean).join(' – ')}${lesson.sourceDate ? ' · ' + lesson.sourceDate.slice(0, 4) : ''}</p>`} />`;
}

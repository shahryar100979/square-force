// For you: their week, habits, practice from the player's own games, spaced review, and their openings.
import { html, useState, useEffect, useMemo, useStore, useStores, plural, shortDate, cx, wait, useData } from './lib.js';
import { Board, Thumb } from './board.js';
import { pieceURL } from './settings-store.js';
import { Chess, replay, applyUci, sanOf } from './chess.js';
import { TitleBar, Coach, icons, chevron, go, showToast } from './ui.js';
import { games, gameByID } from './games.js';
import { mistakeWords, soundMoves, mateMoves } from './insights.js';
import { search } from './engine.js';
import { MATE } from './review.js';
import { AddGames, opponentOf, RESULT_WORD } from './library.js';
import { BoardFrame } from './lesson.js';
import { topOpenings, PHASES } from './learn.js';
import { lessons as lessonProgress, ownPractice, mistakeReviews, dueReviews, answerReview, REVIEW_SESSION } from './progress.js';
import { pro } from './account.js';
import { trapEncounters, encounterMessage, encounterShort, trapTitle } from './encounters.js';

export { ownPractice };

export function practiceItems() {
  const { list, reviews } = games.get();
  const items = [];
  for (const game of list) {
    const review = reviews[game.id];
    for (const mistake of review?.practice ?? []) items.push({ id: `${game.id}:${mistake.ply}`, game, mistake, frame: review.positions?.[mistake.ply] });
  }
  return items;
}

function Segments({ current }) {
  return html`<div class="segmented" style="max-width:320px;margin:0 auto 6px" role="tablist">
    <button role="tab" aria-pressed=${current === 'foryou'} onClick=${() => go('/foryou')}>For you</button>
    <button role="tab" aria-pressed=${current === 'stats'} onClick=${() => go('/foryou/stats')}>Stats</button>
  </div>`;
}
export { Segments };

const HABIT_KINDS = ['missedMate', 'allowedMate', 'lostPiece', 'missedPiece'];
const HABIT_TITLES = { missedMate: 'Missed checkmate', allowedMate: 'Allowed checkmate', lostPiece: 'Left a piece in danger', missedPiece: 'Missed winning a piece' };
const HABIT_HELP = { missedMate: 'lesson:pattern-backRankMate', allowedMate: 'course:kingDefense', lostPiece: 'course:beforeYouMove', missedPiece: 'lesson:pattern-hangingPiece' };
const OPENING_PLIES = 24;

/** The Opening lesson that teaches a game's opening family, if there is one. */
export function openingLesson(lessons, name) {
  return lessons?.find(l => l.phase === 'Opening' && name.toLowerCase().startsWith(l.title.toLowerCase().split(':')[0].replace(/’/g, "'")));
}

/** Once is no habit: at least 2 of 5 or more checked games. With 20 checked, how many of the last 10. */
function habitOf(subject, marks) {
  const count = marks.filter(Boolean).length;
  if (count < 2 || marks.length < 5) return null;
  return { ...subject, games: count, checked: marks.length, recent: marks.length >= 20 ? marks.slice(0, 10).filter(Boolean).length : null };
}

/** What keeps costing games, from finished reviews only: a kind of mistake, or one opening going wrong early. At most three. */
export function habitList(list, reviews, lessons) {
  const checked = list.filter(g => reviews[g.id]?.complete).sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));
  const mistakes = checked.map(g => reviews[g.id].practice ?? []);
  const kinds = HABIT_KINDS.map(kind => habitOf({ id: kind, kind, title: HABIT_TITLES[kind], help: HABIT_HELP[kind] }, mistakes.map(m => m.some(x => x.kind === kind))));
  const families = new Map();
  checked.forEach((game, index) => {
    if (!game.opening) return;
    const lesson = openingLesson(lessons, game.opening);
    if (!lesson) return;
    const key = lesson.id + '|' + game.color;
    const entry = families.get(key) ?? { lesson, color: game.color, sample: game, marks: [] };
    entry.marks.push(mistakes[index].some(m => m.kind !== 'missedWin' && m.ply < OPENING_PLIES));
    families.set(key, entry);
  });
  const seen = new Set();
  const openings = [...families.values()].map(e => habitOf({ id: e.lesson.id + e.color, family: e.lesson.title, color: e.color, sample: e.sample, title: 'Early mistakes in the ' + e.lesson.title, help: 'lesson:' + e.lesson.id }, e.marks))
    .filter(Boolean).sort((a, b) => b.games - a.games).filter(h => !seen.has(h.help) && seen.add(h.help));
  return [...kinds.filter(Boolean), ...openings].map((h, i) => [h, i]).sort((a, b) => b[0].games - a[0].games || a[1] - b[1]).map(([h]) => h).slice(0, 3);
}
const habitCovers = (habit, item) => item.mistake.kind !== 'missedWin' && (habit.kind ? item.mistake.kind === habit.kind
  : item.game.color === habit.color && item.mistake.ply < OPENING_PLIES && item.game.opening?.toLowerCase().startsWith(habit.family.toLowerCase().split(':')[0]));

/** A chess piece as a small picture, in the player's piece style: dark on the day's tints, light at night. */
function PieceIcon({ piece }) {
  return html`<img class="day" src=${pieceURL('b' + piece)} alt="" /><img class="night" src=${pieceURL('w' + piece)} alt="" />`;
}
/** A pawn on its own square color says which side an opening is played with. */
function SidePawn({ color }) {
  return html`<span class=${cx('fy-icon', color === 'w' ? 'on-dark' : 'on-light')} aria-hidden="true"><img src=${pieceURL(color + 'p')} alt="" /></span>`;
}
const HABIT_PIECE = { missedMate: 'k', allowedMate: 'q', lostPiece: 'r', missedPiece: 'b' };
const share = (count, of) => Math.max(1, Math.round((count / of) * 100));

/** Each habit as a piece, its name and how often it happens. Everyone opens the first; the others are part of Pro. */
function HabitRows({ habits, open, isPro }) {
  const done = lessonProgress.get().done;
  return html`<div class="card fy-habits">${habits.map((habit, index) => {
    const own = open.filter(i => habitCovers(habit, i));
    const [type, target] = habit.help.split(':');
    const helpHref = type === 'lesson' ? '#/learn/lesson/' + target : '#/learn/practice/' + target;
    // The lesson that helps until it is finished; then the player's own positions.
    const locked = index > 0 && !isPro;
    const href = locked ? '#/pro' : type === 'lesson' && !done[target] ? helpHref : own.length ? '#/foryou/mistakes/' + encodeURIComponent(own[0].id) : helpHref;
    const percent = share(habit.games, habit.checked);
    const side = habit.color ? (habit.color === 'w' ? 'as White, ' : 'as Black, ') : '';
    // A member also sees which way it goes: the last ten games against all of them, from a whole game's difference.
    const change = isPro && habit.recent != null ? habit.recent * 10 - percent : 0, lately = Math.abs(change) >= 10 ? Math.sign(change) : 0;
    const label = `${habit.title}, ${side}${habit.games} of ${habit.checked} checked games` + (isPro && habit.recent != null ? `, ${habit.recent} of the last 10` : '') + (locked ? ', part of Pro' : '');
    return html`<a class=${cx('fy-habit', index === 0 && 'top')} href=${href} aria-label=${label} title=${label}>
      ${habit.color ? html`<${SidePawn} color=${habit.color} />` : html`<span class=${cx('fy-icon', index === 0 ? 'bad' : 'plain')} aria-hidden="true"><${PieceIcon} piece=${HABIT_PIECE[habit.kind] ?? 'p'} /></span>`}
      <span class="grow">
        <span class="fy-habit-name"><strong>${habit.title}</strong>${locked ? html`<span class="pro-pill">Pro</span>` : null}</span>
        <span class="fy-bar-row"><span class="fy-bar"><i style=${`width:${percent}%`}></i></span>
          ${lately ? html`<span class=${cx('fy-trend', lately > 0 ? 'up' : 'down')}>${icons.next}</span>` : null}<b>${percent}%</b></span>
      </span>
    </a>`;
  })}</div>`;
}

export function ForYouPage() {
  useStores(games, ownPractice, lessonProgress, mistakeReviews, pro);
  const { list, loaded, reviews } = games.get();
  const { data: lessons } = useData('./data/lessons.json');
  const traps = useTraps(list);
  const solved = ownPractice.get().solved;
  const items = useMemo(() => practiceItems(), [list, reviews]);
  const open = items.filter(i => !solved[i.id]);
  if (!loaded) return html`<div class="page"><h1 class="page-title">For you</h1><div class="spinner" style="margin:60px auto"></div></div>`;
  if (!list.length) return html`<div class="page">
    <h1 class="page-title">For you</h1><${Segments} current="foryou" />
    <div class="card pad section stack">
      <strong>Practice from your own games</strong>
      <p class="small muted">Add your Chess.com or Lichess games. Each one is checked for mistakes, and the positions you can fix come here.</p>
    </div>
    <div class="section"><${AddGames} first=${false} /></div>
  </div>`;
  const week = weekReport(list, reviews, solved);
  const openings = topOpenings(list).slice(0, 3);
  const reviewedCount = list.filter(g => reviews[g.id]?.complete).length;
  const habits = habitList(list, reviews, lessons);
  const due = dueReviews(items).slice(0, REVIEW_SESSION);
  const isPro = pro.get().pro;
  // Today's steps: the newest open mistake, one solved position that is due again, then what comes after them.
  const steps = [open[0], due[0], ...open.slice(1), ...due.slice(1)].filter((item, index, all) => item && all.indexOf(item) === index).slice(0, 3)
    .map(item => ({ item, review: Boolean(solved[item.id]), words: mistakeWords(item.mistake, item.game), fen: replay(item.game.root, item.game.moves.slice(0, item.mistake.ply)).fen() }));
  const stepHref = step => (step.review ? '#/foryou/review/' : '#/foryou/mistakes/') + encodeURIComponent(step.item.id);
  const hero = steps[0];
  const topTraps = traps?.filter(r => r.first).slice(0, 3) ?? [];
  return html`<div class="page">
    <h1 class="page-title">For you</h1>
    <${Segments} current="foryou" />
    ${week ? html`<${WeekLine} week=${week} />` : null}
    ${hero ? html`<div class="fy-hero section">
      <a class="fy-hero-board" href=${stepHref(hero)} tabindex="-1" aria-hidden="true"><${Thumb} fen=${hero.fen} orientation=${hero.item.game.color} /></a>
      <div class="fy-hero-text">
        <div class="fy-hero-meta"><span>${resultDay(hero.item.game)}</span>
          ${steps.length > 1 ? html`<span class="fy-count"><span class="fy-dots" aria-hidden="true">${steps.map((_, index) => html`<i class=${index === 0 ? 'on' : ''}></i>`)}</span>1 of ${steps.length}</span>` : null}</div>
        <h2>${hero.words.headline}</h2>
        <a class="btn fy-hero-btn" href=${stepHref(hero)}>${hero.review ? 'Find it again' : hero.item.mistake.kind === 'missedMate' ? 'Find it' : 'Try again'}</a>
      </div>
    </div>` : html`<div class="card pad section"><strong>${reviewedCount ? 'All caught up' : 'Checking your games'}</strong>
      <p class="small muted">${reviewedCount ? 'New mistakes from your next games come here.' : 'Positions from your games appear here as each game is checked.'}</p></div>`}
    ${steps.length > 1 ? html`<div class="section">
      <div class="section-head"><h2>Up next</h2><${More} href="#/foryou/mistakes" label="All mistakes" /></div>
      <div class="fy-next">${steps.slice(1).map((step, index) => html`<a class="card fy-next-card" href=${stepHref(step)}>
        <${Thumb} fen=${step.fen} orientation=${step.item.game.color} />
        <span class="fy-next-text"><span class="fy-step" aria-hidden="true">${index + 2}</span>
          <span class="grow"><strong>${step.words.title}</strong><span>${step.review ? 'Find it again' : step.words.detail ?? shortDate(step.item.game.date)}</span></span></span>
      </a>`)}</div>
    </div>` : null}
    ${habits.length ? html`<div class="section">
      <div class="section-head"><h2>Your habits</h2><span class="fy-note">${habits.every(h => h.kind) ? `Out of ${plural(reviewedCount, 'game')}` : 'How often'}</span></div>
      <${HabitRows} habits=${habits} open=${open} isPro=${isPro} />
    </div>` : null}
    ${openings.length ? html`<div class="section">
      <div class="section-head"><h2>Your openings</h2><${More} href="#/foryou/openings" label="All" title="All your openings" /></div>
      <div class="fy-tiles">${openings.map(o => html`<${OpeningTile} opening=${o} lessons=${lessons} />`)}</div>
    </div>` : null}
    ${topTraps.length ? html`<div class="section">
      <div class="section-head"><h2>Traps you meet</h2><${More} href="#/foryou/traps" label="All" title="All traps you meet" /></div>
      <div class="fy-tiles">${topTraps.map(row => html`<${TrapTile} row=${row} />`)}</div>
    </div>` : null}
  </div>`;
}

/** A section's link to the whole list. */
function More({ href, label, title }) {
  return html`<a class="fy-more" href=${href} aria-label=${title ?? label}>${label}<span aria-hidden="true">${icons.chevron}</span></a>`;
}

/** The coach's one line about the week: what was fixed, a check for each, and the numbers behind it on request. */
function WeekLine({ week }) {
  const [shown, setShown] = useState(false);
  const { fixed, games: played, rows } = week;
  const headline = fixed ? `${plural(fixed, 'mistake')} fixed this week` : `${plural(played, 'game')} this week`;
  const pips = Math.min(fixed, 8);
  return html`<div class="fy-week">
    <button class="fy-coach" aria-expanded=${shown} aria-controls="fy-week-table" onClick=${() => setShown(!shown)}>
      <span class="coach-face" aria-hidden="true">♞</span>
      <span class="grow"><strong>${headline}</strong>
        ${pips ? html`<span class="fy-pips" aria-hidden="true">${Array.from({ length: pips }, () => html`<i>${icons.check}</i>`)}${fixed > pips ? html`<span>+${fixed - pips}</span>` : null}</span>` : null}</span>
      <span class="fy-coach-more" aria-hidden="true">${icons.chevron}</span>
      <span class="visually-hidden">${shown ? 'Hide your week' : 'Show your week'}</span>
    </button>
    ${shown ? html`<div class="card pad" id="fy-week-table"><div class="week">${rows.map(row => html`<div><span class="muted small">${row.title}</span><b>${row.value}</b>${row.last != null ? html`<span class="tiny muted">Week before ${row.last}</span>` : null}</div>`)}</div></div>` : null}
  </div>`;
}

/** An opening the player meets often: the side as a pawn, its name and how many games. */
function OpeningTile({ opening, lessons }) {
  const lesson = openingLesson(lessons, opening.name);
  return html`<a class="card fy-tile" href=${lesson ? '#/learn/lesson/' + lesson.id : '#/library'}>
    <span class="fy-tile-top"><${SidePawn} color=${opening.color} /><span>${opening.color === 'w' ? 'White' : 'Black'}</span></span>
    <span class="fy-tile-text"><strong>${opening.name}</strong><span>${plural(opening.games, 'game')}</span></span>
  </a>`;
}

const TRAP_WORDS = [['knight', 'n'], ['queen', 'q'], ['bishop', 'b'], ['rook', 'r'], ['king', 'k'], ['gambit', 'p'], ['pawn', 'p']];
/** The piece a trap is known by: the one in its name, else the one that springs it. */
function trapPiece(title, lesson, reply) {
  const words = title.toLowerCase().split(/[^a-z]+/);
  const named = TRAP_WORDS.find(([word]) => words.some(w => w === word || w === word + 's'));
  if (named) return named[1];
  try { return new Chess(lesson.previewFEN).get(reply?.slice(0, 2))?.type ?? 'p'; } catch { return 'p'; }
}

/** A trap from the player's games: its piece, its name and how it went. Red where it keeps working on them. */
function TrapTile({ row }) {
  const { count, lesson, title } = row;
  const { text, tone } = encounterShort(count);
  return html`<a class="card fy-tile" href=${trapHref(row)} aria-label=${`${title}. ${encounterMessage(count)}`}>
    <span class=${cx('fy-icon', tone)} aria-hidden="true"><${PieceIcon} piece=${trapPiece(title, lesson, count.reply)} /></span>
    <span class="fy-tile-text"><strong>${title}</strong><span class=${cx('fy-result', tone)}>${text}</span></span>
  </a>`;
}
const trapHref = ({ lesson, count }) => `#/learn/road/trap/${lesson.id}/${Math.max(0, lesson.exercises.indexOf(count.id))}`;

/** Trap encounters with their Road to 2000+ lessons; `first` marks the first row of each name. */
function useTraps(list) {
  const { data: index } = useData('./data/road/traps.json');
  const [counts, setCounts] = useState(null);
  useEffect(() => {
    let live = true;
    if (list.length) trapEncounters(list).then(found => live && setCounts(found), () => live && setCounts([]));
    return () => { live = false; };
  }, [list]);
  return useMemo(() => {
    if (!index || !counts) return null;
    const lessons = new Map(index.lessons.map(l => [l.id, l])), titles = new Set();
    return counts.map(count => {
      const lesson = lessons.get(count.lessonID);
      if (!lesson) return null;
      const title = trapTitle(lesson), first = !titles.has(title);
      titles.add(title);
      return { count, lesson, title, first };
    }).filter(Boolean);
  }, [index, counts]);
}

function TrapRow({ row }) {
  const { count, lesson, title } = row;
  // Shown from the player's side: the one who could punish it, or the one who could fall for it.
  const orientation = count.role === 'trap' ? lesson.side : lesson.side === 'w' ? 'b' : 'w';
  return html`<a href=${trapHref(row)}>
    <div style="width:44px;flex:none"><${Thumb} fen=${lesson.previewFEN} orientation=${orientation} lastMove=${count.threat} /></div>
    <div class="grow"><strong>${title}</strong><div class="small muted">${encounterMessage(count)}</div></div>
    ${chevron}
  </a>`;
}

export function TrapsMetPage() {
  useStore(games);
  const traps = useTraps(games.get().list);
  const groups = [[3, 'You fell for'], [2, 'Your chances'], [1, 'You stopped']];
  return html`<div class="page"><${TitleBar} title="Traps you meet" backTo="/foryou" />
    ${!traps ? html`<div class="spinner" style="margin:40px auto"></div>`
      : !traps.length ? html`<p class="empty">Opening traps from your games appear here.</p>`
      : groups.map(([priority, title]) => {
        const rows = traps.filter(r => r.count.priority === priority);
        return rows.length ? html`<div class="section"><div class="section-head"><h2>${title}</h2></div>
          <div class="card list">${rows.map(row => html`<${TrapRow} row=${row} />`)}</div></div>` : null;
      })}
  </div>`;
}

function resultDay(game) {
  const day = shortDate(game.date);
  const result = { win: 'win', loss: 'loss', draw: 'draw' }[game.outcome] ?? 'game';
  return `Your ${result}${['Today', 'Yesterday'].includes(day) ? ' ' + day.toLowerCase() : ' on ' + day}`;
}

function weekReport(list, reviews, solved) {
  const now = Date.now(), week = 7 * 864e5;
  const span = (from, to) => list.filter(g => { const t = Date.parse(g.date); return t > now - to && t <= now - from; });
  const facts = set => {
    const reviewed = set.filter(g => reviews[g.id]?.complete && reviews[g.id].accuracy[g.color] != null);
    const accuracy = reviewed.length ? Math.round(reviewed.reduce((s, g) => s + reviews[g.id].accuracy[g.color], 0) / reviewed.length) : null;
    const blunders = reviewed.length ? reviewed.reduce((s, g) => s + (reviews[g.id].counts[g.color]?.Blunder ?? 0), 0) / reviewed.length : null;
    return { total: set.length, wins: set.filter(g => g.outcome === 'win').length, draws: set.filter(g => g.outcome === 'draw').length, losses: set.filter(g => g.outcome === 'loss').length, accuracy, blunders };
  };
  const thisWeek = facts(span(0, week)), last = facts(span(week, 2 * week));
  const fixed = Object.values(solved).filter(d => Date.parse(d) > now - week).length;
  const fixedBefore = Object.values(solved).filter(d => { const t = Date.parse(d); return t > now - 2 * week && t <= now - week; }).length;
  if (!thisWeek.total && !fixed) return null;
  const rows = [];
  if (thisWeek.total) rows.push({ title: 'Games', value: `${thisWeek.total} · ${thisWeek.wins}–${thisWeek.draws}–${thisWeek.losses}`, last: last.total || null });
  if (thisWeek.accuracy != null) rows.push({ title: 'Accuracy', value: thisWeek.accuracy + '%', last: last.accuracy != null ? last.accuracy + '%' : null });
  if (thisWeek.blunders != null) rows.push({ title: 'Blunders a game', value: thisWeek.blunders.toFixed(1), last: last.blunders != null ? last.blunders.toFixed(1) : null });
  if (fixed) rows.push({ title: 'Mistakes fixed', value: String(fixed), last: fixedBefore || null });
  return { rows, fixed, games: thisWeek.total };
}

function OpeningRow({ opening }) {
  const { data: lessons } = useData('./data/lessons.json');
  const lesson = openingLesson(lessons, opening.name);
  const href = lesson ? '#/learn/lesson/' + lesson.id : '#/library';
  return html`<a href=${href}>
    <div style="width:44px;flex:none"><${Thumb} fen=${replay(opening.sample.root, opening.sample.moves.slice(0, 8)).fen()} orientation=${opening.color} /></div>
    <div class="grow"><strong>${opening.name}</strong><div class="small muted">${opening.color === 'w' ? 'White' : 'Black'} · ${plural(opening.games, 'game')} · ${Math.round((opening.wins / opening.games) * 100)}% won</div></div>
    ${chevron}
  </a>`;
}

export function OpeningsPage() {
  useStore(games);
  const openings = topOpenings(games.get().list);
  return html`<div class="page"><${TitleBar} title="Your openings" backTo="/foryou" />
    ${openings.length ? html`<div class="card list">${openings.map(o => html`<${OpeningRow} opening=${o} />`)}</div>` : html`<p class="empty">Your openings appear once you add games.</p>`}
  </div>`;
}

/** One game's id or one position's id opens practice; no id lists every position. */
export function MistakesPage({ id }) {
  useStores(games, ownPractice);
  const items = practiceItems();
  if (!games.get().loaded) return html`<div class="page"><${TitleBar} title="Your mistakes" backTo="/foryou" /></div>`;
  if (!id) {
    const solved = ownPractice.get().solved;
    const groups = [['You fell for', ['allowedMate', 'lostPiece']], ['Your chances', ['missedMate', 'missedPiece', 'missedWin']], ['Better moves', ['betterMove']]];
    return html`<div class="page"><${TitleBar} title="Your mistakes" backTo="/foryou" />
      ${items.length ? groups.map(([title, kinds]) => {
        const group = items.filter(i => kinds.includes(i.mistake.kind));
        return group.length ? html`<div class="section"><div class="section-head"><h2>${title}</h2><span class="small muted">${group.filter(i => solved[i.id]).length} of ${group.length} fixed</span></div>
          <div class="card list">${group.map(item => html`<a href=${'#/foryou/mistakes/' + encodeURIComponent(item.id)}>
            <div style="width:44px;flex:none"><${Thumb} fen=${replay(item.game.root, item.game.moves.slice(0, item.mistake.ply)).fen()} orientation=${item.game.color} /></div>
            <div class="grow"><strong>${mistakeWords(item.mistake, item.game).title}</strong><div class="small muted">vs ${opponentOf(item.game)} · ${shortDate(item.game.date)}</div></div>
            ${solved[item.id] ? html`<span style="color:var(--good);width:22px;height:22px">${icons.check}</span>` : chevron}</a>`)}</div></div>` : null;
      }) : html`<p class="empty">Mistakes worth fixing appear here once your games are checked.</p>`}
    </div>`;
  }
  // A game id practises that game's positions; a position id starts with it and continues with the rest.
  const byGame = items.filter(i => i.game.id === id);
  const start = items.findIndex(i => i.id === id);
  const queue = byGame.length ? byGame : start >= 0 ? [...items.slice(start), ...items.slice(0, start)].filter((x, i) => i === 0 || !ownPractice.get().solved[x.id]) : [];
  if (!queue.length) return html`<div class="page"><${TitleBar} title="Your mistakes" backTo="/foryou" /><p class="empty">This position isn’t available any more.</p></div>`;
  return html`<${PracticeSession} queue=${queue} />`;
}

/** Solved positions that are due again, starting with the one chosen. */
export function FindAgainPage({ id }) {
  useStores(games, ownPractice);
  const [queue, setQueue] = useState(null);
  useEffect(() => {
    if (!games.get().loaded || queue) return;
    const due = dueReviews(practiceItems()).slice(0, REVIEW_SESSION);
    const start = Math.max(0, due.findIndex(i => i.id === id));
    setQueue([...due.slice(start), ...due.slice(0, start)]);
  }, [games.get().loaded]);
  if (!queue) return html`<div class="page"><${TitleBar} title="Find them again" backTo="/foryou" /></div>`;
  if (!queue.length) return html`<div class="page"><${TitleBar} title="Find them again" backTo="/foryou" /><p class="empty">Nothing is due today. Solved positions come back the next day, then after 3, 7 and 30 days.</p></div>`;
  return html`<${PracticeSession} queue=${queue} review=${true} />`;
}

function PracticeSession({ queue, review = false }) {
  const [index, setIndex] = useState(0);
  const item = queue[index];
  const next = () => (index + 1 < queue.length ? setIndex(index + 1) : go('/foryou'));
  return html`<${OwnPosition} key=${item.id} item=${item} review=${review} position=${`${index + 1} of ${queue.length}`} onNext=${next} onPrevious=${index ? () => setIndex(index - 1) : null} />`;
}

function OwnPosition({ item, review, position, onNext, onPrevious }) {
  const { game, mistake, frame } = item;
  const root = game.root, before = game.moves.slice(0, mistake.ply);
  const startFen = replay(root, before).fen();
  const words = mistakeWords(mistake, game);
  const played = game.moves[mistake.ply];
  const [moves, setMoves] = useState([]);
  const [phase, setPhase] = useState('play'); // play | checking | wrong | solved
  const [coach, setCoach] = useState({ title: words.headline, text: `You played ${sanOf(startFen, played)}. Can you find a better move?` });
  const [hint, setHint] = useState(0);
  const [missed, setMissed] = useState(false);
  const best = frame?.lines?.[0];
  const fen = replay(startFen, moves).fen();
  const sign = game.color === 'w' ? 1 : -1;

  async function move(uci) {
    if (phase !== 'play') return;
    setMoves([uci]);
    let good = soundMoves(frame).includes(uci);
    if (!good && uci !== played) {
      // A move the review didn't compare is checked now, the same way: within 90 centipawns of the best.
      setPhase('checking');
      setCoach({ title: 'Checking your move', text: null });
      try {
        const found = await search({ fen: startFen, moves: [uci], movetime: 900, multipv: 1 }, { priority: 2 });
        const score = (found.lines[0]?.score ?? 0) * sign, top = frame.best * sign;
        good = top >= 999000 ? score >= 999000 && mateMoves(score) <= mateMoves(top) + 1 : top - score <= 90;
      } catch { good = false; }
    }
    if (good) {
      const line = (frame.lines.find(l => l.move === uci)?.pv ?? [uci]).slice(0, 5);
      setPhase('solved');
      setCoach({ title: 'Correct', text: words.solved, tone: 'good' });
      if (review) answerReview(item.id, missed ? 'missed' : hint ? 'hinted' : 'clean');
      ownPractice.set({ ...ownPractice.get(), solved: { ...ownPractice.get().solved, [item.id]: ownPractice.get().solved[item.id] ?? new Date().toISOString() } });
      for (let i = 1; i < line.length; i++) { await wait(700); setMoves(line.slice(0, i + 1)); }
      return;
    }
    setPhase('wrong');
    setMissed(true);
    ownPractice.set({ ...ownPractice.get(), tried: { ...ownPractice.get().tried, [item.id]: new Date().toISOString() } });
    setCoach({ title: uci === played ? 'That’s the game move' : 'Not this one', text: 'Look again and try another move.', tone: 'bad' });
    await wait(1100);
    setMoves([]); setPhase('play');
  }
  const arrows = hint >= 2 && phase === 'play' && best ? [{ from: best.move.slice(0, 2), to: best.move.slice(2, 4), color: 'hint' }] : [];
  const highlights = hint === 1 && phase === 'play' && best ? { [best.move.slice(0, 2)]: 'rgba(242, 169, 59, 0.55)' } : {};
  return html`<${BoardFrame} title=${review ? 'Find them again' : 'Your mistakes'} backTo="/foryou"
    board=${html`<${Board} fen=${fen} orientation=${game.color} movable=${phase === 'play' ? game.color : null} onMove=${move}
      lastMove=${moves.length ? moves[moves.length - 1] : before[before.length - 1]} arrows=${arrows} highlights=${highlights} label="Practice board" />`}
    side=${html`<div class="spread row small muted"><button class="btn small quiet" onClick=${onPrevious} disabled=${!onPrevious}>Previous</button><span>${position}</span><button class="btn small quiet" onClick=${onNext}>Next</button></div>
      <${Coach} title=${coach.title} text=${coach.text} tone=${coach.tone} />
      <p class="small muted" style="text-align:center">vs ${opponentOf(game)} · ${RESULT_WORD[game.outcome] ?? ''} · ${shortDate(game.date)}</p>
      <div class="board-actions">
        ${phase === 'solved'
          ? html`<button class="btn primary" onClick=${onNext}>Next</button>`
          : html`<button class="btn" onClick=${async () => { if (review) answerReview(item.id, 'missed'); setHint(2); setPhase('solved'); setCoach({ title: 'Solution', text: words.solved }); const line = best.pv.slice(0, 5); for (let i = 0; i < line.length; i++) { setMoves(line.slice(0, i + 1)); await wait(700); } }} disabled=${phase !== 'play' || !best}>Solution</button>
            <button class="btn" onClick=${() => setHint(h => Math.min(2, h + 1))} disabled=${phase !== 'play' || hint >= 2}><span style="width:20px;height:20px">${icons.bulb}</span>Hint</button>
            <button class="btn" onClick=${onNext}>Skip</button>`}
      </div>
      <a class="btn small quiet" href=${'#/library/game/' + encodeURIComponent(game.id)}>Open the game</a>`} />`;
}

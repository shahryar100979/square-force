// For you: why the player loses, one board from their own games to fix it, and what Pro trains next. The fix page of
// each cause, their openings, the traps they meet and every mistake are here too.
import { html, useState, useEffect, useMemo, useStore, useStores, cx, wait, useData } from './lib.js';
import { Board, Thumb, CornerOf } from './board.js';
import { START, replay, sanOf } from './chess.js';
import { Coach, icons, chevron, go } from './ui.js';
import { games, checking, importing } from './games.js';
import { mistakeWords, soundMoves, mateMoves } from './insights.js';
import { search } from './engine.js';
import { CheckMyGames, WhatYouGet } from './firstopen.js';
import { BoardFrame } from './lesson.js';
import { LimitPage } from './limits.js';
import { topOpenings } from './learn.js';
import { ownPractice, mistakeReviews, dueReviews, answerReview, ledger, permits, open as openAllowance, remaining, trainable, causeRoundGiven, inCauseRound, giveCauseRound, puzzles as puzzleProgress } from './progress.js';
import { pro } from './account.js';
import { trapEncounters, encounterShort, trapTitle } from './encounters.js';
import { shownReport, clearReport, causeWords, causeByID, recentMarks, recentWords, dangerOf, fenOf, taskOf, moveWords, openingSlip } from './causes.js';
import { Stage, StageTabs, StageTitle, Say, CausePicture, Piece } from './stage.js';
import { COURSES } from './practice.js';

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

/** The Opening lesson that teaches a game's opening family, if there is one. */
export function openingLesson(lessons, name) {
  return lessons?.find(l => l.phase === 'Opening' && name.toLowerCase().startsWith(l.title.toLowerCase().split(':')[0].replace(/’/g, "'")));
}
/** The lesson with the side they play already chosen. */
const openingHref = (lesson, color) => `#/learn/lesson/${lesson.id}?side=${color}`;

/** Unsolved positions, newest first; those without one clear lesson come last. */
export const openPositions = (items, solved) => { const open = items.filter(i => !solved[i.id]); return [...open.filter(i => i.mistake.kind !== 'betterMove'), ...open.filter(i => i.mistake.kind === 'betterMove')]; };
const TRAIN = 6;
/** What is still to solve for a cause: positions from the losses it decided first, newest first. */
function openFor(cause, items, solved, report) {
  const own = items.filter(i => cause.kinds.includes(i.mistake.kind) && !solved[i.id]);
  return [...own.filter(i => report.causeOf(i.game.id) === cause.id), ...own.filter(i => report.causeOf(i.game.id) !== cause.id)];
}
/** The first round on a cause: the page's own board and the round of the cause's page. It is free once for the cause
 *  the coach named (`giveCauseRound`). */
const firstRound = (cause, items, solved, report) => openFor(cause, items, solved, report).slice(0, TRAIN + 1).map(i => i.id);
/** The blue button where nothing is left to start today. It opens the Pro page and never the limit page. */
const FIX_WITH_PRO = { href: '#/pro', label: 'Fix this with Pro, 7 days free', pro: true, testid: 'fixThisWithPro' };
/** One round of training: open positions, then solved ones that are due again. The page's own board comes first. */
function trainingFor(cause, items, solved, report) {
  const open = openFor(cause, items, solved, report), due = dueReviews(items.filter(i => cause.kinds.includes(i.mistake.kind)));
  return [...open.slice(1), ...open.slice(0, 1), ...due].slice(0, TRAIN);
}

/** A position from the player's own game with the danger drawn on it. */
export function OwnBoard({ item }) {
  const danger = dangerOf(item);
  return html`<${Thumb} fen=${fenOf(item)} orientation=${item.game.color} marks=${danger ? { [danger.to]: 'red' } : {}}
    arrows=${danger ? [{ ...danger, color: 'red' }] : []} label=${taskOf(item, danger)} />`;
}
const mistakeHref = item => '#/foryou/mistakes/' + encodeURIComponent(item.id);

const b = text => html`<b>${text}</b>`;
/** The coach's first line: the cause that decides most losses, with the player's own numbers. */
function causeLine(cause, report) {
  const { share, rest } = causeWords(cause, report);
  return html`${b(share)} ${rest}`;
}
/** What to think about at the board, for each cause. */
const HABIT = {
  danger: html`Before you move, ask: ${b('what can they take?')}`,
  mate: html`Before you move, look at ${b('every check they have')}`,
  slip: html`When you’re ahead: ${b('trade pieces, take no risks')}`,
  free: html`On every move, ask: ${b('what can I take?')}`,
};

export function ForYouPage() {
  useStores(games, ownPractice, mistakeReviews, pro, ledger, checking, importing);
  const { list, loaded, reviews } = games.get();
  const solved = ownPractice.get().solved, isPro = pro.get().pro;
  const items = useMemo(() => practiceItems(), [list, reviews]);
  const report = useMemo(() => shownReport(list, reviews), [list, reviews]);
  const top = html`<${StageTabs} current="foryou" />`;
  if (!loaded) return html`<div class="page fy"><${Stage} top=${top} /><div class="spinner" style="margin:60px auto"></div></div>`;
  if (!list.length) return html`<${FirstOpen} top=${top} />`;
  const clear = clearReport(report), causes = clear ? report.causes : [];
  // Pro trains another cause each day; free training stays with the one that costs the most.
  const training = causes.filter(c => trainingFor(c, items, solved, report).length);
  const today = isPro && training.length ? training[dayNumber() % training.length] : causes[0] ?? null;
  const open = openPositions(items, solved);
  const hero = (today && (openFor(today, items, solved, report)[0] ?? dueReviews(items.filter(i => today.kinds.includes(i.mistake.kind)))[0])) ?? open[0] ?? null;
  const reviewed = report.checked.length;
  if (!hero && !today) return html`<div class="page fy"><${Stage} top=${top} say=${html`<${Say}>${checking.get().active || importing.get()?.status === 'running'
      ? html`I’m checking your games to see ${b('why you lose')}` : html`${items.length ? 'All your mistakes are fixed' : 'No mistakes to fix yet'}. ${b('Play a game')} and I’ll check it`}<//>`}
      action=${checking.get().active ? null : { href: '#/play', label: 'Play' }}>
      ${checking.get().active ? html`<div class="stage-progress"><i style=${`width:${Math.max(4, (100 * reviewed) / list.length)}%`}></i></div>` : null}<//>
    <${Doors} /></div>`;
  // The free first round on the cause the coach named, while it is still to give and the page's board is in it.
  const round = !isPro && today && hero && !causeRoundGiven() ? firstRound(today, items, solved, report) : null;
  const gift = round?.includes(hero.id) ? round : null;
  // The board's button starts its position: solved or tried before, in the free first round, or one of today's places
  // is left. Else the button says what it opens, which is Pro and never the limit page.
  const asksPro = Boolean(hero) && !gift && !permits('positions', hero.id);
  const say = isPro && today ? html`<${Say} href=${'#/foryou/cause/' + today.id}>Today we ${b(today.plan.toLowerCase())}<//>`
    : today ? html`<${Say} href=${'#/foryou/cause/' + today.id}>${causeLine(today, report)}<//>`
    : html`<${Say}>Here’s a move ${b('worth fixing')} from your games<//>`;
  return html`<div class="page fy">
    <${Stage} top=${top} say=${say} board=${hero ? html`<${OwnBoard} item=${hero} />` : null} boardHref=${hero && (asksPro ? FIX_WITH_PRO.href : mistakeHref(hero))}
      action=${!hero ? { href: '#/play', label: 'Play a game' } : asksPro ? FIX_WITH_PRO
        : { href: mistakeHref(hero), label: taskOf(hero, dangerOf(hero)), testid: 'forYouFindIt', onClick: gift ? () => giveCauseRound(gift) : null }} />
    ${isPro ? html`<${MemberSections} report=${report} causes=${causes} today=${today} hero=${hero} open=${open} />`
      : causes.length > 1 ? html`<${OtherCauses} causes=${causes.slice(1)} offersPro=${!asksPro} />` : null}
    ${!today && checking.get().active ? html`<p class="finding" role="status"><span class="spinner"></span>Finding what costs you the most games</p>` : null}
    <${Doors} />
  </div>`;
}
const dayNumber = () => { const now = new Date(); return Math.floor(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 864e5); };

function FirstOpen({ top }) {
  return html`<div class="page fy">
    <${Stage} top=${top} say=${html`<${Say}>I’ll find out ${b('why you lose')}, and help you fix it<//>`}><${CheckMyGames} /><//>
    <${WhatYouGet} />
    <a class="quiet-link" href="#/learn">I don’t play online</a>
  </div>`;
}
const gamesWord = count => `${count.toLocaleString()} ${count === 1 ? 'game' : 'games'}`;
/** The other causes, each named with its number and each with its own training. Pro is offered here only once
 *  today's free positions are used, and not a second time when the board's button names it already. */
function OtherCauses({ causes, offersPro }) {
  return html`<section><h2>What else cost you games</h2>
    <div class="card rows">${causes.map(cause => html`<a class="picture-row" href=${'#/foryou/cause/' + cause.id}>
        <${CausePicture} id=${cause.id} /><span class="grow">${cause.title}<small>${gamesWord(cause.games)}</small></span>${chevron}</a>`)}
      ${!offersPro || remaining('positions') ? null : html`<div class="rows-action"><a class="btn pro wide" href="#/pro" data-testid="fixWithPro">${causes.length > 1 ? 'Fix these' : 'Fix this'} with Pro, 7 days free</a></div>`}</div>
  </section>`;
}

/** Pro: what comes after today's board, and whether each cause is going away. */
function MemberSections({ report, causes, today, hero, open }) {
  const puzzle = usePicks(today?.theme ?? null, 1)?.[0];
  const next = open.find(i => i !== hero && today && !today.kinds.includes(i.mistake.kind)) ?? open.find(i => i !== hero);
  const rows = report.month ?? causes;
  const most = Math.max(1, ...rows.map(c => Math.max(c.before ?? 0, c.after ?? 0)));
  return html`${next || puzzle ? html`<section><h2>Then</h2><div class="board-grid two">
      ${next ? html`<a class="card board-card" href=${mistakeHref(next)}><${OwnBoard} item=${next} /><span>${taskOf(next, dangerOf(next))}</span></a>` : null}
      ${puzzle ? html`<${PuzzleCard} puzzle=${puzzle} theme=${today.theme} label="A puzzle like yours" />` : null}</div></section>` : null}
    ${rows.length ? html`<section><h2>${report.month ? 'Losses, last month and this month' : 'What cost you games'}</h2>
      <div class="card rows">${rows.map(cause => html`<a class="picture-row small" href=${'#/foryou/cause/' + cause.id} aria-label=${report.month ? `${cause.title}, ${cause.before} to ${cause.after}` : null}>
        <${CausePicture} id=${cause.id} />
        <span class="grow">${cause.title}${report.month ? html`<span class="two-bars" aria-hidden="true">${cause.before ? html`<i style=${`width:${(100 * cause.before) / most}%`}></i>` : null}${cause.after ? html`<i class=${cause.after > cause.before ? 'bad' : cause.after < cause.before ? 'good' : 'same'} style=${`width:${(100 * cause.after) / most}%`}></i>` : null}</span>` : null}</span>
        ${!report.month ? html`<span class="row-value">${gamesWord(cause.games)}</span>`
          : cause.after ? html`<span class="row-value"><span class="muted">${cause.before} to</span> ${cause.after}</span>` : html`<span class="row-check">${icons.check}</span>`}</a>`)}</div></section>` : null}`;
}

/** Everything else from the player's own games. */
function Doors() {
  return html`<nav class="card doors" aria-label="All your practice">
    <a href="#/foryou/mistakes"><span><${Piece} piece="bk" fallen=${true} /></span>Mistakes</a>
    <a href="#/foryou/openings"><span><${Piece} piece="wp" /></span>Openings</a>
    <a href="#/foryou/traps"><span><${Piece} piece="bn" /></span>Traps</a></nav>`;
}

// ---------------------------------------------------------------- Puzzles like the player's own mistakes

/** The day's puzzles on a theme near the player's puzzle rating: the same ones until they are solved. */
function usePicks(theme, count) {
  const { data } = useData(theme ? './data/puzzles.json' : null);
  const { completed, rating } = useStore(puzzleProgress);
  return useMemo(() => {
    if (!data || !theme) return null;
    const target = rating.value ?? 800, fresh = data.filter(p => p.themes.includes(theme) && !completed[p.id]);
    const near = fresh.filter(p => Math.abs(p.rating - target) < 200), pool = near.length >= count ? near : fresh;
    const start = dayNumber() * 7;
    // Even steps through the pool, so no two are the same.
    const shown = Math.min(count, pool.length), step = Math.floor(pool.length / Math.max(1, shown));
    return Array.from({ length: shown }, (_, i) => pool[(start + i * step) % pool.length]);
  }, [data, theme, completed, count]);
}
function PuzzleCard({ puzzle, theme, label }) {
  const board = html`<${Thumb} fen=${puzzle.fen} orientation=${puzzle.fen.split(' ')[1]} />`;
  return html`<a class=${cx('card board-card', !label && 'plain')} href=${`#/learn/puzzles/play?theme=${theme}&id=${puzzle.id}`} aria-label=${label ?? 'A puzzle like yours'}>
    ${board}${label ? html`<span>${label}</span>` : null}</a>`;
}

// ---------------------------------------------------------------- The fix for one cause

export function CausePage({ id, train }) {
  useStores(games, ownPractice, mistakeReviews, pro, ledger);
  const { list, loaded, reviews } = games.get();
  const { data: lessons } = useData('./data/lessons.json');
  const cause = causeByID(id), solved = ownPractice.get().solved;
  const items = useMemo(() => practiceItems(), [list, reviews]);
  const report = useMemo(() => shownReport(list, reviews), [list, reviews]);
  const puzzles = usePicks(cause?.theme ?? null, 3);
  const [queue, setQueue] = useState(null);
  useEffect(() => { if (!cause) go('/foryou', true); }, [cause]);
  // A round keeps its positions while they are being solved.
  // It starts with the positions that are open to the player, so the limit page never comes first.
  useEffect(() => {
    const round = train && loaded && cause ? trainingFor(cause, items, solved, report) : null;
    setQueue(round && [...round.filter(i => permits('positions', i.id)), ...round.filter(i => !permits('positions', i.id))]);
  }, [train, loaded, cause]);
  const top = html`<${StageTitle} title=${cause?.title ?? ''} backTo="/foryou" />`;
  if (!cause || !loaded) return html`<div class="page fy"><${Stage} top=${top} /></div>`;
  if (train) return queue?.length ? html`<${PracticeSession} queue=${queue} round=${true} title=${cause.title} backTo=${'/foryou/cause/' + id} />` : null;
  const set = trainingFor(cause, items, solved, report), first = set[0];
  // The cause the coach named: its first round is free once, whatever was used today.
  const named = clearReport(report) && report.causes[0]?.id === cause.id;
  const gift = named && !pro.get().pro && !causeRoundGiven() && openFor(cause, items, solved, report).length ? firstRound(cause, items, solved, report) : null;
  // The round starts with a position that is open to the player. With none, the button says what it opens, which is
  // Pro and never the limit page.
  const start = gift ? first : set.find(i => permits('positions', i.id));
  const count = gift ? set.length : trainable(set.map(i => i.id));
  const marks = recentMarks(report, reviews, cause);
  const [type, target] = cause.help.split(':');
  const help = type === 'course' ? { href: '#/learn/practice/' + target, label: COURSES[target].title } : { href: '#/learn/lesson/' + target, label: lessons?.find(l => l.id === target)?.title ?? 'Open the lesson' };
  return html`<div class="page fy">
    <${Stage} top=${top} say=${html`<${Say}>${HABIT[id]}<//>`} board=${first ? html`<${OwnBoard} item=${start ?? first} />` : null}
      action=${!first ? help : !start ? FIX_WITH_PRO
        : { href: `#/foryou/cause/${id}/train`, label: count > 1 ? `Train on ${count} of your positions` : 'Train on your position', testid: 'causeTrain', onClick: gift ? () => giveCauseRound(gift) : null }} />
    ${report.run.length >= 5 ? html`<section><h2>${recentWords(id, marks)}</h2><div class="card pad strips">
      ${marks.before ? html`<${Strip} label="Before" marks=${marks.before} />` : null}
      <${Strip} label=${marks.before ? 'Last 10' : `Last ${marks.last.length}`} marks=${marks.last} /></div></section>` : null}
    ${puzzles?.length ? html`<section><h2>More like yours</h2><div class="board-grid three">${puzzles.map(puzzle => html`<${PuzzleCard} puzzle=${puzzle} theme=${cause.theme} />`)}</div></section>` : null}
  </div>`;
}
/** Ten games as ten squares: a red one lost the piece it shows. */
function Strip({ label, marks }) {
  const count = marks.filter(Boolean).length;
  return html`<div class="strip" role="img" aria-label=${`${label}: ${count} of ${marks.length} games`}><span>${label}</span>
    <span class="squares10" style=${`grid-template-columns:repeat(${marks.length},minmax(0,1fr));max-width:${marks.length * 10}%`}>${marks.map((piece, index) => html`<i class=${cx(piece && 'red')}>${piece ? html`<${Piece} piece=${piece} />` : null}</i>`)}</span>
  </div>`;
}

// ---------------------------------------------------------------- Openings

/** "Pirc Defense" is "Pirc" to anyone who plays it. */
const KEEPS_GAME = /^(Center|Italian|Scotch|Vienna|Three Knights|Four Knights|Bishop.s|Queen.s Pawn|King.s Pawn) Game$/;
export const shortOpening = name => (KEEPS_GAME.test(name) ? name : name.replace(/ (Defense|Game|Opening)$/, ''));

/** Each opening with three games or more, the one that wins least first. Both sides count together; `color` is the usual one. */
export function openingResults(list) {
  const names = new Map();
  for (const o of topOpenings(list)) {
    const known = names.get(o.name);
    names.set(o.name, known ? { ...known, games: known.games + o.games, wins: known.wins + o.wins } : o);
  }
  return [...names.values()].filter(o => o.games >= 3).sort((a, b) => a.wins / a.games - b.wins / b.games || b.games - a.games);
}

export function OpeningsPage() {
  useStore(games);
  const { list, loaded, reviews } = games.get();
  const { data: lessons } = useData('./data/lessons.json');
  const openings = useMemo(() => openingResults(list).slice(0, 12), [list]);
  const found = useMemo(() => openingSlip(list, reviews), [list, reviews]);
  const top = html`<${StageTitle} title="Openings" backTo="/foryou" />`;
  const sample = o => replay(o.sample.root, o.sample.moves.slice(0, 9)).fen();
  if (!loaded || !openings.length) return html`<div class="page fy"><${Stage} top=${top} say=${loaded ? html`<${Say}>Play ${b('three games')} with an opening to see it here<//>` : null} /></div>`;
  // The move they get wrong comes first where something fixes it: the opening's lesson, or else the position itself.
  const again = found && !openingLesson(lessons, found.name) ? practiceItems().find(i => found.at.includes(i.id)) : null;
  const slip = found && (again || openingLesson(lessons, found.name)) ? found : null;
  const worst = openings.find(o => openingLesson(lessons, o.name)) ?? openings[0];
  const focus = slip?.name ?? worst.name, name = shortOpening(focus), lesson = openingLesson(lessons, focus);
  const words = slip && moveWords(slip.fen, slip.best);
  const action = lesson ? { href: openingHref(lesson, (slip ?? worst).color), label: `Fix your ${name}` } : again ? { href: mistakeHref(again), label: 'Play the right move' } : null;
  return html`<div class="page fy">
    <${Stage} top=${top} action=${action}
      say=${html`<${Say}>${slip ? html`${words.verb}${words.object ? html` ${b(words.object)}` : ' here'}. You missed it in ${gamesWord(slip.games)}` : html`The ${b(name)} wins you the fewest games`}<//>`}
      board=${slip ? html`<${Thumb} fen=${slip.fen} orientation=${slip.color} marks=${{ [slip.best.slice(2, 4)]: 'green' }}
          arrows=${[{ from: slip.played.slice(0, 2), to: slip.played.slice(2, 4), color: 'red' }, { from: slip.best.slice(0, 2), to: slip.best.slice(2, 4), color: 'green' }]} label=${`Your ${name}`} />`
        : html`<${Thumb} fen=${sample(worst)} orientation=${worst.color} label=${`Your ${name}`} />`} />
    <section><h2>Games won</h2><div class="card rows">${openings.map(o => {
      const own = openingLesson(lessons, o.name), won = Math.round((100 * o.wins) / o.games);
      const row = html`<${CornerOf} fen=${sample(o)} orientation=${o.color} /><span class="grow">${shortOpening(o.name)}<span class="bar"><i class=${won < 40 ? 'bad' : 'good'} style=${`width:${won}%`}></i></span></span><span class="row-value">${won}%</span>`;
      return own ? html`<a class="picture-row small" href=${openingHref(own, o.color)}>${row}</a>` : html`<div class="picture-row small">${row}</div>`;
    })}</div></section>
  </div>`;
}

// ---------------------------------------------------------------- Traps

/** The traps from the player's games with their Road to 2000+ lessons, one row for each name. */
function useTraps(list) {
  const { data: index } = useData('./data/road/traps.json');
  const [counts, setCounts] = useState(null);
  useEffect(() => {
    let live = true;
    trapEncounters(list).then(found => live && setCounts(found), () => live && setCounts([]));
    return () => { live = false; };
  }, [list]);
  return useMemo(() => {
    if (!index || !counts) return null;
    const lessons = new Map(index.lessons.map(l => [l.id, l])), titles = new Set();
    return counts.map(count => {
      const lesson = lessons.get(count.lessonID), title = lesson && trapTitle(lesson);
      if (!lesson || titles.has(title)) return null;
      titles.add(title);
      // The one who falls for a trap plays against its side.
      return { count, lesson, title, href: `#/learn/road/trap/${lesson.id}/${Math.max(0, lesson.exercises.indexOf(count.id))}`, side: count.role === 'trap' ? lesson.side : lesson.side === 'w' ? 'b' : 'w' };
    }).filter(Boolean);
  }, [index, counts]);
}

/** The wrong move and the right one, in the fewest words. */
function trapLine(fen, wrong, right) {
  const not = moveWords(fen, wrong), yes = moveWords(fen, right);
  const avoid = `Don’t ${not.verb[0].toLowerCase()}${not.verb.slice(1)}${not.object ? ' ' + not.object : ''}. `;
  if (not.verb === yes.verb && not.object === yes.object) return html`Not that way. ${yes.verb} ${b(yes.object)} here instead`;
  return html`${avoid}${yes.verb}${yes.object ? html` ${b(yes.object)}` : null}`;
}

export function TrapsMetPage() {
  useStore(games);
  const { list, loaded } = games.get();
  const traps = useTraps(list);
  const top = html`<${StageTitle} title="Traps" backTo="/foryou" />`;
  if (!loaded || !traps) return html`<div class="page fy"><${Stage} top=${top} /><div class="spinner" style="margin:40px auto"></div></div>`;
  if (!traps.length) return html`<div class="page fy"><${Stage} top=${top} say=${html`<${Say}>No traps in your games yet. ${b('Learn one')} and set it<//>`} action=${{ href: '#/learn/road', label: 'See the traps' }} /></div>`;
  const first = traps[0], fell = first.count.role === 'defense' && first.count.fell > 0, open = encounterShort(first.count) != null;
  const { moves, punish, answer } = first.count.line, tempting = moves[moves.length - 1];
  const fen = replay(START, first.count.role === 'defense' ? moves.slice(0, -1) : moves).fen();
  const right = first.count.role === 'defense' ? answer : punish, words = moveWords(fen, right);
  const at = uci => ({ from: uci.slice(0, 2), to: uci.slice(2, 4) });
  const name = /trap$/i.test(first.title) ? first.title : first.title + ' trap';
  return html`<div class="page fy">
    <${Stage} top=${top} action=${{ href: first.href, label: (first.count.role === 'defense' ? 'Beat the ' : 'Set the ') + name }}
      say=${html`<${Say}>${fell ? trapLine(fen, tempting, right) : open ? html`Your chance. ${words.verb}${words.object ? html` ${b(words.object)}` : null}` : html`You stop ${b('every trap')} you meet`}<//>`}
      board=${html`<${Thumb} fen=${fen} orientation=${first.side} marks=${{ [right.slice(2, 4)]: 'green', ...(fell ? { [tempting.slice(2, 4)]: 'red' } : {}) }}
        arrows=${[fell && { ...at(tempting), color: 'red' }, { ...at(right), color: 'green' }].filter(Boolean)} label=${first.title} />`} />
    ${traps.length > 1 ? html`<div class="card rows">${traps.slice(1).map(({ count, lesson, title, href, side }) => {
      const status = encounterShort(count);
      return html`<a class="picture-row square" href=${href}><${CornerOf} fen=${lesson.previewFEN} orientation=${side} cols=${4} rows=${4} around=${(count.role === 'defense' ? count.line.punish : count.line.moves[count.line.moves.length - 1]).slice(2, 4)} mark=${count.fell ? 'red' : 'green'} />
        <span class="grow">${title}</span>${status ? html`<span class=${cx('row-value', count.fell && 'bad')}>${status}</span>` : html`<span class="row-check" role="img" aria-label="You stop it">${icons.check}</span>`}</a>`;
    })}</div>` : null}
  </div>`;
}

// ---------------------------------------------------------------- Every mistake

/** Open positions first, with solved ones that are due again after the newest; the solved ones close the page. */
function practiceOrder(items, solved) {
  const due = dueReviews(items), again = new Set(due), open = openPositions(items, solved);
  return { open: [...open.slice(0, 1), ...due, ...open.slice(1)], solved: items.filter(i => solved[i.id] && !again.has(i)) };
}

/** One game's id or one position's id opens practice; no id shows every position as a board. */
export function MistakesPage({ id }) {
  useStores(games, ownPractice, mistakeReviews);
  const [shown, setShown] = useState(24);
  const [queue, setQueue] = useState(null);
  const { list, loaded, reviews } = games.get();
  const items = useMemo(() => practiceItems(), [list, reviews]);
  useEffect(() => {
    if (!loaded) return;
    if (!id) { setQueue(null); return; }
    // A game id practises that game's positions; a position id starts with it and goes on with the open ones.
    const byGame = items.filter(i => i.game.id === id), start = items.find(i => i.id === id);
    // The free first round on the named cause is trained as one round, not mixed with other positions.
    const given = start && inCauseRound(start.id) ? items.filter(i => inCauseRound(i.id) && !ownPractice.get().solved[i.id] && i !== start) : null;
    setQueue(byGame.length ? byGame : start ? [start, ...(given ?? practiceOrder(items, ownPractice.get().solved).open.filter(i => i !== start))] : []);
  }, [id, loaded]);
  const top = html`<${StageTitle} title="Find the better move" backTo="/foryou" />`;
  if (!loaded || (id && !queue)) return html`<div class="page fy"><${Stage} top=${top} /></div>`;
  if (id && queue.length) return html`<${PracticeSession} key=${id} queue=${queue} title="Find the better move" backTo="/foryou" />`;
  const order = practiceOrder(items, ownPractice.get().solved), all = [...order.open.map(item => [item, false]), ...order.solved.map(item => [item, true])];
  return html`<div class="page fy"><${Stage} top=${top} say=${all.length ? null : html`<${Say}>Your mistakes come here once ${b('a game is checked')}<//>`} />
    <div class="board-grid">${all.slice(0, shown).map(([item, done]) => html`<a class=${cx('card board-card', done && 'done')} href=${mistakeHref(item)}>
      <${OwnBoard} item=${item} />${done ? html`<i class="over check">${icons.check}</i>` : null}<span>${taskOf(item, dangerOf(item))}</span></a>`)}</div>
    ${all.length > shown ? html`<button class="btn wide" onClick=${() => setShown(shown + 24)}>Show more</button>` : null}
  </div>`;
}

function PracticeSession({ queue, title, backTo, round = false }) {
  const [index, setIndex] = useState(0);
  // A round counts the same positions as the button that started it.
  const [count] = useState(() => (round ? trainable(queue.map(i => i.id)) : queue.length));
  useStores(pro);
  const item = queue[index];
  const next = () => (index + 1 < queue.length ? setIndex(index + 1) : go(backTo));
  // Looking and paging take none of today's places: the first move or the answer does.
  if (!permits('positions', item.id)) return html`<${LimitPage} kind="positions" title="Your mistakes" onClose=${() => go(backTo)} />`;
  return html`<${OwnPosition} key=${item.id} item=${item} title=${title} backTo=${backTo} position=${`${index + 1} of ${index < count ? count : queue.length}`} onNext=${next} onPrevious=${index ? () => setIndex(index - 1) : null} />`;
}

function OwnPosition({ item, title, backTo, position, onNext, onPrevious }) {
  const { game, mistake, frame } = item;
  const root = game.root, before = game.moves.slice(0, mistake.ply);
  const startFen = replay(root, before).fen();
  const words = mistakeWords(mistake, game), danger = useMemo(() => dangerOf(item), [item]);
  // A solved position that is due again is answered as a review.
  const [review] = useState(() => dueReviews([item]).length > 0);
  const played = game.moves[mistake.ply];
  const [moves, setMoves] = useState([]);
  const [phase, setPhase] = useState('play'); // play | checking | wrong | solved
  const [coach, setCoach] = useState({ title: taskOf(item, danger), text: `You played ${sanOf(startFen, played)}. Find a better move.` });
  const [hint, setHint] = useState(0);
  const [missed, setMissed] = useState(false);
  const best = frame?.lines?.[0];
  const fen = replay(startFen, moves).fen();
  const sign = game.color === 'w' ? 1 : -1;

  async function move(uci) {
    if (phase !== 'play' || !openAllowance('positions', item.id)) return;
    setMoves([uci]);
    let good = soundMoves(frame).includes(uci), better = null;
    if (!good && uci !== played) {
      // A move the review didn't compare is checked now, the same way: within 90 centipawns of the best.
      setPhase('checking');
      setCoach({ title: 'Checking your move', text: null });
      try {
        const found = await search({ fen: startFen, moves: [uci], movetime: 900, multipv: 1 }, { priority: 2 });
        const score = (found.lines[0]?.score ?? 0) * sign, top = frame.best * sign;
        good = top >= 999000 ? score >= 999000 && mateMoves(score) <= mateMoves(top) + 1 : top - score <= 90;
        // Less good, but no mistake by the review's grades (up to 180): it counts, and the stronger move is named.
        if (!good && top < 999000 && found.lines[0] && top - score <= 180 && best) { good = true; better = sanOf(startFen, best.move); }
      } catch { good = false; }
    }
    if (good) {
      const line = (frame.lines.find(l => l.move === uci)?.pv ?? [uci]).slice(0, 5);
      setPhase('solved');
      setCoach({ title: 'Correct', text: better ? `That works too. Even better: ${better}.` : words.solved, tone: 'good' });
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
  const arrows = hint >= 2 && phase === 'play' && best ? [{ from: best.move.slice(0, 2), to: best.move.slice(2, 4), color: 'hint' }]
    : danger?.there && !hint && !moves.length && phase === 'play' ? [{ from: danger.from, to: danger.to, color: 'threat' }] : [];
  const highlights = hint === 1 && phase === 'play' && best ? { [best.move.slice(0, 2)]: 'rgba(242, 169, 59, 0.55)' } : {};
  return html`<${BoardFrame} title=${title} backTo=${backTo}
    board=${html`<${Board} fen=${fen} orientation=${game.color} movable=${phase === 'play' ? game.color : null} onMove=${move}
      lastMove=${moves.length ? moves[moves.length - 1] : before[before.length - 1]} arrows=${arrows} highlights=${highlights} label="Practice board" />`}
    side=${html`<div class="spread row small muted"><button class="btn small quiet" onClick=${onPrevious} disabled=${!onPrevious}>Previous</button><span>${position}</span><button class="btn small quiet" onClick=${onNext}>Next</button></div>
      <${Coach} title=${coach.title} text=${coach.text} tone=${coach.tone} />
      <div class="board-actions">
        ${phase === 'solved'
          ? html`<button class="btn primary" onClick=${onNext}>Next</button>`
          : html`<button class="btn" onClick=${async () => { openAllowance('positions', item.id); if (review) answerReview(item.id, 'missed'); setHint(2); setPhase('solved'); setCoach({ title: 'Solution', text: words.solved }); const line = best.pv.slice(0, 5); for (let i = 0; i < line.length; i++) { setMoves(line.slice(0, i + 1)); await wait(700); } }} disabled=${phase !== 'play' || !best}>Solution</button>
            <button class="btn" onClick=${() => setHint(h => Math.min(2, h + 1))} disabled=${phase !== 'play' || hint >= 2}><span style="width:20px;height:20px">${icons.bulb}</span>Hint</button>
            <button class="btn" onClick=${onNext}>Skip</button>`}
      </div>
      <a class="btn small quiet" href=${'#/library/game/' + encodeURIComponent(game.id)}>Open the game</a>`} />`;
}

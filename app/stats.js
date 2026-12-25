// Stats, as on iPhone: the player's rating with the next goal, and six skills. Each skill says one thing to work on and
// opens the lesson for it. Every number comes from games and reviews already saved in this browser.
import { html, useState, useEffect, useMemo, useStores, useData, cx, store } from './lib.js';
import { games, profiles } from './games.js';
import { pro } from './account.js';
import { CoachFace, icons } from './ui.js';
import { persisted } from './storage.js';
import { lessons as lessonProgress, courses } from './progress.js';
import { isStudied } from './learn.js';
import { COURSES, completedIn } from './practice.js';
import { openingLesson, openingResults, shortOpening } from './foryou.js';
import { Stage, StageTabs, Say, Piece } from './stage.js';
import { CheckMyGames, WhatYouGet } from './firstopen.js';

// ---------------------------------------------------------------- Skills

const ten = n => (n.total < 10 ? [n.hits, n.total] : [Math.round((10 * n.hits) / n.total), 10]);
/**
 * The six skills. `positive` counts hits as the good ones. `say` reads the good share, of ten where there are that
 * many, and `them` adds players the player meets.
 */
const AREAS = [
  { id: 'openings', title: 'Openings', piece: 'bp', minimum: 8, positive: false, path: ['lesson:open-center', 'lesson:open-develop', 'lesson:open-castle'],
    say: (n, of) => html`You come out of the opening fine in <b>${n} of ${of}</b> games`, them: n => `Players at your level in ${n}` },
  { id: 'tactics', title: 'Tactics', piece: 'bn', minimum: 8, positive: false, path: ['lesson:pattern-hangingPiece', 'lesson:protect-pieces', 'lesson:pattern-fork', 'lesson:pattern-pin', 'lesson:pattern-skewer'],
    say: (n, of) => html`You make a big mistake in <b>${of - n} of ${of}</b> games`, them: (n, of) => `Players at your level in ${of - n}` },
  { id: 'endgames', title: 'Endgames', piece: 'bk', minimum: 8, positive: false, path: ['lesson:end-king', 'lesson:end-promote', 'lesson:end-opposition', 'lesson:square-rule', 'lesson:end-rook'],
    say: (n, of) => html`You play <b>${n} of ${of}</b> endgames well`, them: n => `Players at your level play ${n}` },
  { id: 'convert', title: 'Finishing', piece: 'bq', minimum: 8, positive: true, path: ['lesson:two-rooks', 'lesson:queen-king-conversion', 'lesson:rook-king-conversion', 'lesson:trade-queens'],
    say: (n, of) => html`You win <b>${n} of ${of}</b> winning games`, them: n => `Players at your level win ${n}` },
  { id: 'save', title: 'Defending', piece: 'br', minimum: 8, positive: true, path: ['course:kingDefense', 'lesson:pattern-defensiveMove', 'lesson:perpetual-check', 'lesson:save-stalemate'],
    say: (n, of) => html`You save <b>${n} of ${of}</b> losing games`, them: n => `Players at your level save ${n}` },
  { id: 'clock', title: 'Clock', piece: 'clock', minimum: 4, positive: false, path: ['course:beforeYouMove', 'lesson:candidate-moves', 'lesson:prophylaxis'],
    say: (n, of) => (n * 2 >= of ? html`Your big mistakes come with <b>time left</b> on the clock` : html`<b>${of - n} of ${of}</b> big mistakes come when your time runs out`), them: null },
];
const EVEN = 0.05;
const GAMES = 40;

function totals() { return Object.fromEntries(AREAS.map(a => [a.id, { hits: 0, total: 0 }])); }
function add(t, side, ending, won, lost) {
  if (side.opening != null) { t.openings.total++; if (side.opening) t.openings.hits++; }
  t.tactics.total++; if (side.drop) t.tactics.hits++;
  if (ending) { t.endgames.total++; if (side.endDrop) t.endgames.hits++; }
  if (side.winning != null) { t.convert.total++; if (won) t.convert.hits++; }
  if (side.losing != null) { t.save.total++; if (!lost) t.save.hits++; }
  t.clock.total += side.high + side.middle + side.low; t.clock.hits += side.low;
}
const good = (area, n) => (area.positive ? n : { hits: n.total - n.hits, total: n.total });
const rate = (area, n) => (n.total >= area.minimum ? n.hits / n.total : null);
export const areaScore = (area, n) => (n.total >= area.minimum ? Math.round((good(area, n).hits / Math.max(1, n.total)) * 100) : null);

/** The six skills from the newest checked games. */
export function playerAreas(list, reviews, limit = GAMES) {
  const own = totals(), other = totals();
  let counted = 0;
  for (const game of list) {
    if (counted >= limit) break;
    const review = reviews[game.id], facts = review?.areas;
    if (!review?.complete || !facts) continue;
    counted++;
    const won = game.outcome === 'win', lost = game.outcome === 'loss';
    add(own, facts.own, facts.endgame, won, lost);
    // The computer is not a player at your level.
    if (!game.engineOpponent) add(other, facts.other, facts.endgame, lost, won);
  }
  const gaps = AREAS.map(area => {
    const mine = rate(area, own[area.id]), theirs = rate(area, other[area.id]);
    return mine == null || theirs == null || mine === theirs ? null : { area, lead: (mine - theirs) * (area.positive ? 1 : -1) };
  }).filter(Boolean);
  const widestOf = items => items.reduce((best, gap) => (best && Math.abs(best.lead) >= Math.abs(gap.lead) ? best : gap), null);
  const band = EVEN + 1e-12;
  const wide = widestOf(gaps.filter(g => g.lead < -band)) ?? widestOf(gaps.filter(g => g.lead > band)) ?? widestOf(gaps);
  const score = area => areaScore(area, own[area.id]);
  const scored = AREAS.filter(a => score(a) != null);
  const lowest = scored.reduce((low, a) => (!low || score(a) < score(low) ? a : low), null);
  return { own, other, counted, widest: wide?.area ?? null, score, focus: wide && wide.lead < -band ? wide.area : lowest,
    comparable: area => own[area.id].total >= area.minimum && other[area.id].total >= area.minimum };
}

/** The first step of a skill's path that isn't done: a lesson, or a course until five of its positions are. */
function useStep(area, list) {
  const { data: lessonList } = useData('./data/lessons.json');
  if (!area || !lessonList) return null;
  const progress = lessonProgress.get();
  // The opening that wins least comes before the general opening lessons.
  const worst = area.id === 'openings' ? openingResults(list).map(o => openingLesson(lessonList, o.name)).find(l => l && !isStudied(progress, l.id)) : null;
  if (worst) return { href: '#/learn/lesson/' + worst.id, label: 'Learn the ' + shortOpening(worst.title) };
  const steps = area.path.map(help => {
    const [type, id] = help.split(':');
    if (type === 'course') return { href: '#/learn/practice/' + id, label: COURSES[id].title, done: completedIn(id) >= 5 };
    const lesson = lessonList.find(l => l.id === id);
    return lesson && { href: '#/learn/lesson/' + id, label: lesson.title, done: isStudied(progress, id) };
  }).filter(Boolean);
  return steps.find(s => !s.done) ?? steps[0] ?? null;
}

const CLOCK = html`<svg viewBox="0 0 100 100" class="piece-icon" width="40" height="40" aria-hidden="true"><g class="clock-body"><rect x="43" y="10" width="14" height="12" rx="3"/><circle cx="50" cy="54" r="33"/></g><circle cx="50" cy="54" r="24" fill="#F3EEE4"/><path d="M50 38V54L61 61" fill="none" stroke="#303B46" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

function SkillsCard({ list, reviews, isPro }) {
  const data = useMemo(() => playerAreas(list, reviews), [list, reviews]);
  const [chosen, setChosen] = useState(null);
  const area = chosen ?? data.focus ?? AREAS[1];
  const step = useStep(area, list), score = data.score(area);
  const own = good(area, data.own[area.id]), [hits, of] = ten(own);
  const compares = data.comparable(area) && area.them && of === 10 && (isPro || data.widest === area);
  const theirs = compares ? Math.round((10 * good(area, data.other[area.id]).hits) / data.other[area.id].total) : null;
  const missing = area.minimum - own.total;
  return html`<section><h2>Your skills</h2><div class="card skills">
    <div class="skill-bars" role="group" aria-label="Your skills">${AREAS.map(a => {
      const value = data.score(a);
      return html`<button aria-pressed=${a === area} aria-label=${`${a.title}, ${value ?? 'not enough games yet'}`} onClick=${() => setChosen(a)}>
        ${a.piece === 'clock' ? CLOCK : html`<${Piece} piece=${a.piece} />`}<span class=${cx('skill-bar', value == null && 'empty')} style=${`height:${Math.max(26, (value ?? 0) * 1.4)}px`}>${value ?? ''}</span><span class="skill-name">${a.title}</span></button>`;
    })}</div>
    <div class="skill-say"><${CoachFace} size=${52} /><p>${score != null ? html`${area.say(hits, of)}${theirs != null && theirs !== hits ? '. ' + area.them(theirs, 10) : ''}`
      : area.id === 'clock' ? 'Your clock shows here after a few timed games' : html`<b>${missing}</b> more ${{ endgames: 'endgame', convert: 'winning position', save: 'losing position' }[area.id] ?? 'checked game'}${missing === 1 ? '' : 's'} to see this`}</p></div>
    ${step ? html`<a class="btn primary wide" href=${step.href}>${step.label}</a>` : null}
    ${isPro ? null : html`<a class="skill-lock" href="#/pro">${icons.lock}Compare every skill</a>`}
  </div></section>`;
}

// ---------------------------------------------------------------- Rating

const ratingsStore = persisted('profileRatings', {});
async function fetchRatings(site, name) {
  if (site === 'chesscom') {
    const response = await fetch(`https://api.chess.com/pub/player/${encodeURIComponent(name.toLowerCase())}/stats`);
    if (!response.ok) throw new Error('ratings');
    const stats = await response.json();
    return [['Daily', stats.chess_daily], ['Rapid', stats.chess_rapid], ['Blitz', stats.chess_blitz], ['Bullet', stats.chess_bullet]]
      .filter(([, pool]) => pool?.last?.rating > 0).map(([category, pool]) => ({ category, value: pool.last.rating, provisional: false }));
  }
  const response = await fetch(`https://lichess.org/api/user/${encodeURIComponent(name)}`, { headers: { Accept: 'application/json' } });
  if (!response.ok) throw new Error('ratings');
  const user = await response.json();
  if (String(user.id).toLowerCase() !== name.toLowerCase()) throw new Error('ratings');
  return [['correspondence', 'Correspondence'], ['classical', 'Classical'], ['rapid', 'Rapid'], ['blitz', 'Blitz'], ['bullet', 'Bullet'], ['ultraBullet', 'UltraBullet']]
    .filter(([key]) => user.perfs?.[key]?.games > 0 && user.perfs[key].rating > 0)
    .map(([key, category]) => ({ category, value: user.perfs[key].rating, provisional: user.perfs[key].prov === true }));
}
const refreshing = store({});
async function refreshRatings(site, name, force = false) {
  const saved = ratingsStore.get()[site];
  if (!force && saved?.name === name && Date.now() - saved.fetchedAt < 60 * 60 * 1000) return;
  if (refreshing.get()[site]) return;
  refreshing.patch({ [site]: true });
  try {
    const values = await fetchRatings(site, name);
    ratingsStore.set({ ...ratingsStore.get(), [site]: { name, values, fetchedAt: Date.now() } });
  } catch { /* Ratings are a glance; the last ones stay. */ }
  refreshing.patch({ [site]: false });
}
const SITE = { 'chess.com': 'chesscom', lichess: 'lichess' };
const SITE_NAME = { chesscom: 'Chess.com', lichess: 'Lichess' };
const CLASSES = { rapid: 'Rapid', blitz: 'Blitz', bullet: 'Bullet', classical: 'Classical', daily: 'Daily' };
const DAY = 864e5;

/** The player's rating in each kind of game they play, newest last, from the ratings written in their games. */
export function ratingLines(list, saved, now = Date.now()) {
  const lines = new Map();
  for (const game of list) {
    const value = game.color === 'w' ? game.whiteElo : game.blackElo, site = SITE[game.source];
    if (!site || !CLASSES[game.timeClass] || !(value >= 100) || game.rated === false) continue;
    const key = site + ':' + game.timeClass;
    (lines.get(key) ?? lines.set(key, { key, site, kind: game.timeClass, points: [] }).get(key)).points.push({ t: Date.parse(game.date), value });
  }
  const recent = line => line.points.filter(p => p.t > now - 90 * DAY).length;
  return [...lines.values()].filter(l => l.points.length >= 5).map(line => {
    const points = line.points.sort((a, b) => a.t - b.t);
    // The site's own number is newer than the last game's: a game carries the rating from before it.
    const current = saved[line.site]?.values?.find(v => v.category === CLASSES[line.kind])?.value;
    if (current && saved[line.site].fetchedAt > points[points.length - 1].t) points.push({ t: saved[line.site].fetchedAt, value: current });
    const value = points[points.length - 1].value, before = points.filter(p => p.t <= now - 30 * DAY).pop() ?? points[0];
    const shown = points.filter(p => p.t > now - 90 * DAY);
    return { ...line, value, change: value - before.value, points: (shown.length >= 5 ? shown : points).slice(-60), goal: Math.floor((value + 109) / 100) * 100 };
  }).sort((a, b) => recent(b) - recent(a) || b.points.length - a.points.length).slice(0, 3);
}

/** A soft line through every point. It never swings past them, so it shows no rating the player didn't have. */
export function softLine(at) {
  const step = at.map((p, i) => i && (p[1] - at[i - 1][1]) / (p[0] - at[i - 1][0])), n = v => v.toFixed(1);
  const lean = at.map((_, i) => {
    // It leaves the first point and reaches the last one along its own direction.
    const a = i ? step[i] : step[1] ?? 0, b = step[i + 1] ?? a;
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
  });
  return at.map((p, i) => {
    if (!i) return `M${n(p[0])} ${n(p[1])}`;
    const q = at[i - 1], third = (p[0] - q[0]) / 3;
    return `C${n(q[0] + third)} ${n(q[1] + third * lean[i - 1])} ${n(p[0] - third)} ${n(p[1] - third * lean[i])} ${n(p[0])} ${n(p[1])}`;
  }).join('');
}

function Rating({ lines }) {
  const [chosen, setChosen] = useState(null);
  const line = lines.find(l => l.key === chosen) ?? lines[0];
  const twoSites = new Set(lines.map(l => l.site)).size > 1;
  const W = matchMedia('(min-width: 700px)').matches ? 760 : 390, H = 168, values = line.points.map(p => p.value), low = Math.min(...values) - 8;
  const y = v => H - 12 - ((v - low) / (line.goal - low)) * (H - 34);
  const at = line.points.map((p, i) => [16 + (i * (W - 72)) / Math.max(1, line.points.length - 1), y(p.value)]);
  const path = softLine(at), last = at[at.length - 1];
  return html`<div class="rating">
    <p class="rating-now"><b>${line.value.toLocaleString()}</b>${line.change ? html`<span class=${line.change > 0 ? 'up' : ''}>${line.change > 0 ? '+' : '−'}${Math.abs(line.change)} this month</span>` : null}</p>
    ${lines.length > 1 ? html`<div class="rating-kinds" role="group" aria-label="Kind of game">${lines.map(l => html`<button aria-pressed=${l === line} onClick=${() => setChosen(l.key)}>${CLASSES[l.kind]}${twoSites ? ' ' + SITE_NAME[l.site] : ''}</button>`)}</div>` : null}
    <svg viewBox=${`0 0 ${W} ${H}`} role="img" aria-label=${`${CLASSES[line.kind]} rating ${line.value}. The next goal is ${line.goal}`}>
      <defs><linearGradient id="ratingFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" class="fill-top" /><stop offset="1" class="fill-end" /></linearGradient>
        <linearGradient id="ratingSides" gradientUnits="userSpaceOnUse" x1="16" y1="0" x2=${last[0]} y2="0"><stop offset="0" stop-color="#000" /><stop offset=".16" stop-color="#fff" /><stop offset=".84" stop-color="#fff" /><stop offset="1" stop-color="#000" /></linearGradient>
        <mask id="ratingSoft" maskUnits="userSpaceOnUse" x="0" y="0" width=${W} height=${H}><rect width=${W} height=${H} fill="url(#ratingSides)" /></mask></defs>
      <path class="goal" d=${`M16 ${y(line.goal)}H${W - 58}`} /><text x=${W - 14} y=${y(line.goal) + 5} text-anchor="end">${line.goal}</text>
      <path d=${`${path}V${H}H16Z`} fill="url(#ratingFill)" mask="url(#ratingSoft)" /><path class="line" d=${path} /><circle class="halo" cx=${last[0]} cy=${last[1]} r="11" /><circle cx=${last[0]} cy=${last[1]} r="5.5" />
    </svg></div>`;
}

// ---------------------------------------------------------------- The page

export function StatsPage() {
  useStores(games, profiles, ratingsStore, pro, lessonProgress, courses);
  const { list, loaded, reviews } = games.get(), names = profiles.get(), saved = ratingsStore.get();
  const finished = useMemo(() => list.filter(g => g.outcome && ['w', 'b'].includes(g.color)), [list]);
  const lines = useMemo(() => ratingLines(finished, saved), [finished, saved]);
  useEffect(() => { for (const site of ['chesscom', 'lichess']) if (names[site]) refreshRatings(site, names[site]); }, [names.chesscom, names.lichess]);
  const top = html`<${StageTabs} current="stats" />`;
  if (!loaded) return html`<div class="page fy"><${Stage} top=${top} /></div>`;
  if (!list.length) return html`<div class="page fy"><${Stage} top=${top} say=${html`<${Say}>I’ll find out <b>why you lose</b>, and help you fix it<//>`}><${CheckMyGames} /><//><${WhatYouGet} /></div>`;
  return html`<div class="page fy">
    <${Stage} top=${top}>${lines.length ? html`<${Rating} lines=${lines} />` : null}<//>
    <${SkillsCard} list=${finished} reviews=${reviews} isPro=${pro.get().pro} />
  </div>`;
}

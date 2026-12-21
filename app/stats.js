// Stats, as on iPhone (`PlayerInsights.swift`, `AreaRadar.swift`, `GameProgress.swift`): your areas against the
// players you face, your ratings, results for a time range, how games ended, opening performance, move quality,
// game phases, and Move trends. Every number comes from games and reviews already saved in this browser.
import { html, useState, useEffect, useMemo, useStore, useStores, plural, shortDate, cx, store, useData, loadJSON } from './lib.js';
import { games, profiles, syncProfiles } from './games.js';
import { pro } from './account.js';
import { Segments, practiceItems } from './foryou.js';
import { AddGames, opponentOf } from './library.js';
import { Thumb, GRADE_COLORS } from './board.js';
import { TitleBar, Coach, icons, chevron, go } from './ui.js';
import { replay } from './chess.js';
import { phaseOf, mistakeWords } from './insights.js';
import { openingOf } from './openings.js';
import { persisted, readDevice, writeDevice } from './storage.js';
import { lessons as lessonProgress, courses, ownPractice } from './progress.js';
import { isStudied, lessonRoot, lessonSide } from './learn.js';
import { COURSES } from './practice.js';

// ---------------------------------------------------------------- Areas

const AREAS = [
  { id: 'openings', title: 'Openings', minimum: 8, positive: false, path: ['lesson:open-center', 'lesson:open-develop', 'lesson:open-castle'],
    words: f => `Came out of the opening fine in ${f}`, sentence: (a, b) => `You came out of the opening fine in ${a} games. Players you face in ${b}.` },
  { id: 'tactics', title: 'Tactics', minimum: 8, positive: false, path: ['lesson:pattern-hangingPiece', 'lesson:protect-pieces', 'lesson:pattern-fork', 'lesson:pattern-pin', 'lesson:pattern-skewer'],
    words: f => `No big drop in ${f} games`, sentence: (a, b) => `You had no big drop in ${a} games. Players you face in ${b}.` },
  { id: 'endgames', title: 'Endgames', minimum: 8, positive: false, path: ['lesson:end-king', 'lesson:end-promote', 'lesson:end-opposition', 'lesson:square-rule', 'lesson:end-rook'],
    words: f => `No big drop in ${f} endgames`, sentence: (a, b) => `You had no big drop in ${a} endgames. Players you face in ${b}.` },
  { id: 'convert', title: 'Converting wins', minimum: 8, positive: true, path: ['lesson:two-rooks', 'lesson:queen-king-conversion', 'lesson:rook-king-conversion', 'lesson:trade-queens'],
    words: f => `Won ${f} winning positions`, sentence: (a, b) => `You won ${a} winning positions. Players you face won ${b}.` },
  { id: 'save', title: 'Saving bad games', minimum: 8, positive: true, path: ['course:kingDefense', 'lesson:pattern-defensiveMove', 'lesson:perpetual-check', 'lesson:save-stalemate'],
    words: f => `Saved ${f} losing positions`, sentence: (a, b) => `You saved ${a} losing positions. Players you face saved ${b}.` },
  { id: 'clock', title: 'Clock', minimum: 4, positive: false, path: ['course:beforeYouMove', 'lesson:candidate-moves', 'lesson:prophylaxis'],
    words: f => `Had more than 10% of the time for ${f} big drops`, sentence: (a, b) => `You had time left for ${a} big drops. Players you face for ${b}.` },
];
const AREA_BY_ID = Object.fromEntries(AREAS.map(a => [a.id, a]));
const EVEN = 0.05;
const FIRST_SCORE = 8;

function totals() { return { ...Object.fromEntries(AREAS.map(a => [a.id, { hits: 0, total: 0 }])), high: 0, middle: 0, low: 0 }; }
function add(t, side, ending, won, lost) {
  if (side.opening != null) { t.openings.total++; if (side.opening) t.openings.hits++; }
  t.tactics.total++; if (side.drop) t.tactics.hits++;
  if (ending) { t.endgames.total++; if (side.endDrop) t.endgames.hits++; }
  if (side.winning != null) { t.convert.total++; if (won) t.convert.hits++; }
  if (side.losing != null) { t.save.total++; if (!lost) t.save.hits++; }
  t.clock.total += side.high + side.middle + side.low; t.clock.hits += side.low;
  t.high += side.high; t.middle += side.middle; t.low += side.low;
}
/** Whether a game counts in an area, as `add` counts it. */
function countsIn(area, side, ending) {
  return area === 'openings' ? side.opening != null : area === 'tactics' ? true : area === 'endgames' ? ending
    : area === 'convert' ? side.winning != null : area === 'save' ? side.losing != null : side.high + side.middle + side.low > 0;
}
const good = (area, n) => (area.positive ? n : { hits: n.total - n.hits, total: n.total });
const rate = (area, n) => (n.total >= area.minimum ? n.hits / n.total : null);
export const areaScore = (area, n) => (n.total >= area.minimum ? Math.round((good(area, n).hits / Math.max(1, n.total)) * 100) : null);

/** The six areas from checked games, newest first; `limit` counts checked games only. */
export function playerAreas(list, reviews, limit = Infinity) {
  const own = totals(), other = totals();
  let counted = 0, ratings = 0, sum = 0, newest = null, losses = 0;
  const latest = {}, timeLosses = [];
  for (const game of list) {
    if (counted >= limit) break;
    const review = reviews[game.id], facts = review?.areas;
    if (!review?.complete || !facts) continue;
    counted++;
    const won = game.outcome === 'win', lost = game.outcome === 'loss';
    if (lost) { losses++; if (endingOf(game) === 'time') timeLosses.push(game); }
    const elo = game.source !== 'here' ? (game.color === 'w' ? game.blackElo : game.whiteElo) : null;
    if (elo >= 100 && elo <= 4000) { ratings++; sum += elo; }
    add(own, facts.own, facts.endgame, won, lost);
    // The computer is not a player you face.
    if (!game.engineOpponent) add(other, facts.other, facts.endgame, lost, won);
    newest ??= game.id;
    for (const area of AREAS) if (!latest[area.id] && countsIn(area.id, facts.own, facts.endgame)) latest[area.id] = { game, side: facts.own, endgame: facts.endgame, mistakes: review.practice ?? [] };
  }
  const gaps = AREAS.map(area => {
    const mine = rate(area, own[area.id]), theirs = rate(area, other[area.id]);
    return mine == null || theirs == null || mine === theirs ? null : { area, lead: (mine - theirs) * (area.positive ? 1 : -1) };
  }).filter(Boolean);
  const widestOf = items => items.reduce((best, gap) => (best && Math.abs(best.lead) >= Math.abs(gap.lead) ? best : gap), null);
  const band = EVEN + 1e-12;
  const wide = widestOf(gaps.filter(g => g.lead < -band)) ?? widestOf(gaps.filter(g => g.lead > band)) ?? widestOf(gaps);
  const score = area => areaScore(area, own[area.id]);
  const scored = score(AREA_BY_ID.tactics) == null ? [] : AREAS.filter(a => score(a) != null);
  const values = scored.map(a => ({ area: a, score: score(a) }));
  const min = values.reduce((m, v) => (!m || v.score < m.score ? v : m), null), max = values.reduce((m, v) => (!m || v.score > m.score ? v : m), null);
  const differ = min && max && min.score < max.score;
  const behind = wide && wide.lead < -band ? wide.area : null;
  const lowest = differ ? min.area : null, highest = differ ? max.area : null;
  return {
    own, other, counted, widest: wide?.area ?? null, averageRating: ratings ? Math.round(sum / ratings) : null, newest, latest, losses, timeLosses,
    score, scored, lowest, highest, focus: behind ?? lowest ?? scored[0] ?? null,
    comparable: area => own[area.id].total >= area.minimum && other[area.id].total >= area.minimum,
  };
}

// ---------------------------------------------------------------- Endings, results and periods

export const PERIODS = [['week', '7 days', 'Last 7 days', '7D'], ['month', '30 days', 'Last 30 days', '30D'], ['year', '1 year', 'Last year', '1Y'], ['all', 'All time', 'All time', 'All']];
function periodWindow(id, now = new Date()) {
  if (id === 'all') return null;
  const today = new Date(now); today.setHours(0, 0, 0, 0);
  const end = new Date(today); end.setDate(end.getDate() + 1);
  const start = new Date(today);
  if (id === 'week') start.setDate(start.getDate() - 6);
  else if (id === 'month') start.setDate(start.getDate() - 29);
  else { start.setTime(end.getTime()); start.setFullYear(start.getFullYear() - 1); }
  return [start.getTime(), end.getTime()];
}
function previousWindow(id, now = new Date()) {
  const range = periodWindow(id, now);
  if (!range) return null;
  const start = new Date(range[0]);
  if (id === 'year') start.setFullYear(start.getFullYear() - 1); else start.setDate(start.getDate() - (id === 'week' ? 7 : 30));
  return [start.getTime(), range[0]];
}
const within = (list, range) => (range ? list.filter(g => { const t = Date.parse(g.date); return t >= range[0] && t < range[1]; }) : list);

const ENDING_TITLES = { checkmate: 'Checkmate', resignation: 'Resignation', time: 'Time expired', abandonment: 'Abandonment', stalemate: 'Stalemate',
  repetition: 'Repetition', material: 'Insufficient material', moveRule: 'Move rule', agreement: 'Draw agreed', other: 'Other endings', unknown: 'Not recorded' };
const endings = new WeakMap();
/** How a game ended, from its recorded reason, else from the final position. */
export function endingOf(game) {
  if (endings.has(game)) return endings.get(game);
  let text = String(game.termination ?? '').trim();
  const winner = game.result === '1-0' ? game.white : game.result === '0-1' ? game.black : null;
  const prefixes = [winner && winner + ' won by ', winner && winner + ' won on ', winner && winner + ' won - ', 'Game drawn by '].filter(Boolean);
  const prefix = prefixes.find(p => text.toLowerCase().startsWith(p.toLowerCase()));
  if (prefix) text = text.slice(prefix.length);
  let t = text.toLowerCase().replace(/\.$/, '');
  const names = ['white', 'black', winner?.toLowerCase()].filter(Boolean).map(n => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (['', 'normal', 'unterminated', 'unknown', '?', 'recorded result'].includes(t) || new RegExp(`^(${names.join('|')}) (wins|won|is victorious)$`).test(t)) t = '';
  let value;
  if (!t) {
    try {
      const position = replay(game.root, game.moves);
      value = position.isCheckmate() ? 'checkmate' : position.isStalemate() ? 'stalemate' : position.isInsufficientMaterial() ? 'material' : position.isThreefoldRepetition() ? 'repetition' : 'unknown';
    } catch { value = 'unknown'; }
  } else if (t === 'checkmate') value = 'checkmate';
  else if (['resignation', 'resigned', 'resignation · insufficient material'].includes(t)) value = 'resignation';
  else if (['time', 'timeout', 'time out', 'time forfeit', 'time expired', 'time expired · insufficient material', 'white ran out of time', 'black ran out of time', 'timeout vs insufficient material'].includes(t)) value = 'time';
  else if (['abandonment', 'abandoned', 'game abandoned'].includes(t)) value = 'abandonment';
  else if (t === 'stalemate') value = 'stalemate';
  else if (['repetition', 'threefold repetition', 'fivefold repetition'].includes(t)) value = 'repetition';
  else if (['insufficient material', 'not enough material'].includes(t)) value = 'material';
  else if (['50-move rule', '50 move rule', 'fifty moves', 'seventyfive moves', '75-move rule'].includes(t)) value = 'moveRule';
  else if (['agreement', 'draw by agreement', 'draw agreed'].includes(t)) value = 'agreement';
  else value = 'other';
  endings.set(game, value);
  return value;
}

function results(list) {
  const wins = list.filter(g => g.outcome === 'win').length, draws = list.filter(g => g.outcome === 'draw').length;
  const total = list.length, losses = total - wins - draws;
  return { wins, draws, losses, total, counts: [wins, draws, losses], winPercent: total ? Math.round((100 * wins) / total) : 0 };
}
const RESULT_COLORS = ['#477D6C', '#A0ABB8', '#B57B86'];
const QUALITY_COLORS = ['#43816B', '#B09A65', '#B88365', '#B77780'];
const QUALITY_TITLES = ['Good or better', 'Inaccuracies', 'Mistakes', 'Blunders'];
const QUALITY_LABELS = [['Brilliant', 'Best', 'Great', 'Good'], ['Inaccuracy'], ['Mistake'], ['Blunder']];
const bucketOf = label => QUALITY_LABELS.findIndex(set => set.includes(label));

function Segments3({ counts, colors, height = 8 }) {
  const total = counts.reduce((a, b) => a + b, 0);
  return html`<div class="segments" style=${`height:${height}px`} aria-hidden="true">${counts.map((n, i) => n ? html`<i style=${`flex:${n};background:${colors[i]}`}></i>` : null)}${total ? null : html`<i style="flex:1;background:var(--line)"></i>`}</div>`;
}

/** The player's own graded moves and the phase each was played in, from a finished review. */
const moveCache = new Map();
function ownMoves(game, review) {
  const key = game.id + ':' + (review?.complete ? 1 : 0) + ':' + game.moves.length;
  if (moveCache.has(key)) return moveCache.get(key);
  const whiteStarts = game.root.split(' ')[1] !== 'b';
  const out = { total: 0, grades: [], phases: {} };
  const ownAt = ply => ((ply % 2 === 0) === whiteStarts ? 'w' : 'b') === game.color;
  for (let ply = 0; ply < game.moves.length; ply++) if (ownAt(ply)) out.total++;
  if (review?.complete && review.grades) {
    let position = null;
    try { position = replay(game.root, []); } catch {}
    for (let ply = 0; ply < game.moves.length; ply++) {
      const grade = review.grades[ply + 1];
      if (ownAt(ply) && grade && bucketOf(grade.label) >= 0) {
        const fen = position?.fen();
        const phase = fen ? phaseOf(fen) : null;
        out.grades.push({ ply: ply + 1, label: grade.label, phase });
        if (phase) {
          const entry = out.phases[phase] ??= { counts: [0, 0, 0, 0], firstPly: ply + 1, fen };
          entry.counts[bucketOf(grade.label)]++;
        }
      }
      try { position?.move({ from: game.moves[ply].slice(0, 2), to: game.moves[ply].slice(2, 4), promotion: game.moves[ply][4] }); } catch { position = null; }
    }
  }
  moveCache.set(key, out);
  return out;
}

// ---------------------------------------------------------------- Ratings profile

const ratingsStore = persisted('profileRatings', {});
const RATING_ORDER = ['Rapid', 'Blitz', 'Bullet', 'Daily', 'Classical'];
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
const SITE = { chesscom: 'Chess.com', lichess: 'Lichess' };

function RatingsCard() {
  useStores(profiles, ratingsStore, refreshing);
  const names = profiles.get();
  const sites = ['chesscom', 'lichess'].filter(s => names[s]);
  const [chosen, setChosen] = useState(() => readDevice('ratingsProfile', null));
  const site = sites.includes(chosen) ? chosen : sites[0];
  useEffect(() => { for (const s of sites) refreshRatings(s, names[s]); }, [sites.join(), names.chesscom, names.lichess]);
  if (!site) return html`<a class="card add-profile" href="#/library/import" data-testid="insightsAddGames">
    <span class="add-profile-icon" aria-hidden="true">${icons.foryou}</span>
    <span class="grow"><strong>Add your Chess.com or Lichess games</strong><span class="small muted">Just your username</span></span>
    <span class="add-profile-plus" aria-hidden="true">+</span></a>`;
  const saved = ratingsStore.get()[site];
  const fresh = saved?.name === names[site] ? saved : null;
  const values = [...(fresh?.values ?? [])].sort((a, b) => (RATING_ORDER.indexOf(a.category) + 1 || 99) - (RATING_ORDER.indexOf(b.category) + 1 || 99));
  const busy = refreshing.get()[site];
  const caption = busy ? 'Updating…' : fresh ? 'Updated ' + (Date.now() - fresh.fetchedAt < 90000 ? 'now' : ago(fresh.fetchedAt)) : null;
  const name = html`<span class="ratings-name"><span class="pawn" aria-hidden="true">♟︎</span><strong>${names[site]}</strong><span class="quiet">${SITE[site]}</span></span>`;
  return html`<div class="card ratings-card" data-testid="insightsRatings">
    <div class="spread row" style="gap:10px">
      ${sites.length > 1 ? html`<label class="ratings-switch">${name}<span aria-hidden="true">▾</span>
        <select aria-label="Ratings profile" value=${site} onChange=${e => { setChosen(e.target.value); writeDevice('ratingsProfile', e.target.value); }}>
          ${sites.map(s => html`<option value=${s}>${SITE[s]} · ${names[s]}</option>`)}</select></label>` : name}
      ${caption ? html`<span class="quiet small">${caption}</span>` : null}
    </div>
    ${values.length ? html`<div class="ratings-grid" style=${`grid-template-columns:repeat(${values.length > 4 ? 3 : values.length},1fr)`}>${values.map(r => html`<div>
        <b>${r.value.toLocaleString()}${r.provisional ? '?' : ''}</b><span>${r.category}</span></div>`)}</div>`
      : html`<span class="quiet small">${busy && !fresh ? '' : 'No public ratings yet'}</span>`}
  </div>`;
}

function ago(time) {
  const minutes = Math.round((Date.now() - time) / 60000);
  if (minutes < 60) return `${Math.max(1, minutes)} min ago`;
  const hours = Math.round(minutes / 60);
  return hours < 24 ? `${hours} hr ago` : `${Math.round(hours / 24)} days ago`;
}

// ---------------------------------------------------------------- Lists of games

/** The games a Stats row opens, kept while the list is on screen. */
export const statsList = store(null);
function openGames(title, list, { plies = {}, fens = {} } = {}) {
  statsList.set({ title, games: list, plies, fens });
  go('/foryou/stats/games');
}

export function StatsGamesPage() {
  const current = useStore(statsList);
  const [query, setQuery] = useState('');
  if (!current) return html`<div class="page"><${TitleBar} title="Games" backTo="/foryou/stats" /><p class="empty">Open a list from Stats.</p></div>`;
  const q = query.trim().toLowerCase();
  const rows = current.games.filter(g => !q || [g.title, g.white, g.black, g.opening, g.note].some(v => v?.toLowerCase().includes(q)))
    .sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));
  return html`<div class="page">
    <${TitleBar} title=${current.title} backTo="/foryou/stats" />
    <label class="search"><span style="width:20px;height:20px;color:var(--muted)">${icons.search}</span>
      <input type="search" placeholder="Player, opening or notes" value=${query} onInput=${e => setQuery(e.target.value)} aria-label="Search games" /></label>
    ${rows.length ? html`<div class="card list section-tight">${rows.map(game => {
      const ply = current.plies[game.id];
      const word = game.outcome === 'win' ? 0 : game.outcome === 'draw' ? 1 : 2;
      return html`<a href=${'#/library/game/' + encodeURIComponent(game.id) + (ply != null ? '?ply=' + Math.max(0, ply - 1) : '')} class="insight-game">
        <div style="width:64px;flex:none"><${Thumb} fen=${current.fens[game.id] ?? finalPosition(game)} orientation=${game.color} /></div>
        <div class="grow" style="min-width:0">
          <strong class="clamp2">${game.title ?? `vs ${opponentOf(game)}`}</strong>
          ${game.opening && game.opening !== current.title ? html`<div class="small muted ellipsis">${game.opening}</div>` : null}
          <div class="small muted">${game.date ? new Date(game.date).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : 'Date unknown'}</div>
        </div>
        <div class="stack" style="gap:4px;align-items:flex-end"><span class="small" style=${`font-weight:600;color:${RESULT_COLORS[word]}`}>${['Won', 'Drew', 'Lost'][word]}</span>
          <span class="small muted">${game.color === 'w' ? 'White' : 'Black'}</span></div>
      </a>`;
    })}</div>` : html`<p class="empty">${q ? `No results for “${query.trim()}”` : 'No games'}</p>`}
  </div>`;
}
function finalPosition(game) { try { return replay(game.root, game.moves).fen(); } catch { return game.root; } }

// ---------------------------------------------------------------- The page

export function StatsPage() {
  useStores(games, pro, lessonProgress, courses, ownPractice);
  const { list, loaded, reviews } = games.get();
  const isPro = pro.get().pro;
  const [period, setPeriodState] = useState(() => readDevice('statsPeriod', 'month'));
  const setPeriod = value => { setPeriodState(value); writeDevice('statsPeriod', value); };
  const finished = useMemo(() => list.filter(g => g.outcome && ['w', 'b'].includes(g.color)), [list]);
  const current = useMemo(() => within(finished, periodWindow(period)), [finished, period]);
  const data = useMemo(() => {
    const periodAreas = playerAreas(current, reviews);
    const freeAreas = playerAreas(finished, reviews, 40);
    const timeLosses = current.filter(g => g.outcome === 'loss' && endingOf(g) === 'time');
    const summary = ['resignation', 'checkmate', 'time', 'other'].map(reason => {
      const games = current.filter(g => reason === 'other' ? !['resignation', 'checkmate', 'time'].includes(endingOf(g)) : endingOf(g) === reason);
      return { reason, games, results: results(games) };
    });
    const detail = Object.entries(Object.groupBy ? Object.groupBy(current, endingOf) : current.reduce((m, g) => ((m[endingOf(g)] ??= []).push(g), m), {}))
      .filter(([reason]) => !['resignation', 'checkmate', 'time'].includes(reason))
      .map(([reason, games]) => ({ reason, games, results: results(games) }))
      .sort((a, b) => (a.reason === 'unknown') - (b.reason === 'unknown') || b.games.length - a.games.length);
    const qualities = [0, 0, 0, 0], qualityGames = [[], [], [], []], qualityPlies = [{}, {}, {}, {}];
    const phases = { opening: { counts: [0, 0, 0, 0], games: [], plies: {}, fens: {} }, middlegame: { counts: [0, 0, 0, 0], games: [], plies: {}, fens: {} }, endgame: { counts: [0, 0, 0, 0], games: [], plies: {}, fens: {} } };
    let assessed = 0, own = 0;
    for (const game of current) {
      const moves = ownMoves(game, reviews[game.id]);
      own += moves.total; assessed += moves.grades.length;
      for (const grade of moves.grades) {
        const b = bucketOf(grade.label);
        qualities[b]++;
        if (qualityPlies[b][game.id] == null) { qualityPlies[b][game.id] = grade.ply; qualityGames[b].push(game); }
      }
      for (const [phase, entry] of Object.entries(moves.phases)) {
        const p = phases[phase];
        entry.counts.forEach((n, i) => { p.counts[i] += n; });
        p.games.push(game); p.plies[game.id] = entry.firstPly; p.fens[game.id] = entry.fen;
      }
    }
    const openings = Object.values(current.filter(g => g.opening).reduce((m, g) => {
      const key = g.opening + ':' + g.color;
      (m[key] ??= { key, name: g.opening, side: g.color, games: [] }).games.push(g);
      return m;
    }, {})).map(o => ({ ...o, results: results(o.games) })).sort((a, b) => b.games.length - a.games.length || a.key.localeCompare(b.key));
    return { periodAreas, freeAreas, timeLosses, summary, detail, qualities, qualityGames, qualityPlies, phases, assessed, own, openings,
      results: results(current), white: results(current.filter(g => g.color === 'w')), black: results(current.filter(g => g.color === 'b')) };
  }, [current, finished, reviews]);
  if (!loaded) return html`<div class="page"><h1 class="page-title">Stats</h1></div>`;
  if (!list.length) return html`<div class="page"><h1 class="page-title">Stats</h1><${Segments} current="stats" /><div class="section"><${AddGames} first=${true} /></div></div>`;
  const usePeriod = isPro && data.periodAreas.scored.length > 0;
  return html`<div class="page stats-page">
    <h1 class="page-title">Stats</h1>
    <${Segments} current="stats" />
    <${AreasCard} data=${usePeriod ? data.periodAreas : data.freeAreas} pro=${isPro} period=${usePeriod}
      timeLosses=${usePeriod ? data.timeLosses : null} losses=${usePeriod ? data.results.losses : null} />
    <div class="section-tight"><${RatingsCard} /></div>
    <div class="spread row stats-heading"><h2>Your results</h2>
      <label class="period-menu"><span>${PERIODS.find(p => p[0] === period)[1]}</span><span aria-hidden="true">▾</span>
        <select aria-label="Time range" value=${period} onChange=${e => setPeriod(e.target.value)}>${PERIODS.map(([id, name]) => html`<option value=${id}>${name}</option>`)}</select></label>
    </div>
    ${current.length ? html`<${ResultsCard} data=${data} showsClock=${!isPro} />` : html`<${EmptyPeriod} none=${!finished.length} onAll=${() => setPeriod('all')} />`}
    ${current.length ? html`
      <${EndingsCard} data=${data} />
      ${data.openings.length ? html`<${OpeningsCard} openings=${data.openings} />` : null}
      ${data.assessed ? html`<${QualityCard} data=${data} period=${period} />` : null}
      ${Object.values(data.phases).some(p => p.counts.some(Boolean)) ? html`<${PhasesCard} phases=${data.phases} />` : null}` : null}
  </div>`;
}

function EmptyPeriod({ none, onAll }) {
  return html`<div class="card pad row" style="gap:12px">
    <div class="grow"><strong>${none ? 'No finished games yet' : 'No games in this period'}</strong>
      <div class="small muted">${none ? 'New games appear here after the next sync.' : 'Your older games are still here.'}</div></div>
    <button class="btn small" onClick=${none ? () => syncProfiles({ force: true }) : onAll}>${none ? 'Sync now' : 'Show all'}</button>
  </div>`;
}

function ResultsCard({ data, showsClock }) {
  const r = data.results;
  const pick = index => data.results.total && openGames(['Wins', 'Draws', 'Losses'][index], data.summary.flatMap(s => s.games).filter(g => (g.outcome === 'win' ? 0 : g.outcome === 'draw' ? 1 : 2) === index));
  const all = [...data.summary.flatMap(s => s.games)];
  return html`<div class="card results-card">
    <div class="pad stack" style="gap:9px">
      <div class="spread row" style="align-items:baseline"><span class="row" style="gap:6px;align-items:baseline"><b class="big-number">${r.winPercent}%</b><span class="muted">win rate</span></span>
        <button class="link-button muted" data-testid="insightsGames" onClick=${() => openGames('Your games', all)}>${plural(r.total, 'game')} ${chevron}</button></div>
      <${Segments3} counts=${r.counts} colors=${RESULT_COLORS} />
      <div class="row three">${['won', 'drawn', 'lost'].map((word, i) => html`<button class="link-button small muted" disabled=${!r.counts[i]} onClick=${() => pick(i)}>
        <i class="dot" style=${`background:${RESULT_COLORS[i]}`}></i>${r.counts[i].toLocaleString()} ${word}</button>`)}</div>
    </div>
    <hr />
    <div class="sides">${[['w', data.white], ['b', data.black]].map(([side, value]) => html`<button class="side" disabled=${!value.total}
        onClick=${() => openGames('As ' + (side === 'w' ? 'White' : 'Black'), all.filter(g => g.color === side))} data-testid=${'insightsSide-' + side}>
      <div class="row" style="gap:8px"><span class=${cx('king-tile', side)} aria-hidden="true">${side === 'w' ? '♔' : '♚'}</span>
        <span class="grow" style="text-align:left"><b>${value.total ? value.winPercent + '%' : '—'}</b><span class="tiny muted">${side === 'w' ? 'White' : 'Black'} · ${plural(value.total, 'game')}</span></span>
        ${value.total ? chevron : null}</div>
      <${Segments3} counts=${value.counts} colors=${RESULT_COLORS} height=${5} />
    </button>`)}</div>
    ${showsClock && data.timeLosses.length ? html`<hr /><${TimeLosses} games=${data.timeLosses} losses=${r.losses} />` : null}
  </div>`;
}

function TimeLosses({ games: list, losses }) {
  return html`<button class="time-losses" data-testid="insightsTimeLosses" onClick=${() => openGames('Losses on time', list)}>
    <span class="clock-icon" aria-hidden="true">${AREA_ICONS.clock}</span>
    <strong class="grow">${plural(list.length, 'loss', 'losses')} on time</strong>
    <span class="small muted">${Math.round((100 * list.length) / Math.max(1, losses))}% of losses</span>${chevron}
  </button>`;
}

function EndingsCard({ data }) {
  const [open, setOpen] = useState({});
  return html`<div class="section">
    <div class="stats-heading"><h2>How games ended</h2></div>
    <div class="card endings">
      <div class="endings-head" aria-hidden="true"><span></span><span>Won</span><span>Drawn</span><span>Lost</span></div>
      ${data.summary.map(item => {
        const expanded = open[item.reason];
        const title = item.reason === 'other' ? 'Other' : ENDING_TITLES[item.reason];
        return html`<div class="ending">
          <button class="ending-row" disabled=${!item.games.length} aria-expanded=${!!expanded}
            aria-label=${`${title}, ${item.results.wins} won, ${item.results.draws} drawn, ${item.results.losses} lost`} onClick=${() => setOpen({ ...open, [item.reason]: !expanded })}>
            <span class="row" style="gap:8px"><span class="ending-icon" aria-hidden="true">${ENDING_ICONS[item.reason]}</span>${title}${item.reason === 'other' ? html`<span class="tiny muted">${expanded ? '▴' : '▾'}</span>` : null}</span>
            ${item.results.counts.map(n => html`<span class="num">${n.toLocaleString()}</span>`)}
          </button>
          ${expanded ? (item.reason === 'other' ? data.detail : [item]).map(d => html`<button class="ending-detail" onClick=${() => openGames(ENDING_TITLES[d.reason], d.games)}>
            <span class="spread row"><span>${item.reason === 'other' ? ENDING_TITLES[d.reason] : 'View games'}</span><span class="muted">${d.games.length.toLocaleString()} →</span></span>
            ${item.reason === 'other' ? html`<span class="tiny muted">${d.results.wins} won · ${d.results.draws} drawn · ${d.results.losses} lost</span>` : null}
            <${Segments3} counts=${d.results.counts} colors=${RESULT_COLORS} height=${4} />
          </button>`) : null}
        </div>`;
      })}
    </div>
  </div>`;
}

function OpeningsCard({ openings }) {
  const [side, setSide] = useState('all');
  const [all, setAll] = useState(false);
  const filtered = openings.filter(o => side === 'all' || o.side === side);
  const shown = all ? filtered : filtered.slice(0, 3);
  return html`<div class="section">
    <div class="stats-heading"><h2>Opening performance</h2></div>
    <div class="segmented small" role="group" aria-label="Side">${[['all', 'Both sides'], ['w', 'White'], ['b', 'Black']].map(([id, name]) => html`<button aria-pressed=${side === id} onClick=${() => { setSide(id); setAll(false); }}>${name}</button>`)}</div>
    <div class="card list section-tight">
      ${shown.length ? null : html`<p class="pad small muted">No openings recorded as ${side === 'w' ? 'White' : 'Black'}.</p>`}
      ${shown.map(o => {
        const [family, variation] = o.name.split(/:\s*/);
        const sample = o.games[0];
        const plies = openingOf(sample.root, sample.moves)?.plies ?? Math.min(12, sample.moves.length);
        let fen; try { fen = replay(sample.root, sample.moves.slice(0, plies)).fen(); } catch { fen = sample.root; }
        return html`<button class="opening-perf" onClick=${() => openGames(o.name, o.games)}>
          <div class="row" style="gap:12px"><div style="width:44px;flex:none"><${Thumb} fen=${fen} orientation=${o.side} /></div>
            <div class="grow" style="text-align:left"><strong>${family}</strong>${variation ? html`<div class="small muted">${variation}</div>` : null}</div>${chevron}</div>
          <div class="spread row small"><span class="muted">${o.side === 'w' ? 'White' : 'Black'} · ${plural(o.games.length, 'game')}</span><span>${o.results.winPercent}% wins</span></div>
          <${Segments3} counts=${o.results.counts} colors=${RESULT_COLORS} height=${6} />
          <div class="row three small muted">${['won', 'drawn', 'lost'].map((w, i) => html`<span><i class="dot" style=${`background:${RESULT_COLORS[i]}`}></i>${o.results.counts[i].toLocaleString()} ${w}</span>`)}</div>
        </button>`;
      })}
    </div>
    ${filtered.length > 3 ? html`<button class="link-button show-more" onClick=${() => setAll(!all)}>${all ? 'Show fewer' : `Show all ${filtered.length} openings`}<span aria-hidden="true">${all ? '▴' : '▾'}</span></button>` : null}
  </div>`;
}

function QualityCard({ data, period }) {
  const total = data.qualities.reduce((a, b) => a + b, 0);
  return html`<div class="section">
    <div class="stats-heading"><h2>Move quality</h2></div>
    <div class="card pad stack" style="gap:12px">
      <span class="small muted" data-testid="insightsCoverage">${total >= data.own ? `${total.toLocaleString()} moves reviewed` : `${total.toLocaleString()} of ${data.own.toLocaleString()} moves reviewed`}</span>
      <${Segments3} counts=${data.qualities} colors=${QUALITY_COLORS} height=${7} />
      <div class="quality-grid">${QUALITY_TITLES.map((title, i) => html`<button class="quality-cell" disabled=${!data.qualityGames[i].length}
          onClick=${() => openGames(title, data.qualityGames[i], { plies: data.qualityPlies[i] })} data-testid=${'insightsQuality-' + i}>
        <span class="row small muted" style="gap:6px"><i class="dot" style=${`background:${QUALITY_COLORS[i]}`}></i>${title}${data.qualityGames[i].length ? html`<span class="tiny">›</span>` : null}</span>
        <b>${Math.round((100 * data.qualities[i]) / Math.max(1, total))}%</b></button>`)}</div>
      <a class="spread row trends-link" href=${'#/foryou/stats/trends?period=' + period} data-testid="insightsMoveTrends"><span>Explore move trends</span><span aria-hidden="true">→</span></a>
    </div>
  </div>`;
}

const PHASE_TITLES = { opening: 'Opening', middlegame: 'Middlegame', endgame: 'Endgame' };
function PhasesCard({ phases }) {
  return html`<div class="section">
    <div class="stats-heading"><h2>Game phases</h2></div>
    <div class="card list">${Object.entries(phases).map(([id, p]) => {
      const reviewed = p.counts.reduce((a, b) => a + b, 0);
      return html`<button class="phase-row" disabled=${!reviewed} data-testid=${'insightsPhase-' + id}
          onClick=${() => openGames(PHASE_TITLES[id] + ' moves', p.games, { plies: p.plies, fens: p.fens })}>
        <span class="phase-icon" aria-hidden="true">${PHASE_ICONS[id]}</span>
        <span class="grow stack" style="gap:9px"><span class="spread row"><strong>${PHASE_TITLES[id]}</strong><span class="small muted">${reviewed ? `${reviewed.toLocaleString()} reviewed` : 'No reviewed moves'}</span></span>
          ${reviewed ? html`<${Segments3} counts=${p.counts} colors=${QUALITY_COLORS} height=${6} />` : null}</span>
        ${reviewed ? chevron : null}
      </button>`;
    })}</div>
  </div>`;
}

// ---------------------------------------------------------------- Your areas: the dial, the coach and the path

const svg = paths => html`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
const AREA_ICONS = {
  openings: svg(html`<path d="M4 5.5C6.5 4 9.5 4 12 5.5v14C9.5 18 6.5 18 4 19.5zM20 5.5C17.5 4 14.5 4 12 5.5v14c2.5-1.5 5.5-1.5 8 0z"/>`),
  tactics: svg(html`<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>`),
  endgames: svg(html`<path d="M3 8l4 4 5-7 5 7 4-4-2 11H5z"/>`),
  convert: svg(html`<path d="M7 4h10v5a5 5 0 0 1-10 0zM7 6H4a3 3 0 0 0 3 4M17 6h3a3 3 0 0 1-3 4M12 14v4M8 21h8"/>`),
  save: svg(html`<path d="M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6z"/>`),
  clock: svg(html`<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>`),
};
const ENDING_ICONS = { resignation: icons.flag, checkmate: AREA_ICONS.endgames, time: AREA_ICONS.clock, other: svg(html`<circle cx="6" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="18" cy="12" r="1"/>`) };
const PHASE_ICONS = { opening: icons.flag, middlegame: AREA_ICONS.tactics, endgame: AREA_ICONS.endgames };

function AreasCard({ data, pro: isPro, period, timeLosses, losses }) {
  const [chosen, setChosen] = useState(null);
  const mapped = data.scored.length > 0;
  const area = mapped ? (chosen ?? data.focus) : null;
  const others = Object.fromEntries(AREAS.filter(a => data.comparable(a) && (isPro || data.widest === a)).map(a => [a.id, areaScore(a, data.other[a.id])]));
  const steps = useAreaPath(area);
  const sentence = data.widest ? data.widest.sentence(...[data.own, data.other].map(t => { const g = good(data.widest, t[data.widest.id]); return `${g.hits} of ${g.total}`; })) : null;
  return html`<div class="card pad areas-card" data-testid="yourAreas">
    <div class="spread row" style="align-items:baseline"><h2 class="areas-title">Your areas</h2>
      ${mapped ? html`<span class="small muted">${period ? plural(data.counted, 'game') : `Last ${plural(data.counted, 'game')}`}</span>` : null}</div>
    ${mapped ? html`<${Radar} data=${data} others=${others} selected=${area} onSelect=${setChosen} />`
      : html`<${Dial} games=${data.counted} />`}
    ${mapped && (Object.keys(others).length || !isPro) ? html`<div class="areas-legend">
      ${Object.keys(others).length ? html`<span class="small muted"><i class="diamond"></i>Players you face${data.averageRating ? ` · avg ${data.averageRating}` : ''}</span>` : null}
      ${isPro ? null : html`<a class="pro-row-link" href="#/pro" title=${sentence ?? ''}><span>Compare all six areas with Pro</span><span class="pro-mark">Pro</span>${chevron}</a>`}
    </div>` : null}
    <hr />
    ${isPro && area?.id === 'clock' ? html`<${ClockDetail} data=${data} timeLosses=${timeLosses ?? data.timeLosses} losses=${losses ?? data.losses} />` : null}
    ${area && data.latest[area.id] ? html`<${Coach} text=${coachLine(area.id, data.latest[area.id], data.latest[area.id].game.id === data.newest)} />` : null}
    <${PathList} steps=${steps} starter=${!mapped} />
  </div>`;
}

function ClockDetail({ data, timeLosses, losses }) {
  return html`<div class="clock-detail small" data-testid="clockDetails">
    ${data.own.clock.total >= 4 ? html`<strong>Big drops by time left</strong>
      ${[['More than 50%', data.own.high], ['Over 10% through 50%', data.own.middle], ['10% or less', data.own.low]].map(([label, n]) => html`<div class="spread row"><span>${label}</span><span class="muted">${n}</span></div>`)}` : null}
    ${timeLosses.length ? html`<${TimeLosses} games=${timeLosses} losses=${losses} />` : html`<div class="spread row"><span>Losses on time</span><span class="muted">0</span></div>`}
  </div>`;
}

/** The dial before the first score: its rim fills with the games checked so far. */
function Dial({ games: checked }) {
  const share = Math.min(1, checked / FIRST_SCORE), r = 70, c = 2 * Math.PI * r;
  return html`<div class="dial">
    <svg viewBox="0 0 200 200" width="200" height="200" aria-hidden="true">
      <circle cx="100" cy="100" r=${r} class="dial-face" /><circle cx="100" cy="100" r=${r} class="dial-rim" />
      <circle cx="100" cy="100" r=${r} class="dial-fill" stroke-dasharray=${`${share * c} ${c}`} transform="rotate(-90 100 100)" />
    </svg>
    <div class="dial-text" data-testid="areasProgress" aria-label=${`${checked} of ${FIRST_SCORE} games checked`}><b>${checked}</b><span>of ${FIRST_SCORE}</span><span class="tiny muted">games checked</span></div>
  </div>`;
}

const LOW = '#B0485A', HIGH = '#2F7D5F', LINE = '#5383B3', FACE = '#7B5EA7';
function Radar({ data, others, selected, onSelect }) {
  const W = 340, R = 88, hub = R * 0.13, cx = W / 2, cy = 150, H = 300;
  const angle = i => -Math.PI / 2 + (i * Math.PI) / 3;
  const at = (i, v) => [cx + Math.cos(angle(i)) * (hub + (R - hub) * v), cy + Math.sin(angle(i)) * (hub + (R - hub) * v)];
  const scores = Object.fromEntries(AREAS.map(a => [a.id, data.score(a)]));
  const points = AREAS.map((a, i) => at(i, (scores[a.id] ?? 0) / 100));
  const tint = a => (a === data.lowest ? LOW : a === data.highest ? HIGH : LINE);
  const label = (a, i) => {
    const [x, y] = at(i, 1.0);
    const vertical = i === 0 || i === 3;
    const anchor = vertical ? 'middle' : i < 3 ? 'start' : 'end';
    const dx = vertical ? 0 : i < 3 ? 14 : -14, top = i === 0 ? y - 40 : i === 3 ? y + 22 : y - 12;
    const name = !vertical && a.id === 'save' ? ['Saving', 'bad games'] : !vertical && a.id === 'convert' ? ['Converting', 'wins'] : [a.title];
    const score = scores[a.id], other = others[a.id], chosen = a === selected;
    const filling = score == null ? `${Math.min(data.own[a.id].total, a.minimum)} of ${plural(a.minimum, a.id === 'clock' ? 'drop' : 'game')}` : null;
    return html`<g class=${cx2('radar-label', chosen && 'on', score == null && 'quiet')} role="button" tabindex="0"
        aria-label=${`${a.title}, ${score == null ? filling : score + '%'}${other != null ? `, players you face ${other}%` : ''}`} aria-pressed=${chosen}
        onClick=${() => score != null && onSelect(a)} onKeyDown=${e => { if ((e.key === 'Enter' || e.key === ' ') && score != null) { e.preventDefault(); onSelect(a); } }}>
      <rect x=${anchor === 'start' ? x + dx - 4 : anchor === 'end' ? x + dx - 92 : x - 52} y=${top - 14} width=${anchor === 'middle' ? 104 : 96} height=${name.length * 14 + 28} fill="transparent" />
      ${name.map((line, n) => html`<text x=${x + dx} y=${top + n * 14} text-anchor=${anchor} class="radar-name">${line}</text>`)}
      ${score != null ? html`<text x=${x + dx} y=${top + name.length * 14 + 8} text-anchor=${anchor} class="radar-score" fill=${a === data.lowest ? LOW : a === data.highest ? HIGH : 'currentColor'}>${score}<tspan class="radar-pct">%</tspan>${other != null ? html`<tspan class="radar-other" dx="6" fill=${FACE}>◆ ${other}%</tspan>` : null}</text>`
        : html`<text x=${x + dx} y=${top + name.length * 14 + 4} text-anchor=${anchor} class="radar-fill">${filling}</text>`}
    </g>`;
  };
  return html`<svg class="radar" viewBox=${`0 0 ${W} ${H}`} role="group" aria-label="Your areas chart">
    <defs><radialGradient id="dialFace"><stop offset="0" class="dial-stop-a" /><stop offset="0.62" class="dial-stop-b" /><stop offset="1" class="dial-stop-c" /></radialGradient></defs>
    <circle cx=${cx} cy=${cy} r=${R} fill="url(#dialFace)" class="radar-rim" />
    ${[0.25, 0.5, 0.75].map(v => html`<circle cx=${cx} cy=${cy} r=${hub + (R - hub) * v} class="radar-ring" />`)}
    ${AREAS.map((a, i) => { const [x, y] = at(i, 1); return html`<line x1=${cx} y1=${cy} x2=${x} y2=${y} class="radar-spoke" />`; })}
    <polygon points=${points.map(p => p.join(',')).join(' ')} class="radar-area" />
    ${AREAS.map((a, i) => others[a.id] != null ? (() => { const [x, y] = at(i, others[a.id] / 100); return html`<rect x=${x - 4} y=${y - 4} width="8" height="8" transform=${`rotate(45 ${x} ${y})`} fill=${FACE} stroke="var(--card)" stroke-width="1.5" />`; })() : null)}
    ${AREAS.map((a, i) => scores[a.id] == null ? null : (() => { const [x, y] = at(i, scores[a.id] / 100); return html`<g class="radar-point" onClick=${() => onSelect(a)}>
      ${a === selected ? html`<circle cx=${x} cy=${y} r="12" fill=${tint(a)} fill-opacity="0.18" stroke=${tint(a)} stroke-opacity="0.7" stroke-width="1.5" />` : null}
      <circle cx=${x} cy=${y} r="5.5" fill="var(--card)" stroke=${tint(a)} stroke-width="2.8" /></g>`; })())}
    ${AREAS.map(label)}
  </svg>`;
}
const cx2 = (...names) => names.filter(Boolean).join(' ');

/** What the coach says about the newest game in an area (`AreaCoach.line`). */
function coachLine(area, moment, newest) {
  const { game, side } = moment;
  const move = ply => Math.floor(ply / 2) + 1;
  let words = 'your last game';
  if (!newest) { const day = shortDate(game.date); words = 'your game ' + (day === 'Today' ? 'today' : day === 'Yesterday' ? 'yesterday' : 'on ' + day); }
  words += game.engineOpponent ? ' against the computer' : game.source === 'here' && game.mode === 'two' ? '' : ` against ${opponentOf(game)}`;
  const subject = words[0].toUpperCase() + words.slice(1), result = game.outcome;
  const target = m => (m.piece === 'q' ? 'the ' : 'a ') + ({ q: 'queen', r: 'rook', b: 'bishop', n: 'knight', p: 'pawn' }[m.piece] ?? 'piece');
  const said = m => {
    const at = ` on move ${move(m.ply)}.`;
    return m.kind === 'missedMate' ? 'you missed a checkmate' + at : m.kind === 'allowedMate' ? 'you allowed a checkmate' + at
      : m.kind === 'lostPiece' && m.piece ? `you left ${target(m)} in danger` + at : m.kind === 'missedPiece' && m.piece ? `you could have won ${target(m)}` + at : null;
  };
  switch (area) {
    case 'openings': return side.opening !== true ? `You came out of the opening fine in ${words}.` : `You were worse after the opening in ${words}.`;
    case 'tactics': {
      if (!side.drop) return `No big drop in ${words}.`;
      const line = moment.mistakes.map(said).find(Boolean);
      return line ? `In ${words}, ${line}` : subject + ' had a big drop.';
    }
    case 'endgames': return side.endDrop ? subject + ' had a big drop in the endgame.' : `No big drop in the endgame of ${words}.`;
    case 'convert': return `You were winning${side.winning != null ? ` from move ${move(side.winning)}` : ''} in ${words}, and ${result === 'win' ? 'won.' : result === 'draw' ? 'it ended in a draw.' : 'lost.'}`;
    case 'save': return `You were losing${side.losing != null ? ` from move ${move(side.losing)}` : ''} in ${words}, and ${result === 'win' ? 'won.' : result !== 'loss' ? 'saved a draw.' : 'couldn’t save it.'}`;
    default: return side.low === 0 ? `In ${words}, every big drop came with more than 10% of your clock left.`
      : side.low === 1 ? `In ${words}, a big drop came with 10% or less of your clock left.` : `In ${words}, ${side.low} big drops came with 10% or less of your clock left.`;
  }
}

/** An own position belongs to an area's path, from its saved review and the game's clock. */
function belongs(item, area) {
  const kind = item.mistake.kind, ply = item.mistake.ply;
  let fen = null;
  const endgame = () => { try { fen ??= replay(item.game.root, item.game.moves.slice(0, ply)).fen(); return phaseOf(fen) === 'endgame'; } catch { return false; } };
  const lowClock = () => {
    const base = +String(item.game.timeControl ?? '').split('+')[0];
    const left = ply < 2 ? null : item.game.clocks?.[ply - 2];
    return base > 0 && left != null && left / base <= 0.1;
  };
  switch (area) {
    case 'convert': return kind === 'missedWin';
    case 'save': return kind === 'allowedMate';
    case 'openings': return kind !== 'missedWin' && ply < 24;
    case 'tactics': return ['missedMate', 'missedPiece', 'lostPiece'].includes(kind) && !endgame();
    case 'endgames': return kind !== 'missedWin' && endgame();
    default: return kind !== 'missedWin' && lowClock();
  }
}

/** The area's training path (`AreaPath`): its lessons and, between them, up to three own positions; five shown. */
function useAreaPath(area) {
  const { data: lessonList } = useData('./data/lessons.json');
  const [courseIDs, setCourseIDs] = useState({});
  useEffect(() => {
    for (const [id, file] of [['kingDefense', 'king-defense'], ['beforeYouMove', 'before-you-move']])
      loadJSON(`./data/practice/${file}.json`).then(d => setCourseIDs(c => ({ ...c, [id]: d.items.map(i => i.id) }))).catch(() => {});
  }, []);
  const progress = lessonProgress.get(), solvedCourses = courses.get().completed, solvedOwn = ownPractice.get().solved;
  const step = (help, areaID) => {
    const [type, id] = help.split(':');
    if (type === 'lesson') {
      const lesson = lessonList?.find(l => l.id === id);
      return lesson ? { id: help, kind: 'lesson', lesson, area: areaID, done: isStudied(progress, id), href: '#/learn/lesson/' + id } : null;
    }
    const course = COURSES[id];
    const finished = (courseIDs[id] ?? []).filter(item => solvedCourses[`${course.key}:${item}`]).length;
    return { id: help, kind: 'course', course, courseID: id, area: areaID, done: finished >= 5, href: '#/learn/practice/' + id };
  };
  if (!lessonList) return [];
  let all;
  if (!area) all = AREAS.map(a => step(a.path[0], a.id)).filter(Boolean).slice(0, 4);
  else {
    const lessonsOf = area.path.map(h => step(h, area.id)).filter(Boolean);
    const own = practiceItems().filter(item => belongs(item, area.id)).slice(0, 3)
      .map(item => ({ id: 'position-' + item.id, kind: 'position', item, area: area.id, done: Boolean(solvedOwn[item.id]), href: '#/foryou/mistakes/' + encodeURIComponent(item.id) }));
    all = [];
    for (let i = 0; i < Math.max(lessonsOf.length, own.length); i++) { if (lessonsOf[i]) all.push(lessonsOf[i]); if (own[i]) all.push(own[i]); }
  }
  if (all.length <= 5) return all;
  const next = all.findIndex(s => !s.done);
  if (next < 0) return all.slice(-5);
  const start = Math.max(0, Math.min(next - 2, all.length - 5));
  return all.slice(start, start + 5);
}

function PathList({ steps, starter }) {
  const next = steps.find(s => !s.done);
  return html`<div class="area-path" data-testid="areaPath">${steps.map((s, i) => {
    const title = s.kind === 'lesson' ? s.lesson.title : s.kind === 'course' ? s.course.title : mistakeWords(s.item.mistake, s.item.game).title;
    const detail = s.kind === 'position' ? `${s.item.game.title ?? `vs ${opponentOf(s.item.game)}`} · ${shortDate(s.item.game.date)}` : starter ? AREA_BY_ID[s.area].title : null;
    let fen = null, side = 'w';
    if (s.kind === 'lesson') { fen = lessonRoot(s.lesson); side = lessonSide(s.lesson); }
    else if (s.kind === 'position') { try { fen = replay(s.item.game.root, s.item.game.moves.slice(0, s.item.mistake.ply)).fen(); } catch {} side = s.item.game.color; }
    const isNext = s === next;
    return html`<a class=${cx('path-step', s.done && 'done', isNext && 'next', i === 0 && 'first', i === steps.length - 1 && 'last', i > 0 && steps[i - 1].done && 'after-done')} href=${s.href}
        aria-label=${[title, detail].filter(Boolean).join(', ') + (s.done ? ', done' : isNext ? ', next' : '')} data-testid=${'areaStep-' + s.id}>
      <span class="path-node" aria-hidden="true">${s.done ? icons.check : null}</span>
      <span class="path-thumb">${fen ? html`<${Thumb} fen=${fen} orientation=${side} />` : html`<span class="path-course">${AREA_ICONS[s.area]}</span>`}</span>
      <span class="grow" style="min-width:0"><strong>${title}</strong>${detail ? html`<span class="small muted ellipsis">${detail}</span>` : null}</span>
      ${isNext ? html`<span class="start-pill">Start</span>` : chevron}
    </a>`;
  })}</div>`;
}

// ---------------------------------------------------------------- Move trends

const METRICS = [
  { id: 'Blunder', name: 'Blunders', lowerIsBetter: true }, { id: 'Mistake', name: 'Mistakes', lowerIsBetter: true },
  { id: 'Inaccuracy', name: 'Inaccuracies', lowerIsBetter: true }, { id: 'Brilliant', name: 'Brilliant' },
  { id: 'Best', name: 'Best' }, { id: 'Great', name: 'Great' }, { id: 'Good', name: 'Good' },
];
function metricTotal(metric, entries) {
  let matching = 0, count = 0;
  for (const e of entries) for (const g of e.grades) { count++; if (g.label === metric.id) matching++; }
  return count ? { value: (100 * matching) / count, count } : null;
}

export function MoveTrendsPage({ period: initial }) {
  useStores(games);
  const { list, reviews } = games.get();
  const [period, setPeriod] = useState(PERIODS.some(p => p[0] === initial) ? initial : 'month');
  const [stored, setStored] = useState(() => readDevice('progressVisibleQuality', 'auto'));
  const entries = useMemo(() => list.filter(g => g.outcome && ['w', 'b'].includes(g.color)).sort((a, b) => (a.date ?? '').localeCompare(b.date ?? ''))
    .map(game => ({ game, ...ownMoves(game, reviews[game.id]) })), [list, reviews]);
  const range = periodWindow(period);
  const current = range ? entries.filter(e => { const t = Date.parse(e.game.date); return t >= range[0] && t < range[1]; }) : entries;
  const assessed = current.reduce((n, e) => n + e.grades.length, 0), own = current.reduce((n, e) => n + e.total, 0);
  const ordered = METRICS.map((m, i) => ({ m, i, size: metricTotal(m, current)?.value ?? -1 })).sort((a, b) => Math.abs(a.size - b.size) < 0.0001 ? a.i - b.i : b.size - a.size).map(x => x.m);
  const selected = new Set(stored === 'auto' ? ordered.slice(0, 3).map(m => m.id) : stored.split(',').filter(Boolean));
  const toggle = metric => {
    const next = new Set(selected); next.has(metric.id) ? next.delete(metric.id) : next.add(metric.id);
    const value = [...next].sort().join(','); setStored(value); writeDevice('progressVisibleQuality', value);
  };
  const change = metric => {
    let before, after;
    const previous = previousWindow(period);
    if (previous) { before = entries.filter(e => { const t = Date.parse(e.game.date); return t >= previous[0] && t < previous[1]; }); after = current; }
    else { const middle = Math.floor(entries.length / 2); before = entries.slice(0, middle); after = entries.slice(middle); }
    const has = e => metricTotal(metric, [e]) != null;
    if (before.filter(has).length < 2 || after.filter(has).length < 2) return null;
    return metricTotal(metric, after).value - metricTotal(metric, before).value;
  };
  return html`<div class="page">
    <${TitleBar} title="Move trends" backTo="/foryou/stats" />
    <div class="segmented" role="group" aria-label="Time range">${PERIODS.map(([id, , name, short]) => html`<button aria-pressed=${period === id} aria-label=${name} onClick=${() => setPeriod(id)}>${short}</button>`)}</div>
    ${!current.length ? html`<div class="empty"><strong>Your progress starts here</strong><br />Import your games or finish a game here to see your progress.</div>` : html`
      <div class="spread row small muted section-tight" data-testid="progressCoverage"><span>${assessed.toLocaleString()} of ${own.toLocaleString()} moves analyzed</span><span>${plural(current.length, 'game')}</span></div>
      <${TrendChart} entries=${current} metrics=${ordered.filter(m => selected.has(m.id))} range=${range} />
      <div class="metric-grid" data-testid="progressMetrics">${ordered.map(metric => {
        const total = metricTotal(metric, current), visible = selected.has(metric.id), delta = change(metric);
        const improving = delta != null && Math.abs(delta) > 0.05 ? (metric.lowerIsBetter ? delta < 0 : delta > 0) : null;
        return html`<button class=${cx('metric', visible && 'on')} style=${`--metric:${GRADE_COLORS[metric.id]}`} aria-label=${(visible ? 'Hide ' : 'Show ') + metric.name}
            aria-pressed=${visible} onClick=${() => toggle(metric)} data-testid=${'progressMetric-' + metric.id}>
          <span class="small"><i class="dot" style=${`background:${GRADE_COLORS[metric.id]}`}></i>${metric.name}</span>
          <span class="row" style="gap:4px"><b class="grow">${total ? `${(Math.abs(total.value) < 0.05 ? 0 : total.value).toFixed(1)}%` : '—'}</b>
            ${improving == null ? null : html`<span class=${improving ? 'up' : 'down'} aria-label=${improving ? 'Improving' : 'Getting worse'}>${improving ? '↗' : '↘'}</span>`}
            <span class="tiny muted" aria-hidden="true">${visible ? '◉' : '○'}</span></span>
        </button>`;
      })}</div>`}
  </div>`;
}

function TrendChart({ entries, metrics, range }) {
  const dated = entries.filter(e => e.grades.length);
  if (!metrics.length || !dated.length) return html`<div class="card pad empty trend-empty"><strong>${metrics.length ? 'No saved analysis' : 'Select a metric'}</strong><br />
    <span class="small">${metrics.length ? 'Review a finished game to add its moves here.' : 'Tap a metric below to show its chart.'}</span></div>`;
  const day = 864e5;
  const startOf = t => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
  const lo = range ? range[0] : startOf(Date.parse(dated[0].game.date)), hi = range ? range[1] : startOf(Date.parse(dated[dated.length - 1].game.date)) + day;
  const span = (hi - lo) / day;
  const bucket = t => { const d = new Date(startOf(t)); if (span > 366) d.setDate(1); else if (span > 31) d.setDate(d.getDate() - d.getDay()); return d.getTime(); };
  const groups = new Map();
  for (const e of dated) { const key = bucket(Date.parse(e.game.date)); (groups.get(key) ?? groups.set(key, []).get(key)).push(e); }
  const keys = [...groups.keys()].sort((a, b) => a - b);
  const W = 320, H = 160, left = 30, bottom = 18;
  const x = t => left + ((Math.min(hi, Math.max(lo, t)) - lo) / Math.max(1, hi - lo)) * (W - left - 6);
  const y = v => 6 + (1 - v / 100) * (H - bottom - 6);
  const format = t => new Date(t).toLocaleDateString(undefined, span > 100 ? { month: 'short' } : { month: 'short', day: 'numeric' });
  return html`<div class="card pad trend-chart" role="img" aria-label=${`Progress chart, ${plural(metrics.length, 'visible metric')}`}>
    <svg viewBox=${`0 0 ${W} ${H}`} width="100%">
      ${[0, 50, 100].map(v => html`<g><line x1=${left} x2=${W} y1=${y(v)} y2=${y(v)} class="grid" /><text x=${left - 4} y=${y(v) + 3} text-anchor="end" class="axis">${v}%</text></g>`)}
      ${[lo, (lo + hi) / 2, hi].map((t, i) => html`<text x=${x(t)} y=${H - 4} text-anchor=${i === 0 ? 'start' : i === 2 ? 'end' : 'middle'} class="axis">${format(t)}</text>`)}
      ${metrics.map(metric => {
        const samples = keys.map(k => ({ t: k + (span > 366 ? 15 : span > 31 ? 3.5 : 0.5) * day, total: metricTotal(metric, groups.get(k)) })).filter(s => s.total);
        const color = GRADE_COLORS[metric.id];
        return html`<g>${samples.length > 1 ? html`<polyline points=${samples.map(s => `${x(s.t)},${y(s.total.value)}`).join(' ')} fill="none" stroke=${color} stroke-width="2" />` : null}
          ${samples.map(s => html`<circle cx=${x(s.t)} cy=${y(s.total.value)} r="3" fill=${color}><title>${metric.name}: ${s.total.value.toFixed(1)}%, ${plural(s.total.count, 'move')}</title></circle>`)}</g>`;
      })}
    </svg>
    ${keys.length === 1 ? html`<p class="tiny muted">Your trend line starts after another day of games.</p>` : null}
  </div>`;
}

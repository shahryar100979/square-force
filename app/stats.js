// Stats: ratings, results, accuracy and the areas against the players you face (`PlayerAreas.swift`).
import { html, useState, useMemo, useStore, useStores, plural } from './lib.js';
import { games } from './games.js';
import { pro } from './account.js';
import { Segments } from './foryou.js';
import { AddGames } from './library.js';
import { proOffer } from './pro.js';

const AREAS = [
  { id: 'openings', title: 'Openings', minimum: 8, positive: false, words: f => `Came out of the opening fine in ${f}`, sentence: (a, b) => `You came out of the opening fine in ${a} games. Players you face in ${b}.` },
  { id: 'tactics', title: 'Tactics', minimum: 8, positive: false, words: f => `No big drop in ${f} games`, sentence: (a, b) => `You had no big drop in ${a} games. Players you face in ${b}.` },
  { id: 'endgames', title: 'Endgames', minimum: 8, positive: false, words: f => `No big drop in ${f} endgames`, sentence: (a, b) => `You had no big drop in ${a} endgames. Players you face in ${b}.` },
  { id: 'convert', title: 'Converting wins', minimum: 8, positive: true, words: f => `Won ${f} winning positions`, sentence: (a, b) => `You won ${a} winning positions. Players you face won ${b}.` },
  { id: 'save', title: 'Saving bad games', minimum: 8, positive: true, words: f => `Saved ${f} losing positions`, sentence: (a, b) => `You saved ${a} losing positions. Players you face saved ${b}.` },
  { id: 'clock', title: 'Clock', minimum: 4, positive: false, words: f => `Had more than 10% of the time for ${f} big drops`, sentence: (a, b) => `You had time left for ${a} big drops. Players you face for ${b}.` },
];
const PERIODS = [['30', 'Last 30 days', 30], ['90', '90 days', 90], ['all', 'All time', null]];

function count() { return { hits: 0, total: 0 }; }
function totals() { return Object.fromEntries(AREAS.map(a => [a.id, count()])); }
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

export function playerAreas(list, reviews) {
  const own = totals(), other = totals();
  let counted = 0;
  for (const game of list) {
    const facts = reviews[game.id]?.areas;
    if (!facts) continue;
    counted++;
    const won = game.outcome === 'win', lost = game.outcome === 'loss';
    add(own, facts.own, facts.endgame, won, lost);
    add(other, facts.other, facts.endgame, lost, won);
  }
  const gaps = AREAS.map(area => {
    const mine = rate(area, own[area.id]), theirs = rate(area, other[area.id]);
    return mine == null || theirs == null || mine === theirs ? null : { area, lead: (mine - theirs) * (area.positive ? 1 : -1) };
  }).filter(Boolean);
  const widest = items => items.reduce((best, gap) => (best && Math.abs(best.lead) >= Math.abs(gap.lead) ? best : gap), null)?.area ?? null;
  const band = 0.05 + 1e-12;
  const top = widest(gaps.filter(g => g.lead < -band)) ?? widest(gaps.filter(g => g.lead > band)) ?? widest(gaps);
  return { own, other, counted, widest: top };
}

export function StatsPage() {
  useStores(games, pro);
  const { list, loaded, reviews } = games.get();
  const isPro = pro.get().pro;
  const [period, setPeriod] = useState('90');
  const [timeClass, setTimeClass] = useState('all');
  const days = PERIODS.find(p => p[0] === period)[2];
  const shown = useMemo(() => list.filter(g => g.outcome && (timeClass === 'all' || g.timeClass === timeClass) && (!days || Date.parse(g.date) > Date.now() - days * 864e5)), [list, period, timeClass]);
  if (!loaded) return html`<div class="page"><h1 class="page-title">Stats</h1></div>`;
  if (!list.length) return html`<div class="page"><h1 class="page-title">Stats</h1><${Segments} current="stats" /><div class="section"><${AddGames} first=${true} /></div></div>`;
  const classes = [...new Set(list.map(g => g.timeClass).filter(Boolean))];
  const areas = playerAreas(isPro ? shown : list.filter(g => g.outcome).slice(0, 100), reviews);
  const byColor = side => { const set = shown.filter(g => g.color === side); return { total: set.length, wins: set.filter(g => g.outcome === 'win').length, draws: set.filter(g => g.outcome === 'draw').length }; };
  const accuracy = shown.filter(g => reviews[g.id]?.accuracy?.[g.color] != null).slice(0, 40).reverse().map(g => reviews[g.id].accuracy[g.color]);
  return html`<div class="page">
    <h1 class="page-title">Stats</h1>
    <${Segments} current="stats" />
    <div class="chips section" style="margin-top:14px">
      ${PERIODS.map(([id, name]) => html`<button class=${'chip' + (period === id ? ' on' : '')} onClick=${() => setPeriod(id)}>${name}</button>`)}
      ${classes.length > 1 ? [['all', 'All games'], ...classes.map(c => [c, c[0].toUpperCase() + c.slice(1)])].map(([id, name]) => html`<button class=${'chip' + (timeClass === id ? ' on' : '')} onClick=${() => setTimeClass(id)}>${name}</button>`) : null}
    </div>
    <${Ratings} list=${shown} />
    <div class="card pad section stack">
      <strong>Results</strong>
      ${['w', 'b'].map(side => { const r = byColor(side); return r.total ? html`<div class="stack" style="gap:6px">
        <div class="spread row small"><span>As ${side === 'w' ? 'White' : 'Black'} · ${plural(r.total, 'game')}</span><span class="muted">${Math.round((r.wins / r.total) * 100)}% won</span></div>
        <div class="wdl"><i class="win" style=${`flex:${r.wins}`}></i><i class="draw" style=${`flex:${r.draws}`}></i><i class="loss" style=${`flex:${r.total - r.wins - r.draws}`}></i></div></div>` : null; })}
    </div>
    ${accuracy.length >= 3 ? html`<div class="card pad section stack"><div class="spread row"><strong>Accuracy</strong><span class="small muted">Average ${Math.round(accuracy.reduce((a, b) => a + b, 0) / accuracy.length)}</span></div>
      <${Spark} values=${accuracy} min=${0} max=${100} /></div>` : null}
    <div class="section">
      <div class="section-head"><h2>Your areas</h2><span class="small muted">vs players you face</span></div>
      ${areas.counted < 8 ? html`<div class="card pad small muted">Your areas appear after 8 checked games. ${plural(areas.counted, 'game')} so far.</div>`
        : html`<div class="card list">${AREAS.filter(a => isPro || a === areas.widest).map(area => html`<${AreaRow} area=${area} own=${areas.own[area.id]} other=${areas.other[area.id]} widest=${area === areas.widest} />`)}</div>
          ${isPro ? html`<${ClockCard} list=${shown} reviews=${reviews} />` : html`<div class="section">${proOffer('areas')}</div>`}`}
    </div>
  </div>`;
}

function AreaRow({ area, own, other, widest }) {
  const mine = good(area, own), theirs = good(area, other);
  const enough = own.total >= area.minimum;
  return html`<div class="area-row">
    <div class="spread row"><strong>${area.title}</strong>${widest ? html`<span class="pill small">Widest gap</span>` : null}</div>
    ${enough ? html`<div class="area-bars">
        <div><span class="small">You</span><div class="bar"><i style=${`width:${(mine.hits / Math.max(1, mine.total)) * 100}%`}></i></div></div>
        ${other.total >= area.minimum ? html`<div><span class="small muted">Them</span><div class="bar them"><i style=${`width:${(theirs.hits / Math.max(1, theirs.total)) * 100}%`}></i></div></div>` : null}
      </div>
      <p class="small muted">${other.total >= area.minimum ? area.sentence(`${mine.hits} of ${mine.total}`, `${theirs.hits} of ${theirs.total}`) : area.words(`${mine.hits} of ${mine.total}`)}</p>`
      : html`<p class="small muted">Not enough games yet</p>`}
  </div>`;
}

function ClockCard({ list, reviews }) {
  let high = 0, middle = 0, low = 0;
  for (const g of list) { const side = reviews[g.id]?.areas?.own; if (side) { high += side.high; middle += side.middle; low += side.low; } }
  const total = high + middle + low;
  if (total < 4) return null;
  return html`<div class="card pad section stack" style="gap:8px"><strong>When your big drops happen</strong>
    ${[['More than half the time left', high], ['A tenth to half', middle], ['Under a tenth', low]].map(([title, n]) => html`<div class="spread row small"><span>${title}</span><b>${n}</b></div>`)}
  </div>`;
}

function Ratings({ list }) {
  const series = useMemo(() => {
    const byClass = {};
    for (const g of [...list].reverse()) {
      const elo = g.color === 'w' ? g.whiteElo : g.blackElo;
      if (!elo || !g.rated || g.source === 'here') continue;
      const key = `${g.source} ${g.timeClass}`;
      (byClass[key] ??= []).push(elo);
    }
    return Object.entries(byClass).filter(([, v]) => v.length >= 2).sort((a, b) => b[1].length - a[1].length).slice(0, 3);
  }, [list]);
  if (!series.length) return null;
  return html`<div class="card pad section stack"><strong>Ratings</strong>
    ${series.map(([key, values]) => { const [site, kind] = key.split(' '); const change = values[values.length - 1] - values[0]; return html`<div class="stack" style="gap:4px">
      <div class="spread row small"><span>${site === 'lichess' ? 'Lichess' : 'Chess.com'} ${kind}</span><span><b>${values[values.length - 1]}</b> <span style=${`color:${change >= 0 ? 'var(--good)' : 'var(--danger)'}`}>${change >= 0 ? '+' : ''}${change}</span></span></div>
      <${Spark} values=${values} /></div>`; })}
  </div>`;
}

function Spark({ values, min, max }) {
  const lo = min ?? Math.min(...values), hi = max ?? Math.max(...values), w = 300, h = 54;
  const points = values.map((v, i) => `${(i / Math.max(1, values.length - 1)) * w},${h - 4 - ((v - lo) / Math.max(1, hi - lo)) * (h - 8)}`).join(' ');
  return html`<svg viewBox=${`0 0 ${w} ${h}`} preserveAspectRatio="none" style="width:100%;height:54px" aria-hidden="true"><polyline points=${points} fill="none" stroke="var(--primary)" stroke-width="2" vector-effect="non-scaling-stroke" /></svg>`;
}

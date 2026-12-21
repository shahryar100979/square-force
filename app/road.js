// Road to 2000+, as in the apps: opening traps, Outplay (plans for ten openings), See Ahead and Master Plan,
// and a plan for today built from the player's own games. Every exercise plays in the decision player.
import { html, useState, useMemo, useData, useStore, cx, plural } from './lib.js';
import { Thumb } from './board.js';
import { TitleBar, icons, chevron } from './ui.js';
import { courses } from './progress.js';
import { persisted } from './storage.js';
import { pro } from './account.js';
import { games } from './games.js';
import { topOpenings } from './learn.js';
import { Allowance, DecisionPlayer } from './practice.js';

const SKILLS = { 'see-ahead': 'See Ahead', 'master-plan': 'Master Plan' };
const done = (value, id) => Boolean(value.completed['road:' + id]);
const slug = text => text.toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const key = name => slug(name.split(':')[0]);
const sideName = side => (side === 'w' ? 'White' : 'Black');

/** The player's rating: the newest rated rapid or blitz game, else the newest rated game. */
export function playerRating(list) {
  const rated = list.filter(g => g.rated && g.source !== 'here' && (g.color === 'w' ? g.whiteElo : g.blackElo)).sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));
  const pick = rated.find(g => g.timeClass === 'rapid' || g.timeClass === 'blitz') ?? rated[0];
  return pick ? (pick.color === 'w' ? pick.whiteElo : pick.blackElo) : null;
}
export const goalFor = rating => (rating && rating >= 1900 ? (Math.floor(rating / 100) + 2) * 100 : 2000);
/** Goals a Pro player can pick instead: a few hundred above their rating, up to 2400. */
const goalsFor = rating => { const from = Math.max(1200, (Math.floor((rating ?? 1000) / 200) + 1) * 200); const out = []; for (let g = from; g <= Math.max(from, 2400); g += 200) out.push(g); return out; };
const MINUTES = [10, 20, 30];
const stepsPerDay = minutes => (minutes <= 10 ? 2 : minutes <= 20 ? 3 : 4);
const planChoice = persisted('roadPlan', { goal: 0, minutes: 20 });

export function RoadPage({ parts }) {
  const [a, b, c] = parts;
  if (a === 'traps' && b) return html`<${OpeningTraps} opening=${b} />`;
  if (a === 'traps') return html`<${TrapCatalogue} />`;
  if (a === 'trap') return html`<${TrapExercise} lesson=${b} index=${+(c ?? 0)} key=${b + c} />`;
  if (a === 'outplay' && c) return html`<${CourseExercise} file=${'outplay/' + b} lesson=${c} backTo=${'/learn/road/outplay/' + b} base=${'/learn/road/outplay/' + b} key=${c} />`;
  if (a === 'outplay' && b) return html`<${CourseLessons} file=${'outplay/' + b} base=${'/learn/road/outplay/' + b} backTo="/learn/road/outplay" />`;
  if (a === 'outplay') return html`<${OutplayCatalogue} />`;
  if (a === 'skill' && c) return html`<${CourseExercise} file=${b} lesson=${c} backTo=${'/learn/road/skill/' + b} base=${'/learn/road/skill/' + b} key=${c} />`;
  if (a === 'skill' && b) return html`<${CourseLessons} file=${b} base=${'/learn/road/skill/' + b} backTo="/learn/road" />`;
  return html`<${RoadHome} />`;
}

function useRoad() {
  const traps = useData('./data/road/traps.json').data;
  const outplay = useData('./data/road/outplay.json').data;
  const see = useData('./data/road/see-ahead.json').data;
  const plan = useData('./data/road/master-plan.json').data;
  return { traps, outplay, skills: see && plan ? { 'see-ahead': see, 'master-plan': plan } : null };
}

function RoadHome() {
  const { traps, outplay, skills } = useRoad();
  const value = useStore(courses);
  const library = useStore(games);
  const isPro = useStore(pro, p => p.pro);
  const exercises = traps ? traps.lessons.flatMap(l => l.exercises) : [];
  const nextTrap = traps?.lessons.find(l => l.exercises.some(id => !done(value, id))) ?? traps?.lessons[0];
  const playbookLessons = useData('./data/road/outplay-lessons.json').data;
  return html`<div class="page">
    <${TitleBar} title="Road to 2000+" backTo="/learn" />
    <div class="road-tiles section">
      <${Tile} title="Traps" done=${exercises.filter(id => done(value, id)).length} total=${exercises.length}
        href=${nextTrap ? '#/learn/road/trap/' + nextTrap.id + '/' + Math.max(0, nextTrap.exercises.findIndex(id => !done(value, id))) : null} browse="#/learn/road/traps" />
      <${Tile} title="Outplay" done=${playbookLessons ? playbookLessons.filter(id => done(value, id)).length : 0} total=${outplay ? outplay.openings.reduce((n, o) => n + o.count, 0) : 0}
        href="#/learn/road/outplay" browse="#/learn/road/outplay" />
      ${Object.entries(SKILLS).map(([id, title]) => {
        const course = skills?.[id], next = course?.lessons.find(l => !done(value, l.id)) ?? course?.lessons[0];
        return html`<${Tile} title=${title} done=${course ? course.lessons.filter(l => done(value, l.id)).length : 0} total=${course?.lessons.length ?? 0}
          href=${next ? `#/learn/road/skill/${id}/${next.id}` : null} browse=${'#/learn/road/skill/' + id} />`;
      })}
    </div>
    ${traps && outplay && skills ? html`<${PlanCard} traps=${traps} outplay=${outplay} skills=${skills} value=${value} list=${library.list} isPro=${isPro} />` : html`<div class="spinner" style="margin:30px auto"></div>`}
  </div>`;
}

function Tile({ title, done: count, total, href, browse }) {
  return html`<div class="card road-tile">
    <a class="open" href=${href ?? browse}><strong>${title}</strong>
      <span class="small muted">${total ? `${count.toLocaleString()} / ${total.toLocaleString()}` : ''}</span>
      <span class="meter" aria-hidden="true"><i style=${`width:${total ? count / total * 100 : 0}%`}></i></span></a>
    <a class="small browse" href=${browse}>Browse</a>
  </div>`;
}

/** Today's steps, from the player's games and practice. A free player opens the first; the full plan is part of Pro. */
function PlanCard({ traps, outplay, skills, value, list, isPro }) {
  const choice = useStore(planChoice);
  const rating = playerRating(list);
  // The player's own goal while it is ahead of them, else the one that follows the rating.
  const goal = isPro && choice.goal > (rating ?? 0) ? choice.goal : goalFor(rating), gap = rating ? goal - rating : 1000;
  const minutes = MINUTES.includes(choice.minutes) ? choice.minutes : 20;
  const played = topOpenings(list);
  const steps = {};
  for (const o of played) {
    const lesson = traps.lessons.find(l => key(l.opening) === key(o.name) && l.side === o.color && l.exercises.some(id => !done(value, id)));
    if (lesson) { steps.trap = { id: 'trap-' + lesson.id, title: lesson.title, reason: `From your games · ${o.name} in ${plural(o.games, 'game')}`, href: `#/learn/road/trap/${lesson.id}/0`, fen: lesson.previewFEN, side: lesson.side }; break; }
  }
  for (const o of played.filter(o => o.games >= 3)) {
    const opening = outplay.openings.find(p => key(p.title) === key(o.name));
    if (opening) { steps.opening = { id: 'opening-' + opening.id, title: opening.title, reason: `Your opening · ${plural(o.games, 'game')} as ${sideName(o.color)}`, href: '#/learn/road/outplay/' + opening.id }; break; }
  }
  const skillID = (rating ?? 0) >= 1600 || gap < 300 ? 'master-plan' : 'see-ahead';
  const skill = skills[skillID], nextSkill = skill.lessons.find(l => !done(value, l.id));
  if (nextSkill) steps.skill = { id: 'skill-' + nextSkill.id, title: nextSkill.title, reason: skill.title + (rating ? ` · next for ${rating}` : ''), href: `#/learn/road/skill/${skillID}/${nextSkill.id}`, fen: nextSkill.previewFEN, side: nextSkill.side };
  const started = traps.lessons.find(l => l.exercises.some(id => done(value, id)) && l.exercises.some(id => !done(value, id)));
  if (started) steps.again = { id: 'again-' + started.id, title: started.title, reason: 'You started this one. Finish it', href: `#/learn/road/trap/${started.id}/${started.exercises.findIndex(id => !done(value, id))}`, fen: started.previewFEN, side: started.side };
  const order = gap >= 600 ? ['trap', 'skill', 'opening', 'again'] : gap >= 300 ? ['trap', 'opening', 'skill', 'again'] : ['opening', 'skill', 'trap', 'again'];
  const today = order.map(k => steps[k]).filter(Boolean).slice(0, stepsPerDay(isPro ? minutes : 20));
  const goals = [goalFor(rating), ...goalsFor(rating).filter(g => g !== goalFor(rating))];
  return html`<div class="card pad section">
    <h2 style="font-size:18px;margin-bottom:4px">Your plan</h2>
    <p class="small muted plan-line">${rating ? `${rating} now · ` : ''}${isPro
      ? html`<select class="inline-pick" aria-label="Goal" value=${goal === goalFor(rating) ? 0 : goal} onChange=${e => planChoice.patch({ goal: +e.target.value })}>
          ${goals.map((g, i) => html`<option value=${i === 0 ? 0 : g}>Goal ${g}</option>`)}</select>
        · <select class="inline-pick" aria-label="Time a day" value=${minutes} onChange=${e => planChoice.patch({ minutes: +e.target.value })}>
          ${MINUTES.map(m => html`<option value=${m}>${m} min a day</option>`)}</select>`
      : `Goal ${goal} · 20 min a day`}</p>
    <div class="list" style="margin-top:6px">${today.map((step, i) => {
      const locked = !isPro && i > 0;
      return html`<a href=${locked ? '#/pro' : step.href}>
        ${step.fen ? html`<${Thumb} fen=${step.fen} orientation=${step.side} size=${48} />` : null}
        <div class="grow"><div style="font-weight:600">${step.title}</div><div class="small muted">${step.reason}</div></div>
        ${locked ? html`<span class="pro-tag">Pro</span>` : chevron}</a>`;
    })}</div>
    ${!isPro ? html`<a class="plan-pro small" href="#/pro">Your full plan every day with Pro ${chevron}</a>` : null}
  </div>`;
}

// ---------- Traps ----------

function TrapCatalogue() {
  const traps = useData('./data/road/traps.json').data;
  const value = useStore(courses);
  const library = useStore(games);
  const [query, setQuery] = useState('');
  const [side, setSide] = useState('both');
  const groups = useMemo(() => {
    const map = new Map();
    for (const l of traps?.lessons ?? []) {
      if (side !== 'both' && l.side !== side) continue;
      if (query.trim() && ![l.opening, l.title, l.variation].join(' ').toLowerCase().includes(query.trim().toLowerCase())) continue;
      if (!map.has(l.opening)) map.set(l.opening, []);
      map.get(l.opening).push(l);
    }
    return [...map.entries()].map(([name, lessons]) => ({ name, lessons, chapter: lessons[0].chapter }));
  }, [traps, query, side]);
  if (!traps) return html`<div class="page"><${TitleBar} title="Openings" backTo="/learn/road" /><div class="spinner" style="margin:40px auto"></div></div>`;
  const own = topOpenings(library.list).map(o => groups.find(g => key(g.name) === key(o.name))).filter(Boolean).filter((g, i, all) => all.indexOf(g) === i);
  const popular = groups.filter(g => ['Caro-Kann Defense', 'Sicilian Defense', 'French Defense'].includes(g.name));
  const resume = groups.find(g => g.lessons.some(l => l.exercises.some(id => done(value, id)) && l.exercises.some(id => !done(value, id))));
  const row = g => {
    const count = g.lessons.filter(l => l.exercises.every(id => done(value, id))).length;
    return html`<a href=${'#/learn/road/traps/' + slug(g.name)}>
      <${Thumb} fen=${g.lessons[0].previewFEN} orientation=${g.lessons[0].side} size=${48} />
      <div class="grow"><div style="font-weight:600">${g.name}</div><div class="small muted">${count}/${g.lessons.length} · ${g.chapter}</div></div>${chevron}</a>`;
  };
  return html`<div class="page">
    <${TitleBar} title="Openings" backTo="/learn/road" />
    <label class="search"><span style="width:20px;height:20px;color:var(--muted)">${icons.search}</span>
      <input type="search" placeholder="Search an opening or trap" value=${query} onInput=${e => setQuery(e.target.value)} aria-label="Search an opening or trap" /></label>
    <div class="segmented section" role="group" aria-label="Side">${[['both', 'Both sides'], ['w', 'White'], ['b', 'Black']].map(([id, label]) =>
      html`<button aria-pressed=${side === id} onClick=${() => setSide(id)}>${label}</button>`)}</div>
    ${!groups.length ? html`<p class="empty">Nothing matches “${query.trim()}”.</p>` : null}
    ${!query.trim() && resume ? html`<div class="section"><div class="section-head"><h2>Continue</h2></div><div class="card list">${row(resume)}</div></div>` : null}
    ${!query.trim() && (own.length || popular.length) ? html`<div class="section"><div class="section-head"><h2>${own.length ? 'From your games' : 'Popular openings'}</h2></div>
      <div class="card list">${(own.length ? own.slice(0, 6) : popular).map(row)}</div></div>` : null}
    ${groups.length ? html`<div class="section"><div class="section-head"><h2>All openings</h2><span class="small muted">${groups.length}</span></div>
      <div class="card list">${groups.map(row)}</div></div>` : null}
  </div>`;
}

function OpeningTraps({ opening }) {
  const traps = useData('./data/road/traps.json').data;
  const value = useStore(courses);
  const lessons = traps?.lessons.filter(l => slug(l.opening) === opening) ?? [];
  const name = lessons[0]?.opening ?? 'Openings';
  return html`<div class="page">
    <${TitleBar} title=${name} backTo="/learn/road/traps" />
    ${traps && !lessons.length ? html`<p class="empty">This opening isn’t available.</p>` : null}
    <div class="card list section">${lessons.map(l => html`<a href=${`#/learn/road/trap/${l.id}/${Math.max(0, l.exercises.findIndex(id => !done(value, id)))}`}>
      <${Thumb} fen=${l.previewFEN} orientation=${l.side} size=${48} />
      <div class="grow"><div style="font-weight:600">${l.title}</div><div class="small muted">${[l.variation, `as ${sideName(l.side)}`, l.risk].filter(Boolean).join(' · ')}</div></div>
      ${l.exercises.every(id => done(value, id)) ? html`<span style="color:var(--good);width:22px;height:22px;flex:none" aria-label="Done">${icons.check}</span>` : chevron}</a>`)}</div>
  </div>`;
}

function TrapExercise({ lesson: id, index }) {
  const traps = useData('./data/road/traps.json').data;
  const { data, error } = useData(`./data/road/traps/${id}.json`);
  const lesson = traps?.lessons.find(l => l.id === id);
  const backTo = lesson ? '/learn/road/traps/' + slug(lesson.opening) : '/learn/road/traps';
  if (error) return html`<div class="page"><${TitleBar} title="Traps" backTo=${backTo} /><p class="empty">This lesson couldn’t load. Check your connection and try again.</p></div>`;
  if (!data || !traps) return html`<div class="page"><${TitleBar} title="Traps" backTo=${backTo} /><div class="spinner" style="margin:40px auto"></div></div>`;
  const entry = data.items[index] ?? data.items[0];
  const siblings = traps.lessons.filter(l => l.opening === lesson?.opening);
  const at = siblings.indexOf(lesson);
  const next = index + 1 < data.items.length ? `/learn/road/trap/${id}/${index + 1}` : siblings[at + 1] ? `/learn/road/trap/${siblings[at + 1].id}/0` : null;
  const previous = index > 0 ? `/learn/road/trap/${id}/${index - 1}` : siblings[at - 1] ? `/learn/road/trap/${siblings[at - 1].id}/0` : null;
  const nav = { backTo, next, previous, label: `${lesson?.title ?? ''} · ${index + 1} of ${data.items.length}` };
  return html`<${Allowance} progressKey=${'road:' + id} title=${lesson?.opening ?? 'Traps'} backTo=${backTo}>
    <${DecisionPlayer} key=${entry.id} entry=${entry} progressKey=${'road:' + entry.id} title=${lesson?.opening ?? 'Traps'} nav=${nav} roadmap=${true} /><//>`;
}

// ---------- Outplay, See Ahead and Master Plan ----------

function OutplayCatalogue() {
  const outplay = useData('./data/road/outplay.json').data;
  const families = new Map();
  for (const o of outplay?.openings ?? []) { if (!families.has(o.family)) families.set(o.family, []); families.get(o.family).push(o); }
  return html`<div class="page">
    <${TitleBar} title="Outplay" backTo="/learn/road" />
    ${[...families.entries()].map(([family, list]) => html`<div class="section">
      <div class="section-head"><h2>${family}</h2></div>
      <div class="card list">${list.map(o => html`<a href=${'#/learn/road/outplay/' + o.id}>
        <div class="grow"><div style="font-weight:600">${o.title}</div><div class="small muted">${o.summary}</div></div>${chevron}</a>`)}</div>
    </div>`)}
  </div>`;
}

function CourseLessons({ file, base, backTo }) {
  const { data } = useData(`./data/road/${file}.json`);
  const value = useStore(courses);
  const outplay = useData('./data/road/outplay.json').data;
  const title = data?.title ?? outplay?.openings.find(o => 'outplay/' + o.id === file)?.title ?? '';
  const chapters = new Map();
  for (const l of data?.lessons ?? []) { if (!chapters.has(l.chapter)) chapters.set(l.chapter, []); chapters.get(l.chapter).push(l); }
  const next = data?.lessons.find(l => !done(value, l.id)) ?? data?.lessons[0];
  const count = data ? data.lessons.filter(l => done(value, l.id)).length : 0;
  return html`<div class="page">
    <${TitleBar} title=${title} backTo=${backTo} />
    ${data ? html`<div class="card pad course-head">
      <div class="grow"><strong>${data.subtitle ?? ''}</strong><span class="small muted">${count} of ${data.lessons.length} done</span>
        <span class="meter" aria-hidden="true"><i style=${`width:${count / data.lessons.length * 100}%`}></i></span></div>
      ${next ? html`<a class="btn primary" href=${`#${base}/${next.id}`}>${count ? 'Continue' : 'Start'}</a>` : null}
    </div>` : html`<div class="spinner" style="margin:40px auto"></div>`}
    ${[...chapters.entries()].map(([chapter, list]) => html`<div class="section">
      <div class="section-head"><h2>${chapter}</h2></div>
      <div class="card list">${list.map(l => html`<a href=${`#${base}/${l.id}`}>
        <${Thumb} fen=${l.previewFEN} orientation=${l.side} size=${48} />
        <div class="grow"><div style="font-weight:600">${l.title}</div><div class="small muted">${l.goal}</div></div>
        ${done(value, l.id) ? html`<span style="color:var(--good);width:22px;height:22px;flex:none" aria-label="Done">${icons.check}</span>` : chevron}</a>`)}</div>
    </div>`)}
  </div>`;
}

function CourseExercise({ file, lesson: id, backTo, base }) {
  const { data, error } = useData(`./data/road/${file}.json`);
  if (error) return html`<div class="page"><${TitleBar} title="Road to 2000+" backTo=${backTo} /><p class="empty">This lesson couldn’t load. Check your connection and try again.</p></div>`;
  if (!data) return html`<div class="page"><${TitleBar} title="Road to 2000+" backTo=${backTo} /><div class="spinner" style="margin:40px auto"></div></div>`;
  const at = data.lessons.findIndex(l => l.id === id);
  const entry = data.items.find(e => e.id === id);
  if (at < 0 || !entry) return html`<div class="page"><${TitleBar} title="Road to 2000+" backTo=${backTo} /><p class="empty">This lesson isn’t available.</p></div>`;
  const nav = { backTo, label: `${at + 1} of ${data.lessons.length}`,
    previous: at > 0 ? `${base}/${data.lessons[at - 1].id}` : null, next: at + 1 < data.lessons.length ? `${base}/${data.lessons[at + 1].id}` : null };
  const title = data.title ?? data.lessons[at].chapter;
  return html`<${Allowance} progressKey=${'road:' + id} title=${title} backTo=${backTo}>
    <${DecisionPlayer} key=${id} entry=${entry} progressKey=${'road:' + id} title=${title} nav=${nav} roadmap=${true} /><//>`;
}

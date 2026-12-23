// Square Force Pro on the web: the same membership as the apps, checked on the server.
// The web sells nothing; a player subscribes in the app and signs in here with the same account.
import { html, useMemo, useStore, plural } from './lib.js';
import { pro, account } from './account.js';
import { games } from './games.js';
import { lossReport, clearReport, causeByID } from './causes.js';
import { Stage, StageTitle, CausePicture } from './stage.js';
import { icons } from './ui.js';

/** The blue Pro card. It names what Pro gives and where to get it. */
export function proOffer(context = 'card') {
  return html`<${ProCard} context=${context} />`;
}

function ProCard({ context }) {
  const state = useStore(pro);
  if (state.pro) return null;
  const line = context === 'limit' ? 'Keep going with Pro' : 'Square Force Pro';
  return html`<a class="card pro-card" href="#/pro" data-testid="learningUnlockPro">
    <strong>${line}</strong>
    <span>Unlimited lessons and game reviews</span>
    <span class="arrow">${icons.next}</span>
  </a>`;
}

const STORES = [['App Store', 'https://apps.apple.com/app/apple-store/id6816316549?pt=129452433&ct=website&mt=8'],
  ['Google Play', 'https://play.google.com/store/apps/details?id=com.squareforce.squareforce.android']];
const PERKS = ['Training for every mistake, every day', 'Every skill compared with your level', 'Unlimited lessons and reviews'];

/** The free week as a plan: the player's other causes first, the one just tapped at the top, then what changed. */
function weekPlan(report, from) {
  const others = clearReport(report) ? report.causes.slice(1) : [];
  const own = [...others].sort((a, b) => (b.id === from) - (a.id === from));
  const steps = own.slice(0, 3).map(c => ({ picture: html`<${CausePicture} id=${c.id} />`, title: c.plan, detail: plural(c.games, 'loss', 'losses') }));
  if (!steps.length) steps.push(...['danger', 'mate', 'free'].map(id => ({ picture: html`<${CausePicture} id=${id} />`, title: causeByID(id).plan })));
  const last = html`<span class="tint-tile change">${[30, 24, 17, 10, 6].map((h, i) => html`<i class=${i > 2 ? 'good' : ''} style=${`height:${h}px`}></i>`)}</span>`;
  const days = { 1: [1], 2: [1, 4], 3: [1, 3, 5] }[steps.length];
  return { total: others.reduce((sum, c) => sum + c.games, 0), steps: [...steps.map((s, i) => ({ day: days[i], ...s })), { day: 7, picture: last, title: 'See what changed' }] };
}

/** What Pro adds to this player's own games. The web sells nothing: the week starts in the app and opens here too. */
export function ProPage({ from }) {
  const state = useStore(pro), { user } = useStore(account), { list, reviews } = useStore(games);
  const report = useMemo(() => lossReport(list, reviews), [list, reviews]);
  const { total, steps } = weekPlan(report, from);
  const back = from || list.length ? '/foryou' : '/settings';
  if (state.pro) return html`<div class="page fy"><${Stage} tone="pro" top=${html`<${StageTitle} title="" backTo="/settings" close=${true} />`}>
      <div class="pro-week"><h2>You have <b>Pro</b></h2>${state.expires ? html`<p>Free until ${new Date(state.expires).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' })}</p>` : null}</div><//>
    <${Perks} /><a class="btn pro wide" href="#/foryou">Today’s training</a></div>`;
  return html`<div class="page fy">
    <${Stage} tone="pro" top=${html`<${StageTitle} title="" backTo=${back} close=${true} />`}>
      <div class="pro-week"><h2>${total ? html`Your free week goes after your <b>other ${plural(total, 'loss', 'losses')}</b>` : html`A free week that fixes <b>your own mistakes</b>`}</h2>
        ${steps.map(s => html`<div class="pro-day"><span>Day ${s.day}</span>${s.picture}<span class="grow">${s.title}${s.detail ? html`<small>${s.detail}</small>` : null}</span></div>`)}
        <p class="pro-bell">${icons.bell}We remind you on day 5, before you pay</p></div><//>
    <${Perks} />
    <div class="pro-start"><h2>Start your free week in the app</h2>
      <div class="pro-stores">${STORES.map(([name, href]) => html`<a class="btn pro" href=${href} target="_blank" rel="noopener">${name}</a>`)}</div>
      <p>${user ? 'Pro then opens here too, on this account' : html`Then <a href="#/settings">sign in here</a> with the same account`}</p></div>
  </div>`;
}
function Perks() {
  return html`<div class="card pad perks">${PERKS.map(text => html`<div>${icons.check}${text}</div>`)}</div>`;
}

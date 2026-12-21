// Square Force Pro on the web: the same membership as the apps, checked on the server.
// The web sells nothing; a player subscribes in the app and signs in here with the same account.
import { html, useStore } from './lib.js';
import { pro, account } from './account.js';
import { TitleBar, icons } from './ui.js';

export const PRO_ROWS = [
  { title: 'Unlimited lessons', detail: 'Tactics, openings and endgames, as many as you like' },
  { title: 'Unlimited game reviews', detail: 'Every game, move by move' },
  { title: 'Puzzles from your own games', detail: 'The ideas your games miss come first' },
  { title: 'Every area against players you face', detail: 'Any period, and your clock’s breakdown' },
];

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

export function ProPage() {
  const state = useStore(pro);
  const { user } = useStore(account);
  return html`<div class="page">
    <${TitleBar} title="Square Force Pro" backTo="/settings" />
    ${state.pro ? html`<div class="card pad section"><strong>${state.complimentary ? 'Complimentary Pro' : 'You have Pro'}</strong>
      <p class="small muted">${state.expires ? `Free Pro until ${new Date(state.expires).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}` : 'Everything below is open on this website too.'}</p></div>` : null}
    <div class="card list section">${PRO_ROWS.map(row => html`<div class="pro-row"><span class="tick">${icons.check}</span><div><strong>${row.title}</strong><div class="small muted">${row.detail}</div></div></div>`)}</div>
    ${state.pro ? null : html`<div class="card pad section stack">
      <strong>Get Pro in the app</strong>
      <p class="small muted">Subscribe in Square Force on iPhone, iPad or Android. ${user ? 'Pro then opens here for this account.' : 'Then sign in here with the same account.'}</p>
      <div class="row" style="flex-wrap:wrap;gap:8px">
        <a class="btn" href="https://apps.apple.com/app/apple-store/id6816316549?pt=129452433&ct=website&mt=8" target="_blank" rel="noopener">App Store</a>
        <a class="btn" href="https://play.google.com/store/apps/details?id=com.squareforce.squareforce.android" target="_blank" rel="noopener">Google Play</a>
        ${user ? null : html`<a class="btn primary" href="#/settings">Sign in</a>`}
      </div>
      ${user && !state.checking ? html`<p class="tiny muted">Subscribed already? Pro can take a minute to appear. Reload this page to check again.</p>` : null}
    </div>`}
  </div>`;
}

// The first-run welcome, as in the apps: one question picks the first board and the computer's level,
// and a player who may have games on a chess site is asked where they play. It shows once per browser.
import { html, useState } from './lib.js';
import { icons, chevron, go, CoachFace } from './ui.js';
import { readDevice, writeDevice } from './storage.js';
import { CheckMyGames, WhatYouGet } from './firstopen.js';
import { Stage, Say } from './stage.js';

export const EXPERIENCES = [
  { id: 'new', piece: '♙', title: 'I’m new to chess', detail: 'Start with how the pieces move', strength: 0, to: '/learn/lesson/rook-moves' },
  { id: 'moves', piece: '♘', title: 'I know the moves', detail: 'Win pieces and find checkmates', strength: 1000, to: '/learn/lesson/pattern-backRankMate' },
  { id: 'online', piece: '♖', title: 'I play online', detail: 'Fix mistakes from your own games', strength: 1300, to: '/learn/puzzles/play' },
  { id: 'strong', piece: '♕', title: 'I’m a strong player', detail: 'Openings, calculation, master games', strength: 2000, to: '/learn/practice/masters/magnus-carlsen' },
];
/** A browser that has never kept anything of Square Force's and opens on Learn gets the welcome. */
export function welcomeDue() {
  if (readDevice('welcomed', false)) return false;
  if (new URLSearchParams(location.search).has('code')) return false;
  if (location.hash && !/^#\/?(learn)?\/?$/.test(location.hash)) return false;
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i) ?? '';
    // Anything kept by Square Force, or a signed-in account (its session, or the test account), means not new.
    if ((key.startsWith('sf:') && !key.startsWith('sf:device:')) || /^sb-.*-auth-token$/.test(key) || key === 'sf:device:fixture') return false;
  }
  return true;
}

async function finish(answer, { to } = {}) {
  writeDevice('welcomed', true);
  if (answer) {
    writeDevice('playerExperience', answer.id);
    const { current } = await import('./play.js');
    current.patch({ strength: answer.strength });
  }
  go(to ?? answer?.to ?? '/learn', true);
}

export function WelcomePage() {
  const [asking, setAsking] = useState(null);
  if (asking) return html`<${WhereDoYouPlay} answer=${asking} onBack=${() => setAsking(null)} />`;
  return html`<div class="welcome" data-testid="firstRunWelcome">
    <div class="welcome-body">
      <div class="welcome-head">
        <${CoachFace} size=${96} />
        <h1>How well do you play?</h1>
        <p class="muted">Your coach picks the first lesson</p>
      </div>
      <div class="welcome-answers">${EXPERIENCES.map(answer => html`<button class="card welcome-answer" data-testid=${'welcome-' + answer.id}
          onClick=${() => (answer.id === 'new' ? finish(answer) : setAsking(answer))}>
        <span class="piece-tile" aria-hidden="true">${answer.piece}</span>
        <span class="grow"><strong>${answer.title}</strong><span class="small muted">${answer.detail}</span></span>${chevron}
      </button>`)}</div>
    </div>
    <button class="btn quiet" onClick=${() => finish(null)}>Skip</button>
  </div>`;
}

function WhereDoYouPlay({ answer, onBack }) {
  return html`<div class="page fy" data-testid="welcomeWhere">
    <${Stage} top=${html`<div class="stage-title"><button class="stage-round plain" aria-label="Back" onClick=${onBack}>${icons.back}</button><h1>Your games</h1></div>`}
      say=${html`<${Say}>I’ll find out <b>why you lose</b>, and help you fix it<//>`}><${CheckMyGames} onStart=${() => finish(answer, { to: '/foryou' })} /><//>
    <${WhatYouGet} />
    <button class="quiet-link" onClick=${() => finish(answer)}>I don’t play online</button>
  </div>`;
}

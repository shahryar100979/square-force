// The first-run welcome, as in the apps: one question picks the first board and the computer's level,
// and a player who may have games on a chess site is asked where they play. It shows once per browser.
import { html, useState, useStore, cx } from './lib.js';
import { Thumb } from './board.js';
import { icons, chevron, go } from './ui.js';
import { readDevice, writeDevice } from './storage.js';
import { importing, importGames, validName, siteOfLink } from './games.js';

export const EXPERIENCES = [
  { id: 'new', piece: '♙', title: 'I’m new to chess', detail: 'Start with how the pieces move', strength: 0, to: '/learn/lesson/rook-moves' },
  { id: 'moves', piece: '♘', title: 'I know the moves', detail: 'Win pieces and find checkmates', strength: 1000, to: '/learn/lesson/pattern-backRankMate' },
  { id: 'online', piece: '♖', title: 'I play online', detail: 'Fix mistakes from your own games', strength: 1300, to: '/learn/puzzles/play' },
  { id: 'strong', piece: '♕', title: 'I’m a strong player', detail: 'Openings, calculation, master games', strength: 2000, to: '/learn/practice/masters/magnus-carlsen' },
];
const EXAMPLES = [
  { label: 'Your mistakes', fen: 'r1b1kb1r/pp1p1ppp/2n1p3/3N2q1/4P3/8/PPPP1PPP/R1BQKB1R w KQkq - 0 8', move: 'd5c7' },
  { label: 'Your openings', fen: 'r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4' },
  { label: 'Traps you meet', fen: 'r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 3 3', flipped: true, move: 'h5f7' },
  { label: 'Your practice', fen: '6k1/5ppp/8/8/8/1P6/P4PPP/3R2K1 w - - 0 1' },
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
        <div class="coach-face big" aria-hidden="true">♞</div>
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
  const job = useStore(importing);
  const [site, setSite] = useState('chesscom');
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const label = site === 'chesscom' ? 'Chess.com' : 'Lichess';
  function submit(event) {
    event.preventDefault();
    if (!validName(site, name)) { setError(`Enter a valid ${label} username.`); return; }
    // The games arrive and are checked in the background while the first board starts.
    importGames(site, name);
    finish(answer);
  }
  return html`<div class="welcome" data-testid="welcomeWhere">
    <div class="welcome-body">
      <button class="icon-btn quiet welcome-back" aria-label="Back" onClick=${onBack}>${icons.back}</button>
      <div class="welcome-head">
        <div class="coach-face big" aria-hidden="true">♞</div>
        <h1>Where do you play?</h1>
        <p class="muted">I’ll check your games for free.</p>
      </div>
      <form class="card pad stack" onSubmit=${submit}>
        <div class="segmented" role="group" aria-label="Chess site">
          ${[['chesscom', 'Chess.com'], ['lichess', 'Lichess']].map(([id, title]) => html`<button type="button" class=${cx(site === id && 'on')} aria-pressed=${site === id} onClick=${() => { setSite(id); setError(''); }}>${title}</button>`)}
        </div>
        <input class="field" placeholder=${`${label} username`} aria-label=${`${label} username`} autocomplete="off" autocapitalize="off" spellcheck="false" value=${name}
          onInput=${e => { const value = e.target.value, from = siteOfLink(value); if (from) setSite(from); setName(value); setError(''); }} />
        ${error ? html`<p class="small error" role="alert">${error}</p>` : null}
        <button class="btn primary wide" disabled=${!name.trim() || job?.status === 'running'}>Add games</button>
      </form>
      <div class="welcome-examples" role="img" aria-label="Your mistakes, your openings, traps you meet and your practice">
        ${EXAMPLES.map(example => html`<div><${Thumb} fen=${example.fen} orientation=${example.flipped ? 'b' : 'w'} lastMove=${example.move} /><span class="tiny muted">${example.label}</span></div>`)}
      </div>
    </div>
    <button class="btn quiet" onClick=${() => finish(answer)}>Skip for now</button>
  </div>`;
}

// The free daily limit page, shared by lessons and game reviews (same words as the apps).
import { html, useStore, localDay } from './lib.js';
import { ledger, limitOf, puzzles, puzzlesToday, streakDays, LIMITS, rushBest, bonusToday } from './progress.js';
import { icons, chevron } from './ui.js';
import { proOffer } from './pro.js';

export function LimitPage({ kind, title, onClose }) {
  useStore(ledger);
  useStore(puzzles);
  const record = ledger.get();
  const total = limitOf(kind);
  const word = kind === 'lessons' ? 'lessons' : 'reviews';
  const base = LIMITS[kind];
  const streak = streakDays();
  const today = Math.min(puzzlesToday().solved, LIMITS.puzzleGoal);
  const ring = Array.from({ length: LIMITS.puzzleGoal }, (_, i) => i < today);
  return html`<div class="page limit-page" data-testid="dailyLimit">
    <div class="row"><button class="btn small" onClick=${onClose}>Not now</button></div>
    <div class="limit-body">
      <p class="small muted">${title}</p>
      <div class=${'ticks ' + kind} aria-hidden="true">${Array.from({ length: total }, (_, i) => html`<span style=${`animation-delay:${i * 80}ms`}>${icons.check}</span>`)}</div>
      <h1>${total} ${word} today</h1>
      <p class="muted">${base} more open tomorrow</p>
      ${streak > 0 ? html`<p class="streak"><span class="flame">${icons.flame}</span>${streak}-day streak</p>` : null}
      ${proOffer('limit')}
      <h2 class="small" style="margin-top:22px;text-align:left">Or keep going for free</h2>
      ${!bonusToday() ? html`
        <a class="card earn" href="#/learn/puzzles" data-testid="dailyLimitEarn">
          <svg viewBox="0 0 40 40" class="ring" aria-hidden="true">${ring.map((filled, i) => {
            const start = i / 5 * 2 * Math.PI - Math.PI / 2 + 0.08, end = (i + 1) / 5 * 2 * Math.PI - Math.PI / 2 - 0.08;
            const p = a => `${20 + 16 * Math.cos(a)} ${20 + 16 * Math.sin(a)}`;
            return html`<path d=${`M${p(start)} A16 16 0 0 1 ${p(end)}`} stroke=${filled ? 'var(--progress)' : 'var(--line)'} stroke-width="5" fill="none" stroke-linecap="round" />`;
          })}<text x="20" y="24.5" text-anchor="middle" font-size="12" font-weight="600" fill="currentColor">${today}/5</text></svg>
          <div class="grow"><strong>${kind === 'lessons' ? `${LIMITS.bonusLessons} more lessons today` : '1 more review today'}</strong><div class="small muted">Solve today’s 5 puzzles</div></div>
          ${chevron}
        </a>` : null}
      <div class="tiles" style="margin-top:12px">
        <a class="card tile" href="#/learn/rush"><span class="icon" style="color:#e07b39">⏱</span><strong>Puzzle Rush</strong><span>${rushBest() ? `Best ${rushBest()}` : '60 seconds'}</span></a>
        <a class="card tile" href="#/foryou"><span class="icon">${icons.foryou}</span><strong>For you</strong><span>Your mistakes</span></a>
        <a class="card tile" href="#/play/computer"><span class="icon">${icons.play}</span><strong>Play</strong><span>vs computer</span></a>
      </div>
    </div>
  </div>`;
}

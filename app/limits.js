// The one page for today's limit, shared by everything with free examples (same words as the apps): what was done
// today, Pro first, then the ways to keep going for free. Nothing before it says that there is a limit.
import { html, useStore, useStores, useMemo, plural, cx } from './lib.js';
import { ledger, limitOf, puzzles, ownPractice, positionsToday, permitsNew, puzzlesToday, streakDays, LIMITS, rushBest, bonusToday, remaining } from './progress.js';
import { games } from './games.js';
import { causeOfKind } from './causes.js';
import { icons, chevron } from './ui.js';
import { GoalRing } from './puzzles.js';
import { practiceItems, openPositions, OwnBoard } from './foryou.js';

const count = n => n.toLocaleString();
const KINDS = {
  lessons: { heading: n => `${plural(n, 'lesson')} today`, offer: 'Unlimited lessons' },
  reviews: { heading: n => `${plural(n, 'game')} reviewed today`, offer: 'Unlimited reviews' },
  positions: { heading: n => `${count(n)} of your positions today`, offer: 'Fix them all' },
  puzzles: { heading: n => `${plural(n, 'puzzle')} solved today`, offer: 'Unlimited puzzles' },
  rush: { heading: n => `${plural(n, 'round')} today`, offer: 'Unlimited rounds' },
};
const TILES = {
  puzzles: () => html`<a class="card tile" href="#/learn/puzzles/play"><span class="icon">♞</span><strong>Puzzles</strong><span>Best move</span></a>`,
  rush: () => html`<a class="card tile" href="#/learn/rush"><span class="icon" style="color:#e07b39">⏱</span><strong>Puzzle Rush</strong><span>${rushBest() ? `Best ${rushBest()}` : '60 seconds'}</span></a>`,
  positions: () => html`<a class="card tile" href="#/foryou"><span class="icon">${icons.foryou}</span><strong>For you</strong><span>Your mistakes</span></a>`,
  play: () => html`<a class="card tile" href="#/play/computer"><span class="icon">${icons.play}</span><strong>Play</strong><span>vs computer</span></a>`,
};

export function LimitPage({ kind, title, onClose }) {
  useStores(ledger, puzzles, ownPractice);
  const { list, reviews } = useStore(games);
  const { solved } = ownPractice.get();
  const items = useMemo(() => (kind === 'positions' ? practiceItems() : []), [kind, list, reviews]);
  // Today's positions as the player left them, each with its check once it was solved.
  const today = kind === 'positions' ? positionsToday() : [];
  const boards = items.filter(i => today.includes(i.id)).slice(0, LIMITS.positions);
  const total = boards.length || limitOf(kind), fixed = boards.length > 0 && boards.every(i => solved[i.id]);
  const waiting = kind === 'positions' ? openPositions(items, solved).filter(i => !today.includes(i.id)).length
    : kind === 'reviews' ? list.filter(g => !ledger.get().opened['review:' + g.id]).length : 0;
  const streak = streakDays();
  // Five solved puzzles open more lessons and one more review; that card leads to the puzzles already.
  const earns = !bonusToday() && (kind === 'lessons' || kind === 'reviews');
  const open = { puzzles: !earns && permitsNew('puzzles'), rush: permitsNew('rush'), positions: remaining('positions') > 0 && list.length > 0 };
  const free = [...Object.keys(open).filter(way => way !== kind && open[way]).slice(0, 2), 'play'];
  // The week on the Pro page begins with the cause that was just trained.
  const from = boards.length ? causeOfKind(boards[boards.length - 1].mistake.kind)?.id : null;
  const solvedToday = Math.min(puzzlesToday().solved, LIMITS.puzzleGoal);
  return html`<div class="page limit-page" data-testid="dailyLimit">
    <div class="row"><button class="btn small" onClick=${onClose}>Not now</button></div>
    <div class="limit-body">
      <p class="small muted">${title}</p>
      ${boards.length
        ? html`<div class="limit-boards" aria-hidden="true">${boards.map((item, i) => html`<span class=${cx(solved[item.id] && 'done')}><${OwnBoard} item=${item} />${solved[item.id] ? html`<i style=${`animation-delay:${i * 120}ms`}>${icons.check}</i>` : null}</span>`)}</div>`
        : html`<div class=${cx('ticks', kind !== 'lessons' && kind !== 'puzzles' && 'large')} aria-hidden="true">${Array.from({ length: total }, (_, i) => html`<span style=${`animation-delay:${i * 80}ms`}>${icons.check}</span>`)}</div>`}
      <h1>${fixed ? `${plural(total, 'mistake')} fixed today` : KINDS[kind].heading(total)}</h1>
      <p class="muted">${!waiting ? 'More open tomorrow' : kind === 'positions' ? `${count(waiting)} more from your games ${waiting === 1 ? 'is' : 'are'} waiting` : `${count(waiting)} of your games ${waiting === 1 ? 'is' : 'are'} waiting`}</p>
      ${streak > 0 ? html`<p class="streak"><span class="flame">${icons.flame}</span>${streak}-day streak</p>` : null}
      <a class="btn pro wide" href=${'#/pro' + (from ? '?from=' + from : '')} data-testid="learningUnlockPro">${KINDS[kind].offer}, 7 days free</a>
      <h2 class="small" style="margin-top:22px;text-align:left">Or keep going for free</h2>
      ${earns ? html`<a class="card earn" href="#/learn/puzzles/play" data-testid="dailyLimitEarn">
          <${GoalRing} count=${solvedToday} size=${44} />
          <div class="grow"><strong>${kind === 'lessons' ? `${LIMITS.bonusLessons} more lessons today` : `${LIMITS.bonusReviews} more review today`}</strong><div class="small muted">Solve today’s ${LIMITS.puzzleGoal} puzzles</div></div>
          ${chevron}
        </a>` : null}
      <div class=${cx('tiles', free.length === 1 && 'one')} style=${`margin-top:12px${free.length === 2 ? ';grid-template-columns:repeat(2,1fr)' : ''}`}>${free.map(way => TILES[way]())}</div>
    </div>
  </div>`;
}

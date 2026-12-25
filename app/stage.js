// The coach's page: a green top with one line, one board and one button, and quiet sections under it. For you, Stats,
// the fix for each cause, Openings, Traps and Mistakes are all made of these.
import { html, cx } from './lib.js';
import { Corner } from './board.js';
import { pieceURL } from './settings-store.js';
import { icons, CoachFace } from './ui.js';


/** For you and Stats share their top: the two pages and the player's chess profiles. */
export function StageTabs({ current }) {
  return html`<nav class="stage-tabs" aria-label="For you and Stats"><div>
      <a href="#/foryou" aria-current=${current === 'foryou' ? 'page' : null}>For you</a>
      <a href="#/foryou/stats" aria-current=${current === 'stats' ? 'page' : null}>Stats</a></div>
    <a class="stage-round" href="#/library/import" aria-label="Your chess profiles" title="Your chess profiles">${icons.sliders}</a></nav>`;
}
export function StageTitle({ title, backTo, close }) {
  return html`<div class="stage-title"><a class="stage-round plain" href=${'#' + backTo} aria-label=${close ? 'Close' : 'Back'}>${close ? icons.close : icons.back}</a><h1>${title}</h1></div>`;
}

/** The coach's one line. With `href` the whole line opens what it is about. */
export function Say({ href, children }) {
  const inside = html`<${CoachFace} /><p>${children}</p>${href ? html`<span class="say-more" aria-hidden="true">${icons.chevron}</span>` : null}`;
  return href ? html`<a class="say" href=${href}>${inside}</a>` : html`<div class="say">${inside}</div>`;
}

/** `top` is the tabs or the title, `board` a still board edge to edge, `action` its button. */
export function Stage({ top, say, board, boardHref, action, tone, children }) {
  return html`<header class=${cx('stage', board && 'has-board', tone)}>
    <div class="stage-top">${top}</div>
    ${say ? html`<div class="stage-say">${say}</div>` : null}
    ${board ? (boardHref ? html`<a class="stage-board" href=${boardHref} onClick=${action?.onClick} tabindex="-1" aria-hidden="true">${board}</a>` : html`<div class="stage-board">${board}</div>`) : null}
    ${action ? html`<div class="stage-action"><a class=${cx('stage-btn', action.pro && 'pro')} href=${action.href} onClick=${action.onClick} data-testid=${action.testid}>${action.label}</a></div>` : null}
    ${children}
  </header>`;
}

/** Each cause as a corner of a board. */
export function CausePicture({ id }) {
  if (id === 'danger') return html`<${Corner} pieces=${[[1, 0, 'bp'], [2, 1, 'wn']]} red=${[[2, 1]]} arrow=${{ from: [1, 0], to: [2, 1], color: 'red' }} />`;
  if (id === 'mate') return html`<${Corner} pieces=${[[0, 0, 'wr'], [2, 0, 'bk'], [1, 1, 'bp'], [2, 1, 'bp'], [3, 1, 'bp']]} red=${[[2, 0]]} />`;
  if (id === 'slip') return html`<${Corner} pieces=${[[0, 1, 'wk'], [1, 0, 'wq'], [3, 0, 'br'], [2, 1, 'wk', true]]} red=${[[2, 1]]} />`;
  return html`<${Corner} pieces=${[[0, 0, 'wr'], [3, 0, 'bb']]} green=${[[3, 0]]} arrow=${{ from: [0, 0], to: [3, 0], color: 'green' }} />`;
}

/** A piece as an icon, in the player's own piece style. */
export function Piece({ piece, size = 40, fallen }) {
  return html`<img class=${cx('piece-icon', fallen && 'fallen')} src=${pieceURL(document.documentElement.dataset.theme === 'dark' ? 'w' + piece[1] : piece)} width=${size} height=${size} alt="" />`;
}

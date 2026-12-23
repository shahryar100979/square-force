// Before the first games: a username, and what checking the games gives. For you and the welcome both show it.
import { html, useState, useStore, cx } from './lib.js';
import { importing, importGames, profiles, validName, siteOfLink } from './games.js';
import { CausePicture, Piece } from './stage.js';

const SITES = [['chesscom', 'Chess.com'], ['lichess', 'Lichess']];

/** The username form on the green page top. `onStart` runs once the games are on their way. */
export function CheckMyGames({ onStart }) {
  const job = useStore(importing), saved = useStore(profiles);
  const [site, setSite] = useState(saved.lichess && !saved.chesscom ? 'lichess' : 'chesscom');
  const [name, setName] = useState(saved[site] ?? '');
  const [error, setError] = useState('');
  const running = job?.status === 'running', label = SITES.find(([id]) => id === site)[1];
  const mine = job?.site === site ? job : null;
  const failed = error || (mine?.status === 'failed' ? mine.error : mine?.status === 'done' && !mine.count ? `${label} has no finished games for ${mine.name} yet.` : '');
  function submit(event) {
    event.preventDefault();
    if (!validName(site, name)) { setError(`Enter a valid ${label} username.`); return; }
    setError('');
    importGames(site, name);
    onStart?.();
  }
  return html`<form class="check-games" onSubmit=${submit}>
    <div class="stage-switch" role="group" aria-label="Chess site">${SITES.map(([id, title]) => html`<button type="button" aria-pressed=${site === id} onClick=${() => { setSite(id); setError(''); }}>${title}</button>`)}</div>
    <input placeholder="Your username" aria-label=${`${label} username`} autocomplete="off" autocapitalize="off" spellcheck="false" value=${name}
      onInput=${e => { const from = siteOfLink(e.target.value); if (from) setSite(from); setName(e.target.value); setError(''); }} />
    ${failed ? html`<p class="check-error" role="alert">${failed}</p>` : null}
    <button class="stage-btn" disabled=${running || !name.trim()}>${running ? 'Getting your games' : 'Check my games'}</button>
    <p>Free, no password. First board in about a minute.</p>
  </form>`;
}

/** What checking the games gives: a picture and a line each. */
export function WhatYouGet() {
  const strip = red => html`<span class="mini-strip">${Array.from({ length: 5 }, (_, i) => html`<i class=${cx(i % 2 && 'light', red.includes(i) && 'red')}></i>`)}</span>`;
  return html`<div class="card rows">
    <div class="picture-row"><span class="tint-tile bars">${[['bn', 62, 'red'], ['bk', 40], ['bb', 22]].map(([piece, width, tone]) => html`<span><${Piece} piece=${piece} size=${21} /><i class=${tone} style=${`width:${width}%`}></i></span>`)}</span><span class="grow">What costs you the most games</span></div>
    <div class="picture-row"><span class="tint-tile"><${CausePicture} id="danger" /></span><span class="grow">Boards from your games to fix it</span></div>
    <div class="picture-row"><span class="tint-tile strips">${strip([0, 2, 3])}${strip([1])}</span><span class="grow">Proof that it’s going away</span></div>
  </div>`;
}

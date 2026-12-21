// Library: the player's games, their summaries and the move-by-move review.
import { html, useState, useEffect, useMemo, useRef, useStore, useStores, plural, shortDate, localDay, cx } from './lib.js';
import { Board, Thumb, GRADE_COLORS } from './board.js';
import { replay, sanOf, sanLine, toPGN } from './chess.js';
import { TitleBar, Coach, icons, chevron, go, showToast, openDialog, closeDialog } from './ui.js';
import { games, profiles, importing, checking, importGames, gameByID, fullReview, deleteGame, saveGame, syncProfiles, validName, readPGN, readPGNFiles, addPGNGames } from './games.js';
import { MATE, chance, reviewGame, summarize, GRADE_ORDER } from './review.js';
import { records, owner } from './storage.js';
import { open as openAllowance, permits } from './progress.js';
import { LimitPage } from './limits.js';
import { BoardFrame, MoveStrip } from './lesson.js';
import { pro } from './account.js';
import { Toggle } from './settings.js';

export const SITE_LABEL = { 'chess.com': 'Chess.com', lichess: 'Lichess', here: 'Played here', account: 'In your account', pgn: 'From PGN' };
export const opponentOf = game => (game.color === 'w' ? game.black : game.white) ?? 'Opponent';
const opponentElo = game => (game.color === 'w' ? game.blackElo : game.whiteElo);
export const RESULT_WORD = { win: 'Won', loss: 'Lost', draw: 'Draw' };
export function finalFen(game) { try { return replay(game.root, game.moves).fen(); } catch { return game.root; } }

export function scoreText(score) {
  if (score == null) return '';
  if (Math.abs(score) >= MATE - 1000) return (score > 0 ? '' : '-') + 'M' + (MATE - Math.abs(score));
  const pawns = score / 100;
  return (pawns > 0 ? '+' : '') + pawns.toFixed(Math.abs(pawns) >= 10 ? 0 : 1);
}

const KIND_LABEL = { 'chess.com': 'Chess.com', lichess: 'Lichess', pgn: 'From PGN', computer: 'Computer', two: 'Two players', solo: 'Solo practice', saved: 'From your account', account: 'In your account' };
const kindOf = g => (g.source !== 'here' ? g.source : g.mode === 'computer' || g.engineOpponent ? 'computer' : g.mode === 'two' ? 'two' : g.mode === 'solo' ? 'solo' : 'saved');
const DATE_RANGES = [['all', 'Any time'], ['week', 'Past week'], ['month', 'Past month'], ['quarter', 'Last 3 months'], ['custom', 'Choose dates…']];

/** The window a date choice covers, as [start, end) in milliseconds, or null for any time. */
function dateWindow(range, from, through) {
  if (range === 'all') return null;
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const end = new Date(today); end.setDate(end.getDate() + 1);
  const start = new Date(today);
  if (range === 'week') start.setDate(start.getDate() - 6);
  else if (range === 'month') start.setMonth(start.getMonth() - 1);
  else if (range === 'quarter') start.setMonth(start.getMonth() - 3);
  else {
    const last = through ? new Date(through + 'T00:00') : today;
    last.setDate(last.getDate() + 1);
    return [from ? new Date(from + 'T00:00').getTime() : 0, last.getTime()];
  }
  return [start.getTime(), end.getTime()];
}

export function LibraryPage() {
  useStores(games, profiles, checking, importing);
  const { list: all, loaded, reviews } = games.get();
  const sync = profiles.get();
  const check = checking.get();
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState('all');
  const [result, setResult] = useState('all');
  const [opening, setOpening] = useState('all');
  const [range, setRange] = useState('all');
  const [from, setFrom] = useState('');
  const [through, setThrough] = useState('');
  const [status, setStatus] = useState('all');
  useEffect(() => { syncProfiles(); }, []);
  const choices = useMemo(() => {
    const kinds = [...new Set(all.map(kindOf))];
    const byOpening = new Map();
    for (const g of all) {
      if (!g.opening) continue;
      const entry = byOpening.get(g.opening) ?? { name: g.opening, games: 0, won: 0, decided: 0 };
      entry.games++;
      if (g.outcome) { entry.decided++; if (g.outcome === 'win') entry.won++; }
      byOpening.set(g.opening, entry);
    }
    const openings = [...byOpening.values()].sort((a, b) => b.games - a.games || a.name.localeCompare(b.name));
    const collections = [...new Set(all.map(g => g.collection?.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
    return { kinds, openings, collections, favorites: all.some(g => g.favorite) };
  }, [all]);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const window = dateWindow(range, from, through);
    return all.filter(g => (kind === 'all' || kindOf(g) === kind) && (result === 'all' || g.outcome === result) &&
      (opening === 'all' || g.opening === opening) &&
      (!window || (g.date && Date.parse(g.date) >= window[0] && Date.parse(g.date) < window[1])) &&
      (status === 'all' || (status === 'favorites' ? g.favorite : g.collection?.trim() === status.slice(11))) &&
      (!q || [g.white, g.black, g.opening, g.note, g.title, g.collection].some(v => v?.toLowerCase().includes(q))));
  }, [all, query, kind, result, opening, range, from, through, status]);
  if (!loaded) return html`<div class="page"><h1 class="page-title">Library</h1><div class="spinner" style="margin:60px auto"></div></div>`;
  if (!all.length) return html`<div class="page"><h1 class="page-title">Library</h1><${AddGames} first=${true} /></div>`;
  const filtered = kind !== 'all' || opening !== 'all' || range !== 'all' || status !== 'all';
  const clear = () => { setKind('all'); setOpening('all'); setRange('all'); setFrom(''); setThrough(''); setStatus('all'); };
  const groups = [];
  for (const game of shown.slice(0, 300)) {
    const day = game.date ? localDay(new Date(game.date)) : 'none';
    let group = groups[groups.length - 1];
    if (!group || group.day !== day) groups.push(group = { day, label: shortDate(game.date) || 'No date', games: [] });
    group.games.push(game);
  }
  const names = [sync.chesscom && ['Chess.com', sync.chesscom], sync.lichess && ['Lichess', sync.lichess]].filter(Boolean);
  const job = importing.get();
  return html`<div class="page">
    <h1 class="page-title">Library</h1>
    <div class="card pad stack" style="gap:8px">
      ${names.length ? html`<div class="spread row"><strong>${names.map(n => n[1]).join(' · ')}</strong>
        <span class="small muted">${job?.status === 'running' ? `Adding games… ${job.count}` : sync.lastSync ? `Synced ${ago(sync.lastSync)}` : ''}</span></div>` : null}
      ${check.active ? html`<div class="progress"><i style=${`width:${(check.done / Math.max(1, check.total)) * 100}%`}></i></div>
        <div class="spread row small muted"><span>Checking your games for mistakes</span><span>${check.done.toLocaleString()} of ${check.total.toLocaleString()}</span></div>`
        : html`<div class="spread row small muted"><span>${plural(all.length, 'game')}</span><a href="#/library/import" class="small">Add games</a></div>`}
      ${job?.status === 'failed' ? html`<p class="small error">${job.error}</p>` : null}
    </div>
    <${Scorecard} list=${all} reviews=${reviews} />
    <label class="search section"><span style="width:20px;height:20px;color:var(--muted)">${icons.search}</span>
      <input type="search" placeholder="Player, opening or notes" value=${query} onInput=${e => setQuery(e.target.value)} aria-label="Search games" /></label>
    <div class="chips" style="margin-top:10px">
      ${[['all', 'Any result'], ['win', 'Won'], ['draw', 'Drawn'], ['loss', 'Lost']].map(([id, name]) => html`<button class=${cx('chip', result === id && 'on')} onClick=${() => setResult(id)}>${name}</button>`)}
    </div>
    <div class="chips filters">
      ${filtered ? html`<button class="chip on" onClick=${clear} aria-label="Clear filters">Clear ✕</button>` : null}
      ${[
        choices.kinds.length > 1 && [kind !== 'all', html`<select class=${cx('pill', kind !== 'all' && 'on')} value=${kind} onChange=${e => setKind(e.target.value)} aria-label="Opponent">
          <option value="all">Any opponent</option>${choices.kinds.map(k => html`<option value=${k}>${KIND_LABEL[k] ?? k}</option>`)}</select>`],
        choices.openings.length > 1 && [opening !== 'all', html`<select class=${cx('pill', opening !== 'all' && 'on')} value=${opening} onChange=${e => setOpening(e.target.value)} aria-label="Opening">
          <option value="all">All openings</option>${choices.openings.map(o => html`<option value=${o.name}>${o.name} · ${plural(o.games, 'game')}${o.decided ? ` · ${Math.round((o.won / o.decided) * 100)}% won` : ''}</option>`)}</select>`],
        [range !== 'all', html`<select class=${cx('pill', range !== 'all' && 'on')} value=${range} onChange=${e => setRange(e.target.value)} aria-label="Dates">
          ${DATE_RANGES.map(([id, name]) => html`<option value=${id}>${name}</option>`)}</select>`],
        (choices.favorites || choices.collections.length) && [status !== 'all', html`<select class=${cx('pill', status !== 'all' && 'on')} value=${status} onChange=${e => setStatus(e.target.value)} aria-label="Status">
          <option value="all">Any status</option>${choices.favorites ? html`<option value="favorites">Favorites</option>` : null}
          ${choices.collections.map(c => html`<option value=${'collection:' + c}>${c}</option>`)}</select>`],
      ].filter(Boolean).sort((a, b) => b[0] - a[0]).map(entry => entry[1])}
    </div>
    ${range === 'custom' ? html`<div class="date-range">
      <label><span class="small muted">From</span><input class="field" type="date" value=${from} max=${through || undefined} onInput=${e => setFrom(e.target.value)} /></label>
      <label><span class="small muted">Through</span><input class="field" type="date" value=${through} min=${from || undefined} onInput=${e => setThrough(e.target.value)} /></label>
    </div>` : null}
    ${groups.map(group => html`<div class="section">
      <div class="section-head"><h2>${group.label}</h2><span class="small muted">${plural(group.games.length, 'game')}</span></div>
      <div class="card list">${group.games.map(game => html`<${GameRow} game=${game} review=${reviews[game.id]} />`)}</div>
    </div>`)}
    ${!shown.length ? html`<p class="empty">No matching games. Try another filter.</p>` : null}
    ${shown.length > 300 ? html`<p class="empty small">Showing the newest 300. Search to find older games.</p>` : null}
  </div>`;
}

function ago(time) {
  const minutes = Math.round((Date.now() - time) / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  return hours < 24 ? `${hours} h ago` : shortDate(time);
}

export function GameRow({ game, review }) {
  const mistakes = review ? (review.counts[game.color]?.Mistake ?? 0) + (review.counts[game.color]?.Blunder ?? 0) : null;
  const accuracy = review?.accuracy?.[game.color];
  const side = game.color === 'w' ? 'White' : 'Black';
  const elo = opponentElo(game);
  return html`<a href=${'#/library/game/' + encodeURIComponent(game.id)} class="game-row">
    ${accuracy != null
      ? html`<div class=${'acc ' + (game.outcome ?? '')}><b>${Math.round(accuracy)}</b><span>${RESULT_WORD[game.outcome] ?? ''}</span></div>`
      : html`<div style="width:56px;flex:none"><${Thumb} fen=${finalFen(game)} orientation=${game.color} /></div>`}
    <div class="grow">
      <div class="row" style="gap:8px"><strong class="grow" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${game.favorite ? html`<span class="fav" aria-label="Favorite">★ </span>` : null}${game.title ?? game.opening ?? 'Game'}</strong>
        ${accuracy == null && game.outcome ? html`<span class=${'result ' + game.outcome}>${RESULT_WORD[game.outcome]}</span>` : null}</div>
      <div class="small muted" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${game.title ? side : `vs ${opponentOf(game)}${elo ? ` (${elo})` : ''}`}</div>
      <div class="small muted">${game.title ? '' : side + ' · '}${plural(Math.ceil(game.moves.length / 2), 'move')}${mistakes ? html` · <span style="color:var(--danger)">${plural(mistakes, 'mistake')}</span>` : ''}${review && !review.complete ? ' · Checking' : ''}</div>
    </div>
    ${chevron}
  </a>`;
}

/** Last 20 reviewed games: accuracy, results, and the moves worth a look. */
function Scorecard({ list, reviews }) {
  const recent = list.filter(g => g.outcome && reviews[g.id]?.complete).slice(0, 20);
  if (recent.length < 3) return null;
  const values = recent.map(g => reviews[g.id].accuracy[g.color]).filter(v => v != null);
  const average = values.length ? Math.round(values.reduce((a, b) => a + b, 0) / values.length) : null;
  const won = recent.filter(g => g.outcome === 'win').length, drawn = recent.filter(g => g.outcome === 'draw').length, lost = recent.length - won - drawn;
  const count = label => recent.reduce((sum, g) => sum + (reviews[g.id].counts[g.color]?.[label] ?? 0), 0);
  return html`<div class="card pad section scorecard">
    ${average != null ? html`<div class="ring-score"><b>${average}</b><span>accuracy</span></div>` : null}
    <div class="grow stack" style="gap:8px">
      <strong>Last ${recent.length} games</strong>
      <div class="wdl"><i class="win" style=${`flex:${won}`}></i><i class="draw" style=${`flex:${drawn}`}></i><i class="loss" style=${`flex:${lost}`}></i></div>
      <div class="spread row small"><span style="color:var(--good)">${won} won</span><span class="muted">${plural(drawn, 'draw')}</span><span style="color:var(--danger)">${lost} lost</span></div>
      <div class="spread row small muted"><span><b style="color:${GRADE_COLORS.Brilliant}">!!</b> ${count('Brilliant')} brilliant</span><span><b style="color:${GRADE_COLORS.Mistake}">?</b> ${count('Mistake')} mistakes</span><span><b style="color:${GRADE_COLORS.Blunder}">??</b> ${count('Blunder')} blunders</span></div>
    </div>
  </div>`;
}

export function AddGames({ first = false }) {
  const job = useStore(importing);
  const saved = useStore(profiles);
  const [site, setSite] = useState(saved.lichess && !saved.chesscom ? 'lichess' : 'chesscom');
  const [name, setName] = useState(saved[site] ?? '');
  const [pgn, setPGN] = useState(null);
  const running = job?.status === 'running';
  async function submit(event) {
    event.preventDefault();
    if (!validName(site, name)) { importing.set({ site, name, error: `Enter a valid ${site === 'chesscom' ? 'Chess.com' : 'Lichess'} username.`, status: 'failed' }); return; }
    const ok = await importGames(site, name);
    if (ok) { const added = importing.get().count; showToast(added ? `${plural(added, 'game')} added` : 'No new games'); if (!first) go('/library'); }
  }
  if (pgn != null) return html`<${PGNPreview} text=${pgn} first=${first} onClose=${() => setPGN(null)} />`;
  return html`<form class="card pad stack" onSubmit=${submit}>
    ${first ? html`<h2>Add your games</h2><p class="muted">Square Force checks each game for mistakes and turns them into practice. Your games stay in this browser${''}.</p>` : null}
    <div class="segmented" role="group" aria-label="Site">
      <button type="button" aria-pressed=${site === 'chesscom'} onClick=${() => { setSite('chesscom'); setName(saved.chesscom ?? ''); }}>Chess.com</button>
      <button type="button" aria-pressed=${site === 'lichess'} onClick=${() => { setSite('lichess'); setName(saved.lichess ?? ''); }}>Lichess</button>
    </div>
    <input class="field" placeholder="Username" autocomplete="off" autocapitalize="off" spellcheck="false" value=${name} onInput=${e => setName(e.target.value)} aria-label="Username" />
    <button class="btn primary wide" disabled=${running || !name.trim()}>${running ? html`<span class="spinner"></span> Adding games… ${job.count || ''}` : 'Add games'}</button>
    ${job?.status === 'failed' && job.site === site ? html`<p class="small error">${job.error}</p>` : null}
    <p class="tiny muted">We send the username to ${site === 'chesscom' ? 'Chess.com' : 'Lichess'} to download public games. No password is needed.</p>
    <${PGNActions} disabled=${running} onText=${setPGN} />
  </form>`;
}

/** Choose file and Paste: PGN from any site or app. Reading happens in this browser. */
function PGNActions({ disabled, onText }) {
  const input = useRef(null);
  const [pasting, setPasting] = useState(false);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  async function choose(event) {
    const files = [...event.target.files];
    event.target.value = '';
    if (!files.length) return;
    try { onText(await readPGNFiles(files)); } catch (e) { setError(e.message); }
  }
  async function paste() {
    setError('');
    try { const value = await navigator.clipboard.readText(); if (value.trim()) { onText(value); return; } } catch { /* The browser asks first or doesn't allow it: paste into the box instead. */ }
    setPasting(true);
  }
  return html`<div class="stack pgn-actions-wrap">
    <div class="pgn-actions">
      <button type="button" class="btn" disabled=${disabled} onClick=${() => input.current.click()}>Choose file</button>
      <button type="button" class="btn" disabled=${disabled} aria-expanded=${pasting} onClick=${paste}>Paste</button>
    </div>
    <input ref=${input} type="file" accept=".pgn,text/plain,application/x-chess-pgn,application/vnd.chess-pgn" multiple hidden onChange=${choose} />
    ${pasting ? html`<textarea class="field pgn-text" placeholder="Paste PGN here" aria-label="PGN" spellcheck="false" value=${text} onInput=${e => setText(e.target.value)}></textarea>
      <button type="button" class="btn primary wide" disabled=${!text.trim()} onClick=${() => onText(text)}>Read games</button>` : null}
    ${error ? html`<p class="small error">${error}</p>` : null}
  </div>`;
}

function playersOf(items) {
  const counts = new Map();
  for (const item of items) {
    if (!item.record) continue;
    for (const name of new Set([item.tags.White, item.tags.Black].map(n => n?.trim()).filter(n => n && n !== '?'))) counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return [...counts].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

function sidesFor(items, name) {
  const lower = name.toLowerCase(), sides = {};
  items.forEach((item, index) => {
    if (!item.record) return;
    const white = item.tags.White?.trim().toLowerCase() === lower, black = item.tags.Black?.trim().toLowerCase() === lower;
    if (white !== black) sides[index] = white ? 'w' : 'b';
  });
  return sides;
}

/** What was read: how many games, whose side to learn from, then one button to add them. */
function PGNPreview({ text, first, onClose }) {
  const saved = useStore(profiles);
  const [items, setItems] = useState(null);
  const [error, setError] = useState('');
  const [player, setPlayer] = useState('');
  const [sides, setSides] = useState({});
  const [show, setShow] = useState('all');
  const [limit, setLimit] = useState(50);
  const [saving, setSaving] = useState(false);
  const [added, setAdded] = useState(null);
  useEffect(() => {
    let live = true;
    readPGN(text).then(list => {
      if (!live) return;
      setItems(list);
      const known = [saved.chesscom, saved.lichess].filter(Boolean).map(n => n.toLowerCase());
      const mine = playersOf(list).find(p => known.includes(p.name.toLowerCase()));
      if (mine) { setPlayer(mine.name); setSides(sidesFor(list, mine.name)); }
    }, e => live && setError(e.message));
    return () => { live = false; };
  }, [text]);
  if (error) return html`<div class="card pad stack"><p class="error">${error}</p><button class="btn wide" onClick=${onClose}>Start over</button></div>`;
  if (!items) return html`<div class="card pad row" style="gap:12px"><span class="spinner"></span><span class="muted">Reading games…</span></div>`;
  if (added != null) return html`<div class="card pad stack">
    <span class="done-mark" aria-hidden="true">✓</span>
    <h2>Your history is here.</h2>
    <p class="muted">${added === 1 ? '1 game is' : `${added.toLocaleString()} games are`} ready to replay and learn from.</p>
    <a class="btn primary wide" href="#/library">View in Library</a>
  </div>`;
  const ready = items.filter(i => i.record).length;
  const duplicates = items.filter(i => i.duplicate).length;
  const issues = items.filter(i => i.error).length;
  const unmatched = items.filter((item, index) => item.record && !sides[index]).length;
  const players = playersOf(items);
  const choose = name => { setPlayer(name); setSides(name ? sidesFor(items, name) : {}); };
  const listed = items.map((item, index) => ({ item, index })).filter(({ item, index }) =>
    show === 'issues' ? item.error : show === 'unmatched' ? item.record && !sides[index] : true);
  async function save() {
    setSaving(true);
    const count = await addPGNGames(items.map((item, index) => ({ record: item.record, side: sides[index] })).filter(c => c.record && c.side));
    setSaving(false);
    if (first) { showToast(`${plural(count, 'game')} added`); return; }
    setAdded(count);
  }
  return html`<div class="stack">
    <div class="card pad stack" style="gap:6px">
      <div class="found"><b>${items.length.toLocaleString()}</b><span class="muted">${items.length === 1 ? 'game found' : 'games found'}</span></div>
      <div class="row small" style="gap:14px">
        ${ready ? html`<span style="color:var(--good)">✓ ${ready.toLocaleString()} ready</span>` : null}
        ${duplicates ? html`<span class="muted">${plural(duplicates, 'duplicate')}</span>` : null}
      </div>
    </div>
    ${ready ? html`<label class="card pad learning-as">
      <span class="small muted">Learning as</span>
      <select class="field" value=${player} onChange=${e => choose(e.target.value)} aria-label="Learning as">
        <option value="">Choose your player name</option>
        ${players.map(p => html`<option value=${p.name}>${p.name} · ${plural(p.count, 'game')}</option>`)}
      </select>
    </label>` : null}
    ${issues ? html`<button class="card pad attention" aria-pressed=${show === 'issues'} onClick=${() => setShow(show === 'issues' ? 'all' : 'issues')}>${issues === 1 ? '1 game needs' : `${issues.toLocaleString()} games need`} attention</button>` : null}
    ${player && unmatched ? html`<button class="card pad attention" aria-pressed=${show === 'unmatched'} onClick=${() => setShow(show === 'unmatched' ? 'all' : 'unmatched')}>Choose a side for ${plural(unmatched, 'game')}</button>` : null}
    <div class="section-head"><h2>${show === 'issues' ? 'Games that need attention' : show === 'unmatched' ? 'Choose your side' : 'Your games'}</h2>
      ${show !== 'all' ? html`<button class="btn small quiet" onClick=${() => setShow('all')}>All games</button>` : null}</div>
    <div class="card list">
      ${listed.slice(0, limit).map(({ item, index }) => html`<div class="pgn-row" key=${index}>
        <div class="grow" style="min-width:0">
          <strong class="ellipsis">${item.title}</strong>
          ${item.record ? html`<div class="small muted">${[item.record.result, shortDate(item.record.date), plural(Math.ceil(item.record.moves.length / 2), 'move')].filter(Boolean).join(' · ')}</div>` : null}
          ${item.error ? html`<div class="small error">${item.error}</div>` : item.duplicate ? html`<div class="small muted">Already in your Library</div>` : null}
        </div>
        ${item.record ? html`<select class="pill" value=${sides[index] ?? ''} aria-label=${`Learn from, ${item.title}`}
            onChange=${e => setSides({ ...sides, [index]: e.target.value || undefined })}>
          <option value="">Choose a player</option>
          <option value="w">${item.record.white}</option>
          <option value="b">${item.record.black}</option>
        </select>` : null}
      </div>`)}
    </div>
    ${listed.length > limit ? html`<button class="btn quiet wide" onClick=${() => setLimit(limit + 50)}>Show 50 more games</button>` : null}
    ${ready ? html`<button class="btn primary wide" disabled=${saving || unmatched > 0} onClick=${save}>${saving ? html`<span class="spinner"></span> Adding games…` : `Import ${plural(ready, 'game')}`}</button>`
      : html`<div class="card pad stack" style="gap:4px"><strong>${duplicates && !issues ? 'You’re up to date.' : 'Some games need attention.'}</strong>
        <span class="small muted">${duplicates && !issues ? 'These games are already in your Library.' : 'Some records couldn’t be imported.'}</span></div>`}
    <button class="btn quiet wide" onClick=${onClose}>Start over</button>
  </div>`;
}

export function ImportPage() {
  return html`<div class="page"><${TitleBar} title="Add games" backTo="/library" /><${AddGames} /></div>`;
}

// One game: its summary first; the move-by-move review opens from it.
export function GamePage({ id, ply: startPly }) {
  useStores(games);
  const game = gameByID(id);
  const summary = games.get().reviews[id];
  const [mode, setMode] = useState(startPly != null ? 'review' : 'summary');
  const [allowed, setAllowed] = useState(null);
  useEffect(() => {
    if (mode === 'review' && allowed === null && game) setAllowed(permits('reviews', id) && openAllowance('reviews', id));
  }, [mode, allowed, game?.id]);
  if (!games.get().loaded) return html`<div class="page"><${TitleBar} title="Game" backTo="/library" /></div>`;
  if (!game) return html`<div class="page"><${TitleBar} title="Game" backTo="/library" /><p class="empty">This game isn’t in your library.</p></div>`;
  if (mode === 'review') {
    if (allowed === null) return null;
    if (!allowed) return html`<${LimitPage} kind="reviews" title=${game.title ?? `vs ${opponentOf(game)}`} onClose=${() => { setMode('summary'); setAllowed(null); }} />`;
    return html`<${ReviewPage} game=${game} startPly=${startPly != null ? +startPly : null} onClose=${() => { setMode('summary'); setAllowed(null); }} />`;
  }
  return html`<${GameSummary} game=${game} summary=${summary} onReview=${() => setMode('review')} />`;
}

function GameSummary({ game, summary, onReview }) {
  const me = game.color, them = me === 'w' ? 'b' : 'w';
  const names = { w: game.white ?? 'White', b: game.black ?? 'Black' };
  const elos = { w: game.whiteElo, b: game.blackElo };
  const complete = summary?.complete;
  const isPro = useStore(pro, p => p.pro);
  async function remove() {
    if (!confirm('Delete this game from this browser?')) return;
    await deleteGame(game.id);
    go('/library', true);
    showToast('Game deleted');
  }
  function download() {
    const blob = new Blob([toPGN({ root: game.root, moves: game.moves, headers: { White: names.w, Black: names.b, Result: game.result ?? '*', Date: (game.date ?? '').slice(0, 10).replace(/-/g, '.') } })], { type: 'application/x-chess-pgn' });
    const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `square-force-${game.id}.pgn` });
    link.click(); URL.revokeObjectURL(link.href);
  }
  return html`<div class="page wide">
    <${TitleBar} title=${game.title ?? game.opening ?? 'Game'} backTo="/library" />
    <div class="board-page">
      <div class="board-wrap"><${Board} fen=${finalFen(game)} orientation=${me} lastMove=${game.moves[game.moves.length - 1]} sound=${false} label="Final position" /></div>
      <div class="board-side">
        <div class="card pad stack" style="gap:10px">
          ${[me, them].map(side => html`<div class="spread row">
            <span><strong>${names[side]}</strong>${elos[side] ? html` <span class="muted small">(${elos[side]})</span>` : null}</span>
            ${complete && summary.accuracy[side] != null ? html`<span class="pill" title="Accuracy">${Math.round(summary.accuracy[side])}</span>` : null}
          </div>`)}
          <div class="small muted">${[RESULT_WORD[game.outcome], game.termination, shortDate(game.date), SITE_LABEL[game.source]].filter(Boolean).join(' · ')}</div>
          ${game.favorite || game.collection ? html`<div class="small">${[game.favorite && html`<span class="fav">★ Favorite</span>`, game.collection].filter(Boolean).map((part, i) => html`${i ? ' · ' : ''}${part}`)}</div>` : null}
        </div>
        ${game.note ? html`<div class="card pad stack" style="gap:6px"><strong class="small muted">Notes</strong><p class="note-text">${game.note}</p></div>` : null}
        ${complete ? html`<${EvalCurve} curve=${summary.curve} color=${me} />
          <${GradeTable} counts=${summary.counts} names=${names} />` : html`<${CheckingNote} game=${game} />`}
        <div class="board-actions">
          <button class="btn primary" onClick=${onReview} data-testid="reviewGame">${complete ? 'Review' : 'Review now'}</button>
          ${summary?.practice?.length ? html`<a class="btn" href=${'#/foryou/mistakes/' + encodeURIComponent(game.id)}>Fix ${summary.practice.length === 1 ? 'the mistake' : `${summary.practice.length} mistakes`}</a>` : null}
        </div>
        <div class="row" style="justify-content:center;gap:4px">
          ${game.url ? html`<a class="btn small quiet" href=${game.url} target="_blank" rel="noopener">Open on ${SITE_LABEL[game.source]}</a>` : null}
          <button class="btn small quiet" onClick=${() => openDialog(() => html`<${EditGame} game=${game} />`)}>Edit</button>
          <button class="btn small quiet" onClick=${download}>Download PGN</button>
          <button class="btn small quiet" onClick=${remove}>Delete</button>
        </div>
      </div>
    </div>
  </div>`;
}

/** Title, collection, favorite and notes, as Edit game in the apps. */
export function EditGame({ game }) {
  const [title, setTitle] = useState(game.title ?? '');
  const [collection, setCollection] = useState(game.collection ?? '');
  const [favorite, setFavorite] = useState(!!game.favorite);
  const [note, setNote] = useState(game.note ?? '');
  const collections = [...new Set(games.get().list.map(g => g.collection?.trim()).filter(Boolean))];
  async function save(event) {
    event.preventDefault();
    const { title: _, ...rest } = game;
    await saveGame({ ...rest, ...(title.trim() ? { title: title.trim() } : {}), collection: collection.trim(), favorite, note });
    closeDialog();
  }
  return html`<form class="stack" onSubmit=${save}>
    <h2>Edit game</h2>
    <input class="field" placeholder=${game.opening ?? 'Game title'} aria-label="Game title" maxlength="120" value=${title} onInput=${e => setTitle(e.target.value)} />
    <input class="field" placeholder="Collection" aria-label="Collection" maxlength="80" list="collections" value=${collection} onInput=${e => setCollection(e.target.value)} />
    <datalist id="collections">${collections.map(c => html`<option value=${c} />`)}</datalist>
    <label class="row"><strong class="grow">Favorite</strong><${Toggle} on=${favorite} onChange=${setFavorite} /></label>
    <textarea class="field notes" placeholder="Notes" aria-label="Notes" maxlength="10000" value=${note} onInput=${e => setNote(e.target.value)}></textarea>
    <div class="row" style="gap:8px"><button type="button" class="btn grow" onClick=${closeDialog}>Cancel</button><button class="btn primary grow">Save</button></div>
  </form>`;
}

function CheckingNote({ game }) {
  const state = useStore(checking);
  const busy = state.current === game.id;
  return html`<div class="card pad small muted">${busy ? 'Checking this game for mistakes now.' : 'This game is waiting to be checked for mistakes. Review it now to check it first.'}</div>`;
}

function EvalCurve({ curve, color, ply, onPick }) {
  if (!curve?.length) return null;
  const w = 300, h = 64;
  const points = curve.map((c, i) => `${(i / Math.max(1, curve.length - 1)) * w},${h - (c / 100) * h}`);
  const flip = color === 'b';
  return html`<div class="card" style="padding:10px 12px">
    <svg viewBox=${`0 0 ${w} ${h}`} style=${`width:100%;height:64px;display:block;${flip ? 'transform:scaleY(-1)' : ''}`} preserveAspectRatio="none" aria-label="Advantage over the game"
      onClick=${onPick ? e => { const r = e.currentTarget.getBoundingClientRect(); onPick(Math.round(((e.clientX - r.left) / r.width) * (curve.length - 1))); } : null}>
      <rect width=${w} height=${h} fill="#3a3a3c" />
      <polygon points=${`0,${h} ${points.join(' ')} ${w},${h}`} fill="#f4f1ea" />
      <line x1="0" x2=${w} y1=${h / 2} y2=${h / 2} stroke="#888" stroke-width="0.6" stroke-dasharray="3 3" />
      ${ply != null ? html`<line x1=${(ply / Math.max(1, curve.length - 1)) * w} x2=${(ply / Math.max(1, curve.length - 1)) * w} y1="0" y2=${h} stroke="var(--primary)" stroke-width="2" />` : null}
    </svg>
  </div>`;
}

function GradeTable({ counts, names }) {
  const rows = GRADE_ORDER.filter(label => (counts.w[label] ?? 0) + (counts.b[label] ?? 0) > 0);
  return html`<div class="card grades">
    <div class="grade-head"><span></span><span>${names.w}</span><span>${names.b}</span></div>
    ${rows.map(label => html`<div class="grade-line"><span><i class="grade-dot" style=${`background:${GRADE_COLORS[label]}`}></i> ${label}</span><b>${counts.w[label] ?? 0}</b><b>${counts.b[label] ?? 0}</b></div>`)}
  </div>`;
}

const GRADE_TEXT = {
  Brilliant: 'A sacrifice that works.', Best: 'The strongest move.', Great: 'Close to the best move.', Good: 'A sound move.',
  Inaccuracy: 'A weaker move.', Mistake: 'This gives away part of the advantage.', Blunder: 'This changes the game.',
};

function ReviewPage({ game, startPly, onClose }) {
  const [review, setReview] = useState(null);
  const [frames, setFrames] = useState([]);
  const [ply, setPly] = useState(startPly ?? 0);
  const [showBest, setShowBest] = useState(true);
  const [error, setError] = useState(null);
  const orientation = game.color ?? 'w';
  useEffect(() => {
    let live = true;
    const controller = new AbortController();
    (async () => {
      const saved = await fullReview(game.id);
      if (!live) return;
      if (saved?.complete) { setReview(saved); return; }
      // Check it now, ahead of the background queue.
      try {
        const who = owner.get();
        const result = await reviewGame(game, { priority: 2, signal: controller.signal, onFrame: frame => live && setFrames(list => [...list, frame]) });
        if (!live) return;
        if (game.source !== 'account' && gameByID(game.id)) {
          await records.put('reviews', result, who);
          const { frames: _, ...summary } = result;
          games.patch({ reviews: { ...games.get().reviews, [game.id]: summary } });
        }
        setReview(result);
      } catch (e) { if (live && e.name !== 'AbortError') setError('The review stopped. Try again.'); }
    })();
    return () => { live = false; controller.abort(); };
  }, [game.id]);
  useEffect(() => {
    const key = event => {
      if (event.target.closest?.('input, textarea')) return;
      if (event.key === 'ArrowLeft') setPly(p => Math.max(0, p - 1));
      if (event.key === 'ArrowRight') setPly(p => Math.min(game.moves.length, p + 1));
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, []);
  const title = game.title ?? `vs ${opponentOf(game)}`;
  if (!review) {
    const done = frames.length, total = game.moves.length + 1;
    return html`<${BoardFrame} title=${title} right=${html`<button class="btn small quiet" onClick=${onClose}>Done</button>`}
      board=${html`<${Board} fen=${replay(game.root, game.moves.slice(0, Math.max(0, done - 1))).fen()} orientation=${orientation} lastMove=${done > 1 ? game.moves[done - 2] : null} sound=${false} />`}
      side=${html`<${Coach} title=${error ? 'Review stopped' : 'Checking every move'} text=${error ?? `${done} of ${total} positions`} tone=${error ? 'bad' : null}>
        ${error ? null : html`<div class="progress" style="margin-top:8px"><i style=${`width:${(done / total) * 100}%`}></i></div>`}</${Coach}>`} />`;
  }
  const grades = review.grades;
  const grade = grades[ply];
  const frame = review.frames[ply];
  const before = review.frames[ply - 1];
  const fen = replay(game.root, game.moves.slice(0, ply)).fen();
  const beforeFen = ply ? replay(game.root, game.moves.slice(0, ply - 1)).fen() : null;
  const move = ply ? game.moves[ply - 1] : null;
  const better = grade && grade.best && grade.best !== move && !['Best', 'Brilliant'].includes(grade.label);
  const arrows = [];
  if (showBest && better) arrows.push({ from: grade.best.slice(0, 2), to: grade.best.slice(2, 4), color: 'best' });
  const score = frame?.best ?? (frame?.result === '1-0' ? MATE : frame?.result === '0-1' ? -MATE : 0);
  const mover = before?.turn === 'w' ? 'White' : 'Black';
  let coachTitle = 'Start', coachText = 'Step through the game, or tap a move.';
  if (ply && grade) {
    coachTitle = `${sanOf(beforeFen, move)} is ${/^[AEIOU]/.test(grade.label) ? 'an' : 'a'} ${grade.label.toLowerCase()} move`;
    coachText = better ? `${GRADE_TEXT[grade.label]} ${mover} had ${sanOf(beforeFen, grade.best)} instead.` : GRADE_TEXT[grade.label];
  } else if (ply) { coachTitle = sanOf(beforeFen, move); coachText = frame?.result ? (frame.reason ?? 'Game over.') : null; }
  const whiteShare = chance(score);
  return html`<${BoardFrame} title=${title} right=${html`<button class="btn small quiet" onClick=${onClose}>Done</button>`}
    board=${html`<div class="review-board"><div class="evalbar vertical" aria-hidden="true" style=${orientation === 'b' ? 'transform:rotate(180deg)' : ''}><i style=${`height:${whiteShare}%`}></i></div>
      <${Board} fen=${fen} orientation=${orientation} lastMove=${move} arrows=${arrows} badge=${grade && move ? { square: move.slice(2, 4), grade: grade.label } : null} label="Review board" /></div>`}
    side=${html`<${Coach} title=${coachTitle} text=${coachText} tone=${grade && ['Mistake', 'Blunder'].includes(grade.label) ? 'bad' : grade && ['Best', 'Brilliant', 'Great'].includes(grade.label) ? 'good' : null}>
        <span class="tiny muted">${scoreText(score)}${frame?.depth ? ` · depth ${frame.depth}` : ''}</span></${Coach}>
      <${EvalCurve} curve=${review.curve} color=${orientation} ply=${ply} onPick=${setPly} />
      <${MoveStrip} root=${game.root} moves=${game.moves} ply=${ply} onSelect=${setPly} grades=${grades} />
      <div class="board-actions">
        <button class="btn" onClick=${() => setPly(0)} aria-label="First move">${icons.first}</button>
        <button class="btn" onClick=${() => setPly(Math.max(0, ply - 1))} aria-label="Previous move">${icons.prev}</button>
        <button class="btn" onClick=${() => setPly(Math.min(game.moves.length, ply + 1))} aria-label="Next move">${icons.next}</button>
        <button class="btn" onClick=${() => setPly(game.moves.length)} aria-label="Last move">${icons.last}</button>
      </div>
      <div class="row" style="justify-content:center;gap:6px;flex-wrap:wrap">
        <button class="btn small quiet" onClick=${() => setShowBest(!showBest)}>${showBest ? 'Hide best move' : 'Show best move'}</button>
        <button class="btn small quiet" onClick=${() => { const next = Object.keys(grades).map(Number).find(p => p > ply && grades[p] && ['Mistake', 'Blunder'].includes(grades[p].label) && review.frames[p - 1].turn === orientation); if (next) setPly(next); else showToast('No more mistakes'); }}>Next mistake</button>
      </div>`} />`;
}

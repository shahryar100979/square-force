// Settings: the shared account, Pro, chess sites, the board, and the policy pages.
import { html, useState, useEffect, useInterval, useStore, useStores, cx, plural } from './lib.js';
import { TitleBar, icons, chevron, showToast, openDialog, closeDialog } from './ui.js';
import { account, pro, signIn, signOut, linkIdentity, displayName, providers, lichessName, deleteAccount, adoptGuest, sendEmailLink, signInWithPassword } from './account.js';
import { prefs, BOARD_THEMES, FEEDBACK_STYLES, chooseFeedback, PIECE_STYLES, pieceURL } from './settings-store.js';
import { Board } from './board.js';
import { profiles, games, saveGame } from './games.js';
import { cloud, cloudReason, copyToAccount, deleteCloudGame, deviceCopy, gameTitle } from './cloud.js';
import { sync, syncNow } from './sync.js';

export function SettingsPage({ page }) {
  if (page === 'cloud') return html`<${CloudGames} />`;
  if (page === 'copy') return html`<${CopyGames} />`;
  if (page === 'signin') return html`<${SignInOptions} />`;
  if (page === 'guide') return html`<${QuickGuide} />`;
  return html`<${SettingsHome} />`;
}

function SettingsHome() {
  useStores(account, pro, prefs, profiles, sync, cloud, games);
  const { user, error, ready } = account.get();
  const state = pro.get();
  const value = prefs.get();
  const sites = profiles.get();
  const set = fields => prefs.set({ ...prefs.get(), ...fields });
  return html`<div class="page">
    <h1 class="page-title">Settings</h1>
    <div class="section-head"><h2>Account</h2></div>
    <div class="card pad stack">
      ${!ready ? html`<div class="spinner"></div>` : user ? html`
        <div class="row"><span class="avatar">${(displayName(user)[0] ?? '?').toUpperCase()}</span>
          <div class="grow"><strong>${displayName(user)}</strong><div class="small muted">${signedInWith(user)}</div></div></div>
        <a class="row card-link" href="#/settings/signin"><strong class="grow">Sign-in options</strong>${chevron}</a>
        <p class="small muted">${syncLine(sync.get())}</p>
        <div class="row" style="gap:8px;flex-wrap:wrap"><button class="btn small" onClick=${() => syncNow()}>Sync now</button><button class="btn small" onClick=${signOut}>Sign out</button></div>`
      : html`<p class="small muted">Sign in with the account you use in the Square Force app. Your lessons, puzzles and Pro come with you.</p>
        <button class="btn wide" onClick=${() => signIn('google')}><${Google} /> Continue with Google</button>
        <button class="btn wide" onClick=${() => signIn('lichess')}><span class="lichess">♞</span> Continue with Lichess</button>
        <button class="btn wide" onClick=${() => { account.patch({ error: null }); openDialog(() => html`<${EmailSignIn} />`); }}><span class="mail-icon" aria-hidden="true">✉</span> Continue with email</button>
        <p class="tiny muted">Signed in with Apple in the app? Add Google in the app under Settings, Account, Sign-in options, then use it here.</p>`}
      ${error ? html`<p class="small error">${error}</p>` : null}
    </div>
    ${user && account.get().guestOffer ? html`<div class="card pad section stack">
      <strong>Add this browser’s progress to your account?</strong>
      <p class="small muted">You learned here before signing in. Your account keeps everything it already has.</p>
      <div class="row" style="gap:8px"><button class="btn primary" onClick=${() => adoptGuest(true)}>Add it</button><button class="btn" onClick=${() => adoptGuest(false)}>Not now</button></div>
    </div>` : null}

    <div class="section-head section"><h2>Square Force Pro</h2></div>
    <a class="card pad row" href="#/pro" style="text-decoration:none">
      <div class="grow"><strong>${state.pro ? (state.complimentary ? 'Complimentary Pro' : 'Pro') : 'Unlimited puzzles, lessons and reviews'}</strong>
        <div class="small muted">${state.pro ? 'Active on this account' : state.checking ? 'Checking your plan…' : user && state.unavailable ? 'Your plan couldn’t be checked. Free limits apply until it can.' : 'Get Pro in the app, then sign in here'}</div></div>${chevron}
    </a>

    <div class="section-head section"><h2>Your games</h2></div>
    <div class="card list">
      ${[['chesscom', 'Chess.com'], ['lichess', 'Lichess']].map(([site, label]) => html`<a href="#/library/import" class="row"><div class="grow"><strong>${label}</strong><div class="small muted">${sites[site] || 'Not added'}</div></div>${chevron}</a>`)}
      <label class="row"><div class="grow"><strong>Check for new games</strong><div class="small muted">When you open Square Force</div></div><${Toggle} on=${value.autoImport} onChange=${on => set({ autoImport: on })} /></label>
    </div>

    ${user ? html`<div class="section-head section"><h2>Game storage</h2></div>
    <div class="card list">
      <a href="#/settings/cloud" class="row"><strong class="grow">Cloud games</strong><span class="small muted">${cloudCount(cloud.get())}</span>${chevron}</a>
      <a href="#/settings/copy" class="row"><strong class="grow">Copy from this browser</strong><span class="small muted">${games.get().loaded ? plural(games.get().list.filter(g => !cloudReason(g)).length, 'game') : 'Loading…'}</span>${chevron}</a>
    </div>` : null}

    <div class="section-head section"><h2>Board</h2></div>
    <div class="card list">
      <div class="row"><strong class="grow">Appearance</strong>
        <div class="segmented" style="width:240px">${[['system', 'Automatic'], ['light', 'Day'], ['dark', 'Night']].map(([id, label]) => html`<button aria-pressed=${value.theme === id} onClick=${() => set({ theme: id })}>${label}</button>`)}</div></div>
      <${BoardStyleOptions} />
      ${[['coordinates', 'Coordinates'], ['legal', 'Show legal moves'], ['animation', 'Move animation']].map(([key, label]) => html`<label class="row"><strong class="grow">${label}</strong><${Toggle} on=${value[key]} onChange=${on => set({ [key]: on })} /></label>`)}
    </div>

    <div class="card list section">
      <label class="row"><strong class="grow">Move sounds</strong><${Toggle} on=${value.sound} onChange=${on => set({ sound: on })} /></label>
      <label class="row"><strong class="grow">Music</strong><${Toggle} on=${value.music !== false} onChange=${on => set({ music: on })} /></label>
      ${value.music !== false ? html`<label class="row"><span class="small muted" style="width:90px">Music volume</span>
        <input class="slider grow" type="range" min="1" max="100" step="1" value=${value.musicLevel ?? 25} onInput=${e => set({ musicLevel: +e.target.value })} aria-label="Music volume" /></label>` : null}
    </div>

    <div class="section-head section"><h2>About</h2></div>
    <div class="card list">
      <a href="#/settings/guide" class="row"><strong class="grow">Quick guide</strong>${chevron}</a>
      <button class="row" onClick=${() => openDialog(() => html`<${ContactSupport} />`)}><strong class="grow">Contact support</strong>${chevron}</button>
      <a href="privacy.html" class="row"><strong class="grow">Privacy</strong>${chevron}</a>
      <a href="terms.html" class="row"><strong class="grow">Terms</strong>${chevron}</a>
      <a href="support.html" class="row"><strong class="grow">Help</strong>${chevron}</a>
      <a href="app/LICENSES.txt" class="row"><strong class="grow">Open-source licenses</strong>${chevron}</a>
      ${user ? html`<button class="row" style="color:var(--danger)" onClick=${() => openDialog(() => html`<${DeleteAccount} />`)}><strong class="grow">Delete account</strong></button>` : null}
    </div>
    <p class="tiny muted" style="text-align:center;margin:18px 0">Square Force Chess · Arasan 26.1 runs in your browser</p>
  </div>`;
}

function signedInWith(user) {
  const list = providers(user);
  if (list.includes('custom:lichess') && list.length === 1) return `Lichess · ${lichessName(user)}`;
  if (list.includes('google')) return user.email ? `Google · ${user.email}` : 'Google';
  if (list.includes('apple')) return 'Apple';
  return user.email ?? 'Signed in';
}

function syncLine(state) {
  if (state.status === 'syncing') return 'Syncing your progress…';
  if (state.status === 'offline') return 'Your progress will sync when you’re back online.';
  if (state.status === 'unavailable') return 'Progress sync isn’t available yet. Your progress is saved in this browser.';
  if (state.status === 'failed') return 'Your progress couldn’t sync. It’s saved in this browser.';
  if (state.last) return `Progress synced with your apps ${new Date(state.last).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}.`;
  return 'Your progress syncs with the Square Force app.';
}

export function Toggle({ on, onChange }) {
  return html`<span class=${cx('toggle', on && 'on')} role="switch" aria-checked=${on} tabindex="0"
    onClick=${e => { e.preventDefault(); onChange(!on); }} onKeyDown=${e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); onChange(!on); } }}><i></i></span>`;
}

function Google() {
  return html`<svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>`;
}

function DeleteAccount() {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(null);
  async function confirmDelete() {
    setBusy(true); setProblem(null);
    try { await deleteAccount(); closeDialog(); showToast('Your account was deleted'); }
    catch (error) { setProblem(error.message); setBusy(false); }
  }
  return html`<div class="stack">
    <h2>Delete your account?</h2>
    <p class="small muted">This permanently deletes your Square Force account for the app and this website: your cloud games, profile, synced progress, shared matches, invitations, blocks and reports involving you. Deleting your account does not cancel an Apple or Google subscription.</p>
    ${problem ? html`<p class="small error">${problem}</p>` : null}
    <button class="btn wide" style="background:var(--danger);color:#fff" onClick=${confirmDelete} disabled=${busy}>${busy ? 'Deleting…' : 'Delete account'}</button>
    <button class="btn wide" onClick=${closeDialog}>Cancel</button>
  </div>`;
}

function cloudCount(state) {
  if (state.state === 'failed') return 'Unavailable';
  if (state.state !== 'loaded') return 'Loading…';
  return plural(state.games.length, 'game');
}

/** Games saved to the account from any device: save one in this browser, or delete the cloud copy. */
function CloudGames() {
  useStores(account, cloud);
  const user = account.get().user;
  const state = cloud.get();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function run(work) {
    setBusy(true); setError('');
    try { await work(); } catch (e) { setError(e.message); }
    setBusy(false);
  }
  const save = game => run(async () => { await saveGame(deviceCopy(game)); showToast('Saved in your Library'); });
  const remove = game => openDialog(() => html`<div class="stack">
    <h2>Delete this cloud copy?</h2>
    <p class="small muted">Copies saved on your devices are kept.</p>
    <div class="row" style="gap:8px"><button class="btn grow" onClick=${closeDialog}>Cancel</button>
      <button class="btn primary grow danger" onClick=${() => { closeDialog(); run(() => deleteCloudGame(game)); }}>Delete cloud copy</button></div>
  </div>`);
  return html`<div class="page">
    <${TitleBar} title="Cloud games" backTo="/settings" />
    ${!user ? html`<p class="empty">Sign in to view cloud games.</p>`
      : state.state === 'loading' || state.state === 'idle' ? html`<div class="spinner" style="margin:40px auto"></div>`
      : state.state === 'failed' ? html`<p class="empty">${state.error}</p>`
      : !state.games.length ? html`<p class="empty">No cloud copies yet</p>`
      : html`<div class="card list">${state.games.map(game => html`<div class="row cloud-row">
          <div class="grow" style="min-width:0"><strong class="ellipsis">${game.title}</strong>
            <div class="small muted">${[plural(game.moves.length, 'move'), game.result, game.termination].filter(Boolean).join(' · ')}</div></div>
          <button class="btn small" disabled=${busy} onClick=${() => save(game)}>Save here</button>
          <button class="btn small quiet" disabled=${busy} aria-label=${`Delete cloud copy of ${game.title}`} onClick=${() => remove(game)}>Delete</button>
        </div>`)}</div>`}
    ${error ? html`<p class="small error" style="margin-top:12px">${error}</p>` : null}
  </div>`;
}

/** Games played in this browser, copied to the account so the apps see them. The originals stay here. */
function CopyGames() {
  useStores(account, cloud, games);
  const user = account.get().user;
  const { list, loaded } = games.get();
  const [selection, setSelection] = useState(() => new Set());
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const played = list.filter(g => g.source === 'here');
  const copyable = played.filter(g => !cloudReason(g));
  const imported = list.length - played.length;
  async function run(chosen) {
    setBusy(true); setError(''); setNotice('');
    try {
      const copied = await copyToAccount(chosen);
      setNotice(copied === chosen.length ? (copied === 1 ? 'Cloud copy saved. Original stays here.' : `${plural(copied, 'cloud copy', 'cloud copies')} saved. Originals stay here.`) : `Copied ${copied} of ${chosen.length}`);
      setSelection(new Set());
    } catch (e) { setError(e.message); }
    setBusy(false);
  }
  const toggle = id => { const next = new Set(selection); next.has(id) ? next.delete(id) : next.add(id); setSelection(next); };
  if (!user) return html`<div class="page"><${TitleBar} title="Copy from this browser" backTo="/settings" /><p class="empty">Sign in to copy games.</p></div>`;
  return html`<div class="page">
    <${TitleBar} title="Copy from this browser" backTo="/settings" right=${html`<button class="btn small quiet" disabled=${!loaded || busy || !copyable.length} onClick=${() => run(copyable)}>Copy all</button>`} />
    ${notice ? html`<div class="card pad small" style="margin-bottom:12px">${notice}</div>` : null}
    ${error ? html`<p class="small error">${error}</p>` : null}
    <div class="section-head"><h2>Games in this browser</h2></div>
    ${!loaded ? html`<div class="spinner" style="margin:40px auto"></div>` : html`<div class="card list">
      ${played.map(game => {
        const reason = cloudReason(game), on = selection.has(game.id);
        return html`<button class="row copy-row" disabled=${!!reason || busy} aria-pressed=${on} onClick=${() => toggle(game.id)}>
          <div class="grow" style="min-width:0;text-align:left"><strong class="ellipsis">${gameTitle(game)}</strong>
            <div class="small muted">${reason ? 'Result can’t be kept in a cloud copy yet · Stays here' : `${plural(game.moves.length, 'move')} · ${game.result ?? '*'}`}</div></div>
          ${reason ? null : html`<span class=${cx('check', on && 'on')} aria-hidden="true">${on ? '✓' : ''}</span>`}
        </button>`;
      })}
      ${!played.length ? html`<p class="row small muted">No games played in this browser yet.</p>` : null}
    </div>
    ${imported ? html`<p class="small muted" style="margin:10px 4px">${plural(imported, 'imported game')} ${imported === 1 ? 'stays' : 'stay'} in this browser with ${imported === 1 ? 'its' : 'their'} complete source details.</p>` : null}`}
    <button class="btn primary wide section" disabled=${!selection.size || busy} onClick=${() => run(copyable.filter(g => selection.has(g.id)))}>
      ${busy ? html`<span class="spinner"></span> Copying…` : selection.size ? `Copy ${plural(selection.size, 'game')}` : 'Select games'}</button>
  </div>`;
}

/** The board's look and the move feedback choice, in Settings and in a game's menu. */
export function BoardStyleOptions() {
  const value = useStore(prefs);
  const set = fields => prefs.set({ ...prefs.get(), ...fields });
  return html`<div class="board-options">
        <div class="board-preview"><${Board} fen="rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1" lastMove="e2e4" sound=${false} label="Board preview" /></div>
        <div class="swatches" role="group" aria-label="Board colors">
          ${BOARD_THEMES.map(t => html`<button class="swatch" aria-pressed=${value.board === t.id} aria-label=${t.id + ' board'} title=${t.id}
            onClick=${() => set({ board: t.id, light: t.light, dark: t.dark })}><i style=${'background:' + t.light}></i><i style=${'background:' + t.dark}></i></button>`)}
          <button class="swatch custom" aria-pressed=${value.board === 'Custom'} onClick=${() => set({ board: 'Custom' })}>Custom</button>
        </div>
        ${value.board === 'Custom' ? html`<div class="row" style="gap:16px;justify-content:center">
          <label class="row small" style="gap:8px">Light squares <input type="color" value=${value.light} onInput=${e => set({ board: 'Custom', light: e.target.value })} /></label>
          <label class="row small" style="gap:8px">Dark squares <input type="color" value=${value.dark} onInput=${e => set({ board: 'Custom', dark: e.target.value })} /></label>
        </div>` : null}
        <div class="piece-styles" role="group" aria-label="Pieces">${PIECE_STYLES.map(name => html`<button class="piece-style" aria-pressed=${(value.pieces ?? 'Classic') === name}
            aria-label=${name + ' pieces'} onClick=${() => set({ pieces: name })}>
            <span aria-hidden="true"><img src=${pieceURL('wn', name)} alt="" /><img src=${pieceURL('wk', name)} alt="" /></span>${name}</button>`)}</div>
        <div class="stack" style="gap:6px"><strong class="small">Move feedback</strong>
          <div class="segmented" role="group" aria-label="Move feedback">${FEEDBACK_STYLES.map(f => html`<button aria-pressed=${value.moveFeedback === f.id} onClick=${() => chooseFeedback(f.id, 'computer')}>${f.title}</button>`)}</div>
          <span class="small muted">${FEEDBACK_STYLES.find(f => f.id === value.moveFeedback)?.explanation}</span></div>
        <label class="stack" style="gap:2px"><strong class="small">Piece size</strong>
          <input class="slider" type="range" min="0.6" max="1.15" step="0.01" value=${value.pieceScale ?? 1} onInput=${e => set({ pieceScale: +e.target.value })} aria-label="Piece size" /></label>
      </div>`;
}

/** The apps' email sign-in: a sign-in link by default, or a password. */
function EmailSignIn() {
  const { error } = useStore(account);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [useLink, setUseLink] = useState(true);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [resendAt, setResendAt] = useState(0);
  const [, tick] = useState(0);
  useInterval(() => tick(n => n + 1), sent && resendAt > Date.now() ? 1000 : null);
  useEffect(() => { if (account.get().user) closeDialog(); }, [account.get().user]);
  async function send() {
    setBusy(true);
    const ok = await sendEmailLink(email);
    setBusy(false);
    if (ok) { setSent(true); setResendAt(Date.now() + 60000); }
  }
  async function signInNow() {
    setBusy(true);
    const ok = await signInWithPassword(email, password);
    setBusy(false);
    if (ok) closeDialog();
  }
  const remaining = Math.max(0, Math.ceil((resendAt - Date.now()) / 1000));
  return html`<div class="stack">
    <h2>Continue with email</h2>
    ${sent ? html`<div class="stack" style="gap:6px">
        <strong>Check your email</strong>
        <span>${email.trim()}</span>
        <span class="small muted">Open the sign-in link in this browser to return here.</span>
      </div>
      <button class="btn" disabled=${busy || remaining > 0} onClick=${send}>${busy ? 'Sending…' : remaining > 0 ? `Resend in ${remaining}s` : 'Send another link'}</button>
      <button class="btn quiet" disabled=${busy} onClick=${() => { setSent(false); account.patch({ error: null }); }}>Use a different email</button>`
    : html`<form class="stack" novalidate onSubmit=${e => { e.preventDefault(); useLink ? send() : signInNow(); }}>
        <input class="field" type="email" autocomplete="email" placeholder="Email address" aria-label="Email address" value=${email} disabled=${busy} onInput=${e => setEmail(e.target.value)} />
        ${useLink ? null : html`<input class="field" type="password" autocomplete="current-password" placeholder="Password" aria-label="Password" value=${password} disabled=${busy} onInput=${e => setPassword(e.target.value)} />`}
        <button class="btn primary" disabled=${busy || !email.trim() || (!useLink && !password)}>${busy ? html`<span class="spinner"></span>` : useLink ? 'Send sign-in link' : 'Sign in'}</button>
        <button type="button" class="btn quiet" disabled=${busy} onClick=${() => { setUseLink(!useLink); setPassword(''); account.patch({ error: null }); }}>${useLink ? 'Use a password' : 'Email me a sign-in link'}</button>
      </form>`}
    ${error ? html`<p class="small error">${error}</p>` : null}
    <button class="btn" onClick=${closeDialog}>Close</button>
  </div>`;
}

function SignInOptions() {
  const { user, error } = useStore(account);
  if (!user) return html`<div class="page"><${TitleBar} title="Sign-in options" backTo="/settings" /><p class="muted">Sign in first.</p></div>`;
  const list = providers(user);
  const row = (id, label) => list.includes(id)
    ? html`<div class="row"><strong class="grow">${label}</strong><span class="small muted">Linked</span></div>`
    : id === 'apple' ? null
    : html`<button class="row" onClick=${() => linkIdentity(id === 'custom:lichess' ? 'lichess' : id)}><strong class="grow">Link ${label}</strong>${chevron}</button>`;
  return html`<div class="page">
    <${TitleBar} title="Sign-in options" backTo="/settings" />
    <div class="card list">${row('apple', 'Apple')}${row('google', 'Google')}${row('custom:lichess', 'Lichess')}${list.includes('email') ? row('email', 'Email') : null}</div>
    <p class="small muted" style="margin:10px 4px">Use any linked option to sign in to this account.</p>
    ${error ? html`<p class="small error">${error}</p>` : null}
  </div>`;
}

// The apps' Quick guide, in this browser's words.
const GUIDE = [
  ['Move', 'Drag a piece, or tap it and its destination. Dots mark legal moves.'],
  ['Hints', 'Tap Hint once to see which piece to move, again for its arrow, and again for what the move does.'],
  ['Undo', 'Take back a move in practice.'],
  ['Keep', 'Games save in this browser automatically. Use Library to replay, rename, collect, or download a PGN.'],
  ['Replay', 'Open a game in Library to step through its moves. Move a piece to try a different line. The summary shows your saved move assessments.'],
  ['Analysis', 'Games are analyzed in your browser and the results are saved. Scores and move badges are estimates. Computer difficulty numbers are practice levels, not measured Elo ratings.'],
];
function QuickGuide() {
  return html`<div class="page">
    <${TitleBar} title="Quick guide" backTo="/settings" />
    <div class="card list">${GUIDE.map(([title, text]) => html`<div class="row" style="display:grid;gap:3px"><strong>${title}</strong><span class="small muted">${text}</span></div>`)}</div>
  </div>`;
}

const SUPPORT = 'squareforcechess@gmail.com';
function ContactSupport() {
  const [copied, setCopied] = useState(false);
  async function copy() { try { await navigator.clipboard.writeText(SUPPORT); setCopied(true); } catch { setCopied(false); } }
  return html`<div class="stack">
    <h2>Contact support</h2>
    <a class="btn primary" href=${'mailto:' + SUPPORT + '?subject=' + encodeURIComponent('Square Force support')}>Email us</a>
    <div class="row" style="gap:8px"><span class="grow small" style="user-select:all">${SUPPORT}</span>
      <button class="btn small" onClick=${copy}>${copied ? 'Copied' : 'Copy email'}</button></div>
    <p class="tiny muted">We use your email address and message to answer your request.</p>
    <button class="btn" onClick=${closeDialog}>Done</button>
  </div>`;
}

// Watch: the apps' chess video catalog. Thumbnails load from YouTube and videos open there.
// Saved and watched marks sync with the account; playlists, favorite channels and "unwatched" stay in this browser, as in the apps.
import { html, useState, useMemo, useStore, useData, plural, cx } from './lib.js';
import { TitleBar, Menu, icons, openDialog, closeDialog } from './ui.js';
import { readDevice, writeDevice } from './storage.js';
import { videos as watching } from './progress.js';

const LANGUAGES = { en: 'English', fa: 'فارسی', es: 'Español', pt: 'Português', hi: 'हिन्दी', fr: 'Français', de: 'Deutsch' };
const LEVELS = { beginner: 'Beginner', intermediate: 'Intermediate', advanced: 'Advanced' };
const STATUS = [['all', 'All videos'], ['unwatched', 'Unwatched'], ['watched', 'Watched']];

function minutes(seconds) { const m = Math.round(seconds / 60); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; }
/** Watched unless marked unwatched later (the unwatched mark is this browser's). */
export const isWatched = (state, id) => Boolean(state.watched[id]) && !(state.unwatched?.[id] && state.unwatched[id] > state.watched[id]);
const patch = fields => watching.set({ ...watching.get(), ...fields });

function markWatched(video, watched) {
  const value = watching.get(), now = new Date().toISOString();
  if (watched) patch({ watched: { ...value.watched, [video.id]: now } });
  else patch({ unwatched: { ...(value.unwatched ?? {}), [video.id]: now } });
}
function toggleSaved(video) {
  const value = watching.get(), saved = { ...value.saved }, unsaved = { ...value.unsaved }, now = new Date().toISOString();
  if (saved[video.id]) { delete saved[video.id]; unsaved[video.id] = now; } else saved[video.id] = now;
  patch({ saved, unsaved });
}
function toggleFavorite(channelId) {
  const favorites = { ...(watching.get().favorites ?? {}) };
  if (favorites[channelId]) delete favorites[channelId]; else favorites[channelId] = new Date().toISOString();
  patch({ favorites });
}
const playlistsOf = () => watching.get().playlists ?? [];
function savePlaylists(playlists) { patch({ playlists }); }

export function WatchPage() {
  const preferred = readDevice('watchLanguage', null) ?? (Object.keys(LANGUAGES).find(code => navigator.language?.startsWith(code)) ?? 'en');
  const [language, setLanguage] = useState(preferred);
  const { data: topics } = useData('./data/watch/topics.json');
  const { data: channels } = useData('./data/watch/channels.json');
  const { data: videos, error } = useData(`./data/watch/videos/${language}.json`);
  const state = useStore(watching);
  const [collection, setCollection] = useState('all'); // all | saved | playlist id
  const [topic, setTopic] = useState('all');
  const [level, setLevel] = useState('all');
  const [channel, setChannel] = useState('all');
  const [status, setStatus] = useState('all');
  const [query, setQuery] = useState('');
  const playlists = state.playlists ?? [];
  const playlist = playlists.find(p => p.id === collection);
  const favorites = state.favorites ?? {};
  const inCollection = v => collection === 'all' ? true : collection === 'saved' ? Boolean(state.saved[v.id]) : Boolean(playlist?.videos.includes(v.id));
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (videos ?? []).filter(v => inCollection(v) && (topic === 'all' || v.topics.includes(topic)) && (level === 'all' || v.difficulty === level) &&
      (channel === 'all' || v.channelId === channel) && (status === 'all' || (status === 'watched') === isWatched(state, v.id)) &&
      (!q || [v.title, v.shortTitle, v.channelName].some(t => t?.toLowerCase().includes(q))))
      .sort((a, b) => (Number(Boolean(favorites[b.channelId])) - Number(Boolean(favorites[a.channelId]))) || (a.priority ?? 99) - (b.priority ?? 99));
  }, [videos, collection, topic, level, channel, status, query, state]);
  const present = new Set((videos ?? []).flatMap(v => v.topics));
  const counts = useMemo(() => { const c = {}; for (const v of videos ?? []) c[v.channelId] = (c[v.channelId] ?? 0) + 1; return c; }, [videos]);
  const listedChannels = (channels ?? []).filter(c => counts[c.id]).sort((a, b) => (Number(Boolean(favorites[b.id])) - Number(Boolean(favorites[a.id]))) || a.name.localeCompare(b.name));
  const name = t => t.names[language] ?? t.names.en;
  const watchedHere = (videos ?? []).filter(v => isWatched(state, v.id));
  const watchedSeconds = watchedHere.reduce((s, v) => s + (v.durationSeconds ?? 0), 0);
  const filtered = topic !== 'all' || level !== 'all' || channel !== 'all' || status !== 'all' || query.trim();
  function clearFilters() { setTopic('all'); setLevel('all'); setChannel('all'); setStatus('all'); setQuery(''); }
  function open(video) { patch({ watched: { ...watching.get().watched, [video.id]: new Date().toISOString() } }); }
  return html`<div class="page">
    <${TitleBar} title="Watch" backTo="/learn" right=${html`<select class="pill" value=${language} onChange=${e => { setLanguage(e.target.value); writeDevice('watchLanguage', e.target.value); setTopic('all'); setChannel('all'); }} aria-label="Video languages">
      ${Object.entries(LANGUAGES).map(([code, label]) => html`<option value=${code}>${label}</option>`)}</select>`} />
    <label class="search"><span style="width:20px;height:20px;color:var(--muted)">${icons.search}</span>
      <input type="search" placeholder="Find a video" value=${query} onInput=${e => setQuery(e.target.value)} aria-label="Find a video" /></label>
    <div class="chips filters" role="group" aria-label="Collections">
      <button class=${cx('chip', collection === 'all' && 'on')} onClick=${() => setCollection('all')}>All videos</button>
      ${Object.keys(state.saved).length ? html`<button class=${cx('chip', collection === 'saved' && 'on')} onClick=${() => setCollection('saved')}>Saved</button>` : null}
      ${playlists.map(p => html`<button class=${cx('chip', collection === p.id && 'on')} onClick=${() => setCollection(p.id)}>${p.name} · ${p.videos.length}</button>`)}
      <button class="chip" onClick=${() => openDialog(() => html`<${PlaylistEditor} onSaved=${id => setCollection(id)} />`)} aria-label="New playlist">+ New playlist</button>
    </div>
    ${playlist ? html`<div class="row" style="gap:8px;margin-top:8px"><strong class="grow">${playlist.name}</strong>
      <${Menu} label="Playlist options" icon=${icons.more} items=${[
        { label: 'Rename', onSelect: () => openDialog(() => html`<${PlaylistEditor} playlist=${playlist} />`) },
        { label: 'Delete playlist', danger: true, onSelect: () => openDialog(() => html`<${DeletePlaylist} playlist=${playlist} onDone=${() => setCollection('all')} />`) },
      ]} /></div>` : null}
    <div class="row filter-row">
      <select class="pill" value=${status} onChange=${e => setStatus(e.target.value)} aria-label="Filter videos">${STATUS.map(([id, label]) => html`<option value=${id}>${label}</option>`)}</select>
      <select class="pill" value=${channel} onChange=${e => setChannel(e.target.value)} aria-label="Channels">
        <option value="all">Any channel</option>
        ${listedChannels.map(c => html`<option value=${c.id}>${favorites[c.id] ? '★ ' : ''}${c.name} (${counts[c.id]})</option>`)}</select>
      <select class="pill" value=${level} onChange=${e => setLevel(e.target.value)} aria-label="Level">${[['all', 'Any level'], ...Object.entries(LEVELS)].map(([id, label]) => html`<option value=${id}>${label}</option>`)}</select>
      ${filtered ? html`<button class="chip" onClick=${clearFilters} aria-label="Clear video filters">Clear ✕</button>` : null}
    </div>
    <div class="chips filters" role="group" aria-label="Topics">
      <button class=${cx('chip', topic === 'all' && 'on')} onClick=${() => setTopic('all')}>All topics</button>
      ${(topics ?? []).filter(t => present.has(t.id)).map(t => html`<button class=${cx('chip', topic === t.id && 'on')} onClick=${() => setTopic(t.id)}>${name(t)}</button>`)}
    </div>
    ${error ? html`<p class="empty">Videos couldn’t load. Check your connection and try again.</p>` : null}
    <p class="small muted" style="margin:14px 4px 8px">${videos ? `${plural(shown.length, 'video')} · ${watchedHere.length}/${videos.length} watched${watchedSeconds ? ` · Marked watched: ${minutes(watchedSeconds)}` : ''}` : ''}</p>
    ${videos && !shown.length ? html`<div class="empty"><p>${playlist ? 'No videos in this playlist yet.' : 'No matching videos.'}</p>${filtered ? html`<button class="btn small" onClick=${clearFilters}>Show all videos</button>` : null}</div>` : null}
    <div class="videos">${shown.map(video => {
      const watched = isWatched(state, video.id);
      return html`<div class="card video" key=${video.id}>
      <a href=${video.url} target="_blank" rel="noopener" onClick=${() => open(video)} class="thumbnail">
        <img src=${`https://i.ytimg.com/vi/${video.youtubeId}/mqdefault.jpg`} alt="" loading="lazy" referrerpolicy="no-referrer" />
        <span class="duration">${minutes(video.durationSeconds)}</span>
        ${watched ? html`<span class="seen">Watched</span>` : null}
      </a>
      <div class="row" style="align-items:flex-start;gap:6px;padding:10px 8px 12px 12px">
        <div class="grow"><a href=${video.url} target="_blank" rel="noopener" onClick=${() => open(video)} style="text-decoration:none"><strong>${video.shortTitle ?? video.title}</strong></a>
          <div class="small muted">${favorites[video.channelId] ? '★ ' : ''}${video.channelName} · ${LEVELS[video.difficulty] ?? ''}</div></div>
        <button class="btn small quiet" onClick=${() => toggleSaved(video)} aria-pressed=${Boolean(state.saved[video.id])} aria-label=${state.saved[video.id] ? 'Remove from saved' : 'Save'}>${state.saved[video.id] ? 'Saved' : 'Save'}</button>
        <${Menu} label="Video actions" icon=${icons.more} items=${[
          { label: 'Save to playlist', onSelect: () => openDialog(() => html`<${SaveToPlaylist} video=${video} />`) },
          { label: watched ? 'Mark as unwatched' : 'Mark as watched', icon: icons.check, onSelect: () => markWatched(video, !watched) },
          playlist ? { label: 'Remove from playlist', danger: true, onSelect: () => savePlaylists(playlistsOf().map(p => p.id === playlist.id ? { ...p, videos: p.videos.filter(id => id !== video.id) } : p)) } : null,
          { label: favorites[video.channelId] ? 'Unfavorite channel' : 'Favorite channel', onSelect: () => toggleFavorite(video.channelId) },
        ]} />
      </div>
    </div>`; })}</div>
    <p class="tiny muted" style="text-align:center;margin-top:16px">Videos open on YouTube, where Google’s privacy policy applies.</p>
  </div>`;
}

function PlaylistEditor({ playlist, video, onSaved }) {
  const [value, setValue] = useState(playlist?.name ?? '');
  const name = value.trim();
  const exists = playlistsOf().some(p => p.id !== playlist?.id && p.name.toLowerCase() === name.toLowerCase());
  function save(event) {
    event.preventDefault();
    if (!name || exists) return;
    if (playlist) savePlaylists(playlistsOf().map(p => p.id === playlist.id ? { ...p, name } : p));
    else {
      const id = crypto.randomUUID();
      savePlaylists([...playlistsOf(), { id, name, videos: video ? [video.id] : [], created: new Date().toISOString() }]);
      onSaved?.(id);
    }
    closeDialog();
  }
  return html`<form class="stack" onSubmit=${save}>
    <h2>${playlist ? 'Rename playlist' : 'New playlist'}</h2>
    <input class="field" placeholder="Name" aria-label="Playlist name" maxlength="60" value=${value} onInput=${e => setValue(e.target.value)} autofocus />
    ${exists ? html`<p class="small muted">A playlist with this name already exists.</p>` : null}
    <div class="row" style="gap:8px"><button type="button" class="btn grow" onClick=${closeDialog}>Cancel</button><button class="btn primary grow" disabled=${!name || exists}>${playlist ? 'Save' : 'Create'}</button></div>
  </form>`;
}

function SaveToPlaylist({ video }) {
  const state = useStore(watching);
  const playlists = state.playlists ?? [];
  const toggle = id => savePlaylists(playlistsOf().map(p => p.id !== id ? p : { ...p, videos: p.videos.includes(video.id) ? p.videos.filter(v => v !== video.id) : [...p.videos, video.id] }));
  return html`<div class="stack">
    <h2>Save</h2>
    <p class="small muted">${video.shortTitle ?? video.title}</p>
    <div class="card list">${playlists.map(p => html`<button class="row" onClick=${() => toggle(p.id)} aria-pressed=${p.videos.includes(video.id)}>
      <strong class="grow">${p.name}</strong><span class="small muted">${plural(p.videos.length, 'video')}</span><span class=${cx('check', p.videos.includes(video.id) && 'on')}>${p.videos.includes(video.id) ? '✓' : ''}</span></button>`)}
      <button class="row" onClick=${() => openDialog(() => html`<${PlaylistEditor} video=${video} />`)} aria-label="Create playlist and save"><strong class="grow">+ New playlist</strong></button>
    </div>
    <button class="btn primary" onClick=${closeDialog}>Done</button>
  </div>`;
}

function DeletePlaylist({ playlist, onDone }) {
  return html`<div class="stack">
    <h2>Delete playlist?</h2>
    <p class="muted">${playlist.name} will be removed.</p>
    <div class="row" style="gap:8px"><button class="btn grow" onClick=${closeDialog}>Cancel</button>
      <button class="btn danger grow" onClick=${() => { savePlaylists(playlistsOf().filter(p => p.id !== playlist.id)); closeDialog(); onDone?.(); }}>Delete</button></div>
  </div>`;
}

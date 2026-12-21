// Watch: the apps' chess video catalog. Thumbnails load from YouTube and videos open there.
import { html, useState, useMemo, useStore, useData, plural, cx } from './lib.js';
import { TitleBar, icons } from './ui.js';
import { readDevice, writeDevice } from './storage.js';
import { videos as watching } from './progress.js';

const LANGUAGES = { en: 'English', fa: 'فارسی', es: 'Español', pt: 'Português', hi: 'हिन्दी', fr: 'Français', de: 'Deutsch' };
const LEVELS = { beginner: 'Beginner', intermediate: 'Intermediate', advanced: 'Advanced' };

function minutes(seconds) { const m = Math.round(seconds / 60); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; }

export function WatchPage() {
  const preferred = readDevice('watchLanguage', null) ?? (Object.keys(LANGUAGES).find(code => navigator.language?.startsWith(code)) ?? 'en');
  const [language, setLanguage] = useState(preferred);
  const { data: topics } = useData('./data/watch/topics.json');
  const { data: videos, error } = useData(`./data/watch/videos/${language}.json`);
  const state = useStore(watching);
  const [topic, setTopic] = useState('all');
  const [level, setLevel] = useState('all');
  const [query, setQuery] = useState('');
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (videos ?? []).filter(v => (topic === 'all' ? true : topic === 'saved' ? state.saved[v.id] : v.topics.includes(topic)) && (level === 'all' || v.difficulty === level) &&
      (!q || [v.title, v.shortTitle, v.channelName].some(t => t?.toLowerCase().includes(q)))).sort((a, b) => (a.priority ?? 99) - (b.priority ?? 99));
  }, [videos, topic, level, query, state.saved]);
  const present = new Set((videos ?? []).flatMap(v => v.topics));
  const name = t => t.names[language] ?? t.names.en;
  function open(video) { watching.set({ ...watching.get(), watched: { ...watching.get().watched, [video.id]: new Date().toISOString() } }); }
  function toggle(video) {
    const value = watching.get(), saved = { ...value.saved }, unsaved = { ...value.unsaved }, now = new Date().toISOString();
    if (saved[video.id]) { delete saved[video.id]; unsaved[video.id] = now; } else saved[video.id] = now;
    watching.set({ ...value, saved, unsaved });
  }
  return html`<div class="page">
    <${TitleBar} title="Watch" backTo="/learn" right=${html`<select class="pill" value=${language} onChange=${e => { setLanguage(e.target.value); writeDevice('watchLanguage', e.target.value); setTopic('all'); }} aria-label="Video language">
      ${Object.entries(LANGUAGES).map(([code, label]) => html`<option value=${code}>${label}</option>`)}</select>`} />
    <label class="search"><span style="width:20px;height:20px;color:var(--muted)">${icons.search}</span>
      <input type="search" placeholder="Find a video" value=${query} onInput=${e => setQuery(e.target.value)} aria-label="Find a video" /></label>
    <div class="chips" style="margin-top:10px">
      <button class=${cx('chip', topic === 'all' && 'on')} onClick=${() => setTopic('all')}>All</button>
      ${Object.keys(state.saved).length ? html`<button class=${cx('chip', topic === 'saved' && 'on')} onClick=${() => setTopic('saved')}>Saved</button>` : null}
      ${(topics ?? []).filter(t => present.has(t.id)).map(t => html`<button class=${cx('chip', topic === t.id && 'on')} onClick=${() => setTopic(t.id)}>${name(t)}</button>`)}
    </div>
    <div class="chips" style="margin-top:8px">${[['all', 'Any level'], ...Object.entries(LEVELS)].map(([id, label]) => html`<button class=${cx('chip', level === id && 'on')} onClick=${() => setLevel(id)}>${label}</button>`)}</div>
    ${error ? html`<p class="empty">Videos couldn’t load. Check your connection and try again.</p>` : null}
    <p class="small muted" style="margin:14px 4px 8px">${videos ? plural(shown.length, 'video') : ''}</p>
    <div class="videos">${shown.map(video => html`<div class="card video">
      <a href=${video.url} target="_blank" rel="noopener" onClick=${() => open(video)} class="thumbnail">
        <img src=${`https://i.ytimg.com/vi/${video.youtubeId}/mqdefault.jpg`} alt="" loading="lazy" referrerpolicy="no-referrer" />
        <span class="duration">${minutes(video.durationSeconds)}</span>
        ${state.watched[video.id] ? html`<span class="seen">Watched</span>` : null}
      </a>
      <div class="row" style="align-items:flex-start;gap:8px;padding:10px 12px 12px">
        <div class="grow"><a href=${video.url} target="_blank" rel="noopener" onClick=${() => open(video)} style="text-decoration:none"><strong>${video.shortTitle ?? video.title}</strong></a>
          <div class="small muted">${video.channelName} · ${LEVELS[video.difficulty] ?? ''}</div></div>
        <button class="btn small quiet" onClick=${() => toggle(video)} aria-pressed=${Boolean(state.saved[video.id])} aria-label=${state.saved[video.id] ? 'Remove from saved' : 'Save'}>${state.saved[video.id] ? 'Saved' : 'Save'}</button>
      </div>
    </div>`)}</div>
    <p class="tiny muted" style="text-align:center;margin-top:16px">Videos open on YouTube, where Google’s privacy policy applies.</p>
  </div>`;
}

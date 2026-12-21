// Square Force on the web: the app shell, tabs and routes.
import { html, render, useState, useEffect, useStore, useMedia } from './lib.js';
import { route, icons, Toast, DialogHost, go } from './ui.js';
import { startAccount, account } from './account.js';
import { applyTheme } from './settings-store.js';
import { LearnHome, PhasePage } from './learn.js';
import { ready as gamesReady, syncProfiles } from './games.js';
import { welcomeDue } from './welcome.js';
import './sync.js';

const TABS = [
  { id: 'learn', title: 'Learn', icon: icons.learn },
  { id: 'foryou', title: 'For you', icon: icons.foryou },
  { id: 'play', title: 'Play', icon: icons.play },
  { id: 'library', title: 'Library', icon: icons.library },
  { id: 'settings', title: 'Settings', icon: icons.settings },
];

const modules = new Map();
function lazy(path, name) {
  return function LazyPage(props) {
    const [Component, setComponent] = useState(() => modules.get(path)?.[name] ?? null);
    const [failed, setFailed] = useState(false);
    useEffect(() => {
      if (Component) return;
      let live = true;
      import(path).then(module => { modules.set(path, module); if (live) setComponent(() => module[name]); }, () => live && setFailed(true));
      return () => { live = false; };
    }, [path]);
    if (failed) return html`<div class="page"><p class="empty">This page couldn’t load. Check your connection, then reload.</p></div>`;
    return Component ? html`<${Component} ...${props} />` : html`<div class="page"><div class="spinner" style="margin:80px auto"></div></div>`;
  };
}
const Lesson = lazy('./lesson.js', 'LessonPage');
const Puzzles = lazy('./puzzles.js', 'PuzzlesPage');
const Rush = lazy('./puzzles.js', 'RushPage');
const PuzzlesHome = lazy('./puzzles.js', 'PuzzlesHome');
const RecentPuzzles = lazy('./puzzles.js', 'RecentPuzzles');
const Watch = lazy('./watch.js', 'WatchPage');
const Practice = lazy('./practice.js', 'PracticePage');
const PracticeHome = lazy('./practice.js', 'PracticeHome');
const Road = lazy('./road.js', 'RoadPage');
const ForYou = lazy('./foryou.js', 'ForYouPage');
const Stats = lazy('./stats.js', 'StatsPage');
const StatsGames = lazy('./stats.js', 'StatsGamesPage');
const Trends = lazy('./stats.js', 'MoveTrendsPage');
const Mistakes = lazy('./foryou.js', 'MistakesPage');
const FindAgain = lazy('./foryou.js', 'FindAgainPage');
const TrapsMet = lazy('./foryou.js', 'TrapsMetPage');
const OpeningsPage = lazy('./foryou.js', 'OpeningsPage');
const Play = lazy('./play.js', 'PlayHome');
const Computer = lazy('./play.js', 'ComputerGame');
const Library = lazy('./library.js', 'LibraryPage');
const Game = lazy('./library.js', 'GamePage');
const Import = lazy('./library.js', 'ImportPage');
const Storage = lazy('./library.js', 'StoragePage');
const Settings = lazy('./settings.js', 'SettingsPage');
const Pro = lazy('./pro.js', 'ProPage');
const Welcome = lazy('./welcome.js', 'WelcomePage');

function page({ parts, query }) {
  const [tab, a, b] = parts;
  switch (tab) {
    case 'learn':
      if (a === 'phase') return html`<${PhasePage} phase=${b} />`;
      if (a === 'lesson') return html`<${Lesson} id=${b} key=${b} />`;
      if (a === 'puzzles' && b === 'play') return html`<${Puzzles} theme=${query.theme} difficulty=${query.difficulty} key=${(query.theme ?? '') + (query.difficulty ?? '')} />`;
      if (a === 'puzzles' && b === 'recent') return html`<${RecentPuzzles} />`;
      if (a === 'puzzles') return html`<${PuzzlesHome} />`;
      if (a === 'rush') return html`<${Rush} />`;
      if (a === 'watch') return html`<${Watch} />`;
      if (a === 'practice') return b ? html`<${Practice} course=${b} item=${parts[3]} key=${b} />` : html`<${PracticeHome} />`;
      if (a === 'road') return html`<${Road} parts=${parts.slice(2)} />`;
      return html`<${LearnHome} />`;
    case 'foryou':
      if (a === 'stats') return b === 'games' ? html`<${StatsGames} />` : b === 'trends' ? html`<${Trends} period=${query.period} />` : html`<${Stats} />`;
      if (a === 'mistakes') return html`<${Mistakes} id=${b} />`;
      if (a === 'review') return html`<${FindAgain} id=${b} key=${b} />`;
      if (a === 'traps') return html`<${TrapsMet} />`;
      if (a === 'openings') return html`<${OpeningsPage} />`;
      return html`<${ForYou} />`;
    case 'play':
      if (a === 'computer') return html`<${Computer} />`;
      return html`<${Play} />`;
    case 'library':
      if (a === 'game') return html`<${Game} id=${b} ply=${query.ply} key=${b} />`;
      if (a === 'import') return html`<${Import} site=${b} />`;
      if (a === 'storage') return html`<${Storage} />`;
      return html`<${Library} />`;
    case 'settings': return html`<${Settings} page=${a} key=${a ?? ''} />`;
    case 'pro': return html`<${Pro} />`;
    case 'welcome': return html`<${Welcome} />`;
    default: return html`<${LearnHome} />`;
  }
}

function Shell() {
  const current = useStore(route);
  const tab = TABS.some(t => t.id === current.parts[0]) ? current.parts[0] : current.parts[0] === 'pro' ? 'settings' : 'learn';
  // A board page uses the whole screen on a phone; the tab bar returns on the tab's home page.
  const narrow = useMedia('(max-width: 899px)');
  const welcome = current.parts[0] === 'welcome';
  const focused = (current.parts.length > 1 && narrow) || welcome;
  useEffect(() => { document.title = (TABS.find(t => t.id === tab)?.title ?? 'Learn') + ' · Square Force'; }, [tab]);
  return html`<div class=${'shell' + (focused ? ' focused' : '') + (welcome ? ' welcoming' : '')}>
    <nav class="tabbar" aria-label="Main">
      <a class="brand" href="#/learn"><img src="assets/icon.png" alt="" width="28" height="28" />Square Force</a>
      ${TABS.map(t => html`<a href=${'#/' + t.id} aria-current=${tab === t.id ? 'page' : null}>${t.icon}<span>${t.title}</span></a>`)}
      <div class="side-links"><a href="privacy.html">Privacy</a><a href="terms.html">Terms</a><a href="support.html">Help</a></div>
    </nav>
    <main class="content" id="main">${page(current)}</main>
    <${Toast} />
    <${DialogHost} />
  </div>`;
}

applyTheme();
import('./music.js').then(m => m.startMusic());
// A browser new to Square Force starts with the welcome; it decides before anything is saved.
if (welcomeDue()) go('/welcome', true);
else if (!location.hash) history.replaceState(null, '', '#/learn');
render(html`<${Shell} />`, document.getElementById('app'));
startAccount();
gamesReady.then(() => syncProfiles());

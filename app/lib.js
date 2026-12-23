import { h, render, Fragment, createContext } from './vendor/preact.mjs';
import { useState, useEffect, useLayoutEffect, useRef, useMemo, useCallback, useContext, useReducer } from './vendor/hooks.mjs';
import htm from './vendor/htm.mjs';

export const html = htm.bind(h);
export { h, render, Fragment, createContext, useState, useEffect, useLayoutEffect, useRef, useMemo, useCallback, useContext, useReducer };

/** A small observable value shared across screens. */
export function store(initial) {
  let state = initial;
  const subscribers = new Set();
  return {
    get: () => state,
    set(next) {
      state = typeof next === 'function' ? next(state) : next;
      for (const subscriber of subscribers) subscriber(state);
    },
    patch(fields) { this.set({ ...state, ...fields }); },
    subscribe(subscriber) { subscribers.add(subscriber); return () => subscribers.delete(subscriber); },
  };
}

export function useStore(source, select = value => value) {
  const [value, setValue] = useState(() => select(source.get()));
  const selectRef = useRef(select);
  selectRef.current = select;
  useEffect(() => {
    setValue(selectRef.current(source.get()));
    return source.subscribe(state => setValue(selectRef.current(state)));
  }, [source]);
  return value;
}

/** Re-render whenever any of these stores change. */
export function useStores(...sources) {
  const [, tick] = useReducer(x => x + 1, 0);
  const drawn = useRef([]);
  drawn.current = sources.map(source => source.get());
  useEffect(() => {
    // A store can change after the page is drawn and before this runs.
    if (sources.some((source, index) => source.get() !== drawn.current[index])) tick();
    const offs = sources.map(source => source.subscribe(() => tick()));
    return () => offs.forEach(off => off());
  }, sources);
}

export const cx = (...names) => names.filter(Boolean).join(' ');

export function plural(count, one, many = one + 's') { return `${count.toLocaleString()} ${count === 1 ? one : many}`; }

export function localDay(date = new Date()) {
  const y = date.getFullYear(), m = String(date.getMonth() + 1).padStart(2, '0'), d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function shortDate(value) {
  if (value == null || value === '') return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const today = localDay(), day = localDay(date);
  if (day === today) return 'Today';
  const yesterday = new Date(); yesterday.setDate(yesterday.getDate() - 1);
  if (day === localDay(yesterday)) return 'Yesterday';
  const sameYear = date.getFullYear() === new Date().getFullYear();
  return date.toLocaleDateString(undefined, sameYear ? { month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric', year: 'numeric' });
}

export function shuffle(items, random = Math.random) {
  const list = [...items];
  for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
  return list;
}

const jsonCache = new Map();
/** Load a bundled data file once. */
export function loadJSON(path) {
  if (!jsonCache.has(path)) {
    jsonCache.set(path, fetch(new URL(path, import.meta.url)).then(response => {
      if (!response.ok) throw new Error(`Couldn’t load ${path}`);
      return response.json();
    }).catch(error => { jsonCache.delete(path); throw error; }));
  }
  return jsonCache.get(path);
}

export function useData(path) {
  const [state, setState] = useState({ data: null, error: null });
  useEffect(() => {
    if (!path) return;
    let live = true;
    loadJSON(path).then(data => live && setState({ data, error: null }), error => live && setState({ data: null, error }));
    return () => { live = false; };
  }, [path]);
  return state;
}

export function useMedia(query) {
  const [matches, setMatches] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const list = matchMedia(query), change = () => setMatches(list.matches);
    list.addEventListener('change', change);
    return () => list.removeEventListener('change', change);
  }, [query]);
  return matches;
}

export function useInterval(callback, ms) {
  const saved = useRef(callback);
  saved.current = callback;
  useEffect(() => {
    if (ms == null) return;
    const id = setInterval(() => saved.current(), ms);
    return () => clearInterval(id);
  }, [ms]);
}

export function wait(ms, signal) {
  return new Promise((resolve, reject) => {
    const id = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => { clearTimeout(id); reject(new DOMException('Cancelled', 'AbortError')); });
  });
}

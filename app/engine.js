// The browser's Arasan: one worker, a queue where anything someone is waiting for goes ahead
// of background reviews, and stale requests dropped before they reach the engine.
let worker = null, nextID = 1, busy = null;
const queue = [];
const listeners = new Set();
export const engineState = { status: 'idle', error: null };

function emit() { for (const listener of listeners) listener(engineState); }
export function onEngine(listener) { listeners.add(listener); return () => listeners.delete(listener); }

function ensure() {
  if (worker) return;
  engineState.status = 'loading'; emit();
  worker = new Worker(new URL('./engine/worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = event => {
    const job = busy; busy = null;
    if (job && job.id === event.data.id) {
      if (event.data.ok) { engineState.status = 'ready'; engineState.error = null; job.resolve(event.data.result); }
      else { engineState.status = 'failed'; engineState.error = event.data.error; job.reject(new Error(event.data.error)); }
      emit();
    }
    pump();
  };
  worker.onerror = event => {
    engineState.status = 'failed'; engineState.error = event.message || 'The engine stopped.'; emit();
    const job = busy; busy = null; worker = null;
    job?.reject(new Error(engineState.error));
    for (const waiting of queue.splice(0)) waiting.reject(new Error(engineState.error));
  };
}

function pump() {
  if (busy || !queue.length) return;
  ensure();
  queue.sort((a, b) => b.priority - a.priority || a.id - b.id);
  const job = queue.shift();
  if (job.signal?.aborted) { job.reject(new DOMException('Cancelled', 'AbortError')); pump(); return; }
  busy = job;
  worker.postMessage({ ...job.message, id: job.id });
}

function request(message, { priority = 1, signal } = {}) {
  return new Promise((resolve, reject) => {
    const job = { id: nextID++, message, priority, signal, resolve, reject };
    signal?.addEventListener('abort', () => {
      const index = queue.indexOf(job);
      if (index >= 0) { queue.splice(index, 1); reject(new DOMException('Cancelled', 'AbortError')); }
    });
    queue.push(job);
    pump();
  });
}

/** Search a position. `turn` is the side to move after `moves`. Priority 2 is someone waiting; 0 is background. */
export function search({ fen, moves = [], turn, movetime, depth, multipv = 1, elo = -1 }, options) {
  // Scores come back from White's side, so the worker must know who moves after `moves`.
  turn ??= (fen.split(' ')[1] === 'w') === (moves.length % 2 === 0) ? 'w' : 'b';
  return request({ type: 'search', fen, moves, turn, movetime, depth, multipv, elo }, options);
}
export function warmEngine() { return request({ type: 'ready' }, { priority: 1 }); }
export function newGame() { return request({ type: 'newgame' }, { priority: 2 }); }

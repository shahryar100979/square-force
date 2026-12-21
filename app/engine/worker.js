// Arasan in a Web Worker. One search at a time, each run to its own depth or time limit.
import createArasan from './arasan.mjs';

const NETWORK = new URL('./arasan.nnue', import.meta.url).href;
const NETWORK_BYTES = 25024576;
const CACHE = 'square-force-engine-v1';
let engine = null;
let lines = [];
let options = { multipv: 0, elo: -1 };

async function network() {
  let cache = null;
  try { cache = await caches.open(CACHE); } catch {}
  let response = cache && await cache.match(NETWORK);
  if (!response) {
    response = await fetch(NETWORK);
    if (!response.ok) throw new Error('The engine could not load.');
    if (cache) await cache.put(NETWORK, response.clone()).catch(() => {});
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.length !== NETWORK_BYTES) throw new Error('The engine could not load.');
  return bytes;
}

function run(commands) {
  lines = [];
  engine.ccall('sf_run', null, ['string'], [commands]);
  return lines;
}

async function start() {
  const bytes = await network();
  engine = await createArasan({ onLine: line => lines.push(line), print: () => {}, printErr: () => {} });
  engine.FS.writeFile('/arasan.nnue', bytes);
  if (!engine._sf_init()) throw new Error('The engine could not start.');
  run(['uci', 'setoption name NNUE file value /arasan.nnue', 'setoption name Hash value 32',
    'setoption name Threads value 1', 'setoption name OwnBook value false', 'setoption name Ponder value false',
    'setoption name Use tablebases value false', 'setoption name Position learning value false', 'isready'].join('\n'));
  engine.FS.unlink('/arasan.nnue');
}

// Scores are returned from White's side. A mate in n is ±(1,000,000 − n).
function parse(output, turn, lines) {
  const sign = turn === 'w' ? 1 : -1;
  const rows = new Map();
  let best = null;
  for (const line of output) {
    if (line.startsWith('bestmove')) { best = line.split(' ')[1]; continue; }
    if (!line.startsWith('info ') || !line.includes(' pv ') || line.includes('bound')) continue;
    const words = line.split(' ');
    let depth = 0, index = 1, score = null;
    for (let i = 1; i < words.length; i++) {
      const word = words[i];
      if (word === 'depth') depth = +words[++i];
      else if (word === 'multipv') index = +words[++i];
      else if (word === 'score') {
        const kind = words[++i], value = +words[++i];
        score = kind === 'mate' ? (value > 0 ? 1000000 - value : -1000000 - value) : value;
      } else if (word === 'pv') {
        const pv = words.slice(i + 1);
        if (score !== null && index <= lines) {
          const current = rows.get(index);
          if (!current || depth >= current.depth) rows.set(index, { depth, score: score * sign, pv, move: pv[0] });
        }
        break;
      }
    }
  }
  // Keep only the deepest complete set of lines, best first.
  const all = [...rows.entries()].sort((a, b) => a[0] - b[0]).map(e => e[1]);
  const depth = all.length ? Math.min(...all.map(r => r.depth)) : 0;
  return { best: best && best !== '0000' ? best : null, depth, lines: all };
}

async function search(request) {
  const { fen, moves = [], movetime = 500, depth = 0, multipv = 1, elo = -1 } = request;
  const setup = [];
  if (options.multipv !== multipv) { setup.push(`setoption name MultiPV value ${multipv}`); options.multipv = multipv; }
  if (options.elo !== elo) {
    if (elo > 0) setup.push('setoption name UCI_LimitStrength value true', `setoption name UCI_Elo value ${elo}`);
    else setup.push('setoption name UCI_LimitStrength value false');
    options.elo = elo;
  }
  const position = `position fen ${fen}${moves.length ? ' moves ' + moves.join(' ') : ''}`;
  const go = depth > 0 ? `go depth ${depth}` : `go movetime ${Math.max(10, Math.round(movetime))}`;
  const output = run([...setup, position, go].join('\n'));
  // The side to move after `moves`: each move hands the turn over.
  const turn = request.turn ?? ((fen.split(' ')[1] === 'w') === (moves.length % 2 === 0) ? 'w' : 'b');
  return parse(output, turn, multipv);
}

let starting = null;
self.onmessage = async event => {
  const { id, type } = event.data;
  try {
    if (!engine) { starting ??= start(); await starting; }
    if (type === 'ready') { self.postMessage({ id, ok: true }); return; }
    if (type === 'search') { self.postMessage({ id, ok: true, result: await search(event.data) }); return; }
    if (type === 'newgame') { run('ucinewgame'); self.postMessage({ id, ok: true }); return; }
    throw new Error('Unknown request');
  } catch (error) {
    starting = null;
    self.postMessage({ id, ok: false, error: String(error?.message ?? error) });
  }
};

// Checks that the browser engine reads its network right: run it after every engine-src/build.sh.
// Usage: node tools/check_engine.mjs
// A build that skips part of the network still plays legal moves and gives scores, so it looks fine
// until somebody leaves a queen hanging. These positions have only one sensible answer.
import fs from 'node:fs';
import createArasan from '../app/engine/arasan.mjs';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
let lines = [];
const engine = await createArasan({ onLine: line => lines.push(line), print: () => {}, printErr: () => {} });
engine.FS.writeFile('/arasan.nnue', new Uint8Array(fs.readFileSync(new URL('../app/engine/arasan.nnue', import.meta.url))));
if (!engine._sf_init()) throw new Error('The engine could not start.');
const run = commands => { lines = []; engine.ccall('sf_run', null, ['string'], [commands]); return lines; };
run(['uci', 'setoption name NNUE file value /arasan.nnue', 'setoption name Hash value 32', 'setoption name Threads value 1',
  'setoption name OwnBook value false', 'setoption name Ponder value false', 'isready'].join('\n'));

/** The best move and its score for the side to move. */
function search(position, depth = 12) {
  const output = run(`ucinewgame\nposition ${position}\ngo depth ${depth}`);
  const scores = output.filter(line => line.includes(' score cp ') && !line.includes('bound'));
  return { move: output.find(line => line.startsWith('bestmove'))?.split(' ')[1], score: Number(scores.at(-1)?.match(/score cp (-?\d+)/)[1]) };
}

let failed = 0;
function check(name, holds, found) {
  if (!holds) failed++;
  console.log(`${holds ? 'ok    ' : 'FAILED'} ${name}${holds ? '' : ': ' + JSON.stringify(found)}`);
}

const takes = search(`fen ${START} moves e2e4 a7a5 d2d4 a8a6 f1a6 g8f6 d1h5`);
check('A queen left hanging is taken', takes.move === 'f6h5' && takes.score > 300, takes);
const even = search(`fen ${START}`), queen = search('fen rnb1kbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'),
  rook = search('fen 1nbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQk - 0 1'), knight = search('fen r1bqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1');
check('The first position is about even', Math.abs(even.score) < 150, even);
check('A knight, a rook and a queen ahead count for more and more', knight.score > 500 && rook.score > knight.score + 200 && queen.score > rook.score + 200, { knight, rook, queen });
const less = search('fen rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNB1KBNR w KQkq - 0 1');
check('A queen behind is as clear as a queen ahead', less.score < -1000, less);
process.exit(failed ? 1 : 0);

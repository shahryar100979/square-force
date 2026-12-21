// Opening names from the apps' bundled book: the longest known line a game follows.
import { loadJSON } from './lib.js';
import { START } from './chess.js';

let tree = null;
export const openingsReady = loadJSON('./data/openings.json').then(list => {
  tree = new Map();
  for (const [name, eco, line] of list) tree.set(line, { name, eco });
}).catch(() => {});

export function openingOf(root, moves) {
  if (!tree || root.split(' ').slice(0, 4).join(' ') !== START.split(' ').slice(0, 4).join(' ')) return null;
  let found = null;
  for (let n = 1; n <= Math.min(moves.length, 36); n++) {
    const hit = tree.get(moves.slice(0, n).join(' '));
    if (hit) found = { ...hit, plies: n };
  }
  return found;
}

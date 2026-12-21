// Traps you meet: how often the player met each Road to 2000+ opening trap in their own games.
// Positions are compared, so another move order counts too. Nothing is searched or graded: only the exact
// tempting move is "fell", and a different move is never called a miss (as on iPhone).
import { Chess, START, applyUci, positionKey } from './chess.js';
import { loadJSON, wait } from './lib.js';

let prepared = null;
/** Each line's position before the tempting move (defense) and after it (trap), by position key. */
function lines() {
  prepared ??= loadJSON('./data/road/encounters.json').then(async file => {
    const targets = new Map();
    let limit = 0;
    for (const [index, line] of file.lines.entries()) {
      if (index % 150 === 149) await wait(0);
      const moves = line.moves.split(' '), tempting = moves[moves.length - 1];
      const board = new Chess(START);
      if (!moves.slice(0, -1).every(uci => applyUci(board, uci))) continue;
      const add = (key, target) => targets.set(key, [...(targets.get(key) ?? []), target]);
      add(positionKey(board.fen()), { line: index, role: 'defense', tempting, answers: new Set(line.defense) });
      if (!applyUci(board, tempting)) continue;
      add(positionKey(board.fen()), { line: index, role: 'trap', tempting: null, answers: new Set(line.trap) });
      limit = Math.max(limit, moves.length);
    }
    return { lessons: file.lines.map(l => l.id), reply: Object.fromEntries(file.lines.map(l => [l.id, l.trap[0]])), targets, limit: limit + 6 };
  });
  return prepared;
}

function matches(data, game) {
  if (positionKey(game.root) !== positionKey(START)) return [];
  const board = new Chess(START), found = [], seen = new Set();
  for (const uci of game.moves.slice(0, data.limit)) {
    if (board.turn() === game.color) {
      for (const target of data.targets.get(positionKey(board.fen())) ?? []) {
        const id = target.line + target.role;
        if (seen.has(id)) continue;
        seen.add(id);
        found.push({ line: target.line, role: target.role, fell: target.tempting === uci, found: target.answers.has(uci) });
      }
    }
    if (!applyUci(board, uci)) break;
  }
  return found;
}

const known = new Map();
/** Counts per trap exercise, newest game first; only encounters that teach something. */
export async function trapEncounters(list) {
  const data = await lines();
  const counts = new Map();
  const games = [...list].filter(g => g.color).sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));
  for (const [index, game] of games.entries()) {
    if (index % 60 === 59) await wait(0);
    const cached = known.get(game.id);
    const found = cached?.plies === game.moves.length ? cached.found : matches(data, game);
    known.set(game.id, { plies: game.moves.length, found });
    for (const match of found) {
      const lessonID = data.lessons[match.line], id = `${lessonID}-${match.role}`;
      const count = counts.get(id) ?? { id, lessonID, role: match.role, met: 0, fell: 0, found: 0, latest: game.id };
      count.met++;
      if (match.fell) count.fell++;
      if (match.found) count.found++;
      counts.set(id, count);
    }
  }
  return [...counts.values()].map(c => ({ ...c, priority: c.fell > 0 ? 3 : c.role === 'trap' && c.found < c.met ? 2 : c.found > 0 ? 1 : 0, threat: c.role === 'defense' ? data.reply[c.lessonID] : null, reply: data.reply[c.lessonID] }))
    .filter(c => c.priority > 0)
    .sort((a, b) => b.priority - a.priority || b.fell - a.fell || b.met - a.met || a.id.localeCompare(b.id));
}

const times = count => (count === 1 ? 'once' : count === 2 ? 'twice' : `${count.toLocaleString()} times`);
export function encounterMessage(count) {
  return count.role === 'defense'
    ? 'Met ' + times(count.met) + (count.fell > 0 ? ', fell ' + times(count.fell) : count.found > 0 ? ', never fell' : '')
    : 'Your chance ' + times(count.met) + (count.found > 0 ? ', found ' + times(count.found) : '');
}
/** The same in three words for a tile, and how it went: bad where the trap keeps working, good where it doesn't. */
export function encounterShort(count) {
  const of = (word, part) => `${word} ${part.toLocaleString()} of ${count.met.toLocaleString()}`;
  if (count.role === 'defense') {
    if (count.fell > 0) return { text: of('Fell', count.fell), tone: count.fell * 4 >= count.met ? 'bad' : 'good' };
    return { text: of('Stopped', count.found), tone: 'good' };
  }
  return { text: of('Found', count.found), tone: count.found >= count.met ? 'good' : 'plain' };
}

const GENERIC = ['Accepted', 'Declined', 'Main', 'Exchange', 'Classical', 'Modern', 'Normal', 'Open', 'Closed', 'Italian', 'Russian', 'French', 'Old', 'Advance'];
/** The name players know. A variation that only says "Exchange" needs its opening. */
export function trapTitle(lesson) {
  const name = lesson.variation?.split(', ').pop();
  return name && !GENERIC.includes(name.split(' ')[0]) ? name : lesson.opening;
}

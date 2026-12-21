// Cloud copies: games saved to the account from any device, as in the apps' Cloud games and Copy from this device.
import { store } from './lib.js';
import { account, rest } from './account.js';
import { replay, outcome, outcomeReason } from './chess.js';

export const cloud = store({ state: 'idle', games: [], error: null });

function recordOf(row) {
  let result = null, termination = '';
  try { const game = replay(row.root_fen, row.moves); result = outcome(game); termination = outcomeReason(game) ?? ''; } catch { return null; }
  return {
    id: 'acct-' + row.id, cloudID: row.id, revision: row.revision, source: 'account', title: row.title, note: row.note ?? '', termination,
    root: row.root_fen, moves: row.moves, date: row.updated_at, color: 'w', result, outcome: null, white: 'White', black: 'Black',
  };
}

export async function loadCloudGames() {
  const user = account.get().user;
  if (!user) { cloud.set({ state: 'idle', games: [], error: null }); return; }
  cloud.patch({ state: 'loading', error: null });
  try {
    const rows = await rest(`saved_games?select=*&order=updated_at.desc&limit=500`);
    if (account.get().user?.id !== user.id) return;
    cloud.set({ state: 'loaded', games: rows.map(recordOf).filter(Boolean), error: null });
  } catch (error) {
    if (account.get().user?.id === user.id) cloud.patch({ state: 'failed', error: 'Your account’s games couldn’t load.' });
  }
}

/** Why a game can't be copied to the account, as the apps say it; null when it can. */
export function cloudReason(game) {
  if (game.source !== 'here') return 'Imported games stay on this device so their original players, result and source details are preserved.';
  let replayed;
  try { replayed = outcome(replay(game.root, game.moves)); } catch { return 'This game couldn’t be read.'; }
  if ((game.result === '*' ? null : game.result ?? null) !== replayed) return 'This result cannot be preserved in a cloud copy yet. Your complete game remains in Library.';
  return null;
}

/** The same account-scoped copy id the apps use, so copying a game twice updates one cloud copy. */
async function copyID(owner, localID) {
  const source = `com.squareforce.cloud-copy.v1|${owner.toUpperCase()}|${localID.replace(/^here-/, '').toUpperCase()}`;
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(source))).slice(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x80;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map(b => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export const gameTitle = game => game.title || (game.white && game.black ? `${game.white} vs ${game.black}` : 'Untitled game');

/** Copies games played here to the account, so the apps see them too. The originals stay here. */
export async function copyToAccount(list) {
  const user = account.get().user;
  if (!user) throw new Error('Sign in to copy games.');
  let copied = 0;
  for (const game of list) {
    if (cloudReason(game)) continue;
    const id = await copyID(user.id, game.id);
    const existing = cloud.get().games.find(g => g.cloudID === id);
    const row = { owner_id: user.id, id, title: gameTitle(game).slice(0, 120), root_fen: game.root, moves: game.moves, note: (game.note ?? '').slice(0, 10000), revision: existing?.revision ?? 1 };
    const saved = existing
      ? await rest(`saved_games?owner_id=eq.${user.id}&id=eq.${id}`, { method: 'PATCH', body: row })
      : await rest('saved_games', { method: 'POST', body: row });
    if (account.get().user?.id !== user.id) break;
    if (!saved?.length) throw new Error('This game changed on another device. Reload before saving.');
    copied++;
  }
  await loadCloudGames();
  return copied;
}

/** Deletes a cloud copy. Copies saved on a device stay. */
export async function deleteCloudGame(game) {
  const user = account.get().user;
  if (!user) throw new Error('Sign in first.');
  await rest(`saved_games?owner_id=eq.${user.id}&id=eq.${game.cloudID}`, { method: 'DELETE', prefer: 'return=minimal' });
  await loadCloudGames();
}

/** A cloud copy as a new game in this browser's Library, with a fresh id so nothing here is replaced. */
export function deviceCopy(game) {
  return {
    id: 'here-' + crypto.randomUUID(), source: 'here', title: game.title, note: game.note ?? '', root: game.root, moves: game.moves,
    date: new Date().toISOString(), color: 'w', result: game.result ?? '*', outcome: game.result === '1/2-1/2' ? 'draw' : null,
    termination: game.termination ?? '', white: 'White', black: 'Black', clocks: [], rated: false, timeClass: null, mode: 'saved',
  };
}

// Loads on sign-in, and at once when this module arrives after the account is already known.
let loadedFor;
const follow = value => {
  const id = value.user?.id ?? null;
  if (value.ready && id !== loadedFor) { loadedFor = id; loadCloudGames(); }
};
account.subscribe(follow);
follow(account.get());

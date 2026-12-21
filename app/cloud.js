// Games saved to the account from the apps ("Copy to account"), listed with the player's other games.
import { store } from './lib.js';
import { account, rest } from './account.js';
import { replay, outcome } from './chess.js';

export const cloud = store({ state: 'idle', games: [], error: null });

function recordOf(row) {
  let result = null;
  try { const game = replay(row.root_fen, row.moves); result = outcome(game); } catch { return null; }
  return {
    id: 'acct-' + row.id, cloudID: row.id, revision: row.revision, source: 'account', title: row.title, note: row.note ?? '',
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

/** Copies a game played here to the account, so the apps see it too. */
export async function copyToAccount(game, title) {
  const user = account.get().user;
  if (!user) throw new Error('Sign in first.');
  const id = game.cloudID ?? crypto.randomUUID();
  const row = { id, title: (title ?? game.title ?? 'Game').slice(0, 120), root_fen: game.root, moves: game.moves, note: game.note ?? '' };
  const existing = cloud.get().games.find(g => g.cloudID === id);
  const saved = existing
    ? await rest(`saved_games?id=eq.${id}&revision=eq.${existing.revision}`, { method: 'PATCH', body: { ...row, revision: existing.revision } })
    : await rest('saved_games', { method: 'POST', body: row });
  if (!saved?.length) throw new Error('This game changed on another device. Reload before saving.');
  await loadCloudGames();
  return id;
}

let loadedFor;
account.subscribe(value => {
  const id = value.user?.id ?? null;
  if (value.ready && id !== loadedFor) { loadedFor = id; loadCloudGames(); }
});

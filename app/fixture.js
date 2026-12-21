// A stand-in for the account database, used only on localhost with a test account (see account.js).
// It keeps rows in this browser so tests can play two "devices" against one account without the network.
const KEY = 'sf:device:fixture-db';
const read = () => JSON.parse(localStorage.getItem(KEY) ?? '{}');
const write = db => localStorage.setItem(KEY, JSON.stringify(db));

function filters(query) {
  const list = [];
  for (const [column, value] of query) {
    if (['select', 'order', 'limit', 'on_conflict'].includes(column)) continue;
    const [op, ...rest] = value.split('.');
    list.push(row => {
      const target = rest.join('.'), have = row[column];
      if (op === 'eq') return String(have) === target;
      if (op === 'gt') return String(have) > target;
      if (op === 'gte') return String(have) >= target;
      return true;
    });
  }
  return list;
}

export async function fixtureRest(user, path, { method, body, prefer = '' }) {
  await new Promise(r => setTimeout(r, 30));
  const [table, search = ''] = path.split('?');
  const query = [...new URLSearchParams(search)];
  const db = read();
  if (table.startsWith('rpc/')) {
    const name = table.slice(4);
    if (name === 'sync_learning_progress') return syncProgress(db, user, body);
    throw new Error('Unknown function');
  }
  const rows = db[table] ?? [];
  const match = row => row.owner_id === user.id && filters(query).every(f => f(row));
  if (method === 'GET') {
    let found = rows.filter(match);
    const order = query.find(([k]) => k === 'order')?.[1];
    if (order) { const [column, dir] = order.split('.'); found.sort((a, b) => (a[column] > b[column] ? 1 : -1) * (dir === 'desc' ? -1 : 1)); }
    const limit = +(query.find(([k]) => k === 'limit')?.[1] ?? 0);
    return limit ? found.slice(0, limit) : found;
  }
  const now = new Date().toISOString();
  if (method === 'POST') {
    const list = (Array.isArray(body) ? body : [body]).map(row => ({ ...row, owner_id: user.id, updated_at: now, revision: 1, created_at: now }));
    const merge = prefer.includes('merge-duplicates');
    for (const row of list) {
      const index = rows.findIndex(r => r.owner_id === user.id && r.id === row.id);
      if (index >= 0 && !merge) throw Object.assign(new Error('duplicate key'), { status: 409 });
      if (index >= 0) rows[index] = { ...rows[index], ...row }; else rows.push(row);
    }
    db[table] = rows; write(db);
    return list;
  }
  if (method === 'PATCH') {
    const changed = [];
    for (const row of rows) if (match(row)) { Object.assign(row, body, { updated_at: now, revision: (row.revision ?? 1) + 1 }); changed.push(row); }
    db[table] = rows; write(db);
    return changed;
  }
  if (method === 'DELETE') { db[table] = rows.filter(r => !match(r)); write(db); return null; }
}

// Mirrors the server function in the migration: each item keeps the most advanced value.
function syncProgress(db, user, { p_items, p_since }) {
  const table = db.learning_progress ?? [];
  const now = new Date();
  for (const item of p_items ?? []) {
    const index = table.findIndex(r => r.owner_id === user.id && r.kind === item.kind && r.item_id === item.item_id);
    const stamp = new Date(now.getTime() + table.length).toISOString();
    if (index < 0) table.push({ owner_id: user.id, kind: item.kind, item_id: item.item_id, value: item.value, updated_at: stamp });
    else {
      const merged = mergeValue(item.kind, table[index].value, item.value);
      if (JSON.stringify(merged) !== JSON.stringify(table[index].value)) table[index] = { ...table[index], value: merged, updated_at: stamp };
    }
  }
  db.learning_progress = table; write(db);
  const rows = table.filter(r => r.owner_id === user.id && (!p_since || r.updated_at > p_since));
  return { rows: rows.map(({ owner_id, ...r }) => r), cursor: table.filter(r => r.owner_id === user.id).reduce((m, r) => (r.updated_at > m ? r.updated_at : m), p_since ?? '') };
}
export function mergeValue(kind, a, b) {
  const out = { ...a };
  for (const [key, value] of Object.entries(b ?? {})) {
    const have = out[key];
    if (have == null) out[key] = value;
    else if (key.endsWith('_at') || key === 'first') out[key] = value < have ? value : have;
    else if (key === 'last' || key === 'seen') out[key] = value > have ? value : have;
    else if (typeof value === 'number' && typeof have === 'number') out[key] = Math.max(have, value);
    else if (typeof value === 'boolean') out[key] = have || value;
    else out[key] = value;
  }
  return out;
}

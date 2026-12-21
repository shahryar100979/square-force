// The same Square Force account as the iPhone and Android apps: Supabase sign-in, and Pro from the
// server check the apps use. Only the project URL and its publishable key are in this file.
import { store } from './lib.js';
import { owner, records, readDevice, writeDevice } from './storage.js';

export const SUPABASE_URL = 'https://dcdgiwazxijtsrdfgoae.supabase.co';
const PUBLISHABLE_KEY = 'sb_publishable_0flpY5icfvWp4219somTwA_zciFJ_9g';

export const account = store({ ready: false, user: null, error: null, guestOffer: false });
export const pro = store({ pro: false, annual: false, complimentary: false, checking: false, unavailable: false, until: 0 });

const local = ['localhost', '127.0.0.1'].includes(location.hostname);
// Local test accounts only exist on a developer's own machine; the public site never reads this.
const fixture = local ? readDevice('fixture', null) : null;
let client = null;

function redirect() { return location.origin + location.pathname; }

export function lichessName(user = account.get().user) {
  return user?.identities?.find(i => i.provider === 'custom:lichess')?.identity_data?.preferred_username ?? null;
}
export function displayName(user = account.get().user) {
  if (!user) return null;
  const data = user.user_metadata ?? {};
  return data.full_name || data.name || lichessName(user) || user.email || 'Signed in';
}
export function providers(user = account.get().user) {
  return (user?.identities ?? []).map(i => i.provider);
}

async function setUser(user) {
  const before = owner.get();
  const next = user ? user.id : 'guest';
  const guestOffer = Boolean(user) && before === 'guest' && !readDevice(`adopted:${user.id}`, false) && hasGuestProgress();
  account.set({ ready: true, user, error: null, guestOffer });
  owner.set(next);
  refreshPro(true);
}

function hasGuestProgress() {
  return Object.keys(localStorage).some(key => key.startsWith('sf:guest:'));
}

/** Copies this browser's guest progress to the signed-in account. The guest copy stays. */
export async function adoptGuest(yes) {
  const user = account.get().user;
  if (!user) return;
  writeDevice(`adopted:${user.id}`, true);
  account.patch({ guestOffer: false });
  if (!yes) return;
  for (const key of Object.keys(localStorage)) {
    if (!key.startsWith('sf:guest:')) continue;
    const target = `sf:${user.id}:` + key.slice('sf:guest:'.length);
    if (localStorage.getItem(target) == null) localStorage.setItem(target, localStorage.getItem(key));
  }
  for (const name of ['games', 'reviews']) {
    const list = await records.all(name, 'guest');
    const existing = new Set((await records.all(name, user.id)).map(r => r.id));
    await records.putMany(name, list.filter(r => !existing.has(r.id)).map(({ key, owner: _, ...r }) => r), user.id);
  }
  owner.set('guest'); owner.set(user.id); // reload stores for the account
}

export async function startAccount() {
  if (fixture) { await setUser(fixture.user); return; }
  if (!window.supabase?.createClient) { account.set({ ready: true, user: null, error: 'Sign-in is unavailable right now.' }); return; }
  client = window.supabase.createClient(SUPABASE_URL, PUBLISHABLE_KEY, {
    auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: 'sf-auth' },
  });
  client.auth.onAuthStateChange((event, session) => {
    const user = session?.user ?? null;
    if ((user?.id ?? null) !== (account.get().user?.id ?? null) || !account.get().ready) setUser(user);
  });
  try {
    const { data, error } = await client.auth.getSession();
    if (error) throw error;
    if (location.search.includes('code=') || location.search.includes('error=')) {
      const params = new URLSearchParams(location.search);
      const problem = params.get('error_description');
      history.replaceState(null, '', location.pathname + location.hash);
      if (problem) account.patch({ error: 'Sign-in didn’t finish. Try again.' });
    }
    if (!account.get().ready || account.get().user?.id !== data.session?.user?.id) await setUser(data.session?.user ?? null);
  } catch {
    account.set({ ready: true, user: null, error: 'Sign-in is unavailable right now.' });
  }
}

export async function signIn(provider) {
  if (!client) return;
  account.patch({ error: null });
  const options = { redirectTo: redirect() };
  if (provider === 'google') options.queryParams = { prompt: 'select_account' };
  const { error } = await client.auth.signInWithOAuth({ provider: provider === 'lichess' ? 'custom:lichess' : provider, options });
  if (error) account.patch({ error: 'Sign-in didn’t start. Try again.' });
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** Email sign-in, as in the apps: a sign-in link by default, or a password. */
export async function sendEmailLink(input) {
  const email = input.trim();
  if (email.length > 254 || !EMAIL.test(email)) { account.patch({ error: 'Enter your email address.' }); return false; }
  if (!client) { account.patch({ error: 'Email sign-in isn’t available right now.' }); return false; }
  account.patch({ error: null });
  const { error } = await client.auth.signInWithOtp({ email, options: { emailRedirectTo: redirect() } });
  if (error) { account.patch({ error: 'That didn’t work. Please try again.' }); return false; }
  return true;
}
export async function signInWithPassword(input, password) {
  const email = input.trim();
  if (email.length > 254 || !EMAIL.test(email)) { account.patch({ error: 'Enter your email address.' }); return false; }
  if (!password) { account.patch({ error: 'Enter your password.' }); return false; }
  if (!client) { account.patch({ error: 'Email sign-in isn’t available right now.' }); return false; }
  account.patch({ error: null });
  const { error } = await client.auth.signInWithPassword({ email, password });
  if (error) { account.patch({ error: 'That didn’t work. Please try again.' }); return false; }
  return true;
}

/** Adds Google or Lichess to the signed-in account, so either signs in to it (the apps' Sign-in options). */
export async function linkIdentity(provider) {
  if (!client) { account.patch({ error: 'Sign-in is unavailable right now.' }); return; }
  account.patch({ error: null });
  const options = { redirectTo: redirect() };
  if (provider === 'google') options.queryParams = { prompt: 'select_account' };
  const { error } = await client.auth.linkIdentity({ provider: provider === 'lichess' ? 'custom:lichess' : provider, options });
  if (error) account.patch({ error: 'That didn’t work. Please try again.' });
}

export async function signOut() {
  if (fixture) { writeDevice('fixture', null); location.reload(); return; }
  await client?.auth.signOut({ scope: 'local' });
  pro.set({ pro: false, annual: false, complimentary: false, checking: false, unavailable: false, until: 0 });
  await setUser(null);
}

let proRequest = null;
/** Pro comes only from the server: the apps' shared plan check, or a complimentary grant in the account. */
export async function refreshPro(force = false) {
  const user = account.get().user;
  if (!user) { pro.set({ pro: false, annual: false, complimentary: false, checking: false, unavailable: false, until: 0 }); return; }
  if (fixture) { pro.set({ pro: !!fixture.pro, annual: !!fixture.pro, complimentary: false, checking: false, unavailable: false, until: Date.now() + 9e5 }); return; }
  if (!force && pro.get().until > Date.now()) return;
  if (proRequest) return proRequest;
  pro.patch({ checking: true });
  proRequest = (async () => {
    const id = user.id;
    let result = { pro: false, annual: false, complimentary: false, until: Date.now() + 60000, unavailable: false };
    try {
      const { data } = await client.auth.getUser();
      const until = Date.parse(data?.user?.app_metadata?.squareforce_pro_until ?? '');
      if (until > Date.now()) result = { pro: true, annual: true, complimentary: true, until: Math.min(until, Date.now() + 9e5), expires: until, unavailable: false };
    } catch {}
    try {
      const { data: { session } } = await client.auth.getSession();
      if (session && session.user.id === id) {
        const started = Date.now();
        const response = await fetch(`${SUPABASE_URL}/functions/v1/refresh-account-pro`, {
          method: 'POST', body: '{}',
          headers: { Authorization: `Bearer ${session.access_token}`, apikey: PUBLISHABLE_KEY, 'Content-Type': 'application/json' },
        });
        if (response.ok) {
          const value = await response.json();
          const valid = +(response.headers.get('X-Pro-Valid-For-Ms') ?? 0);
          if (typeof value?.pro === 'boolean' && typeof value?.annual === 'boolean' && (!value.annual || value.pro)) {
            if (value.pro && valid > 0) result = { pro: true, annual: value.annual, complimentary: false, until: started + Math.min(valid, 9e5), unavailable: false };
          } else if (!result.pro) result.unavailable = true;
        } else if (!result.pro) result.unavailable = true;
      }
    } catch { if (!result.pro) result.unavailable = true; }
    if (account.get().user?.id === id) pro.set({ ...result, checking: false });
    proRequest = null;
  })();
  return proRequest;
}

/**
 * A signed-in request to the account database (PostgREST), with the user's own token. Row security on the
 * server limits every table to its owner. On a developer's machine with a test account, a local stand-in answers.
 */
export async function rest(path, { method = 'GET', body, prefer } = {}) {
  const user = account.get().user;
  if (!user) throw new Error('Sign in first.');
  if (fixture) return (await import('./fixture.js')).fixtureRest(user, path, { method, body, prefer });
  const { data: { session } } = await client.auth.getSession();
  if (!session || session.user.id !== user.id) throw new Error('Sign in again.');
  let response;
  try {
    response = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
      method, body: body === undefined ? undefined : JSON.stringify(body),
      headers: { apikey: PUBLISHABLE_KEY, Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json', Prefer: prefer ?? 'return=representation' },
    });
  } catch { throw Object.assign(new Error('No connection.'), { offline: true }); }
  if (!response.ok) {
    const problem = await response.json().catch(() => ({}));
    throw Object.assign(new Error(problem.message ?? `Request failed (${response.status})`), { status: response.status, code: problem.code });
  }
  return response.status === 204 ? null : response.json().catch(() => null);
}

/** Permanently deletes the account on the server, the same call the apps make. */
export async function deleteAccount() {
  if (fixture) { await records.clearOwner(fixture.user.id); writeDevice('fixture', null); await setUser(null); return; }
  if (!client) throw new Error('Sign-in is unavailable right now.');
  const { error } = await client.rpc('delete_my_account');
  if (error) throw new Error(error.message?.startsWith('WEB_BILLING_REVIEW_REQUIRED') || error.message?.includes('photos')
    ? 'Delete your account in the Square Force app, where your plan and photos are handled too.'
    : 'Account deletion couldn’t finish. Please try again.');
  const id = account.get().user?.id;
  await client.auth.signOut({ scope: 'local' });
  if (id) await records.clearOwner(id);
  await setUser(null);
}

document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshPro(); });

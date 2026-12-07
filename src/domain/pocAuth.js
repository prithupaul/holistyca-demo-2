import { User, CLOUD_ACCOUNTS_STORAGE_KEY } from '../classes/User.js';
import { PROFILE_API_BASE } from './profileApi.js';

export const SESSION_KEY = 'holistyca.poc.session.v1';
export function createAuthClient({ baseUrl = PROFILE_API_BASE, fetcher = globalThis.fetch, storage = globalThis.sessionStorage, now = () => Date.now() } = {}) {
  function session() {
    try {
      const saved = JSON.parse(storage.getItem(SESSION_KEY));
      if (saved?.accessToken && saved.subject && saved.expiresAt > now() / 1000) return saved;
      storage.removeItem(SESSION_KEY);
    } catch { /* Missing/unavailable session is never authentication. */ }
    return null;
  }
  function clear() { storage.removeItem(SESSION_KEY); }
  async function request(path, method, body, token) {
    if (!baseUrl) throw new Error('AWS account service is not configured yet.');
    if (new URL(baseUrl).protocol !== 'https:') throw new Error('The account service must use HTTPS.');
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20000);
    try {
      const response = await fetcher(baseUrl.replace(/\/$/, '') + path, { method, signal: controller.signal, cache: 'no-store',
        headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}) });
      const data = await response.json();
      if (!response.ok) { const error = new Error(data.error || 'Account request failed.'); error.status = response.status; throw error; }
      return data;
    } finally { clearTimeout(timeout); }
  }
  async function authenticate(path, fields) {
    clear();
    const data = await request(path, 'POST', fields);
    validateProfile(data.profile);
    if (typeof data.access_token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(data.access_token)
      || !Number.isFinite(data.expires_at) || data.expires_at <= now() / 1000) throw new Error('Invalid sign-in response.');
    storage.setItem(SESSION_KEY, JSON.stringify({ accessToken: data.access_token, subject: data.profile.user_id, expiresAt: data.expires_at }));
    return data.profile;
  }
  return { session, clear,
    signup: ({ name, username, password }) => authenticate('/auth/signup', { name, username, password }),
    login: (username, password) => authenticate('/auth/login', { username, password }),
    async restore() {
      const current = session(); if (!current) return null;
      try {
        const profile = await request('/profile', 'GET', undefined, current.accessToken);
        validateProfile(profile);
        if (profile.user_id !== current.subject) throw new Error('Profile identity mismatch.');
        return profile;
      } catch (error) { clear(); throw error; }
    },
    async logout() {
      const current = session();
      if (current) {
        try { await request('/auth/logout', 'POST', undefined, current.accessToken); }
        catch (error) { if (error.status !== 401) throw error; }
      }
      clear();
    },
  };
}
export function validateProfile(profile) {
  if (!profile || typeof profile.user_id !== 'string' || !profile.user_id || typeof profile.username !== 'string'
    || !profile.username || typeof profile.name !== 'string' || !profile.name.trim()
    || !Number.isInteger(profile.version) || profile.version < 1) throw new Error('Invalid profile response.');
}
// Only retain answers from a cache bound to the same server-assigned identity.
// Legacy local demo accounts/passwords never authorize or migrate to cloud accounts.
export function cacheCloudProfile(profile, storage = globalThis.localStorage) {
  validateProfile(profile);
  const records = JSON.parse(storage.getItem(CLOUD_ACCOUNTS_STORAGE_KEY) ?? '[]');
  const saved = records.find(record => record.profile?.cloudUserId === profile.user_id);
  const previous = saved ? User.fromJSON(saved) : new User({ id: profile.user_id });
  const next = new User({ ...previous, profile: { name: profile.name, username: profile.username, cloudUserId: profile.user_id } });
  next.save(storage);
  return next;
}
let client;
export const pocAuth = () => client ??= createAuthClient();

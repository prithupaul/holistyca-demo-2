import { normalizeProfileName } from './profile.js';

export const PROFILE_API_BASE = (import.meta.env?.VITE_PROFILE_API_BASE_URL ?? '').replace(/\/$/, '');

// The POC session provider supplies an opaque token and server identity.
// Local demo credentials cannot authorize this API. This adapter never stores tokens.
export function createProfileClient({ baseUrl = PROFILE_API_BASE, getSession = async () => null, fetcher = fetch } = {}) {
  async function request(method, body, signal) {
    const session = await getSession();
    if (!session?.accessToken || !session?.subject) throw new Error('Secure sign-in is required for cloud profiles.');
    if (!baseUrl) throw new Error('Cloud profiles are not configured yet.');
    const controller = new AbortController();
    const abort = () => controller.abort(signal.reason);
    if (signal?.aborted) abort();
    signal?.addEventListener('abort', abort, { once: true });
    const timeout = setTimeout(() => controller.abort(new Error('Profile request timed out. Please retry.')), 15000);
    try {
      const response = await fetcher(baseUrl.replace(/\/$/, '') + '/profile', {
        method, signal: controller.signal, cache: 'no-store',
        headers: { Authorization: `Bearer ${session.accessToken}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      const result = await response.json();
      if (!response.ok) {
        const error = new Error(result?.error || `Profile request failed (${response.status}).`);
        error.status = response.status;
        throw error;
      }
      if (result?.user_id !== session.subject || typeof result.username !== 'string' || !result.username
        || typeof result.name !== 'string' || !Number.isInteger(result.version) || result.version < 1
        || typeof result.updated_at !== 'string' || !Number.isFinite(Date.parse(result.updated_at))) {
        throw new Error('The API returned an incompatible profile.');
      }
      normalizeProfileName(result.name);
      // An allowlist prevents future storage fields from becoming profile state.
      return { user_id: result.user_id, username: result.username, name: result.name, version: result.version, updated_at: result.updated_at };
    } catch (error) {
      if (controller.signal.aborted) throw controller.signal.reason ?? error;
      throw error;
    } finally {
      clearTimeout(timeout);
      signal?.removeEventListener('abort', abort);
    }
  }
  return {
    load: signal => request('GET', undefined, signal),
    save: (fields, signal) => {
      if (!fields || Object.keys(fields).sort().join(',') !== 'name,version'
        || !Number.isInteger(fields.version) || fields.version < 0 || fields.version >= 2 ** 31 - 1) {
        return Promise.reject(new Error('Send only a name and a valid profile version.'));
      }
      let name;
      try { name = normalizeProfileName(fields.name); } catch (error) { return Promise.reject(error); }
      return request('PUT', { name, version: fields.version }, signal);
    },
  };
}

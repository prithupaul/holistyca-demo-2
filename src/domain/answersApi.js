import { User } from '../classes/User.js';
import { pocAuth } from './pocAuth.js';
import { PROFILE_API_BASE } from './profileApi.js';

export const ANSWERS_ENABLED = import.meta.env?.VITE_CLOUD_ANSWERS_ENABLED === 'true';
export function createAnswersClient({ baseUrl = PROFILE_API_BASE, getSession = () => pocAuth().session(), fetcher = globalThis.fetch } = {}) {
  async function request(method, user, body) {
    const session = getSession();
    if (!session || session.subject !== user.profile.cloudUserId) throw new Error('Please log in again to save your answers.');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20000);
    try {
      const response = await fetcher(baseUrl + '/answers', { method, signal: controller.signal, cache: 'no-store',
        headers: { Authorization: `Bearer ${session.accessToken}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not sync answers. Please retry.');
      if (data.user_id !== session.subject || (data.document && typeof data.revision !== 'string')) throw new Error('Invalid answer response.');
      return data;
    } finally { clearTimeout(timer); }
  }
  function restore(user, data) {
    if (data.document?.questionnaireVersion !== 'osa-v2') throw new Error('Unsupported saved questionnaire.');
    return User.fromJSON({ ...data.document, profile: user.profile, answerRevision: data.revision });
  }
  return {
    async load(user) {
      const data = await request('GET', user);
      if (data.document) return restore(user, data);
      // Migrate only this authenticated user's existing cloud-bound local cache.
      return user.answers.length ? this.save(new User({ ...user, answerRevision: null })) : new User({ ...user, answerRevision: null });
    },
    async save(user) {
      const document = { schemaVersion: 1, questionnaireVersion: 'osa-v2', id: user.id, createdAt: user.createdAt, updatedAt: user.updatedAt,
        answers: user.answers.map(({ questionId, value, answeredAt, text }) => ({ questionId, value, answeredAt, ...(text ? { text } : {}) })) };
      const data = await request('PUT', user, { revision: user.answerRevision ?? null, document });
      return restore(user, data);
    },
  };
}
let client;
export async function loadCloudAnswers(user) {
  if (!ANSWERS_ENABLED) return user;
  const loaded = await (client ??= createAnswersClient()).load(user);
  loaded.save();
  return loaded;
}
export async function saveCloudAnswers(user) {
  if (!ANSWERS_ENABLED) { user.save(); return user; }
  const saved = await (client ??= createAnswersClient()).save(user);
  saved.save();
  return saved;
}

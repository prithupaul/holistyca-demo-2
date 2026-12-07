import test from 'node:test';
import assert from 'node:assert/strict';
import { createAnswersClient } from '../src/domain/answersApi.js';
import { User } from '../src/classes/User.js';
const user = new User({ profile: { cloudUserId: 'u1', username: 'demo' } });
const session = () => ({ subject: 'u1', accessToken: 'test-session' });
const document = { schemaVersion: 1, questionnaireVersion: 'osa-v2', id: 'cloud-chat', createdAt: user.createdAt, updatedAt: user.updatedAt, answers: [] };
test('loads cloud state and keeps authenticated profile', async () => {
  const client = createAnswersClient({ getSession: session, fetcher: async () => ({ ok: true, json: async () => ({ user_id: 'u1', revision: 'rev1', document }) }) });
  const loaded = await client.load(user);
  assert.equal(loaded.id, 'cloud-chat'); assert.equal(loaded.answerRevision, 'rev1'); assert.equal(loaded.profile.cloudUserId, 'u1');
});
test('save sends only answers and revision, never identity or scores', async () => {
  let body;
  const client = createAnswersClient({ getSession: session, fetcher: async (_, options) => {
    body = JSON.parse(options.body);
    return { ok: true, json: async () => ({ user_id: 'u1', revision: 'rev2', document: body.document }) };
  } });
  const saved = await client.save(new User({ ...user, answerRevision: 'rev1' }));
  assert.equal(body.revision, 'rev1'); assert.equal(saved.answerRevision, 'rev2');
  assert.equal(body.document.profile, undefined); assert.equal(body.document.scores, undefined);
});
test('rejects cross-account requests and responses', async () => {
  const wrong = createAnswersClient({ getSession: () => ({ subject: 'other' }), fetcher: () => { throw Error('must not fetch'); } });
  await assert.rejects(wrong.load(user), /log in/);
  const client = createAnswersClient({ getSession: session, fetcher: async () => ({ ok: true, json: async () => ({ user_id: 'other', document }) }) });
  await assert.rejects(client.load(user), /Invalid answer response/);
});
test('conflicts and storage failures do not fall back to successful local saves', async () => {
  const client = createAnswersClient({ getSession: session, fetcher: async () => ({ ok: false, json: async () => ({ error: 'Answers changed elsewhere' }) }) });
  await assert.rejects(client.save(user), /changed elsewhere/);
});
test('first cloud load migrates only current user answers and preserves unknown answers', async () => {
  const local = new User({ ...user, answers: [{ questionId: 'snoring', value: null, answeredAt: '2026-12-06T00:00:00Z' }] });
  const methods = [];
  const client = createAnswersClient({ getSession: session, fetcher: async (_, options) => {
    methods.push(options.method);
    return { ok: true, json: async () => options.method === 'GET' ? { user_id: 'u1', revision: null, document: null }
      : { user_id: 'u1', revision: 'first', document: JSON.parse(options.body).document } };
  } });
  const loaded = await client.load(local);
  assert.deepEqual(methods, ['GET', 'PUT']); assert.equal(loaded.answers[0].value, null); assert.equal(loaded.answerRevision, 'first');
});
test('an empty cloud questionnaire takes precedence over old local answers', async () => {
  const local = new User({ ...user, answers: [{ questionId: 'snoring', value: true, answeredAt: 'now' }] });
  const client = createAnswersClient({ getSession: session, fetcher: async () => ({ ok: true, json: async () => ({ user_id: 'u1', revision: 'new', document }) }) });
  assert.equal((await client.load(local)).answers.length, 0);
});

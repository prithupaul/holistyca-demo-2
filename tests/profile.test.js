import test from 'node:test';
import assert from 'node:assert/strict';
import { signUp, logIn } from '../src/domain/accounts.js';
import { User } from '../src/classes/User.js';
import { questions } from '../src/questions.js';
import { saveLocalProfile } from '../src/domain/profile.js';
import { createProfileClient } from '../src/domain/profileApi.js';

function storage() {
  const values = new Map();
  return { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), removeItem: key => values.delete(key) };
}
const account = { name: 'Original name', username: 'profile-test', password: 'local-secret' };

test('profile name survives reload and login without losing latest answers or account identity', () => {
  const store = storage();
  const old = signUp(account, store);
  old.withAnswer(questions[0], true).save(store);
  const updated = saveLocalProfile(old, { name: '  Updated name  ' }, store);
  assert.equal(updated.id, old.id);
  assert.equal(updated.answerMap.snoring, true);
  assert.equal(updated.profile.username, account.username);
  assert.equal(updated.profile.password, account.password);
  assert.equal(User.load(store).profile.name, 'Updated name');
  assert.equal(logIn(account.username, account.password, store).profile.name, 'Updated name');
  assert.equal(old.profile.name, 'Original name');
});
test('profile cannot rename login, mutate another account, or succeed on a storage error', () => {
  const store = storage(); const user = signUp(account, store);
  assert.throws(() => saveLocalProfile(user, { name: 'New', username: 'changed' }, store), /Only your name/);
  assert.throws(() => saveLocalProfile(user, { name: '' }, store), /Enter a name/);
  assert.throws(() => saveLocalProfile(user, { name: 'New' }, { ...store, setItem() { throw new Error('Denied'); } }), /Could not save/);
  assert.equal(User.load(store).profile.name, account.name);
  signUp({ ...account, username: 'another' }, store);
  assert.throws(() => saveLocalProfile(user, { name: 'New' }, store), /account changed/);
});
test('cloud profiles do not send any request using local demo login or an absent session', async () => {
  let calls = 0;
  const client = createProfileClient({ baseUrl: 'https://profiles.example', fetcher: async () => { calls++; } });
  await assert.rejects(client.load(), /Secure sign-in/);
  await assert.rejects(client.save({ name: 'Test', version: 0 }), /Secure sign-in/);
  assert.equal(calls, 0);
});
const remote = { user_id: 'verified-a', username: 'verified-name', name: 'Cloud name', version: 1, updated_at: '2026-12-06T00:00:00Z' };
const session = async () => ({ subject: 'verified-a', accessToken: 'test-access-token' });
test('prepared cloud adapter sends only editable profile fields and uses access-token authorization', async () => {
  let sent;
  const client = createProfileClient({ baseUrl: 'https://profiles.example', getSession: session,
    fetcher: async (url, options) => { sent = { url, ...options }; return { ok: true, json: async () => remote }; } });
  assert.deepEqual(await client.save({ name: ' Cloud name ', version: 0 }), remote);
  assert.deepEqual(JSON.parse(sent.body), { name: 'Cloud name', version: 0 });
  assert.equal(sent.url, 'https://profiles.example/profile');
  assert.equal(sent.headers.Authorization, 'Bearer test-access-token');
  assert.equal(sent.method, 'PUT');
  await assert.rejects(client.save({ name: 'Cloud name', version: 0, password: 'local-secret' }), /Send only/);
});
test('prepared cloud adapter rejects another identity and surfaces stale edit conflicts', async () => {
  let result = { ...remote, user_id: 'someone-else' };
  let ok = true;
  const client = createProfileClient({ baseUrl: 'https://profiles.example', getSession: session,
    fetcher: async () => ({ ok, status: 409, json: async () => result }) });
  await assert.rejects(client.load(), /incompatible profile/);
  ok = false; result = { error: 'Profile changed elsewhere.' };
  await assert.rejects(client.save({ name: 'Test', version: 1 }), error => error.status === 409);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequest, request, validateAssessment, generateSuggestions } from '../src/domain/backendApi.js';

function result(id) {
  return { user_id: id, rules_version: '2.0-draft.1', questionnaire_version: 'demo2-47',
    overall: { overall_risk_level: null, observed_risk_level: 'moderate' },
    parts: [1, 2, 3, 4].map(part_id => ({ part_id, score: 0, maximum_score: 24,
      risk_level: null, status: part_id === 4 ? 'unconfigured' : 'insufficient_data', reasons: [] })) };
}
test('request contains health answers only and stable snapshot identity', async () => {
  const user = { id: 'account-a', profile: { password: 'secret', username: 'private' }, answerMap: { age: 40, snoring: true } };
  const payload = await createRequest(user);
  assert.deepEqual(Object.keys(payload).sort(), ['answers', 'questionnaire_version', 'rules_version', 'user_id']);
  assert.ok(!JSON.stringify(payload).includes('secret'));
  assert.equal(payload.user_id, (await createRequest({ ...user, answerMap: { snoring: true, age: 40 } })).user_id);
  assert.notEqual(payload.user_id, (await createRequest({ ...user, answerMap: { snoring: false, age: 40 } })).user_id);
  assert.notEqual(payload.user_id, (await createRequest({ ...user, id: 'account-b' })).user_id);
});
test('null risk stays unavailable and wrong snapshot or old contract is rejected', () => {
  assert.equal(validateAssessment(result('x'), 'x').overall.overall_risk_level, null);
  assert.throws(() => validateAssessment(result('y'), 'x'));
  assert.throws(() => validateAssessment({ overall: { risk_level: 'low' } }, 'x'));
  const invalid = result('x'); invalid.parts[3].risk_level = 'low';
  assert.throws(() => validateAssessment(invalid, 'x'));
});
test('transport serializes JSON and exposes AWS error messages', async () => {
  let options;
  await assert.rejects(request('/testSubmit', { body: { answers: { age: 40 } }, fetcher: async (_, opts) => {
    options = opts; return { ok: false, status: 500, json: async () => ({ error: 'Account verification pending' }) };
  } }), /Account verification pending/);
  assert.equal(options.headers['Content-Type'], 'text/plain');
  assert.deepEqual(JSON.parse(options.body), { answers: { age: 40 } });
});
test('ready suggestions validate assessment and check status does not start a job', async t => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push([url, options.method]);
    return { ok: true, json: async () => ({ user_id: 'x', status: 'ready', assessment: result('x'),
      wellness_suggestions: [{ title: 'Example', why: 'Synthetic', actions: ['Example action'] }] }) };
  });
  const response = await generateSuggestions({ user_id: 'x' }, new AbortController().signal, false);
  assert.equal(response.wellness_suggestions.length, 1);
  assert.equal(calls.length, 1); assert.equal(calls[0][1], 'GET');
});
test('cancelled request passes abort to fetch', async () => {
  const controller = new AbortController(); controller.abort(new Error('Changed answers'));
  await assert.rejects(request('/testSubmit', { signal: controller.signal, fetcher: async (_, opts) => {
    assert.ok(opts.signal.aborted); throw opts.signal.reason;
  } }), /Changed answers/);
});

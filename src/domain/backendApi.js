export const RULES_VERSION = '2.0-draft.1';
export const QUESTIONNAIRE_VERSION = 'demo2-47';
export const API_BASE = (import.meta.env?.VITE_HOLISTYCA_API_BASE_URL
  ?? 'https://k42eygupge.execute-api.us-east-1.amazonaws.com/beta').replace(/\/$/, '');

export function snapshotKey(user) {
  return JSON.stringify([user.id, RULES_VERSION, QUESTIONNAIRE_VERSION,
    Object.entries(user.answerMap).sort(([a], [b]) => a.localeCompare(b))]);
}

export async function createRequest(user) {
  // A per-account, per-answer-snapshot ID isolates the current Lambda's S3 key.
  // It is an evaluation identifier, not an authentication credential.
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(snapshotKey(user)));
  const id = 'eval-' + [...new Uint8Array(digest)].map(n => n.toString(16).padStart(2, '0')).join('');
  return { user_id: id, rules_version: RULES_VERSION,
    questionnaire_version: QUESTIONNAIRE_VERSION, answers: user.answerMap };
}

export function validateAssessment(value, id) {
  const risks = [null, 'low', 'moderate', 'high'];
  if (!value || value.rules_version !== RULES_VERSION || value.user_id !== id
    || value.questionnaire_version !== QUESTIONNAIRE_VERSION
    || !value.overall || !risks.includes(value.overall.overall_risk_level)
    || !risks.includes(value.overall.observed_risk_level)
    || !Array.isArray(value.parts) || value.parts.length !== 4
    || value.parts.map(p => p.part_id).sort().join(',') !== '1,2,3,4'
    || value.parts.some(p => !risks.includes(p.risk_level) || !Number.isFinite(p.score)
      || !Number.isFinite(p.maximum_score) || !Array.isArray(p.reasons))) {
    throw new Error('The API returned an incompatible assessment. Check the deployed v2 Lambda.');
  }
  const p4 = value.parts.find(p => p.part_id === 4);
  if (p4.status !== 'unconfigured' || p4.risk_level !== null) {
    throw new Error('The API returned an unsupported Part 4 classification for the draft rules.');
  }
  return value;
}

export async function request(path, { body, signal, fetcher = fetch } = {}) {
  const controller = new AbortController();
  const cancel = () => controller.abort(signal?.reason);
  if (signal?.aborted) cancel();
  signal?.addEventListener('abort', cancel, { once: true });
  const timeout = setTimeout(() => controller.abort(new Error('The API request timed out. Please retry.')), 90000);
  try {
    const response = await fetcher(API_BASE + path, {
      method: body ? 'POST' : 'GET', signal: controller.signal,
      ...(body ? { headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify(body) } : {}),
    });
    let payload;
    try { payload = await response.json(); }
    catch { throw new Error(`The API returned a non-JSON response (HTTP ${response.status}).`); }
    if (!response.ok) throw new Error(payload?.error || `API request failed (HTTP ${response.status}).`);
    return payload;
  } catch (error) {
    if (controller.signal.aborted) throw controller.signal.reason ?? error;
    throw error;
  } finally {
    clearTimeout(timeout); signal?.removeEventListener('abort', cancel);
  }
}

export async function evaluate(body, signal) {
  return validateAssessment(await request('/testSubmit', { body, signal }), body.user_id);
}

function pause(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason);
    const abort = () => { clearTimeout(timer); reject(signal.reason); };
    const timer = setTimeout(() => { signal.removeEventListener('abort', abort); resolve(); }, ms);
    signal.addEventListener('abort', abort, { once: true });
  });
}

export async function generateSuggestions(body, signal, start = true) {
  if (start) await request('/suggestions/start', { body, signal });
  const deadline = Date.now() + 240000;
  let delay = 1500;
  while (Date.now() < deadline) {
    const result = await request('/suggestions?user_id=' + encodeURIComponent(body.user_id), { signal });
    if (result.user_id !== body.user_id) throw new Error('Suggestion response belongs to a different evaluation.');
    if (result.status === 'ready') {
      validateAssessment(result.assessment, body.user_id);
      if (!Array.isArray(result.wellness_suggestions) || result.wellness_suggestions.some(s =>
        typeof s.title !== 'string' || typeof s.why !== 'string' || !Array.isArray(s.actions)
        || s.actions.some(a => typeof a !== 'string'))) throw new Error('Invalid suggestion response.');
      return result;
    }
    if (result.status === 'error') throw new Error(result.error || 'Suggestion generation failed.');
    if (result.status === 'missing') throw new Error('No saved suggestions for these answers. Choose Generate suggestions.');
    if (result.status !== 'pending') throw new Error('Unknown suggestion job status.');
    await pause(delay, signal); delay = Math.min(delay * 1.5, 8000);
  }
  throw new Error('Suggestions are still pending. Use Check status to resume without starting another job.');
}

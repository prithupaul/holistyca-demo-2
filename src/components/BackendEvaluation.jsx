import { useEffect, useRef, useState } from 'react';
import { Alert, Button, CircularProgress } from '@mui/material';
import { createRequest, evaluate, generateSuggestions, snapshotKey } from '../domain/backendApi.js';
import { EvaluationWidget } from './EvaluationWidget.jsx';
import { PARTS } from '../questions.js';

export function useBackendEvaluation(user, enabled) {
  const key = enabled ? snapshotKey(user) : '';
  const [state, setState] = useState({ key, assessment: null, suggestions: null, busy: '', error: '' });
  const controller = useRef(null);
  const current = useRef(key);
  current.current = key;
  useEffect(() => {
    controller.current?.abort(); controller.current = null;
    setState({ key, assessment: null, suggestions: null, busy: '', error: '' });
    return () => controller.current?.abort();
  }, [key]);
  async function run(action) {
    if (!enabled || !user.answers.length || controller.current) return;
    const job = new AbortController(); controller.current = job;
    const stillCurrent = () => !job.signal.aborted && current.current === key;
    setState(s => ({ ...s, key, busy: action, error: '' }));
    try {
      const body = await createRequest(user);
      if (!stillCurrent()) return;
      if (action === 'assessment') {
        const assessment = await evaluate(body, job.signal);
        if (stillCurrent()) setState(s => ({ ...s, assessment, suggestions: null }));
      } else {
        const result = await generateSuggestions(body, job.signal, action !== 'status');
        // Lambda recomputes assessment for suggestions: show that same result everywhere.
        if (stillCurrent()) setState(s => ({ ...s, assessment: result.assessment, suggestions: result.wellness_suggestions }));
      }
    } catch (error) {
      if (stillCurrent()) setState(s => ({ ...s, error: error.message || 'Unable to reach the evaluation service.' }));
    } finally {
      if (controller.current === job) controller.current = null;
      if (stillCurrent()) setState(s => ({ ...s, busy: '' }));
    }
  }
  return { ...(state.key === key ? state : { assessment: null, suggestions: null, busy: '', error: '' }),
    run, canSubmit: enabled && user.answers.length > 0 };
}

export function BackendEvaluation({ backend, detailed = false, suggestions = false }) {
  const { assessment, busy, error, canSubmit, run } = backend;
  const level = assessment?.overall.overall_risk_level;
  return <section className="backend-evaluation" aria-label={suggestions ? 'AWS suggestions' : 'AWS assessment'}>
    <h2>{suggestions ? 'Generated guidance' : 'OSA assessment'}</h2>
    <p>Evaluation using the v2 draft rules. {assessment ? 'Results match your current saved answers.' : 'Submit your current answers to request an evaluation.'}</p>
    {!canSubmit && <p>Answer a question in Chat to begin.</p>}
    <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 16 }}>
      {suggestions ? <>
        <Button variant="contained" disabled={!canSubmit || Boolean(busy)} onClick={() => run('suggestions')}>Generate suggestions</Button>
        <Button disabled={!canSubmit || Boolean(busy)} onClick={() => run('status')}>Check status</Button>
      </> : <Button variant="contained" disabled={!canSubmit || Boolean(busy)} onClick={() => run('assessment')}>
        {assessment ? 'Re-evaluate answers' : error ? 'Retry evaluation' : 'Evaluate answers'}
      </Button>}
    </div>
    {busy && <p role="status"><CircularProgress size={18} /> {busy === 'assessment' ? 'Evaluating your answers…' : 'Waiting for generated suggestions… You can use other tabs while this runs.'}</p>}
    {error && <Alert severity="error" style={{ marginBottom: 16 }}>{error}</Alert>}
    {!suggestions && <EvaluationWidget title="Overall OSA risk" value={level ?? (assessment ? 'Incomplete' : 'Not evaluated')}
      tone={level ?? 'neutral'} description={assessment
        ? `Observed risk across available sections: ${assessment.overall.observed_risk_level ?? 'not yet available'}. Part 4 thresholds remain unresolved; the assessment is incomplete.`
        : 'No AWS assessment has been received for these answers.'} />}
    {detailed && assessment && <>
      <div className="section-results">{[...assessment.parts].sort((a, b) => a.part_id - b.part_id).map(part =>
        <EvaluationWidget key={part.part_id} title={PARTS.find(p => p.id === part.part_id)?.title ?? `Part ${part.part_id}`}
          value={part.risk_level ?? (part.status === 'unconfigured' ? 'Unconfigured' : 'Insufficient data')}
          tone={part.risk_level ?? 'neutral'} description={`${part.score} scored points / ${part.maximum_score} indicators. ${part.status}.`}
          reasons={[{ items: part.reasons, empty: 'No reasons returned.' }]} />)}</div>
      <p>{assessment.disclaimer}</p>
      <details><summary>Missing inputs and rule limitations</summary>
        <p>Part 4 contains 24 indicators but its source thresholds require 25 or 30 positives. A classification is unavailable until those rules are corrected.</p>
        {assessment.data_quality?.clarification_questions?.length > 0 && <ul>
          {assessment.data_quality.clarification_questions.map((q, i) => <li key={i}>{typeof q === 'string' ? q : 'An answer needs clarification.'}</li>)}
        </ul>}
        {assessment.assumptions?.length > 0 && <p>Some draft scoring interpretations still require expert review.</p>}
      </details>
    </>}
    {suggestions && backend.suggestions?.map((item, i) => <article className="evaluation-widget" key={i}>
      <h3>{item.title}</h3><p>{item.why}</p><ul>{item.actions.map((action, j) => <li key={j}>{action}</li>)}</ul>
    </article>)}
  </section>;
}

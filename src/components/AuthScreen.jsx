import { useState } from 'react';
import { Button, TextField } from '@mui/material';
import { pocAuth, cacheCloudProfile } from '../domain/pocAuth.js';
import './auth-screen.css';
import { loadCloudAnswers } from '../domain/answersApi.js';

export function AuthScreen({ onAuthenticated, onModeChange }) {
  const [mode, setMode] = useState('login');
  const [fields, setFields] = useState({ name: '', username: '', password: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const signingUp = mode === 'signup';
  const update = key => event => setFields(previous => ({ ...previous, [key]: event.target.value }));
  async function submit(event) {
    event.preventDefault();
    setError('');
    if (busy) return;
    setBusy(true);
    try {
      const profile = await (signingUp ? pocAuth().signup(fields) : pocAuth().login(fields.username, fields.password));
      onAuthenticated(await loadCloudAnswers(cacheCloudProfile(profile)));
    } catch (failure) { setError(failure.message || 'Could not sign in. Please retry.'); }
    finally { setBusy(false); setFields(previous => ({ ...previous, password: '' })); }
  }
  return <section className="auth-page page-enter">
    <div className="eyebrow">SLEEP WELLNESS & OSA</div>
    <h1>{signingUp ? 'Start with better sleep.' : 'Welcome back to sleep wellness.'}</h1>
    <p className="auth-intro">{signingUp ? 'Create an account to explore your sleep wellness and OSA risk.' : 'Continue your sleep evaluation and explore habits that support better sleep.'}</p>
    <form className="auth-form" onSubmit={submit}>
      <p>Your account and profile are saved in AWS. Existing local demo users must sign up once.</p>
      {signingUp && <TextField label="Name" required value={fields.name} onChange={update('name')} autoComplete="name" />}
      <TextField label="Username" helperText="3–64 letters, numbers, dots, underscores or hyphens" disabled={busy} required value={fields.username} onChange={update('username')} autoComplete="username" />
      <TextField label="Password" helperText="8–128 characters" disabled={busy} type="password" required value={fields.password} onChange={update('password')} autoComplete={signingUp ? 'new-password' : 'current-password'} />
      {error && <p className="error" role="alert">{error}</p>}
      <Button type="submit" disabled={busy} variant="contained" color="secondary">{busy ? 'Please wait…' : signingUp ? 'Sign up' : 'Log in'}</Button>
      <Button type="button" disabled={busy} onClick={() => { setMode(signingUp ? 'login' : 'signup'); setError(''); onModeChange?.(); }}>{signingUp ? 'Already have an account? Log in' : 'New here? Sign up'}</Button>
    </form>
  </section>;
}

import { ANSWERS_ENABLED } from '../domain/answersApi.js';
import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, TextField, Typography } from '@mui/material';
import { createProfileClient } from '../domain/profileApi.js';
import { pocAuth, cacheCloudProfile } from '../domain/pocAuth.js';

export function UserProfile({ user, onClose, onSaved, onLoaded = () => {} }) {
  const [name, setName] = useState(user.profile.name ?? '');
  const [profile, setProfile] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [conflict, setConflict] = useState(false);
  const request = useRef(null);
  const client = () => createProfileClient({ getSession: () => {
    const session = pocAuth().session();
    return session?.subject === user.profile.cloudUserId ? session : null;
  } });
  async function load() {
    request.current?.abort();
    const job = new AbortController(); request.current = job;
    setBusy(true); setError(''); setProfile(null); setConflict(false);
    try {
      const loaded = await client().load(job.signal);
      if (job.signal.aborted) return;
      setProfile(loaded); setName(loaded.name); onLoaded(cacheCloudProfile(loaded));
    } catch (failure) { if (!job.signal.aborted) setError(failure.message); }
    finally { if (!job.signal.aborted) setBusy(false); }
  }
  useEffect(() => { load(); return () => request.current?.abort(); }, [user.profile.cloudUserId]);
  async function save(event) {
    event.preventDefault();
    if (!profile || busy || conflict) return;
    const job = new AbortController(); request.current = job; setBusy(true); setError('');
    try {
      const saved = await client().save({ name, version: profile.version }, job.signal);
      if (job.signal.aborted) return;
      setProfile(saved); onSaved(cacheCloudProfile(saved), true);
    } catch (failure) {
      if (!job.signal.aborted) { setError(failure.message); if (failure.status === 409) setConflict(true); }
    } finally { if (!job.signal.aborted) setBusy(false); }
  }
  return <Dialog open onClose={() => !busy && onClose()} maxWidth="xs" fullWidth aria-labelledby="user-profile-title" slotProps={{ paper: { sx: { backgroundColor: '#fff' } } }}>
    <DialogTitle id="user-profile-title">Your profile</DialogTitle>
    <form onSubmit={save}>
      <DialogContent><Stack spacing={3}>
        <TextField label="Name" value={name} onChange={event => setName(event.target.value)} required fullWidth disabled={busy} slotProps={{ htmlInput: { maxLength: 100 } }} />
        <TextField label="Username" value={user.profile.username ?? ''} fullWidth slotProps={{ input: { readOnly: true } }} />
        <Typography variant="body2">{ANSWERS_ENABLED ? 'Your profile and questionnaire answers are saved in AWS.' : 'Your profile is saved in AWS. Questionnaire answers remain on this device.'}</Typography>
        {busy && <Typography role="status">Updating your profile…</Typography>}
        {error && <Alert severity="error">{error}</Alert>}
        {conflict && <Alert severity="warning">Reload before saving again. Reloading replaces your unsaved name.</Alert>}
        <Button onClick={load} disabled={busy}>Reload profile</Button>
      </Stack></DialogContent>
      <DialogActions><Button onClick={onClose} disabled={busy}>Cancel</Button>
        <Button type="submit" variant="contained" disabled={busy || !profile || conflict || !name.trim() || name.trim() === profile.name}>Save profile</Button>
      </DialogActions>
    </form>
  </Dialog>;
}

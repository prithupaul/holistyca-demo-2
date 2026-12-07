import { User } from '../classes/User.js';

export function normalizeProfileName(value) {
  if (typeof value !== 'string' || !value.trim() || [...value.trim()].length > 100 || /[\u0000-\u001f\u007f]/u.test(value)) {
    throw new Error('Enter a name of 1–100 characters without control characters.');
  }
  return value.trim();
}

export function saveLocalProfile(user, fields, storage = globalThis.localStorage) {
  if (!fields || Object.keys(fields).length !== 1 || !Object.hasOwn(fields, 'name')) {
    throw new Error('Only your name can be changed here.');
  }
  const name = normalizeProfileName(fields.name);
  const current = User.load(storage);
  if (!user.profile.username || current.id !== user.id || current.profile.username !== user.profile.username) {
    throw new Error('Your signed-in account changed. Reopen your profile.');
  }
  // Use the latest stored answers, not a potentially stale dialog snapshot.
  const next = new User({ ...current, updatedAt: new Date().toISOString(), profile: { ...current.profile, name } });
  next.save(storage);
  return next;
}

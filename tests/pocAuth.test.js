import test from 'node:test';
import assert from 'node:assert/strict';
import { createAuthClient, cacheCloudProfile, SESSION_KEY } from '../src/domain/pocAuth.js';
import { User, ACCOUNTS_STORAGE_KEY, CLOUD_ACCOUNTS_STORAGE_KEY } from '../src/classes/User.js';
import { questions } from '../src/questions.js';
const memory = () => { const data = new Map(); return { getItem: k => data.get(k) ?? null, setItem: (k,v) => data.set(k,v), removeItem: k => data.delete(k) }; };
const profile = { user_id: 'server-id', username: 'demo-user', name: 'Name', version: 1, updated_at: '2026-12-06T00:00:00Z' };
const token = 'a'.repeat(43);
const response = (data, status=200) => ({ ok: status < 400, status, json: async () => data });
test('signup sends only allowed fields and persists session without passwords', async () => {
  const storage=memory(); let sent;
  const auth=createAuthClient({baseUrl:'https://api.example/beta',storage,now:()=>1000,fetcher:async(url,opts)=>{sent={url,...opts};return response({profile,access_token:token,expires_at:100});}});
  assert.deepEqual(await auth.signup({name:'Name',username:'demo-user',password:'secret-pass',user_id:'spoof'}),profile);
  assert.deepEqual(JSON.parse(sent.body),{name:'Name',username:'demo-user',password:'secret-pass'});
  assert.ok(sent.url.endsWith('/auth/signup'));
  assert.equal(auth.session().subject,'server-id');
  assert.ok(!storage.getItem(SESSION_KEY).includes('secret-pass'));
});
test('restore checks API identity; local cache cannot establish authentication', async()=>{
  const storage=memory();
  const auth=createAuthClient({baseUrl:'https://api.example',storage,now:()=>1000,fetcher:async()=>response({...profile,user_id:'other'})});
  assert.equal(await auth.restore(),null);
  storage.setItem(SESSION_KEY,JSON.stringify({accessToken:token,subject:'server-id',expiresAt:100}));
  await assert.rejects(auth.restore(),/identity mismatch/);assert.equal(auth.session(),null);
});
test('expired and revoked sessions are rejected; logout revokes before clearing',async()=>{
  const storage=memory();let request;
  storage.setItem(SESSION_KEY,JSON.stringify({accessToken:token,subject:'server-id',expiresAt:100}));
  const auth=createAuthClient({baseUrl:'https://api.example',storage,now:()=>1000,fetcher:async(url,opts)=>{request={url,opts};return response({logged_out:true});}});
  await auth.logout();assert.ok(request.url.endsWith('/auth/logout'));assert.equal(request.opts.headers.Authorization,'Bearer '+token);assert.equal(auth.session(),null);
  storage.setItem(SESSION_KEY,JSON.stringify({accessToken:token,subject:'server-id',expiresAt:1}));assert.equal(auth.session(),null);
});
test('failed logout stays retryable and unavailable AWS never falls back to local login',async()=>{
  const storage=memory();storage.setItem(SESSION_KEY,JSON.stringify({accessToken:token,subject:'server-id',expiresAt:100}));
  const auth=createAuthClient({baseUrl:'https://api.example',storage,now:()=>1000,fetcher:async()=>{throw new Error('offline');}});
  await assert.rejects(auth.logout(),/offline/);assert.ok(auth.session());
  await assert.rejects(createAuthClient({baseUrl:'',storage}).login('demo','password'),/not configured/);
});
test('cloud cache separates legacy passwords and restores answers only for server identity',()=>{
  const storage=memory();new User({profile:{username:'demo-user',name:'Legacy',password:'legacy-secret'}}).save(storage);
  const first=cacheCloudProfile(profile,storage);assert.equal(first.answers.length,0);assert.equal(first.profile.password,undefined);
  first.withAnswer(questions[0],true).save(storage);
  assert.equal(cacheCloudProfile({...profile,name:'Updated'},storage).answers.length,1);
  assert.equal(cacheCloudProfile({...profile,user_id:'different'},storage).answers.length,0);
  assert.ok(!storage.getItem(CLOUD_ACCOUNTS_STORAGE_KEY).includes('legacy-secret'));
  assert.ok(storage.getItem(ACCOUNTS_STORAGE_KEY).includes('legacy-secret'));
});

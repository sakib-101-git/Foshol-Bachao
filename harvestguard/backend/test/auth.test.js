const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const { buildTestApp, registerUser, closeAll } = require('./helpers');

after(closeAll);

test('register, log in and read the profile with a real token', async () => {
  const { api } = await buildTestApp();
  const { token, email } = await registerUser(api, 'Rahim@Example.com');
  assert.ok(token);

  const login = await api.post('/api/auth/login').send({ email: 'rahim@example.com', password: 'secret123' });
  assert.equal(login.status, 200);
  assert.equal(login.body.user.email, 'rahim@example.com');
  assert.equal(login.body.user.password, undefined, 'password hash must not leak');

  const me = await api.get('/api/auth/me').set('Authorization', `Bearer ${login.body.token}`);
  assert.equal(me.status, 200);
  assert.equal(me.body.user.email, email.toLowerCase());
});

test('rejects duplicate email, short password and wrong password', async () => {
  const { api } = await buildTestApp();
  await registerUser(api, 'karim@example.com');
  const dup = await api.post('/api/auth/register').send({ name: 'K', email: 'KARIM@example.com', password: 'secret123' });
  assert.equal(dup.status, 409);
  const short = await api.post('/api/auth/register').send({ name: 'K', email: 'k2@example.com', password: '123' });
  assert.equal(short.status, 400);
  const wrong = await api.post('/api/auth/login').send({ email: 'karim@example.com', password: 'nope-nope' });
  assert.equal(wrong.status, 401);
});

test('protected routes need a valid token', async () => {
  const { api } = await buildTestApp();
  assert.equal((await api.get('/api/batches')).status, 401);
  assert.equal((await api.get('/api/batches').set('Authorization', 'Bearer demo-token-auto-login')).status, 401);
  const forged = jwt.sign({ id: 'x', email: 'x@example.com' }, 'some-other-secret');
  assert.equal((await api.get('/api/batches').set('Authorization', `Bearer ${forged}`)).status, 401);
});

test('demo account logs in when enabled and is refused when disabled', async () => {
  const on = await buildTestApp();
  const ok = await on.api.post('/api/auth/login').send({ email: 'demo@harvestguard.com', password: 'demo123' });
  assert.equal(ok.status, 200);
  const bad = await on.api.post('/api/auth/login').send({ email: 'demo@harvestguard.com', password: 'wrong' });
  assert.equal(bad.status, 401);

  const off = await buildTestApp({ env: { ENABLE_DEMO_ACCOUNT: 'false' } });
  const refused = await off.api.post('/api/auth/login').send({ email: 'demo@harvestguard.com', password: 'demo123' });
  assert.equal(refused.status, 401);
});

const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { loadConfig } = require('../config');
const { createStore } = require('../store');
const { buildTestApp, closeAll } = require('./helpers');

after(closeAll);

test('health check reports storage and AI setup', async () => {
  const { api } = await buildTestApp();
  const res = await api.get('/api/health');
  assert.equal(res.status, 200);
  assert.equal(res.body.database, 'ok');
  assert.equal(res.body.ai.gemini, 'not configured');
});

test('CORS allows only the configured frontend', async () => {
  const { api } = await buildTestApp({ env: { FRONTEND_URL: 'https://foshol.example.com' } });
  const ok = await api.get('/api/health').set('Origin', 'https://foshol.example.com');
  assert.equal(ok.headers['access-control-allow-origin'], 'https://foshol.example.com');
  const other = await api.get('/api/health').set('Origin', 'https://evil.example.com');
  assert.equal(other.headers['access-control-allow-origin'], undefined);
  const preview = await api.get('/api/health').set('Origin', 'https://someone.vercel.app');
  assert.equal(preview.headers['access-control-allow-origin'], undefined);

  const withPreviews = await buildTestApp({ env: { FRONTEND_URL: 'https://a.example.com', ALLOW_VERCEL_PREVIEWS: 'true' } });
  const p = await withPreviews.api.get('/api/health').set('Origin', 'https://foshol-git-main.vercel.app');
  assert.equal(p.headers['access-control-allow-origin'], 'https://foshol-git-main.vercel.app');
});

test('weather falls back to sample data without an API key and lists locations', async () => {
  const { api } = await buildTestApp();
  const res = await api.get('/api/weather?upazila=Dhaka&lang=bn');
  assert.equal(res.status, 200);
  assert.equal(res.body.source, 'mock');
  assert.equal(res.body.forecast.length, 5);
  assert.ok(res.body.advisories.length > 0);
  assert.equal((await api.get('/api/weather')).status, 400);
  const locations = await api.get('/api/weather/locations');
  assert.equal(locations.body.divisions.length, 8);
});

test('production refuses to start without a database or JWT secret', () => {
  assert.throws(() => loadConfig({ NODE_ENV: 'production' }), /JWT_SECRET/);
  const config = loadConfig({ NODE_ENV: 'production', JWT_SECRET: 'x' });
  assert.throws(() => createStore(config), /DATABASE_URL/);
});

test('unknown routes return 404 and bad JSON returns 400', async () => {
  const { api } = await buildTestApp();
  assert.equal((await api.get('/api/nope')).status, 404);
  const bad = await api.post('/api/auth/login').set('Content-Type', 'application/json').send('{not json');
  assert.equal(bad.status, 400);
});

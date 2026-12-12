// Shared test setup: builds the app on an in-memory store (or Postgres when
// TEST_DATABASE_URL is set) with fake AI services, so tests never call paid APIs.
const request = require('supertest');
const { loadConfig } = require('../config');
const { createMemoryStore, createPgStore } = require('../store');
const { createApp } = require('../app');
const { createGemini } = require('../services/gemini');

const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL || '';
const openStores = [];

/** Close every store the tests opened (call from an after() hook). */
async function closeAll() {
  while (openStores.length) await openStores.pop().close();
}

/** A fetch stand-in for the Gemini API. `reply` is a function of the request body. */
function fakeGeminiFetch(reply) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ url, headers: init.headers, body });
    const out = await reply({ url, body });
    if (out && out.status && out.status >= 400) {
      return new Response(JSON.stringify({ error: { message: out.message || 'error' } }), { status: out.status });
    }
    if (url.includes(':streamGenerateContent')) {
      const chunks = Array.isArray(out) ? out : [String(out)];
      const sse = chunks
        .map((t) => `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: t }] } }] })}\n\n`)
        .join('');
      return new Response(sse, { status: 200, headers: { 'content-type': 'text/event-stream' } });
    }
    const text = typeof out === 'string' ? out : JSON.stringify(out);
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }), { status: 200 });
  };
  fetchImpl.calls = calls;
  return fetchImpl;
}

function fakeClassifier(predictions, { enabled = true } = {}) {
  const calls = [];
  return {
    enabled,
    model: 'test/plant-model',
    calls,
    async classify(buffer, opts) {
      calls.push({ size: buffer.length, opts });
      if (predictions instanceof Error) throw predictions;
      return predictions;
    },
    async warmUp() {},
  };
}

async function buildTestApp({ env = {}, geminiReply, classifier, store: givenStore } = {}) {
  const config = loadConfig({ NODE_ENV: 'test', JWT_SECRET: 'test-secret', ...env });
  config.quiet = true;
  let store = givenStore;
  if (!store) {
    store = TEST_DATABASE_URL ? createPgStore({ ...config, databaseUrl: TEST_DATABASE_URL }) : createMemoryStore();
    await store.init();
    openStores.push(store);
    if (TEST_DATABASE_URL) await store.pool.query('TRUNCATE badges, loss_events, batches, users CASCADE');
  }
  const geminiFetch = geminiReply ? fakeGeminiFetch(geminiReply) : null;
  const gemini = createGemini(
    { ...config.gemini, apiKey: geminiReply ? 'test-key' : '' },
    geminiFetch || (() => { throw new Error('Gemini should not be called'); })
  );
  const ai = { gemini, plantClassifier: classifier || fakeClassifier([], { enabled: false }) };
  const app = createApp({ config, store, ai });
  return { app, store, config, ai, geminiFetch, api: request(app) };
}

async function registerUser(api, email = `farmer${Math.random().toString(36).slice(2, 8)}@example.com`) {
  const res = await api.post('/api/auth/register').send({ name: 'Test Farmer', email, password: 'secret123' });
  if (res.status !== 201) throw new Error(`register failed: ${res.status} ${JSON.stringify(res.body)}`);
  return { token: res.body.token, user: res.body.user, email };
}

const sampleBatch = (overrides = {}) => ({
  cropType: 'Rice',
  estimatedWeightKg: 500,
  harvestDate: '2026-11-20',
  division: 'Dhaka',
  district: 'Dhaka',
  upazila: 'Savar',
  storageType: 'Open Area',
  ...overrides,
});

// 1x1 PNG
const TINY_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

module.exports = { closeAll, buildTestApp, registerUser, sampleBatch, fakeClassifier, fakeGeminiFetch, TINY_PNG, TEST_DATABASE_URL };

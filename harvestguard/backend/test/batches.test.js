const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { buildTestApp, registerUser, sampleBatch, closeAll } = require('./helpers');

after(closeAll);

const auth = (token) => ({ Authorization: `Bearer ${token}` });

test('batch create, list, update, record loss, stats and delete', async () => {
  const { api } = await buildTestApp();
  const { token } = await registerUser(api);

  const created = await api.post('/api/batches').set(auth(token)).send(sampleBatch({ estimatedWeightKg: 1200 }));
  assert.equal(created.status, 201);
  assert.deepEqual(created.body.newBadges.sort(), ['1000kg-club', 'first-harvest']);
  const id = created.body.batch.id;

  const list = await api.get('/api/batches').set(auth(token));
  assert.equal(list.body.batches.length, 1);
  assert.equal(list.body.batches[0].estimatedWeightKg, 1200);

  const moved = await api.put(`/api/batches/${id}`).set(auth(token)).send({ storageType: 'Silo' });
  assert.equal(moved.status, 200);
  assert.deepEqual(moved.body.newBadges, ['risk-mitigated']);

  const tooMuch = await api.post(`/api/batches/${id}/record-loss`).set(auth(token))
    .send({ lossWeightKg: 5000, lossDate: '2026-12-01' });
  assert.equal(tooMuch.status, 400);

  const loss = await api.post(`/api/batches/${id}/record-loss`).set(auth(token))
    .send({ lossWeightKg: 200, lossDate: '2026-12-01', lossReason: 'Rain' });
  assert.equal(loss.status, 200);
  assert.equal(loss.body.batch.totalLossKg, 200);

  const events = await api.get(`/api/batches/${id}/loss-events`).set(auth(token));
  assert.equal(events.body.lossEvents.length, 1);

  const stats = await api.get('/api/batches/stats/loss').set(auth(token));
  assert.equal(stats.body.totalHarvested, 1200);
  assert.equal(stats.body.totalLost, 200);
  assert.equal(stats.body.successRate, 83.3);

  const badges = await api.get('/api/export/badges').set(auth(token));
  assert.deepEqual(badges.body.badges.map((b) => b.key).sort(), ['1000kg-club', 'first-harvest', 'risk-mitigated']);
  assert.ok(badges.body.badges.every((b) => b.nameBn));

  assert.equal((await api.delete(`/api/batches/${id}`).set(auth(token))).status, 200);
  assert.equal((await api.get(`/api/batches/${id}`).set(auth(token))).status, 404);
});

test('rejects invalid batches', async () => {
  const { api } = await buildTestApp();
  const { token } = await registerUser(api);
  const missing = await api.post('/api/batches').set(auth(token)).send({ cropType: 'Rice' });
  assert.equal(missing.status, 400);
  const negative = await api.post('/api/batches').set(auth(token)).send(sampleBatch({ estimatedWeightKg: -5 }));
  assert.equal(negative.status, 400);
});

test("farmers only see and change their own batches", async () => {
  const { api } = await buildTestApp();
  const a = await registerUser(api);
  const b = await registerUser(api);
  const created = await api.post('/api/batches').set(auth(a.token)).send(sampleBatch());
  const id = created.body.batch.id;

  assert.equal((await api.get('/api/batches').set(auth(b.token))).body.batches.length, 0);
  assert.equal((await api.get(`/api/batches/${id}`).set(auth(b.token))).status, 404);
  assert.equal((await api.put(`/api/batches/${id}`).set(auth(b.token)).send({ notes: 'mine now' })).status, 404);
  assert.equal((await api.delete(`/api/batches/${id}`).set(auth(b.token))).status, 404);
});

test('offline sync saves new batches and never overwrites another farmer', async () => {
  const { api } = await buildTestApp();
  const a = await registerUser(api);
  const b = await registerUser(api);
  const owned = await api.post('/api/batches').set(auth(a.token)).send(sampleBatch({ notes: 'original' }));

  const sync = await api.post('/api/sync').set(auth(b.token)).send({
    unsyncedBatches: [
      { id: 'offline-1', ...sampleBatch({ cropType: 'Jute' }) },
      { id: owned.body.batch.id, ...sampleBatch({ notes: 'hijacked' }) },
      { id: 'broken', cropType: 'Rice' },
    ],
  });
  assert.equal(sync.status, 200);
  assert.deepEqual(sync.body.syncedIds, ['offline-1']);
  assert.deepEqual(sync.body.rejectedIds.sort(), ['broken', owned.body.batch.id].sort());

  const aBatch = await api.get(`/api/batches/${owned.body.batch.id}`).set(auth(a.token));
  assert.equal(aBatch.body.batch.notes, 'original');

  const bList = await api.get('/api/batches').set(auth(b.token));
  assert.deepEqual(bList.body.batches.map((x) => x.id), ['offline-1']);

  // Re-syncing the same offline batch updates it instead of duplicating it.
  await api.post('/api/sync').set(auth(b.token)).send({
    unsyncedBatches: [{ id: 'offline-1', ...sampleBatch({ cropType: 'Jute', estimatedWeightKg: 750 }) }],
  });
  const again = await api.get('/api/batches').set(auth(b.token));
  assert.equal(again.body.batches.length, 1);
  assert.equal(again.body.batches[0].estimatedWeightKg, 750);

  const badges = await api.get('/api/export/badges').set(auth(b.token));
  assert.ok(badges.body.badges.some((x) => x.key === 'sync-master'));
});

test('CSV export quotes cells and blocks spreadsheet formulas', async () => {
  const { api } = await buildTestApp();
  const { token } = await registerUser(api);
  await api.post('/api/batches').set(auth(token)).send(sampleBatch({ notes: '=HYPERLINK("x"), "quoted"' }));
  const csv = await api.get('/api/export/csv').set(auth(token));
  assert.equal(csv.status, 200);
  assert.match(csv.headers['content-type'], /text\/csv/);
  const text = csv.text.replace(/^﻿/, '');
  assert.match(text.split('\n')[0], /^ID,Crop Type/);
  assert.match(text, /"'=HYPERLINK\(""x""\), ""quoted"""/);

  const json = await api.get('/api/export/json').set(auth(token));
  assert.equal(json.body.totalBatches, 1);
});

test('risk map lists farmers without exposing who they are', async () => {
  const { api } = await buildTestApp();
  const { token, user } = await registerUser(api);
  await api.post('/api/batches').set(auth(token)).send(sampleBatch({ harvestDate: '2025-01-01' }));
  const res = await api.get('/api/users/active');
  assert.equal(res.status, 200);
  assert.equal(res.body.users.length, 1);
  const [entry] = res.body.users;
  assert.equal(entry.riskLevel, 'High');
  assert.ok(!JSON.stringify(entry).includes(user.email));
  assert.ok(!JSON.stringify(entry).includes(user.id));
});

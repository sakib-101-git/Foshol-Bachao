// Runs only when TEST_DATABASE_URL points at a Postgres database.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createPgStore, resolveSsl } = require('../store/pgStore');
const { TEST_DATABASE_URL } = require('./helpers');

test('TLS is off for local databases and on for hosted ones', () => {
  assert.equal(resolveSsl('postgres://u@localhost:5432/db'), false);
  assert.equal(resolveSsl('postgres://u@db.example.com/db?sslmode=disable'), false);
  assert.deepEqual(resolveSsl('postgres://u@ep-x.neon.tech/db?sslmode=require'), { rejectUnauthorized: false });
});

test('data survives a server restart', { skip: !TEST_DATABASE_URL && 'TEST_DATABASE_URL not set' }, async () => {
  const first = createPgStore({ databaseUrl: TEST_DATABASE_URL });
  await first.init();
  await first.pool.query('TRUNCATE badges, loss_events, batches, users CASCADE');
  await first.createUser({ id: 'u1', name: 'Rahim', email: 'rahim@example.com', passwordHash: 'hash', phone: '' });
  await first.createBatch({
    id: 'b1', userId: 'u1', cropType: 'Rice', estimatedWeightKg: 100, harvestDate: '2026-12-01',
    division: 'Dhaka', district: 'Dhaka', upazila: '', storageType: 'Silo', notes: '', status: 'active', synced: true,
  });
  await first.close();

  const second = createPgStore({ databaseUrl: TEST_DATABASE_URL });
  await second.init(); // schema is idempotent
  const user = await second.findUserByEmail('rahim@example.com');
  assert.equal(user.id, 'u1');
  const batches = await second.listBatches('u1');
  assert.equal(batches.length, 1);
  assert.equal(batches[0].estimatedWeightKg, 100);
  await assert.rejects(
    second.createUser({ id: 'u2', name: 'X', email: 'rahim@example.com', passwordHash: 'h' }),
    (err) => err.code === 'DUPLICATE_EMAIL'
  );
  await second.close();
});

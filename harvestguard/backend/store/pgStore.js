/**
 * PostgreSQL store. Used whenever DATABASE_URL is set (Neon, Supabase,
 * Render Postgres or a local server). Data survives restarts and redeploys.
 */

const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');
const { v4: uuidv4 } = require('uuid');

const SCHEMA = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');

const iso = (v) => (v instanceof Date ? v.toISOString() : v ?? null);

function toUser(r) {
  if (!r) return null;
  return {
    id: r.id,
    email: r.email,
    phone: r.phone,
    passwordHash: r.password_hash,
    name: r.name,
    preferredLanguage: r.preferred_language,
    createdAt: iso(r.created_at),
  };
}

function toBatch(r) {
  if (!r) return null;
  return {
    id: r.id,
    userId: r.user_id,
    cropType: r.crop_type,
    estimatedWeightKg: r.estimated_weight_kg,
    harvestDate: r.harvest_date,
    division: r.division,
    district: r.district,
    upazila: r.upazila,
    storageType: r.storage_type,
    notes: r.notes,
    status: r.status,
    totalLossKg: r.total_loss_kg,
    savedWeightKg: r.saved_weight_kg,
    lastLossDate: r.last_loss_date,
    synced: r.synced,
    createdAt: iso(r.created_at),
    updatedAt: iso(r.updated_at),
  };
}

function toLossEvent(r) {
  return {
    id: r.id,
    batchId: r.batch_id,
    lossWeightKg: r.loss_weight_kg,
    lossDate: r.loss_date,
    lossReason: r.loss_reason,
    notes: r.notes,
    recordedAt: iso(r.recorded_at),
  };
}

function toBadge(r) {
  return { id: r.id, userId: r.user_id, key: r.key, awardedAt: iso(r.awarded_at) };
}

// Columns a client may set on create/sync, mapped to SQL names.
const BATCH_COLUMNS = {
  cropType: 'crop_type',
  estimatedWeightKg: 'estimated_weight_kg',
  harvestDate: 'harvest_date',
  division: 'division',
  district: 'district',
  upazila: 'upazila',
  storageType: 'storage_type',
  notes: 'notes',
  status: 'status',
  totalLossKg: 'total_loss_kg',
  savedWeightKg: 'saved_weight_kg',
  lastLossDate: 'last_loss_date',
  synced: 'synced',
};

function resolveSsl(databaseUrl, explicit) {
  if (explicit !== undefined) return explicit ? { rejectUnauthorized: false } : false;
  if (/sslmode=disable/.test(databaseUrl)) return false;
  if (/localhost|127\.0\.0\.1/.test(databaseUrl)) return false;
  // Hosted Postgres (Neon, Supabase, Render) needs TLS.
  return { rejectUnauthorized: false };
}

function createPgStore({ databaseUrl, ssl, pool: injectedPool } = {}) {
  const pool =
    injectedPool ||
    new Pool({
      connectionString: databaseUrl,
      ssl: resolveSsl(databaseUrl, ssl),
      max: 5,
      idleTimeoutMillis: 30000,
    });

  const q = (text, params) => pool.query(text, params);

  const store = {
    kind: 'postgres',
    pool,

    async init() {
      await q(SCHEMA);
    },
    async close() {
      await pool.end();
    },
    async ping() {
      await q('SELECT 1');
      return true;
    },

    // Users
    async findUserByEmail(email) {
      const { rows } = await q('SELECT * FROM users WHERE email = $1', [email]);
      return toUser(rows[0]);
    },
    async findUserById(id) {
      const { rows } = await q('SELECT * FROM users WHERE id = $1', [id]);
      return toUser(rows[0]);
    },
    async createUser(user) {
      try {
        const { rows } = await q(
          `INSERT INTO users (id, email, phone, password_hash, name, preferred_language)
           VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
          [user.id, user.email, user.phone || '', user.passwordHash, user.name, user.preferredLanguage || 'bn']
        );
        return toUser(rows[0]);
      } catch (err) {
        if (err.code === '23505') {
          const dup = new Error('duplicate email');
          dup.code = 'DUPLICATE_EMAIL';
          throw dup;
        }
        throw err;
      }
    },

    // Batches
    async listBatches(userId) {
      const { rows } = await q('SELECT * FROM batches WHERE user_id = $1 ORDER BY created_at DESC', [userId]);
      return rows.map(toBatch);
    },
    async getBatch(userId, id) {
      const { rows } = await q('SELECT * FROM batches WHERE id = $1 AND user_id = $2', [id, userId]);
      return toBatch(rows[0]);
    },
    async createBatch(batch) {
      const cols = ['id', 'user_id'];
      const vals = [batch.id, batch.userId];
      for (const [key, col] of Object.entries(BATCH_COLUMNS)) {
        if (batch[key] !== undefined && batch[key] !== null) {
          cols.push(col);
          vals.push(batch[key]);
        }
      }
      if (batch.createdAt) {
        cols.push('created_at');
        vals.push(batch.createdAt);
      }
      const placeholders = vals.map((_, i) => `$${i + 1}`).join(', ');
      const { rows } = await q(`INSERT INTO batches (${cols.join(', ')}) VALUES (${placeholders}) RETURNING *`, vals);
      return toBatch(rows[0]);
    },
    async updateBatch(userId, id, fields) {
      const sets = [];
      const vals = [];
      for (const [key, value] of Object.entries(fields)) {
        const col = BATCH_COLUMNS[key];
        if (!col) continue;
        vals.push(value);
        sets.push(`${col} = $${vals.length}`);
      }
      sets.push('updated_at = now()');
      vals.push(id, userId);
      const { rows } = await q(
        `UPDATE batches SET ${sets.join(', ')} WHERE id = $${vals.length - 1} AND user_id = $${vals.length} RETURNING *`,
        vals
      );
      return toBatch(rows[0]);
    },
    async deleteBatch(userId, id) {
      const { rowCount } = await q('DELETE FROM batches WHERE id = $1 AND user_id = $2', [id, userId]);
      return rowCount > 0;
    },
    async upsertBatch(userId, batch) {
      const { rows } = await q('SELECT user_id FROM batches WHERE id = $1', [batch.id]);
      if (rows[0] && rows[0].user_id !== userId) return null;
      if (rows[0]) {
        return store.updateBatch(userId, batch.id, { ...batch, synced: true });
      }
      return store.createBatch({ ...batch, userId, synced: true });
    },

    // Loss events (one transaction so the batch totals never drift)
    async recordLoss(userId, batchId, event) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const found = await client.query(
          'SELECT * FROM batches WHERE id = $1 AND user_id = $2 FOR UPDATE',
          [batchId, userId]
        );
        if (!found.rows[0]) {
          await client.query('ROLLBACK');
          return null;
        }
        const inserted = await client.query(
          `INSERT INTO loss_events (id, batch_id, loss_weight_kg, loss_date, loss_reason, notes)
           VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
          [uuidv4(), batchId, event.lossWeightKg, event.lossDate, event.lossReason || 'Other', event.notes || '']
        );
        const updated = await client.query(
          `UPDATE batches SET
             total_loss_kg = total_loss_kg + $1,
             last_loss_date = $2,
             saved_weight_kg = estimated_weight_kg - (total_loss_kg + $1),
             status = CASE WHEN total_loss_kg + $1 >= estimated_weight_kg THEN 'completed' ELSE status END,
             updated_at = now()
           WHERE id = $3 RETURNING *`,
          [event.lossWeightKg, event.lossDate, batchId]
        );
        await client.query('COMMIT');
        return { lossEvent: toLossEvent(inserted.rows[0]), batch: toBatch(updated.rows[0]) };
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    },
    async listLossEvents(batchId) {
      const { rows } = await q('SELECT * FROM loss_events WHERE batch_id = $1 ORDER BY recorded_at', [batchId]);
      return rows.map(toLossEvent);
    },
    async countLossEvents(userId) {
      const { rows } = await q(
        `SELECT count(*)::int AS n FROM loss_events e JOIN batches b ON b.id = e.batch_id WHERE b.user_id = $1`,
        [userId]
      );
      return rows[0].n;
    },

    // Badges
    async listBadges(userId) {
      const { rows } = await q('SELECT * FROM badges WHERE user_id = $1 ORDER BY awarded_at', [userId]);
      return rows.map(toBadge);
    },
    async awardBadge(userId, key) {
      const { rowCount } = await q(
        `INSERT INTO badges (id, user_id, key) VALUES ($1, $2, $3) ON CONFLICT (user_id, key) DO NOTHING`,
        [uuidv4(), userId, key]
      );
      return rowCount > 0;
    },

    async listAllBatches() {
      const { rows } = await q('SELECT * FROM batches');
      return rows.map(toBatch);
    },
  };

  return store;
}

module.exports = { createPgStore, resolveSsl };

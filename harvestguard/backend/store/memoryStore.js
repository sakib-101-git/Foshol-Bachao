/**
 * In-memory store. Used by the test suite and for quick local runs without a
 * database. Everything is lost when the process stops.
 */

const { v4: uuidv4 } = require('uuid');

function clone(value) {
  return value == null ? value : JSON.parse(JSON.stringify(value));
}

function createMemoryStore() {
  const data = { users: [], batches: [], badges: [], lossEvents: [] };

  const store = {
    kind: 'memory',

    async init() {},
    async close() {},
    async ping() { return true; },

    // Users
    async findUserByEmail(email) {
      return clone(data.users.find((u) => u.email === email)) || null;
    },
    async findUserById(id) {
      return clone(data.users.find((u) => u.id === id)) || null;
    },
    async createUser(user) {
      if (data.users.some((u) => u.email === user.email)) {
        const err = new Error('duplicate email');
        err.code = 'DUPLICATE_EMAIL';
        throw err;
      }
      const row = { createdAt: new Date().toISOString(), ...user };
      data.users.push(row);
      return clone(row);
    },

    // Batches
    async listBatches(userId) {
      return clone(
        data.batches
          .filter((b) => b.userId === userId)
          .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
      );
    },
    async getBatch(userId, id) {
      return clone(data.batches.find((b) => b.id === id && b.userId === userId)) || null;
    },
    async createBatch(batch) {
      const now = new Date().toISOString();
      const row = {
        upazila: '',
        notes: '',
        status: 'active',
        totalLossKg: 0,
        savedWeightKg: null,
        lastLossDate: null,
        synced: true,
        createdAt: now,
        updatedAt: null,
        ...batch,
      };
      data.batches.push(row);
      return clone(row);
    },
    async updateBatch(userId, id, fields) {
      const row = data.batches.find((b) => b.id === id && b.userId === userId);
      if (!row) return null;
      Object.assign(row, fields, { updatedAt: new Date().toISOString() });
      return clone(row);
    },
    async deleteBatch(userId, id) {
      const index = data.batches.findIndex((b) => b.id === id && b.userId === userId);
      if (index === -1) return false;
      data.batches.splice(index, 1);
      data.lossEvents = data.lossEvents.filter((e) => e.batchId !== id);
      return true;
    },
    /**
     * Insert or update a batch that was created offline.
     * Returns the saved batch, or null when the id belongs to another user.
     */
    async upsertBatch(userId, batch) {
      const existing = data.batches.find((b) => b.id === batch.id);
      if (existing && existing.userId !== userId) return null;
      if (existing) {
        Object.assign(existing, batch, { userId, synced: true, updatedAt: new Date().toISOString() });
        return clone(existing);
      }
      return store.createBatch({ ...batch, userId, synced: true });
    },

    // Loss events
    async recordLoss(userId, batchId, event) {
      const row = data.batches.find((b) => b.id === batchId && b.userId === userId);
      if (!row) return null;
      const lossEvent = { id: uuidv4(), batchId, recordedAt: new Date().toISOString(), ...event };
      data.lossEvents.push(lossEvent);
      row.totalLossKg = (row.totalLossKg || 0) + event.lossWeightKg;
      row.lastLossDate = event.lossDate;
      row.savedWeightKg = row.estimatedWeightKg - row.totalLossKg;
      if (row.totalLossKg >= row.estimatedWeightKg) row.status = 'completed';
      row.updatedAt = new Date().toISOString();
      return { lossEvent: clone(lossEvent), batch: clone(row) };
    },
    async listLossEvents(batchId) {
      return clone(data.lossEvents.filter((e) => e.batchId === batchId));
    },
    async countLossEvents(userId) {
      const ids = new Set(data.batches.filter((b) => b.userId === userId).map((b) => b.id));
      return data.lossEvents.filter((e) => ids.has(e.batchId)).length;
    },

    // Badges
    async listBadges(userId) {
      return clone(data.badges.filter((b) => b.userId === userId));
    },
    async awardBadge(userId, key) {
      if (data.badges.some((b) => b.userId === userId && b.key === key)) return false;
      data.badges.push({ id: uuidv4(), userId, key, awardedAt: new Date().toISOString() });
      return true;
    },

    // Community risk map
    async listAllBatches() {
      return clone(data.batches);
    },
  };

  return store;
}

module.exports = { createMemoryStore };

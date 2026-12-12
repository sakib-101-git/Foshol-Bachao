// Crop batch routes: CRUD, loss tracking, offline sync
const express = require('express');
const { v4: uuidv4 } = require('uuid');
const { checkBatchBadges } = require('../services/badges');

const STATUSES = ['active', 'completed', 'sold'];
const SYNC_FIELDS = ['cropType', 'estimatedWeightKg', 'harvestDate', 'division', 'district', 'upazila',
  'storageType', 'notes', 'status', 'createdAt'];

function positiveNumber(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function serverError(res, label, err) {
  console.error(`${label}:`, err);
  res.status(500).json({ error: 'Server error', errorBn: 'সার্ভার ত্রুটি' });
}

module.exports = function batchRoutes({ store, auth }) {
  const router = express.Router();
  router.use(auth.authMiddleware);

  router.get('/', async (req, res) => {
    try {
      res.json({ batches: await store.listBatches(req.user.id) });
    } catch (err) {
      serverError(res, 'Get batches error', err);
    }
  });

  // Defined before "/:id" so "stats" is not read as an id.
  router.get('/stats/loss', async (req, res) => {
    try {
      const batches = await store.listBatches(req.user.id);
      const totalHarvested = batches.reduce((sum, b) => sum + (b.estimatedWeightKg || 0), 0);
      const totalLost = batches.reduce((sum, b) => sum + (b.totalLossKg || 0), 0);
      const totalSaved = totalHarvested - totalLost;
      res.json({
        totalHarvested,
        totalLost,
        totalSaved,
        successRate: totalHarvested > 0 ? Number(((totalSaved / totalHarvested) * 100).toFixed(1)) : 100,
        lossEventsCount: await store.countLossEvents(req.user.id),
        batchesCount: batches.length,
        activeBatches: batches.filter((b) => b.status === 'active').length,
      });
    } catch (err) {
      serverError(res, 'Get loss stats error', err);
    }
  });

  router.get('/:id', async (req, res) => {
    try {
      const batch = await store.getBatch(req.user.id, req.params.id);
      if (!batch) return res.status(404).json({ error: 'Batch not found', errorBn: 'ব্যাচ পাওয়া যায়নি' });
      res.json({ batch });
    } catch (err) {
      serverError(res, 'Get batch error', err);
    }
  });

  router.post('/', async (req, res) => {
    try {
      const { cropType, estimatedWeightKg, harvestDate, division, district, upazila, storageType, notes = '' } =
        req.body || {};
      const weight = positiveNumber(estimatedWeightKg);
      if (!cropType || !weight || !harvestDate || !division || !district || !storageType) {
        return res.status(400).json({ error: 'Missing required fields', errorBn: 'প্রয়োজনীয় তথ্য অনুপস্থিত' });
      }
      const batch = await store.createBatch({
        id: uuidv4(),
        userId: req.user.id,
        cropType,
        estimatedWeightKg: weight,
        harvestDate,
        division,
        district,
        upazila: upazila || '',
        storageType,
        notes: String(notes || ''),
        status: 'active',
        synced: true,
      });
      const newBadges = await checkBatchBadges(store, req.user.id);
      res.status(201).json({
        message: 'Batch created successfully',
        messageBn: 'ব্যাচ সফলভাবে তৈরি হয়েছে',
        batch,
        newBadges,
      });
    } catch (err) {
      serverError(res, 'Create batch error', err);
    }
  });

  router.put('/:id', async (req, res) => {
    try {
      const existing = await store.getBatch(req.user.id, req.params.id);
      if (!existing) return res.status(404).json({ error: 'Batch not found', errorBn: 'ব্যাচ পাওয়া যায়নি' });

      const updates = {};
      if (req.body.estimatedWeightKg !== undefined) {
        const weight = positiveNumber(req.body.estimatedWeightKg);
        if (!weight) return res.status(400).json({ error: 'Weight must be a positive number' });
        updates.estimatedWeightKg = weight;
      }
      if (req.body.storageType !== undefined) updates.storageType = String(req.body.storageType);
      if (req.body.notes !== undefined) updates.notes = String(req.body.notes);
      if (req.body.status !== undefined) {
        if (!STATUSES.includes(req.body.status)) return res.status(400).json({ error: 'Invalid status' });
        updates.status = req.body.status;
      }
      const batch = await store.updateBatch(req.user.id, req.params.id, updates);

      // Moving a batch out of open-area storage counts as acting on a risk.
      const newBadges = [];
      if (existing.storageType === 'Open Area' && updates.storageType && updates.storageType !== 'Open Area') {
        if (await store.awardBadge(req.user.id, 'risk-mitigated')) newBadges.push('risk-mitigated');
      }
      res.json({ message: 'Batch updated', messageBn: 'ব্যাচ আপডেট হয়েছে', batch, newBadges });
    } catch (err) {
      serverError(res, 'Update batch error', err);
    }
  });

  router.post('/:id/record-loss', async (req, res) => {
    try {
      const batch = await store.getBatch(req.user.id, req.params.id);
      if (!batch) return res.status(404).json({ error: 'Batch not found', errorBn: 'ব্যাচ পাওয়া যায়নি' });

      const { lossWeightKg, lossDate, lossReason, notes } = req.body || {};
      const lossWeight = positiveNumber(lossWeightKg);
      if (!lossWeight || !lossDate) {
        return res.status(400).json({ error: 'Loss weight and date required', errorBn: 'ক্ষতি ওজন এবং তারিখ প্রয়োজন' });
      }
      if ((batch.totalLossKg || 0) + lossWeight > batch.estimatedWeightKg) {
        return res.status(400).json({
          error: 'Loss cannot exceed estimated weight',
          errorBn: 'ক্ষতি আনুমানিক ওজনের চেয়ে বেশি হতে পারে না',
        });
      }
      const result = await store.recordLoss(req.user.id, req.params.id, {
        lossWeightKg: lossWeight,
        lossDate,
        lossReason: lossReason || 'Other',
        notes: notes || '',
      });
      res.json({ message: 'Loss recorded', messageBn: 'ক্ষতি রেকর্ড করা হয়েছে', ...result });
    } catch (err) {
      serverError(res, 'Record loss error', err);
    }
  });

  router.get('/:id/loss-events', async (req, res) => {
    try {
      const batch = await store.getBatch(req.user.id, req.params.id);
      if (!batch) return res.status(404).json({ error: 'Batch not found', errorBn: 'ব্যাচ পাওয়া যায়নি' });
      res.json({ lossEvents: await store.listLossEvents(req.params.id) });
    } catch (err) {
      serverError(res, 'Get loss events error', err);
    }
  });

  router.delete('/:id', async (req, res) => {
    try {
      const deleted = await store.deleteBatch(req.user.id, req.params.id);
      if (!deleted) return res.status(404).json({ error: 'Batch not found', errorBn: 'ব্যাচ পাওয়া যায়নি' });
      res.json({ message: 'Batch deleted', messageBn: 'ব্যাচ মুছে ফেলা হয়েছে' });
    } catch (err) {
      serverError(res, 'Delete batch error', err);
    }
  });

  return router;
};

/**
 * POST /api/sync: saves batches created while offline.
 * A batch id that belongs to another user is skipped, never overwritten.
 */
module.exports.syncHandler = function syncHandler({ store }) {
  return async (req, res) => {
    try {
      const { unsyncedBatches = [] } = req.body || {};
      if (!Array.isArray(unsyncedBatches)) return res.status(400).json({ error: 'unsyncedBatches must be a list' });

      const syncedIds = [];
      const rejectedIds = [];
      for (const raw of unsyncedBatches.slice(0, 200)) {
        const weight = positiveNumber(raw?.estimatedWeightKg);
        if (!raw || !raw.id || !raw.cropType || !weight || !raw.harvestDate || !raw.division || !raw.district || !raw.storageType) {
          if (raw?.id) rejectedIds.push(raw.id);
          continue;
        }
        const batch = { id: String(raw.id) };
        for (const field of SYNC_FIELDS) if (raw[field] !== undefined) batch[field] = raw[field];
        batch.estimatedWeightKg = weight;
        if (!STATUSES.includes(batch.status)) batch.status = 'active';
        const saved = await store.upsertBatch(req.user.id, batch);
        (saved ? syncedIds : rejectedIds).push(batch.id);
      }

      if (syncedIds.length > 0) {
        await store.awardBadge(req.user.id, 'sync-master');
        await checkBatchBadges(store, req.user.id);
      }
      res.json({ message: 'Sync successful', messageBn: 'সিঙ্ক সফল', syncedIds, rejectedIds });
    } catch (err) {
      serverError(res, 'Sync error', err);
    }
  };
};

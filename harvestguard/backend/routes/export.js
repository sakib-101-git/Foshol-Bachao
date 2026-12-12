// Export routes: JSON and CSV export of a farmer's batches, plus earned badges
const express = require('express');
const { BADGE_DEFINITIONS } = require('../services/badges');

const EXPORT_FIELDS = ['id', 'cropType', 'estimatedWeightKg', 'harvestDate', 'division', 'district', 'upazila',
  'storageType', 'status', 'totalLossKg', 'notes', 'createdAt'];
const CSV_HEADERS = ['ID', 'Crop Type', 'Weight (kg)', 'Harvest Date', 'Division', 'District', 'Upazila',
  'Storage Type', 'Status', 'Loss (kg)', 'Notes', 'Created At'];

/** Quotes a CSV cell and stops spreadsheet apps from running it as a formula. */
function csvCell(value) {
  let text = value === undefined || value === null ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(text) && !/^-?\d+(\.\d+)?$/.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) || text !== String(value ?? '') ? `"${text.replace(/"/g, '""')}"` : text;
}

module.exports = function exportRoutes({ store, auth }) {
  const router = express.Router();
  router.use(auth.authMiddleware);

  router.get('/json', async (req, res) => {
    try {
      const [batches, user] = await Promise.all([store.listBatches(req.user.id), store.findUserById(req.user.id)]);
      res.setHeader('Content-Disposition', `attachment; filename=harvestguard-export-${Date.now()}.json`);
      res.json({
        exportDate: new Date().toISOString(),
        farmer: user ? { name: user.name, email: user.email, phone: user.phone || '' } : null,
        totalBatches: batches.length,
        batches: batches.map((b) => Object.fromEntries(EXPORT_FIELDS.map((f) => [f, b[f] ?? null]))),
      });
    } catch (err) {
      console.error('Export JSON error:', err);
      res.status(500).json({ error: 'Export failed' });
    }
  });

  router.get('/csv', async (req, res) => {
    try {
      const batches = await store.listBatches(req.user.id);
      const lines = [CSV_HEADERS.join(','), ...batches.map((b) => EXPORT_FIELDS.map((f) => csvCell(b[f])).join(','))];
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename=harvestguard-export-${Date.now()}.csv`);
      res.send(`﻿${lines.join('\n')}`);
    } catch (err) {
      console.error('Export CSV error:', err);
      res.status(500).json({ error: 'Export failed' });
    }
  });

  router.get('/badges', async (req, res) => {
    try {
      const badges = await store.listBadges(req.user.id);
      res.json({ badges: badges.map((b) => ({ ...b, ...(BADGE_DEFINITIONS[b.key] || {}) })) });
    } catch (err) {
      console.error('Get badges error:', err);
      res.status(500).json({ error: 'Failed to get badges' });
    }
  });

  return router;
};

module.exports.csvCell = csvCell;

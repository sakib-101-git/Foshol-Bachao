// Downloads and runs the real Hugging Face scanner model (about 9 MB).
// Skipped unless RUN_HF_MODEL_TEST=1, because it needs internet access to
// huggingface.co. CI runs it on every push.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const os = require('os');
const path = require('path');
const { loadConfig } = require('../config');
const { createPlantClassifier } = require('../services/plantClassifier');
const { resultFromLabel } = require('../data/diseases');

test('the default scanner model loads and classifies a leaf image', {
  skip: process.env.RUN_HF_MODEL_TEST !== '1' && 'set RUN_HF_MODEL_TEST=1 to download and run the model',
  timeout: 180000,
}, async () => {
  const sharp = require('sharp');
  // A plain green square with brown spots stands in for a leaf photo.
  const spots = Array.from({ length: 12 }, (_, i) =>
    `<circle cx="${30 + (i % 4) * 55}" cy="${40 + Math.floor(i / 4) * 70}" r="9" fill="#6b4a1f"/>`).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="224" height="224"><rect width="224" height="224" fill="#3f8f3a"/>${spots}</svg>`;
  const image = await sharp(Buffer.from(svg)).jpeg().toBuffer();

  const { hf } = loadConfig({ HF_CACHE_DIR: path.join(os.tmpdir(), 'hg-hf-test-cache') });
  const classifier = createPlantClassifier(hf);
  const predictions = await classifier.classify(image, { topk: 5 });

  assert.equal(predictions.length, 5);
  for (const p of predictions) {
    assert.equal(typeof p.label, 'string');
    assert.ok(p.score >= 0 && p.score <= 1);
  }
  const result = resultFromLabel(predictions);
  assert.ok(['healthy', 'diseased', 'warning'].includes(result.status));
  assert.ok(result.diseaseNameBn);
  console.log('Model top prediction:', predictions[0]);
});

// HarvestGuard backend entry point
require('dotenv').config();

const { loadConfig } = require('./config');
const { createStore } = require('./store');
const { createApp } = require('./app');
const { createGemini } = require('./services/gemini');
const { createPlantClassifier } = require('./services/plantClassifier');

async function main() {
  const config = loadConfig();
  const store = createStore(config);
  await store.init();

  const ai = {
    gemini: createGemini(config.gemini),
    plantClassifier: createPlantClassifier(config.hf),
  };
  if (!ai.gemini.configured) {
    console.warn('GEMINI_API_KEY is not set: pest identification and the voice assistant will be unavailable.');
  }

  const app = createApp({ config, store, ai });
  const server = app.listen(config.port, () => {
    console.log(`HarvestGuard API listening on port ${config.port} (storage: ${store.kind})`);
    // Download the scanner model in the background so the first scan is fast.
    if (process.env.HF_WARMUP !== 'false') {
      ai.plantClassifier.warmUp().catch((err) => console.warn('Scanner model warm-up failed:', err.message));
    }
  });

  const shutdown = async (signal) => {
    console.log(`${signal} received, shutting down`);
    server.close();
    await store.close().catch(() => {});
    process.exit(0);
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

main().catch((err) => {
  console.error('Failed to start server:', err.message);
  process.exit(1);
});

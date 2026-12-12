const { createMemoryStore } = require('./memoryStore');
const { createPgStore } = require('./pgStore');

/**
 * Pick the store from config: Postgres when DATABASE_URL is set,
 * otherwise an in-memory store (development and tests only).
 */
function createStore(config) {
  if (config.databaseUrl) {
    return createPgStore({ databaseUrl: config.databaseUrl, ssl: config.databaseSsl });
  }
  if (config.isProduction) {
    throw new Error('DATABASE_URL must be set when NODE_ENV=production (data would be lost on restart)');
  }
  console.warn('⚠️  DATABASE_URL not set: using an in-memory store. Data is lost when the server stops.');
  return createMemoryStore();
}

module.exports = { createStore, createMemoryStore, createPgStore };

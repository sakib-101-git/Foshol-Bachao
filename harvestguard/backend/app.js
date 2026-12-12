/**
 * Builds the Express app from its dependencies so tests can run it
 * against an in-memory store and fake AI services.
 */
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const { createAuth } = require('./utils/jwt');

function corsOptions(config) {
  return {
    origin(origin, callback) {
      // Requests with no Origin header (curl, mobile apps, server-to-server) are allowed.
      if (!origin) return callback(null, true);
      if (config.allowedOrigins.includes(origin)) return callback(null, true);
      if (config.allowVercelPreviews && /^https:\/\/[a-z0-9-]+\.vercel\.app$/i.test(origin)) {
        return callback(null, true);
      }
      return callback(null, false);
    },
  };
}

function createApp({ config, store, ai }) {
  const auth = createAuth(config);
  const deps = { config, store, ai, auth };
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.use(cors(corsOptions(config)));
  app.use(express.json({ limit: '10mb' }));

  if (!config.quiet) {
    app.use((req, res, next) => {
      console.log(`${new Date().toISOString()} ${req.method} ${req.path}`);
      next();
    });
  }

  app.get('/api/health', async (req, res) => {
    let database = 'ok';
    try {
      await store.ping();
    } catch (err) {
      database = 'unreachable';
    }
    res.status(database === 'ok' ? 200 : 503).json({
      status: database === 'ok' ? 'ok' : 'degraded',
      database,
      storage: store.kind,
      ai: {
        gemini: ai.gemini.configured ? ai.gemini.model : 'not configured',
        scannerModel: ai.plantClassifier.enabled ? ai.plantClassifier.model : 'off',
      },
      timestamp: new Date().toISOString(),
    });
  });

  app.use('/api/auth', require('./routes/auth')(deps));
  app.use('/api/batches', require('./routes/batches')(deps));
  app.post('/api/sync', auth.authMiddleware, require('./routes/batches').syncHandler(deps));
  app.use('/api/weather', require('./routes/weather')(deps));
  app.use('/api/export', require('./routes/export')(deps));
  app.use('/api/scanner', require('./routes/scanner')(deps));
  app.use('/api/pest', require('./routes/pest')(deps));
  app.use('/api/voice', require('./routes/voice')(deps));
  app.use('/api/users', require('./routes/users')(deps));

  app.get('/favicon.ico', (req, res) => res.status(204).end());

  app.use((req, res) => res.status(404).json({ error: 'Not found' }));

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err.type === 'entity.too.large') {
      return res.status(413).json({ error: 'Request too large', errorBn: 'ফাইলটি অনেক বড়' });
    }
    if (err.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'Invalid JSON' });
    }
    console.error('Server error:', err);
    return res.status(500).json({ error: 'Internal server error' });
  });

  return app;
}

module.exports = { createApp, corsOptions };

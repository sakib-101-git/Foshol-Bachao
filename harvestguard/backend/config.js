/**
 * Central configuration read from environment variables.
 * Call loadConfig() once at start-up; tests pass their own overrides.
 */

const DEV_JWT_SECRET = 'harvestguard-dev-secret-change-me';

function splitList(value) {
  return (value || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function loadConfig(env = process.env) {
  const nodeEnv = env.NODE_ENV || 'development';
  const isProduction = nodeEnv === 'production';

  const config = {
    nodeEnv,
    isProduction,
    port: Number(env.PORT) || 3001,
    databaseUrl: env.DATABASE_URL || '',
    databaseSsl: env.DATABASE_SSL ? env.DATABASE_SSL !== 'false' : undefined,
    jwtSecret: env.JWT_SECRET || '',
    jwtExpiresIn: env.JWT_EXPIRES_IN || '7d',
    allowedOrigins: splitList(env.FRONTEND_URL),
    allowVercelPreviews: env.ALLOW_VERCEL_PREVIEWS === 'true',
    enableDemoAccount: env.ENABLE_DEMO_ACCOUNT !== 'false',
    openWeatherApiKey: env.OPENWEATHER_API_KEY || '',
    gemini: {
      apiKey: env.GEMINI_API_KEY || '',
      model: env.GEMINI_MODEL || 'gemini-2.5-flash',
      baseUrl: env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com/v1beta',
    },
    hf: {
      // Hugging Face model used by the crop scanner. Runs inside the backend with
      // Transformers.js, so no paid API is needed. Set HF_SCANNER_MODEL=off to disable.
      scannerModel: env.HF_SCANNER_MODEL || 'onnx-community/mobilenet_v2_1.0_224-plant-disease-identification-ONNX',
      token: env.HF_TOKEN || '',
      cacheDir: env.HF_CACHE_DIR || '',
    },
    kindwise: {
      // Optional paid fallbacks kept from the hackathon build.
      plantKey: env.KINDWISE_API_KEY_PLANT || '',
      insectKey: env.KINDWISE_API_KEY_INSECT || '',
    },
  };

  if (!config.jwtSecret) {
    if (isProduction) {
      throw new Error('JWT_SECRET must be set when NODE_ENV=production');
    }
    config.jwtSecret = DEV_JWT_SECRET;
  }

  if (config.allowedOrigins.length === 0) {
    config.allowedOrigins = ['http://localhost:5173', 'http://127.0.0.1:5173'];
  }

  return config;
}

module.exports = { loadConfig };

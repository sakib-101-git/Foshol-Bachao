# HarvestGuard (Foshol Bachao): notes for coding agents

EDU HackFest 2025 project. React (Vite) frontend + Express/PostgreSQL backend.
Goal: help Bangladeshi farmers reduce post-harvest food loss. Everything user-facing is bilingual (Bangla/English).

## Layout

```
harvestguard/
  backend/
    index.js          start-up: config, store, AI services, listen
    app.js            createApp({ config, store, ai }): middleware and routes
    config.js         every environment variable, in one place
    store/            pgStore (Postgres) and memoryStore (dev/tests), same async interface; schema.sql
    services/         gemini.js (REST client), plantClassifier.js (HF model via Transformers.js), badges.js
    routes/           one factory per area, each takes { store, auth, ai, config }
    data/             disease and pest dictionaries (Bangla names and advice), locations
    test/             node:test + supertest; fake Gemini fetch and fake classifier
  frontend/
    src/utils/api.js  the only place that knows the backend address and the login token
```

## Commands

```bash
cd harvestguard/backend && npm install && npm run dev   # port 3001
cd harvestguard/backend && npm test                     # add TEST_DATABASE_URL=... for Postgres
cd harvestguard/frontend && npm install && npm run dev  # port 5173
cd harvestguard/frontend && npm run lint && npm run build
```

## Rules

- Keep secrets in environment variables only. Never commit a key; see `.env.example` in each app.
- Every batch, badge and loss query is scoped to `req.user.id`. Sync must never overwrite another user's batch.
- New backend code goes through the store interface, never straight to SQL from a route.
- Frontend API calls go through `src/utils/api.js` (it adds the token and handles expired logins).
- Gemini calls go through `services/gemini.js` (key in a header, JSON schema for structured answers).
- Add or update a test in `backend/test/` with each backend change.

## Deploy

See README.md. Backend on Render (`render.yaml` at the repo root), database on any Postgres host, frontend on Vercel with `VITE_API_BASE`.

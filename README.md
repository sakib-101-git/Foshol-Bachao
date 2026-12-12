# HarvestGuard (ফসল বাঁচাও)

EDU HackFest 2025: helping Bangladeshi farmers cut post-harvest food loss. Bilingual (Bangla and English).

## Stack

- **Frontend:** React 18 + Vite (port 5173), deployed on Vercel
- **Backend:** Express (port 3001) with PostgreSQL, deployed on Render
- **AI:**
  - Crop scanner: a Hugging Face plant disease model ([onnx-community/mobilenet_v2_1.0_224-plant-disease-identification-ONNX](https://huggingface.co/onnx-community/mobilenet_v2_1.0_224-plant-disease-identification-ONNX), PlantVillage, 38 classes) run inside the backend with Transformers.js. No key or paid API. For crops it wasn't trained on (rice, jute, wheat...), or when it is unsure, the backend asks Gemini Vision.
  - Pest identifier and voice assistant: Gemini (`gemini-2.5-flash` by default, set `GEMINI_MODEL` to change it), with curated Bangla advice for common Bangladeshi pests.
  - Weather: OpenWeatherMap, with sample data when no key is set.

## Run it locally

### 1. Backend

```bash
cd harvestguard/backend
cp .env.example .env      # fill in GEMINI_API_KEY at least
npm install
npm run dev               # http://localhost:3001/api/health
```

Without `DATABASE_URL` the backend uses an in-memory store, so data is lost when it stops. To keep data locally, point `DATABASE_URL` at any Postgres database; the tables are created on start.

Demo login: `demo@harvestguard.com` / `demo123` (turn off with `ENABLE_DEMO_ACCOUNT=false`).

### 2. Frontend

```bash
cd harvestguard/frontend
npm install
npm run dev               # http://localhost:5173
```

The frontend calls `http://localhost:3001/api` in development. Set `VITE_API_BASE` to use another backend.

### Tests

```bash
cd harvestguard/backend
npm test                                                   # in-memory store, fake AI
TEST_DATABASE_URL=postgres://... npm test                  # also runs against Postgres
RUN_HF_MODEL_TEST=1 npm test                               # also downloads and runs the real scanner model
```

CI (`.github/workflows/ci.yml`) runs all of these on every push and pull request, plus frontend lint and build.

## Deploy

### Database

Create a free Postgres database (for example on [Neon](https://neon.tech)) and copy its connection string.

### Backend on Render

Use **New > Blueprint** with this repository (`render.yaml` is at the root), or create a Node web service with root directory `harvestguard/backend`, build command `npm install --omit=dev` and start command `npm start`. Set:

| Variable | Value |
| --- | --- |
| `DATABASE_URL` | the Postgres connection string (required) |
| `JWT_SECRET` | a long random string (required; the Blueprint generates one) |
| `GEMINI_API_KEY` | key from [Google AI Studio](https://aistudio.google.com/apikey) |
| `OPENWEATHER_API_KEY` | key from [OpenWeatherMap](https://openweathermap.org/api) (optional) |
| `FRONTEND_URL` | the Vercel site address, e.g. `https://foshol-bachao.vercel.app` |
| `NODE_ENV` | `production` |

The server refuses to start in production without `DATABASE_URL` and `JWT_SECRET`. `/api/health` reports the database and AI setup.

### Frontend on Vercel

Project root `harvestguard/frontend`, framework Vite. Set `VITE_API_BASE` to the backend address plus `/api`, e.g. `https://foshol-bachao-api.onrender.com/api`, then redeploy.

## Features

- A1: Bilingual landing page (Bangla/English)
- A2: Farmer registration and login, crop batch management with offline sync
- A3: Weather forecast with Bangla advisories
- A4: Risk prediction and ETCL calculation
- A5: Crop health scanner (Hugging Face model, Gemini Vision fallback)
- B1: Local risk map (Leaflet)
- B2: Smart alerts with simulated SMS
- B3: Pest identifier (Gemini Vision + curated Bangla advice)
- B4: Voice assistant with streaming Gemini replies and text-to-speech
- Badges, loss tracking, CSV/JSON/PDF export

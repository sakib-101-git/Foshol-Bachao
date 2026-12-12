-- HarvestGuard schema. Applied automatically on start-up; every statement is idempotent.

CREATE TABLE IF NOT EXISTS users (
  id                 TEXT PRIMARY KEY,
  email              TEXT NOT NULL UNIQUE,
  phone              TEXT NOT NULL DEFAULT '',
  password_hash      TEXT NOT NULL,
  name               TEXT NOT NULL,
  preferred_language TEXT NOT NULL DEFAULT 'bn',
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS batches (
  id                  TEXT PRIMARY KEY,
  user_id             TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  crop_type           TEXT NOT NULL,
  estimated_weight_kg DOUBLE PRECISION NOT NULL,
  harvest_date        TEXT NOT NULL,
  division            TEXT NOT NULL,
  district            TEXT NOT NULL,
  upazila             TEXT NOT NULL DEFAULT '',
  storage_type        TEXT NOT NULL,
  notes               TEXT NOT NULL DEFAULT '',
  status              TEXT NOT NULL DEFAULT 'active',
  total_loss_kg       DOUBLE PRECISION NOT NULL DEFAULT 0,
  saved_weight_kg     DOUBLE PRECISION,
  last_loss_date      TEXT,
  synced              BOOLEAN NOT NULL DEFAULT true,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS batches_user_id_idx ON batches(user_id);

CREATE TABLE IF NOT EXISTS loss_events (
  id             TEXT PRIMARY KEY,
  batch_id       TEXT NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
  loss_weight_kg DOUBLE PRECISION NOT NULL,
  loss_date      TEXT NOT NULL,
  loss_reason    TEXT NOT NULL DEFAULT 'Other',
  notes          TEXT NOT NULL DEFAULT '',
  recorded_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS loss_events_batch_id_idx ON loss_events(batch_id);

CREATE TABLE IF NOT EXISTS badges (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  key        TEXT NOT NULL,
  awarded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, key)
);

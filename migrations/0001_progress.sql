CREATE TABLE IF NOT EXISTS progress (
  id TEXT PRIMARY KEY,           -- SHA-256 of the sync key
  version INTEGER NOT NULL,
  state TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

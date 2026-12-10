CREATE TABLE graveyards (
  address        TEXT PRIMARY KEY,
  family         TEXT NOT NULL,
  result         JSONB NOT NULL,
  tokens_count   INTEGER NOT NULL DEFAULT 0,
  dead_count     INTEGER NOT NULL DEFAULT 0,
  survival_rate  NUMERIC NOT NULL DEFAULT 0,
  lost_usd       NUMERIC NOT NULL DEFAULT 0,
  persona        TEXT,
  listed         BOOLEAN NOT NULL DEFAULT TRUE,
  views          INTEGER NOT NULL DEFAULT 1,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX graveyards_lost_idx ON graveyards (lost_usd DESC) WHERE listed;
CREATE INDEX graveyards_dead_idx ON graveyards (dead_count DESC) WHERE listed;

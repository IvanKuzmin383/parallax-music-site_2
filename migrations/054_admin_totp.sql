-- Одна административная учётная запись. Секрет и сами коды остаются вне БД.
CREATE TABLE IF NOT EXISTS admin_totp_state (
  singleton BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (singleton),
  last_step BIGINT NOT NULL DEFAULT -1,
  attempts INTEGER NOT NULL DEFAULT 0,
  window_started_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO admin_totp_state (singleton) VALUES (TRUE)
ON CONFLICT (singleton) DO NOTHING;

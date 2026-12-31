-- Замена, расход и истечение кода не должны сбрасывать часовой лимит.
CREATE TABLE IF NOT EXISTS email_verification_sends (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT statement_timestamp()
);
CREATE INDEX IF NOT EXISTS idx_email_verification_sends_email_time
  ON email_verification_sends(email, created_at);
CREATE INDEX IF NOT EXISTS idx_email_verification_sends_time
  ON email_verification_sends(created_at);

INSERT INTO email_verification_sends (id, email, created_at)
  SELECT id, LOWER(TRIM(email)), created_at FROM email_verification_codes
  WHERE created_at > statement_timestamp() - INTERVAL '1 hour'
  ON CONFLICT (id) DO NOTHING;

-- Срок уже существует только у upload_drafts. Не вводим его для новых releases.
ALTER TABLE upload_drafts ADD COLUMN IF NOT EXISTS reminded_for TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS notification_outbox (
  id TEXT PRIMARY KEY,
  channel TEXT NOT NULL CHECK (channel IN ('staff_telegram','artist_telegram','email')),
  user_id TEXT REFERENCES cabinet_users(id) ON DELETE CASCADE,
  notification_id TEXT REFERENCES cabinet_notifications(id) ON DELETE CASCADE,
  announcement_id TEXT REFERENCES cabinet_announcements(id) ON DELETE CASCADE,
  payload JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT NOW() + INTERVAL '24 hours',
  available_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  attempts INTEGER NOT NULL DEFAULT 0,
  lease TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','sent','failed','skipped')),
  finished_at TIMESTAMPTZ,
  failure TEXT
);
CREATE INDEX IF NOT EXISTS idx_notification_outbox_due ON notification_outbox(available_at, id) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_notification_outbox_finished ON notification_outbox(finished_at) WHERE finished_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_notification_outbox_user ON notification_outbox(user_id) WHERE user_id IS NOT NULL;

-- В одной транзакции с колокольчиком. При отправке повторно проверяются настройки получателя.
CREATE OR REPLACE FUNCTION queue_cabinet_telegram() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO notification_outbox (id, channel, user_id, notification_id)
    SELECT 'bell:' || NEW.id, 'artist_telegram', u.id, NEW.id
    FROM cabinet_users u
    WHERE u.id = NEW.user_id AND NOT COALESCE(u.is_disabled, FALSE)
      AND u.telegram_chat_id IS NOT NULL AND COALESCE(u.telegram_notify_enabled, TRUE)
      AND CASE
        WHEN NEW.type IN ('release_status','release_moderation_note','upload_draft_expiring')
          THEN COALESCE(u.telegram_notify_releases, TRUE)
        WHEN NEW.type = 'withdrawal_status' THEN COALESCE(u.telegram_notify_withdrawals, TRUE)
        WHEN NEW.type = 'support_reply' THEN COALESCE(u.telegram_notify_support, TRUE)
        WHEN NEW.type IN ('news','announcement') THEN COALESCE(u.telegram_notify_news, TRUE)
        WHEN NEW.type = 'admin_message' THEN TRUE
        ELSE FALSE
      END
    ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS cabinet_notification_to_telegram ON cabinet_notifications;
CREATE TRIGGER cabinet_notification_to_telegram AFTER INSERT ON cabinet_notifications
  FOR EACH ROW EXECUTE FUNCTION queue_cabinet_telegram();

CREATE OR REPLACE FUNCTION queue_announcement_telegram() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO notification_outbox (id, channel, user_id, announcement_id)
    SELECT 'news:' || NEW.id || ':' || id, 'artist_telegram', id, NEW.id
    FROM cabinet_users WHERE NOT COALESCE(is_disabled, FALSE)
      AND telegram_chat_id IS NOT NULL AND COALESCE(telegram_notify_enabled, TRUE)
      AND COALESCE(telegram_notify_news, TRUE)
    ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS cabinet_announcement_to_telegram ON cabinet_announcements;
CREATE TRIGGER cabinet_announcement_to_telegram AFTER INSERT ON cabinet_announcements
  FOR EACH ROW WHEN (NEW.active) EXECUTE FUNCTION queue_announcement_telegram();

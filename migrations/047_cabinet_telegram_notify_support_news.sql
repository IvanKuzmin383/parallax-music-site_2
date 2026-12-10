-- Категории Telegram: чат поддержки и новости вместо оплат/роялти.

ALTER TABLE cabinet_users
  ADD COLUMN IF NOT EXISTS telegram_notify_support BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE cabinet_users
  ADD COLUMN IF NOT EXISTS telegram_notify_news BOOLEAN NOT NULL DEFAULT TRUE;

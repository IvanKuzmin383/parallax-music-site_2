-- Одна задача сверки на банковское событие. Заказ может отсутствовать в этой БД.
-- Храним только реквизиты сверки. Не сохраняем тело уведомления, Token или данные карты.
CREATE TABLE tbank_payment_reviews (
  id BIGSERIAL PRIMARY KEY,
  order_id TEXT NOT NULL,
  payment_id TEXT NOT NULL,
  bank_status TEXT NOT NULL,
  amount_kopecks BIGINT NOT NULL CHECK (amount_kopecks >= 0),
  operation_ref TEXT NOT NULL DEFAULT '',
  reason TEXT NOT NULL,
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deliveries BIGINT NOT NULL DEFAULT 1,
  reviewed_at TIMESTAMPTZ,
  UNIQUE (order_id, payment_id, bank_status, amount_kopecks, operation_ref)
);

CREATE INDEX idx_tbank_payment_reviews_open
  ON tbank_payment_reviews (first_seen_at) WHERE reviewed_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_orders_payment_id
  ON orders (payment_id) WHERE payment_id IS NOT NULL;

-- Некоторые старые услуги начисляют кредиты до записи paid. При обрыве нужна сверка.
ALTER TABLE orders ADD COLUMN IF NOT EXISTS tbank_credits_started_at TIMESTAMPTZ;

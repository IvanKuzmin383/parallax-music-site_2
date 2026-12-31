-- Идентификатор относится к намерению оплатить, а не к новому заказу после повтора HTTP.
CREATE TABLE IF NOT EXISTS wallet_checkout_requests (
  user_id TEXT NOT NULL,
  request_id UUID NOT NULL,
  fingerprint TEXT NOT NULL,
  order_id TEXT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, request_id)
);

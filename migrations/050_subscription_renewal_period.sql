-- Одна дата расчёта на пользователя в текущей модели автопродления.
-- Старым заказам не назначаем предполагаемую дату или согласие задним числом.
ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS renewal_due_day DATE,
  ADD COLUMN IF NOT EXISTS autopay_requested BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS subscription_fulfillment_started_at TIMESTAMPTZ;

CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_renewal_period
  ON orders(user_id, renewal_due_day) WHERE renewal_due_day IS NOT NULL;

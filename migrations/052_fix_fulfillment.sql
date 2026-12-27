-- Старые заказы остаются без отметки до сверки или привязки при регистрации.
ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS fix_fulfillment_state TEXT
  CHECK (fix_fulfillment_state IN ('pending_registration', 'granted', 'review'));

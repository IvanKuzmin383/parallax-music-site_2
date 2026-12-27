-- Время смены статуса. Для старых заказов его нельзя восстановить по created_at.
ALTER TABLE orders ADD COLUMN IF NOT EXISTS status_changed_at TIMESTAMPTZ;

CREATE OR REPLACE FUNCTION stamp_order_status_change() RETURNS TRIGGER AS $$
BEGIN
  IF TG_OP = 'INSERT' OR NEW.status IS DISTINCT FROM OLD.status THEN
    NEW.status_changed_at := statement_timestamp();
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS orders_status_change ON orders;
CREATE TRIGGER orders_status_change
  BEFORE INSERT OR UPDATE OF status ON orders
  FOR EACH ROW EXECUTE FUNCTION stamp_order_status_change();

CREATE INDEX IF NOT EXISTS idx_orders_recent_failed ON orders (status_changed_at)
  WHERE status = 'failed' AND status_changed_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_orders_pending_age ON orders (is_recurring_renewal, created_at)
  WHERE status = 'pending';

-- Сигналы банка фиксируются независимо от бизнес-статуса заказа.
CREATE TABLE IF NOT EXISTS payment_health (
  order_id TEXT PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,
  failed_at TIMESTAMPTZ,
  confirmed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_payment_health_failed ON payment_health (failed_at)
  WHERE failed_at IS NOT NULL;

-- Старые движения не изменяем. Неразобранные дубли требуют ручной сверки.
ALTER TABLE cabinet_balance_transactions
  ADD COLUMN IF NOT EXISTS operation_key TEXT,
  ADD COLUMN IF NOT EXISTS reversal_of TEXT REFERENCES cabinet_balance_transactions(id);

CREATE UNIQUE INDEX IF NOT EXISTS idx_balance_operation_key
  ON cabinet_balance_transactions(user_id, type, operation_key)
  WHERE operation_key IS NOT NULL;

-- Возврат на внутренний баланс всегда полный и однократный.
CREATE UNIQUE INDEX IF NOT EXISTS idx_balance_reversal
  ON cabinet_balance_transactions(reversal_of)
  WHERE reversal_of IS NOT NULL;

-- Задание сохраняется одновременно со списанием. Зависшие pending и review
-- требуют сверки с фактом оказания услуги, без автоматического повтора.
CREATE TABLE IF NOT EXISTS wallet_order_fulfillments (
  order_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  transaction_id TEXT UNIQUE REFERENCES cabinet_balance_transactions(id),
  state TEXT NOT NULL CHECK (state IN ('pending', 'review', 'completed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_wallet_order_fulfillments_unresolved
  ON wallet_order_fulfillments(updated_at) WHERE state <> 'completed';

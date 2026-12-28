CREATE TABLE stage_conversion_rules (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  milestone text NOT NULL CHECK (milestone IN ('submitted', 'verified', 'moderation')),
  effective_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
INSERT INTO stage_conversion_rules (milestone) VALUES ('verified');

CREATE TABLE stage_conversion_refunds (
  order_id text NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  payment_id text NOT NULL,
  PRIMARY KEY (order_id, payment_id)
);

-- Храним привязку отдельно от реквизитов оплаты. В журнал она не попадает.
CREATE TABLE stage_conversion_visits (
  order_id text PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,
  counter_id text NOT NULL,
  client_id text,
  yclid text,
  captured_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (client_id IS NOT NULL OR yclid IS NOT NULL)
);
CREATE INDEX stage_visits_age ON stage_conversion_visits(captured_at);

CREATE TABLE stage_conversion_outbox (
  user_id text PRIMARY KEY REFERENCES cabinet_users(id) ON DELETE CASCADE,
  order_id text NOT NULL UNIQUE REFERENCES orders(id) ON DELETE CASCADE,
  counter_id text NOT NULL,
  goal text NOT NULL,
  milestone text NOT NULL,
  occurred_at timestamptz NOT NULL,
  amount text NOT NULL,
  marker text NOT NULL UNIQUE DEFAULT replace(gen_random_uuid()::text, '-', ''),
  state text NOT NULL DEFAULT 'pending' CHECK (state IN
    ('pending','sending','checking','uploaded','processed','failed','review','cancelled')),
  attempts integer NOT NULL DEFAULT 0,
  checks integer NOT NULL DEFAULT 0,
  upload_id text,
  reason text,
  lease text,
  available_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX stage_conversion_due ON stage_conversion_outbox(counter_id, available_at)
  WHERE state IN ('pending','sending','checking','uploaded');
CREATE INDEX stage_conversion_log ON stage_conversion_outbox(updated_at DESC);
CREATE INDEX stage_conversion_first_order ON orders(user_id, paid_at, id)
  WHERE status = 'paid' AND order_type IN ('subscription','fix_pack') AND NOT is_recurring_renewal;
CREATE INDEX stage_conversion_guest_order ON orders(lower(user_email), paid_at, id)
  WHERE user_id IS NULL AND status = 'paid' AND order_type IN ('subscription','fix_pack');

-- Ограничение по order_id можно передать из очереди. Более ранняя покупка
-- учитывается даже без метки визита или при последующем возврате.
CREATE VIEW stage_conversion_candidates AS
SELECT u.id AS user_id, o.id AS order_id,
       CASE WHEN o.order_type = 'fix_pack' THEN 'fix' ELSE o.plan_id END AS plan,
       rule.milestone, greatest(o.paid_at, event.reached_at) AS occurred_at, o.total_amount
FROM orders o
JOIN cabinet_users u ON u.id = o.user_id
  OR (o.user_id IS NULL AND lower(o.user_email) = lower(u.email)
      AND NOT EXISTS (SELECT 1 FROM cabinet_user_deletions d
                      WHERE lower(d.email) = lower(u.email) AND d.deleted_at >= o.paid_at))
JOIN LATERAL (
  SELECT milestone FROM stage_conversion_rules
  WHERE effective_at <= o.paid_at ORDER BY effective_at DESC, id DESC LIMIT 1
) rule ON true
CROSS JOIN LATERAL (
  SELECT CASE rule.milestone
    WHEN 'submitted' THEN (
      SELECT min(k.submitted_at) FROM cabinet_kyc_applications k WHERE k.user_id = u.id
    )
    WHEN 'verified' THEN CASE WHEN u.kyc_status = 'verified' THEN u.kyc_verified_at END
    WHEN 'moderation' THEN (
      SELECT min(changed_at) FROM (
        SELECT e.changed_at FROM release_status_events e
        JOIN releases r ON r.id = e.release_id
        WHERE lower(r.user_id) = lower(u.email) AND e.status = 'on_moderation'
        UNION ALL
        SELECT e.changed_at FROM release_status_events e
        JOIN tracks t ON t.id = e.track_id
        WHERE lower(t.user_id) = lower(u.email) AND e.status = 'on_moderation'
      ) submissions
    )
  END AS reached_at
) event
WHERE o.status = 'paid' AND o.paid_at IS NOT NULL AND NOT o.is_recurring_renewal
  AND o.order_type IN ('subscription', 'fix_pack')
  AND (o.order_type = 'fix_pack' OR o.plan_id IN ('start','medium','pro','label'))
  AND (o.order_type <> 'fix_pack' OR o.fix_fulfillment_state = 'granted')
  AND event.reached_at IS NOT NULL
  AND (rule.milestone <> 'moderation' OR event.reached_at >= o.paid_at)
  AND NOT EXISTS (
    SELECT 1 FROM stage_conversion_refunds f
    WHERE f.order_id = o.id AND f.payment_id = o.payment_id
  )
  AND NOT EXISTS (
    SELECT 1 FROM orders prev
    WHERE prev.status = 'paid' AND NOT prev.is_recurring_renewal
      AND prev.order_type IN ('subscription','fix_pack')
      AND (prev.paid_at, prev.id) < (o.paid_at, o.id)
      AND (prev.user_id = u.id OR (prev.user_id IS NULL AND lower(prev.user_email) = lower(u.email)
        AND NOT EXISTS (SELECT 1 FROM cabinet_user_deletions d
                        WHERE lower(d.email) = lower(u.email) AND d.deleted_at >= prev.paid_at)))
  );

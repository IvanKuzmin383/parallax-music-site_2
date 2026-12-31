/** Алиас n обозначает cabinet_notifications. Колокольчик, счётчик и Telegram проверяют один срок. */
export const CURRENT_DRAFT_NOTICE = `(n.type IS DISTINCT FROM 'upload_draft_expiring' OR EXISTS (
  SELECT 1 FROM upload_drafts d JOIN cabinet_users recipient ON recipient.id = n.user_id
  WHERE d.id = n.entity_id AND d.expires_at > NOW()
    AND d.status IN ('collecting','awaiting_payment')
    AND d.reminded_for = d.expires_at
    AND n.id = 'draft:' || d.id || ':' || EXTRACT(EPOCH FROM d.expires_at)::text
    AND NOT EXISTS (SELECT 1 FROM orders o WHERE o.id = d.bundle_order_id AND o.status = 'paid')
    AND (d.user_id = recipient.id OR LOWER(d.user_id) = LOWER(recipient.email))
))`

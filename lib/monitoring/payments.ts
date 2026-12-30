import type { PoolClient } from "pg"
import { clientQuery, queryOne, withTransaction } from "../database"
import { SERVICE_ORDER_TYPES } from "../service-fulfillments"

type PaymentHealth = { failed: number; pending: number; unfulfilled: number }

/**
 * failed - заказы с отказом за 15 минут по статусу или сигналу банка.
 * Подтверждение либо начало выдачи исключает заказ из failed и pending.
 * pending - ожидание оплаты в течение суток после порога. Автопродления
 * блокируют следующие попытки, поэтому остаются до разрешения.
 * unfulfilled - выдача требует сверки. Один заказ может иметь несколько
 * признаков. Ожидание регистрации и работа исполнителя штатны.
 */
export async function readPaymentHealth(
  pendingMinutes: number,
  unfulfilledMinutes: number,
  client?: PoolClient
): Promise<PaymentHealth> {
  const sql = `WITH limits AS NOT MATERIALIZED (
       SELECT statement_timestamp() - INTERVAL '15 minutes' AS failed_since,
              statement_timestamp() - make_interval(mins => ?::int) AS pending_before,
              statement_timestamp() - make_interval(mins => ?::int) AS delivery_before
     ), failures AS (
       SELECT id FROM orders, limits
       WHERE status = 'failed' AND status_changed_at >= failed_since
       UNION
       SELECT o.id FROM payment_health h JOIN orders o ON o.id = h.order_id, limits
       WHERE h.failed_at >= failed_since AND o.status IN ('pending', 'failed')
     ), started AS (
       -- Банк подтвердил платёж, но обработчик ещё не завершил выдачу.
       SELECT h.order_id, h.confirmed_at AS started_at
       FROM payment_health h JOIN orders o ON o.id = h.order_id
       WHERE h.confirmed_at IS NOT NULL AND o.status <> 'paid'
       UNION ALL
       -- Задание создаётся в транзакции списания, в том числе для полного купона.
       SELECT order_id, created_at
       FROM wallet_order_fulfillments WHERE state <> 'completed'
       UNION ALL
       SELECT id, subscription_fulfillment_started_at
       FROM orders
       WHERE order_type = 'subscription' AND status IN ('pending', 'failed')
         AND subscription_fulfillment_started_at IS NOT NULL
       UNION ALL
       -- До 049 списание могло сохраниться без задания и без paid.
       SELECT o.id, t.created_at
       FROM cabinet_balance_transactions t
       JOIN orders o ON o.user_id = t.user_id AND t.note = 'Оплата услуги с баланса (заказ ' || o.id || ')'
       WHERE t.type = 'service_payment' AND t.operation_key IS NULL AND t.wallet_delta < 0
         AND o.status IN ('pending', 'failed')
         AND NOT EXISTS (SELECT 1 FROM wallet_order_fulfillments w WHERE w.order_id = o.id)
     ), needs_review AS (
       SELECT order_id FROM started, limits WHERE started_at < delivery_before
       UNION
       SELECT o.id FROM orders o
       LEFT JOIN (
         SELECT order_id, MAX(user_id) AS user_id FROM publicka_placements
         WHERE order_id IS NOT NULL GROUP BY order_id HAVING COUNT(*) = 1
       ) p ON o.order_type = 'business_music' AND p.order_id = o.id AND p.user_id = o.user_id
       CROSS JOIN limits
       WHERE o.status = 'paid' AND COALESCE(o.paid_at, o.status_changed_at) < delivery_before
         AND (
           (o.order_type = 'fix_pack' AND o.fix_fulfillment_state = 'review')
           -- Отдельный поиск по ключу, чтобы не перечитывать всю историю клиента на заказ.
           OR (o.order_type = 'wallet_topup'
             AND NOT EXISTS (
               SELECT 1 FROM cabinet_balance_transactions t
               WHERE t.user_id = o.user_id AND t.type = 'topup' AND t.wallet_delta > 0
                 AND t.operation_key = o.id
             )
             AND NOT EXISTS (
               SELECT 1 FROM cabinet_balance_transactions t
               WHERE t.user_id = o.user_id AND t.type = 'topup' AND t.wallet_delta > 0
                 AND t.operation_key IS NULL AND t.note = 'Пополнение баланса (заказ ' || o.id || ')'
             )
           )
           -- Для старых услуг строка исполнения могла создаваться только при просмотре.
           OR (o.status_changed_at IS NOT NULL AND o.order_type = ANY(?::text[]) AND NOT EXISTS (
             SELECT 1 FROM service_fulfillments s WHERE s.order_id = o.id
               AND s.fulfillment_status IN ('new', 'in_progress', 'done')
           ))
           -- Строка в очереди услуг сама по себе не создаёт карточку в кабинете.
           OR (o.order_type = 'business_music' AND p.order_id IS NULL)
           OR (o.order_type = 'music_video' AND NOT EXISTS (
             SELECT 1 FROM video_clips v WHERE v.order_id = o.id AND v.user_id = o.user_id
           ))
           -- Удаление смартлинка и истечение оплаченного срока допустимы.
           OR (o.order_type = 'tools_smartlink' AND EXISTS (
             SELECT 1 FROM smartlinks s WHERE s.id = o.release_id AND s.mode = 'standalone'
               AND (s.paid_until IS NULL OR s.paid_until < o.paid_at)
           ))
         )
     )
     SELECT
       (SELECT COUNT(*)::int FROM failures f
        WHERE NOT EXISTS (SELECT 1 FROM started WHERE order_id = f.id)) AS failed,
       (SELECT COUNT(*)::int FROM orders o, limits
        WHERE o.status = 'pending' AND o.created_at < pending_before
          -- Условия по обоим полям индекса idx_orders_pending_age для каждой ветви.
          AND (o.is_recurring_renewal OR
               (NOT o.is_recurring_renewal AND o.created_at >= pending_before - INTERVAL '24 hours'))
          -- Отказ Init завершает разовую попытку. Незакрытый резерв продления
          -- снова требует внимания после окончания окна ошибок.
          AND NOT EXISTS (
            SELECT 1 FROM payment_health h WHERE h.order_id = o.id AND h.failed_at IS NOT NULL
              AND (NOT o.is_recurring_renewal OR h.failed_at >= failed_since)
          )
          AND NOT EXISTS (SELECT 1 FROM started WHERE order_id = o.id)) AS pending,
       (SELECT COUNT(*)::int FROM needs_review) AS unfulfilled`
  const params = [pendingMinutes, unfulfilledMinutes, SERVICE_ORDER_TYPES]
  const counts = client
    ? (await clientQuery<PaymentHealth>(client, sql, params))[0]
    : await queryOne<PaymentHealth>(sql, params)
  if (!counts) throw new Error("Missing payment counts")
  return counts
}

/** PostgreSQL отменит долгую выборку, не меняя таймаут для остальных запросов пула. */
export async function readBoundedPaymentHealth(
  pendingMinutes: number,
  unfulfilledMinutes: number
): Promise<PaymentHealth> {
  return withTransaction(async (client) => {
    await client.query("SET LOCAL statement_timeout = '4s'")
    return readPaymentHealth(pendingMinutes, unfulfilledMinutes, client)
  })
}

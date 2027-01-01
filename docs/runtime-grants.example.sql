-- Только шаблон для изолированной репетиции после миграций владельцем схемы.
-- Предполагается отдельная тестовая роль parallax_rehearsal без CREATE и владения объектами.
-- Не подключён к миграциям или запуску сайта. Не изменяет права подключения к БД.
-- Эталон разрешённых операций. lib/migration-upgrade.test.ts сверяет с ним права веб-роли.
-- Стадия проверки схемы требует только чтения журнала. Объекты stage_conversion_* исключены.
BEGIN;
SET LOCAL search_path = public, pg_catalog;
GRANT USAGE ON SCHEMA public TO parallax_rehearsal;
GRANT SELECT ON schema_migrations, reviews TO parallax_rehearsal;
GRANT SELECT, INSERT, UPDATE, DELETE ON
  albums, articles, cabinet_announcements, cabinet_music_track_map,
  cabinet_user_artist_subscriptions, cabinet_users, pending_subscription_autopay,
  streaming_reports, tracks, upload_drafts, withdrawal_requests,
  ai_mastering_uploads, cabinet_kyc_document_cleanup, cabinet_story_video_drafts,
  email_verification_codes, notification_outbox, releases, service_prices,
  smartlinks, tools_mastering_files, wallet_checkout_requests
TO parallax_rehearsal;
GRANT SELECT, INSERT, UPDATE ON
  music_platform_daily_stats, music_platform_track_daily_plays,
  music_platform_track_daily_plays_by_country, music_platform_tracks, orders,
  service_fulfillments, subscription_billing_runs, tbank_receipt_test_state,
  tbank_recurrent_test_state, ai_tracks_jobs, ai_tracks_results,
  cabinet_coupons, cabinet_kyc_applications, cabinet_notifications,
  cabinet_user_achievements, cron_health, payment_health, publicka_daily_plays,
  publicka_daily_plays_by_city, publicka_placements, publicka_stat_imports,
  support_threads, video_clips, wallet_order_fulfillments
TO parallax_rehearsal;
GRANT SELECT, INSERT, DELETE ON
  autopay_disable_tokens, cabinet_announcement_dismissals, music_artist_aliases,
  music_platform_top_tracks, password_reset_tokens, pending_fix_credits,
  cabinet_telegram_link_codes, email_verification_sends, release_entity_versions
TO parallax_rehearsal;
GRANT SELECT, INSERT ON
  cabinet_user_deletions, legal_acceptance_events, legal_document_versions,
  music_stat_imports, ai_tracks_attempt_ops, cabinet_balance_transactions,
  cabinet_kyc_audit_log, cabinet_referral_rewards, release_status_events,
  smartlink_events, support_messages, tbank_payment_reviews
TO parallax_rehearsal;
GRANT UPDATE (deliveries, last_seen_at) ON tbank_payment_reviews TO parallax_rehearsal;
GRANT SELECT, UPDATE ON admin_totp_state TO parallax_rehearsal;
GRANT USAGE ON SEQUENCE pending_fix_credits_id_seq, smartlink_events_id_seq,
  tbank_payment_reviews_id_seq, cron_health_run_seq TO parallax_rehearsal;
COMMIT;

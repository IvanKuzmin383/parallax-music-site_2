-- Run explicitly after migrations, never during web startup. Existing excess access
-- is a release blocker, not something to silently revoke on a running database.
BEGIN;
SET LOCAL search_path = pg_catalog, public;
SET LOCAL lock_timeout = '5s';

DO $check$
DECLARE
  web CONSTANT name := 'parallax_runtime';
BEGIN
  IF current_database() <> 'parallax_prod' THEN
    RAISE EXCEPTION 'Unexpected database for runtime grants';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_roles WHERE rolname = web AND rolcanlogin AND NOT
      (rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls)
  ) OR EXISTS (SELECT 1 FROM pg_auth_members WHERE member = web::regrole)
    OR has_database_privilege(web, current_database(), 'CREATE')
    OR has_schema_privilege(web, 'public', 'CREATE')
    OR EXISTS (SELECT 1 FROM pg_class WHERE relnamespace = 'public'::regnamespace
               AND relowner = web::regrole)
  THEN
    RAISE EXCEPTION 'Expected a separate restricted runtime login without role memberships or schema ownership';
  END IF;
  IF has_table_privilege(web, 'public.schema_migrations', 'DELETE, TRUNCATE, TRIGGER')
     OR has_any_column_privilege(web, 'public.schema_migrations', 'INSERT, UPDATE, REFERENCES') THEN
    RAISE EXCEPTION 'Runtime can modify the migration journal';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_class WHERE relnamespace = 'public'::regnamespace
      AND relname ~ '^stage_conversion_' AND relkind IN ('r', 'v', 'm', 'p')
      AND (has_table_privilege(web, oid, 'DELETE, TRUNCATE, TRIGGER')
           OR has_any_column_privilege(web, oid, 'SELECT, INSERT, UPDATE, REFERENCES'))
  ) THEN
    RAISE EXCEPTION 'Runtime already has access to stage conversion data';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_attribute WHERE attrelid = 'public.tbank_payment_reviews'::regclass
      AND attnum > 0 AND NOT attisdropped AND attname NOT IN ('deliveries', 'last_seen_at')
      AND has_column_privilege(web, attrelid, attnum, 'UPDATE')
  ) OR has_table_privilege(web, 'public.tbank_payment_reviews', 'DELETE, TRUNCATE') THEN
    RAISE EXCEPTION 'Runtime can alter payment review evidence';
  END IF;
END
$check$;

GRANT CONNECT ON DATABASE parallax_prod TO parallax_runtime;
GRANT USAGE ON SCHEMA public TO parallax_runtime;
GRANT SELECT ON schema_migrations, reviews TO parallax_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON
  albums, articles, cabinet_announcements, cabinet_music_track_map,
  cabinet_user_artist_subscriptions, cabinet_users, pending_subscription_autopay,
  streaming_reports, tracks, upload_drafts, withdrawal_requests,
  ai_mastering_uploads, cabinet_kyc_document_cleanup, cabinet_story_video_drafts,
  email_verification_codes, notification_outbox, releases, service_prices,
  smartlinks, tools_mastering_files, wallet_checkout_requests
TO parallax_runtime;
GRANT SELECT, INSERT, UPDATE ON
  music_platform_daily_stats, music_platform_track_daily_plays,
  music_platform_track_daily_plays_by_country, music_platform_tracks, orders,
  service_fulfillments, subscription_billing_runs, tbank_receipt_test_state,
  tbank_recurrent_test_state, ai_tracks_jobs, ai_tracks_results,
  cabinet_coupons, cabinet_kyc_applications, cabinet_notifications,
  cabinet_user_achievements, cron_health, payment_health, publicka_daily_plays,
  publicka_daily_plays_by_city, publicka_placements, publicka_stat_imports,
  support_threads, video_clips, wallet_order_fulfillments
TO parallax_runtime;
GRANT SELECT, INSERT, DELETE ON
  autopay_disable_tokens, cabinet_announcement_dismissals, music_artist_aliases,
  music_platform_top_tracks, password_reset_tokens, pending_fix_credits,
  cabinet_telegram_link_codes, email_verification_sends, release_entity_versions
TO parallax_runtime;
GRANT SELECT, INSERT ON
  cabinet_user_deletions, legal_acceptance_events, legal_document_versions,
  music_stat_imports, ai_tracks_attempt_ops, cabinet_balance_transactions,
  cabinet_kyc_audit_log, cabinet_referral_rewards, release_status_events,
  smartlink_events, support_messages, tbank_payment_reviews
TO parallax_runtime;
GRANT UPDATE (deliveries, last_seen_at) ON tbank_payment_reviews TO parallax_runtime;
GRANT SELECT, UPDATE ON admin_totp_state TO parallax_runtime;
GRANT USAGE ON SEQUENCE pending_fix_credits_id_seq, smartlink_events_id_seq,
  tbank_payment_reviews_id_seq, cron_health_run_seq TO parallax_runtime;
COMMIT;

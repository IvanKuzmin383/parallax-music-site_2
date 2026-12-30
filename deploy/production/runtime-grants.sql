-- Apply as the schema owner after migrations. The runtime has no DDL or migration writes.
BEGIN;
SET LOCAL search_path = public, pg_catalog;
GRANT CONNECT ON DATABASE parallax_prod TO parallax_runtime;
GRANT USAGE ON SCHEMA public TO parallax_runtime;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO parallax_runtime;
GRANT INSERT, UPDATE, DELETE ON
  albums, articles, cabinet_announcements, cabinet_music_track_map,
  cabinet_user_artist_subscriptions, cabinet_users, pending_subscription_autopay,
  streaming_reports, tracks, upload_drafts, withdrawal_requests
TO parallax_runtime;
GRANT INSERT, UPDATE ON
  music_platform_daily_stats, music_platform_track_daily_plays,
  music_platform_track_daily_plays_by_country, music_platform_tracks, orders,
  service_fulfillments, subscription_billing_runs, tbank_receipt_test_state,
  tbank_recurrent_test_state
TO parallax_runtime;
GRANT INSERT, DELETE ON
  autopay_disable_tokens, cabinet_announcement_dismissals, music_artist_aliases,
  music_platform_top_tracks, password_reset_tokens, pending_fix_credits
TO parallax_runtime;
GRANT INSERT ON
  cabinet_user_deletions, legal_acceptance_events, legal_document_versions, music_stat_imports
TO parallax_runtime;
GRANT USAGE ON SEQUENCE pending_fix_credits_id_seq TO parallax_runtime;
COMMIT;

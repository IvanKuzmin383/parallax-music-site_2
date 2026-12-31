-- psql -X -qAt -v ON_ERROR_STOP=1 -f deploy/production/snapshot.sql
-- Compare on the same PostgreSQL 16 build while writers are stopped.
-- These order-independent fingerprints detect drift. Also verify the actual archives.
\set ON_ERROR_STOP on
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL search_path = pg_catalog, public;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '2min';
SET LOCAL TIME ZONE 'UTC';
SET LOCAL DateStyle = 'ISO, YMD';
SET LOCAL extra_float_digits = 3;

-- Only fields present before the upgrade and expected to survive it unchanged.
SELECT 'users', count(*), bit_xor(hashtextextended(
  ROW(id, subscription_name, subscription_expires_at, purchased_tracks_balance, streaming_balance)::text, 0))
  FROM public.cabinet_users;
SELECT 'orders', count(*), bit_xor(hashtextextended(
  ROW(id, user_id, order_type, status, payment_id, paid_at, total_amount)::text, 0))
  FROM public.orders;
SELECT 'withdrawals', count(*), bit_xor(hashtextextended(ROW(id, user_id, amount, status)::text, 0))
  FROM public.withdrawal_requests;
SELECT 'fix', count(*), bit_xor(hashtextextended(ROW(id, order_id, tracks_count)::text, 0))
  FROM public.pending_fix_credits;
SELECT 'reports', count(*), bit_xor(hashtextextended(ROW(id, user_id, amount, file_path)::text, 0))
  FROM public.streaming_reports;
SELECT 'tracks', count(*), bit_xor(hashtextextended(
  ROW(id, user_id, album_id, status, cover_path, audio_path, smartlink_slug)::text, 0))
  FROM public.tracks;
SELECT 'albums', count(*), bit_xor(hashtextextended(ROW(id, user_id, cover_path, smartlink_slug)::text, 0))
  FROM public.albums;
SELECT 'drafts', count(*), bit_xor(hashtextextended(
  ROW(id, user_id, status, audio_rel_path, cover_rel_path)::text, 0))
  FROM public.upload_drafts;
SELECT 'documents', count(*), bit_xor(hashtextextended(ROW(id, document_key, content_sha256)::text, 0))
  FROM public.legal_document_versions;
SELECT 'acceptances', count(*), bit_xor(hashtextextended(
  ROW(id, document_version_id, event_type, resource_id, occurred_at)::text, 0))
  FROM public.legal_acceptance_events;

-- Compare these across a dump/restore of the same version. New migrations add rows.
SELECT 'journal', count(*), bit_xor(hashtextextended(ROW(id, applied_at)::text, 0))
  FROM public.schema_migrations;
SELECT EXISTS(SELECT FROM public.schema_migrations WHERE id = '023_wallet_balance') AS wallet,
       EXISTS(SELECT FROM public.schema_migrations WHERE id = '036_service_prices') AS prices,
       EXISTS(SELECT FROM public.schema_migrations WHERE id = '034_smartlinks_standalone') AS links \gset
\if :wallet
SELECT 'wallet', count(*), bit_xor(hashtextextended(ROW(id, wallet_balance)::text, 0))
  FROM public.cabinet_users;
SELECT 'transactions', count(*), bit_xor(hashtextextended(
  ROW(id, user_id, type, amount, royalty_delta, wallet_delta)::text, 0))
  FROM public.cabinet_balance_transactions;
\endif
\if :prices
SELECT 'prices', count(*), bit_xor(hashtextextended(ROW(key, price_rub, compare_at_rub)::text, 0))
  FROM public.service_prices;
\endif
\if :links
SELECT 'smartlinks', count(*), bit_xor(hashtextextended(ROW(id, user_id, slug, cover_path, status)::text, 0))
  FROM public.smartlinks;
\endif
COMMIT;

-- Порядок запуска общий для всех процессов, даже если два задания стартовали одновременно.
CREATE SEQUENCE IF NOT EXISTS cron_health_run_seq;

CREATE TABLE IF NOT EXISTS cron_health (
  name TEXT PRIMARY KEY,
  run_id BIGINT NOT NULL,
  last_run TIMESTAMPTZ NOT NULL,
  last_success TIMESTAMPTZ,
  last_failure TIMESTAMPTZ,
  failed BOOLEAN NOT NULL
);

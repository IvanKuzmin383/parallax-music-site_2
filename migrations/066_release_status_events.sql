-- Сохраняем переходы отдельно от последних 20 снимков метаданных релиза.
CREATE TABLE release_status_events (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  release_id TEXT REFERENCES releases(id) ON DELETE CASCADE,
  track_id TEXT REFERENCES tracks(id) ON DELETE CASCADE,
  status TEXT NOT NULL,
  changed_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  CHECK (num_nonnulls(release_id, track_id) = 1)
);
CREATE INDEX release_status_events_release ON release_status_events(release_id, id) WHERE release_id IS NOT NULL;
CREATE INDEX release_status_events_track ON release_status_events(track_id, id) WHERE track_id IS NOT NULL;

CREATE FUNCTION record_release_status_event() RETURNS TRIGGER AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  END IF;
  IF TG_TABLE_NAME = 'releases' THEN
    INSERT INTO release_status_events(release_id, status) VALUES (NEW.id, NEW.status);
  ELSIF NOT EXISTS (
    SELECT 1 FROM releases WHERE id = NEW.release_id AND lower(user_id) = lower(NEW.user_id)
  ) THEN
    -- У старых синглов и альбомов связь с релизом отсутствует либо устарела.
    INSERT INTO release_status_events(track_id, status) VALUES (NEW.id, NEW.status);
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER releases_record_status AFTER INSERT OR UPDATE OF status ON releases
  FOR EACH ROW EXECUTE FUNCTION record_release_status_event();
CREATE TRIGGER tracks_record_status AFTER INSERT OR UPDATE OF status ON tracks
  FOR EACH ROW EXECUTE FUNCTION record_release_status_event();

-- В старых версиях время снимка известно, но не каждая версия означает смену статуса.
DO $$
DECLARE
  v RECORD;
  previous_id TEXT;
  previous_status TEXT;
  new_status TEXT;
BEGIN
  FOR v IN
    SELECT h.release_id, h.reason, h.note, h.snapshot_json, h.created_at
    FROM release_entity_versions h JOIN releases r ON r.id = h.release_id
    ORDER BY h.release_id, h.version_no
  LOOP
    IF previous_id IS DISTINCT FROM v.release_id THEN
      previous_id := v.release_id;
      previous_status := NULL;
    END IF;
    BEGIN
      new_status := v.snapshot_json::jsonb #>> '{release,status}';
    EXCEPTION WHEN data_exception THEN
      previous_status := NULL;
      CONTINUE;
    END;
    -- При отзыве сохранён снимок ДО возврата в черновик.
    IF v.reason = 'user_recall_to_draft' THEN
      new_status := 'draft';
    END IF;
    IF (v.reason IN ('submit_moderation', 'resubmit_after_revision') AND new_status = 'on_moderation')
       OR v.reason = 'user_recall_to_draft'
       OR (v.reason = 'admin_status_change' AND split_part(v.note, ';', 1) = 'status→' || new_status
           -- Без предыдущего снимка однозначен только переход без правки комментария.
           AND (new_status <> previous_status OR (previous_status IS NULL AND v.note = 'status→' || new_status))) THEN
      INSERT INTO release_status_events(release_id, status, changed_at)
        VALUES (v.release_id, new_status, v.created_at);
    END IF;
    previous_status := new_status;
  END LOOP;
END $$;

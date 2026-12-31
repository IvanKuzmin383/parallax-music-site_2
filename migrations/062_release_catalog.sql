-- Выборка каталога и старых загрузок сравнивает владельца без учёта регистра.
CREATE INDEX IF NOT EXISTS idx_releases_catalog_owner_album ON releases (LOWER(user_id), album_id);
CREATE INDEX IF NOT EXISTS idx_tracks_catalog_owner_album ON tracks (LOWER(user_id), album_id);
CREATE INDEX IF NOT EXISTS idx_tracks_catalog_owner_release ON tracks (LOWER(user_id), release_id);

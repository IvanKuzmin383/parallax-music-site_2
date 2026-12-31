-- Совместимость с 013_album_smartlink из main. Не переносим ссылки и не очищаем slug треков.
ALTER TABLE albums
  ADD COLUMN IF NOT EXISTS smartlink_slug TEXT,
  ADD COLUMN IF NOT EXISTS platform_links TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_albums_smartlink_slug
  ON albums (smartlink_slug)
  WHERE smartlink_slug IS NOT NULL;

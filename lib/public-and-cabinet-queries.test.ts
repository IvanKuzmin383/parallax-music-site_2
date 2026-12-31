import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import test, { type TestContext } from "node:test"
import { PGlite } from "@electric-sql/pglite"
import { citext } from "@electric-sql/pglite/contrib/citext"
import { closePool, getPool } from "./database"
import { getMusicStatsBatchForCabinetUser, parseMusicPlatformKeysList } from "./cabinet-music-stats-batch"
import { getMusicStatsForCabinetUser, MUSIC_PLATFORM_LABELS } from "./music-stats"
import { getDisplayDate, getLatestArticleLinks, getPublishedArticleIndex, getPublishedArticlePreviews, getPublishedArticles } from "./articles"

async function isolatedDb(t: TestContext) {
  const previous = process.env.DATABASE_URL
  process.env.DATABASE_URL = "postgresql://test@127.0.0.1:1/isolated"
  const db = new PGlite({ extensions: { citext } })
  t.after(async () => {
    await closePool()
    if (previous === undefined) delete process.env.DATABASE_URL
    else process.env.DATABASE_URL = previous
    await db.close()
  })

  const sql: string[] = []
  const run = async (statement: string, values: unknown[] = []) => {
    sql.push(statement)
    return db.query(statement, values)
  }
  const pool = getPool()
  t.mock.method(pool, "query", run)
  t.mock.method(pool, "connect", async () => ({ query: run, release() {} }))
  for (const migration of ["001_initial_schema", "007_articles_hero_image"]) {
    await db.exec(await readFile(`migrations/${migration}.sql`, "utf8"))
  }
  return { db, sql }
}

test("кабинет объединяет площадки и сравнения за пять запросов после проверки соответствий", async (t) => {
  const { db, sql } = await isolatedDb(t)
  const email = " Artist@Example.invalid "
  await db.exec(`
    INSERT INTO tracks (id, user_id, album_id, track_name, artist_name, genre, cover_path, audio_path, status, created_at, updated_at)
    VALUES ('a','Artist@example.invalid','album','First','Artist','rock','','','published',NOW(),NOW()),
           ('b','artist@example.invalid',NULL,'Second','Artist','rock','','','published',NOW(),NOW()),
           ('z','other@example.invalid',NULL,'Other','Guest','rock','','','published',NOW(),NOW());
    INSERT INTO music_stat_imports (id,platform_key,platform_label,file_name,file_hash,source,total_rows,created_at)
    VALUES ('old','spotify','Spotify','old','old','previous',3,'2026-01-01'),
           ('new','spotify','Spotify','new','new','current',10,'2026-01-05');
    INSERT INTO cabinet_music_track_map (user_id,platform_key,track_key,cabinet_track_id,matched_at)
    VALUES ('artist@example.invalid','spotify','v1','a',NOW()),
           ('artist@example.invalid','spotify','v2','a',NOW()),
           ('artist@example.invalid','spotify','v3','b',NOW()),
           ('artist@example.invalid','yandex_music','v1','a',NOW()),
           ('other@example.invalid','spotify','v4','z',NOW()),
           ('artist@example.invalid','spotify','v4','z',NOW());
    INSERT INTO music_platform_track_daily_plays VALUES
      ('spotify','v1','2026-01-01',10), ('spotify','v2','2026-01-01',5),
      ('spotify','v1','2026-01-03',3), ('spotify','v3','2026-01-01',20),
      ('spotify','v4','2026-01-01',800), ('yandex_music','v1','2026-01-03',4);
    INSERT INTO music_platform_track_daily_plays_by_country VALUES
      ('spotify','v1','2026-01-01','RU',8), ('spotify','v1','2026-01-01','KZ',2),
      ('spotify','v2','2026-01-01','RU',5), ('spotify','v3','2026-01-01','RU',20),
      ('spotify','v4','2026-01-01','RU',800);
  `)
  const platformKeys = parseMusicPlatformKeysList(Object.keys(MUSIC_PLATFORM_LABELS).join(","))
  const args = {
    platformKeys,
    chartTrackIds: [" a "],
    compareTrackIds: ["b", "a", "z", "missing", "b", "over-limit"],
    dateFrom: "2026-01-04",
    dateTo: "2026-01-02",
  }
  const batch = await getMusicStatsBatchForCabinetUser(email, args)
  assert.equal(sql.length, 6, "одна общая проверка карты при первом обращении")
  assert.deepEqual(batch.chart.map((s) => s.platformKey), platformKeys)
  assert.deepEqual(batch.compare.map((s) => s.trackId), ["b", "a", "z", "missing", "b"])
  assert.deepEqual(batch.topTracks, [{ title: "First", author: "Artist", plays: 7 }])
  const spotify = platformKeys.indexOf("spotify")
  const chart = batch.chart[spotify]
  assert.deepEqual(chart, {
    source: "current", exportedAt: null, totalRows: 10,
    platformKey: "spotify", platformLabel: "Spotify • мои релизы (фильтр)",
    totalTracksInFile: 1, totalPlays: 18, daysCount: 2,
    dailyStats: [
      { date: "2026-01-01", totalPlays: 15, tracksWithPlays: 1 },
      { date: "2026-01-03", totalPlays: 3, tracksWithPlays: 1 },
    ],
    topTracks: [{ title: "First", author: "Artist", plays: 18 }],
    countryStatsByDate: [
      { date: "2026-01-01", country: "KZ", plays: 2 },
      { date: "2026-01-01", country: "RU", plays: 13 },
    ],
  })
  assert.deepEqual(batch.compare[1].platforms[spotify], chart)
  assert.equal(batch.compare[0].platforms[spotify].totalPlays, 20)
  assert.deepEqual(batch.compare[4], batch.compare[0])
  for (const group of batch.compare.slice(2, 4)) {
    assert.ok(group.platforms.every((s) => !s.totalPlays && !s.topTracks.length && !s.countryStatsByDate.length))
  }

  sql.length = 0
  assert.deepEqual(await getMusicStatsBatchForCabinetUser(email, args), batch)
  assert.equal(sql.length, 5, "все площадки и пять сравнений")
  sql.length = 0
  const all = await getMusicStatsBatchForCabinetUser(email, { platformKeys: ["spotify"] })
  assert.equal(sql.length, 5, "одна площадка без сравнений")
  assert.equal(all.chart[0].totalPlays, 38)
  assert.equal(all.chart[0].dailyStats[0].tracksWithPlays, 2)
  assert.equal(all.chart[0].totalTracksInFile, 2)
  assert.deepEqual(all.topTracks.map(({ plays }) => plays), [20, 18])
  assert.deepEqual(await getMusicStatsForCabinetUser("spotify", email, { albumId: "album" }), chart)
  const other = await getMusicStatsForCabinetUser("spotify", "other@example.invalid")
  assert.equal(other.totalPlays, 800)
})

test("публичные списки статей исключают черновики и не выбирают полные тексты", async (t) => {
  const { db, sql } = await isolatedDb(t)
  await db.exec(`
    SET TIME ZONE 'UTC';
    INSERT INTO articles (id, slug, title, content, published, published_at, created_at, updated_at, tags)
    VALUES ('1','first','A','body',true,'2026-02-01','2026-01-01','2026-04-01','["tag"]'),
           ('2','second','B','body',true,NULL,'2026-03-01','2026-03-01',NULL),
           ('3','third','C','body',true,'2025-01-01','2026-05-01','2026-05-01',NULL),
           ('4','fourth','D','body',true,'2026-02-01','2026-01-01','2026-05-01',NULL),
           ('5','draft','E','secret',false,NULL,'2026-06-01','2026-06-01',NULL);
  `)
  const links = await getLatestArticleLinks()
  const index = await getPublishedArticleIndex()
  const previews = await getPublishedArticlePreviews()
  assert.equal(sql.length, 3)
  for (const statement of sql) assert.doesNotMatch(statement, /\bcontent\b|\*/i)
  assert.match(sql[0], /LIMIT 3/i)
  assert.deepEqual(links, [
    { slug: "second", title: "B" }, { slug: "first", title: "A" }, { slug: "fourth", title: "D" },
  ])
  const slugs = ["second", "first", "fourth", "third"]
  assert.deepEqual(index.map((entry) => entry.slug), slugs)
  assert.equal(index[1].updatedAt, "2026-04-01T00:00:00.000Z")
  assert.deepEqual(previews.map((entry) => entry.slug), slugs)
  assert.deepEqual(previews[1].tags, ["tag"])
  assert.equal(getDisplayDate(previews[0]), "2026-03-01T00:00:00.000Z")
  assert.equal(getDisplayDate(previews[1]), "2026-02-01T00:00:00.000Z")
  const full = await getPublishedArticles()
  assert.deepEqual(full.map((entry) => entry.slug), slugs)
  assert.equal(full[0].content, "body")
})

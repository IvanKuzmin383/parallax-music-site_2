#!/usr/bin/env python3
from pathlib import Path
import json
import subprocess

PERIOD_FROM = "2026-07-01"
PERIOD_TO = "2026-09-30"


def db_url() -> str:
    text = Path("/var/www/parallaxmusic/.env").read_text()
    for line in text.splitlines():
        if line.startswith("DATABASE_URL="):
            return line.split("=", 1)[1].strip().strip('"').strip("'")
    raise SystemExit("DATABASE_URL missing")


def psql(url: str, sql: str) -> str:
    r = subprocess.run(
        ["psql", url, "-At", "-F", "\t", "-c", sql],
        capture_output=True,
        text=True,
    )
    if r.returncode != 0:
        raise SystemExit(r.stderr or r.stdout)
    return r.stdout


url = db_url()

print("=== DATE RANGE COVERAGE ===")
print(
    psql(
        url,
        f"""
SELECT platform_key,
       MIN(stat_date) AS min_d,
       MAX(stat_date) AS max_d,
       COUNT(*) AS rows,
       COALESCE(SUM(plays),0) AS plays
FROM music_platform_track_daily_plays
WHERE stat_date >= '{PERIOD_FROM}' AND stat_date <= '{PERIOD_TO}'
GROUP BY platform_key
ORDER BY plays DESC;
""",
    )
)

print("=== OVERALL IN PERIOD ===")
print(
    psql(
        url,
        f"""
SELECT COALESCE(SUM(plays),0), COUNT(DISTINCT track_key), COUNT(*)
FROM music_platform_track_daily_plays
WHERE stat_date >= '{PERIOD_FROM}' AND stat_date <= '{PERIOD_TO}';
""",
    )
)

top_sql = f"""
WITH plays AS (
  SELECT t.author AS artist,
         d.platform_key,
         SUM(d.plays)::bigint AS plays
  FROM music_platform_track_daily_plays d
  JOIN music_platform_tracks t
    ON t.platform_key = d.platform_key AND t.track_key = d.track_key
  WHERE d.stat_date >= '{PERIOD_FROM}' AND d.stat_date <= '{PERIOD_TO}'
  GROUP BY t.author, d.platform_key
),
totals AS (
  SELECT artist, SUM(plays)::bigint AS total_plays
  FROM plays
  GROUP BY artist
),
top10 AS (
  SELECT artist, total_plays
  FROM totals
  ORDER BY total_plays DESC, artist ASC
  LIMIT 10
)
SELECT t.artist, t.total_plays, p.platform_key, p.plays
FROM top10 t
JOIN plays p ON p.artist = t.artist
ORDER BY t.total_plays DESC, t.artist ASC, p.plays DESC, p.platform_key ASC;
"""

print("=== TOP10 DETAIL ===")
raw = psql(url, top_sql)
print(raw)

artists = {}
order = []
for line in raw.splitlines():
    if not line.strip():
        continue
    artist, total, platform, plays = line.split("\t")
    total_i = int(total)
    plays_i = int(plays)
    if artist not in artists:
        artists[artist] = {"artist": artist, "total_plays": total_i, "by_platform": {}}
        order.append(artist)
    artists[artist]["by_platform"][platform] = plays_i

result = {
    "period": {"from": PERIOD_FROM, "to": PERIOD_TO, "label": "Q3 2026"},
    "top10": [artists[a] for a in order],
}
print("=== JSON ===")
print(json.dumps(result, ensure_ascii=False, indent=2))

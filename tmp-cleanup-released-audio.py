#!/usr/bin/env python3
"""Delete on-disk audio files for tracks with status=released. Covers/DB untouched."""
from __future__ import annotations

from pathlib import Path
import os
import subprocess
import sys


def db_url() -> str:
    for line in Path("/var/www/parallaxmusic/.env").read_text().splitlines():
        if line.startswith("DATABASE_URL="):
            return line.split("=", 1)[1].strip().strip('"').strip("'")
    raise SystemExit("DATABASE_URL missing")


def human(n: int | float) -> str:
    x = float(n)
    for u in ["B", "KB", "MB", "GB", "TB"]:
        if x < 1024 or u == "TB":
            return f"{int(x)} {u}" if u == "B" else f"{x:.2f} {u}"
        x /= 1024
    return f"{n} B"


url = db_url()
audio_dir = Path("/data/uploads/audio")

before_audio = int(subprocess.check_output(["du", "-sb", str(audio_dir)], text=True).split()[0])
print(f"BEFORE /data/uploads/audio: {human(before_audio)}")

r = subprocess.run(
    [
        "psql",
        url,
        "-At",
        "-F",
        "\t",
        "-c",
        """
SELECT id, audio_path
FROM tracks
WHERE status = 'released'
  AND audio_path IS NOT NULL
  AND trim(audio_path) <> '';
""",
    ],
    capture_output=True,
    text=True,
)
if r.returncode != 0:
    sys.stderr.write(r.stderr or r.stdout or "psql failed\n")
    sys.exit(r.returncode)

deleted = 0
deleted_bytes = 0
missing = 0
skipped_outside = 0
errors = 0
rows = 0

audio_dir_resolved = audio_dir.resolve()

for line in (r.stdout or "").splitlines():
    if not line.strip():
        continue
    rows += 1
    _tid, audio_path = line.split("\t", 1)
    fp = Path(audio_path)
    try:
        resolved = fp.resolve()
    except OSError:
        missing += 1
        continue
    # safety: only delete under /data/uploads/audio
    try:
        resolved.relative_to(audio_dir_resolved)
    except ValueError:
        skipped_outside += 1
        print(f"SKIP outside audio dir: {audio_path}")
        continue
    if not resolved.is_file():
        missing += 1
        continue
    try:
        sz = resolved.stat().st_size
        resolved.unlink()
        deleted += 1
        deleted_bytes += sz
    except OSError as e:
        errors += 1
        print(f"ERR {resolved}: {e}")

after_audio = int(subprocess.check_output(["du", "-sb", str(audio_dir)], text=True).split()[0])

print("\n=== RESULT ===")
print(f"released tracks with audio_path: {rows}")
print(f"deleted files:  {deleted}, {human(deleted_bytes)}")
print(f"already missing:{missing}")
print(f"skipped outside:{skipped_outside}")
print(f"errors:         {errors}")
print(f"AFTER /data/uploads/audio: {human(after_audio)}")
print(f"Freed (du):     {human(before_audio - after_audio)}")
print("\n=== df -h / ===")
print(subprocess.check_output(["df", "-h", "/"], text=True))
print(subprocess.check_output(["du", "-sh", "/data/uploads/audio", "/data/uploads/covers"], text=True))

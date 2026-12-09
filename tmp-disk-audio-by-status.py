#!/usr/bin/env python3
"""Disk usage overview + audio files sized by track status (Selectel)."""
from __future__ import annotations

from collections import defaultdict
from pathlib import Path
import os
import subprocess
import sys


def db_url() -> str:
    text = Path("/var/www/parallaxmusic/.env").read_text()
    for line in text.splitlines():
        if line.startswith("DATABASE_URL="):
            return line.split("=", 1)[1].strip().strip('"').strip("'")
    raise SystemExit("DATABASE_URL missing")


def run(cmd: list[str] | str, shell: bool = False) -> str:
    r = subprocess.run(cmd, shell=shell, capture_output=True, text=True)
    return ((r.stdout or "") + (r.stderr or "")).rstrip()


def human(n: int) -> str:
    units = ["B", "KB", "MB", "GB", "TB"]
    x = float(n)
    for u in units:
        if x < 1024 or u == units[-1]:
            if u == "B":
                return f"{int(x)} {u}"
            return f"{x:.2f} {u}"
        x /= 1024
    return f"{n} B"


def file_size(p: str) -> int | None:
    try:
        return os.path.getsize(p)
    except OSError:
        return None


print("=== DISK (df -h) ===")
print(run(["df", "-h", "/", "/data", "/var", "/tmp"]))

print("\n=== TOP /data USAGE ===")
print(run("du -xh --max-depth=2 /data 2>/dev/null | sort -h | tail -n 40", shell=True))

print("\n=== UPLOADS BREAKDOWN ===")
for p in [
    "/data/uploads",
    "/data/uploads/audio",
    "/data/uploads/covers",
    "/data/uploads/reports",
    "/data/uploads/ai-mastering",
    "/data/reviews",
]:
    if Path(p).exists():
        print(run(["du", "-sh", p]))
    else:
        print(f"{p}: missing")

# Extra top-level under /data/uploads
uploads = Path("/data/uploads")
if uploads.is_dir():
    print("\n=== /data/uploads children ===")
    rows = []
    for child in uploads.iterdir():
        r = run(["du", "-sb", str(child)])
        try:
            size = int(r.split()[0])
        except Exception:
            size = 0
        rows.append((size, child.name, "dir" if child.is_dir() else "file"))
    for size, name, kind in sorted(rows, reverse=True):
        print(f"{human(size)}\t{name}\t({kind})")

url = db_url()
print("\n=== TRACK COUNTS BY STATUS ===")
print(
    run(
        [
            "psql",
            url,
            "-c",
            "SELECT status, COUNT(*) AS tracks FROM tracks GROUP BY status ORDER BY tracks DESC;",
        ]
    )
)

print("=== AUDIO BY STATUS (file sizes on disk) ===")
r = subprocess.run(
    [
        "psql",
        url,
        "-At",
        "-F",
        "\t",
        "-c",
        "SELECT status, audio_path FROM tracks WHERE audio_path IS NOT NULL AND trim(audio_path) <> '';",
    ],
    capture_output=True,
    text=True,
)
if r.returncode != 0:
    sys.stderr.write(r.stderr or r.stdout or "psql failed\n")
    sys.exit(r.returncode)

by_status: dict[str, dict[str, int | float]] = defaultdict(
    lambda: {"tracks": 0, "bytes": 0, "missing": 0, "ok": 0}
)
orphan_hint_bytes = 0
seen_paths: set[str] = set()

for line in (r.stdout or "").splitlines():
    if not line.strip():
        continue
    status, audio_path = line.split("\t", 1)
    by_status[status]["tracks"] += 1
    seen_paths.add(audio_path)
    sz = file_size(audio_path)
    if sz is None:
        by_status[status]["missing"] += 1
    else:
        by_status[status]["ok"] += 1
        by_status[status]["bytes"] += sz

# Print table sorted by bytes desc
print(f"{'status':<20} {'tracks':>8} {'on_disk':>8} {'missing':>8} {'size':>12} {'share':>8}")
total_bytes = sum(int(v["bytes"]) for v in by_status.values())
total_tracks = sum(int(v["tracks"]) for v in by_status.values())
for status, v in sorted(by_status.items(), key=lambda kv: int(kv[1]["bytes"]), reverse=True):
    share = (100.0 * int(v["bytes"]) / total_bytes) if total_bytes else 0.0
    print(
        f"{status:<20} {int(v['tracks']):>8} {int(v['ok']):>8} {int(v['missing']):>8} "
        f"{human(int(v['bytes'])):>12} {share:>7.1f}%"
    )
print(
    f"{'TOTAL':<20} {total_tracks:>8} {sum(int(v['ok']) for v in by_status.values()):>8} "
    f"{sum(int(v['missing']) for v in by_status.values()):>8} {human(total_bytes):>12} {'100.0%':>8}"
)

# Orphan audio files not referenced by any track
audio_dir = Path("/data/uploads/audio")
orphan_count = 0
orphan_bytes = 0
if audio_dir.is_dir():
    for root, _dirs, files in os.walk(audio_dir):
        for name in files:
            fp = os.path.join(root, name)
            if fp not in seen_paths:
                # also try matching by basename if DB stores relative? usually absolute
                orphan_count += 1
                sz = file_size(fp)
                if sz is not None:
                    orphan_bytes += sz

print("\n=== AUDIO DIR VS DB ===")
print(run(["du", "-sh", "/data/uploads/audio"]))
print(f"DB-referenced audio on disk: {human(total_bytes)} ({sum(int(v['ok']) for v in by_status.values())} files)")
print(f"Orphan files under /data/uploads/audio (not in tracks.audio_path): {orphan_count}, {human(orphan_bytes)}")

print("\n=== LARGEST STATUSES DETAIL (avg) ===")
for status, v in sorted(by_status.items(), key=lambda kv: int(kv[1]["bytes"]), reverse=True):
    ok = int(v["ok"])
    if ok == 0:
        continue
    avg = int(v["bytes"]) / ok
    print(f"{status}: avg {human(int(avg))} per file with audio on disk")

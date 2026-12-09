#!/usr/bin/env python3
"""Read-only: how much /data/uploads/upload-drafts can be safely deleted."""
from __future__ import annotations

from collections import defaultdict
from pathlib import Path
import json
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


def psql(url: str, sql: str, tuples: bool = False) -> str:
    cmd = ["psql", url, "-At", "-F", "\x1f", "-c", sql] if tuples else ["psql", url, "-c", sql]
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode != 0:
        sys.stderr.write(r.stderr or r.stdout or "psql failed\n")
        sys.exit(r.returncode)
    return r.stdout or ""


def collect_rels(audio_rel: str, cover_rel: str, payload_json: str) -> list[str]:
    rels: list[str] = []
    if audio_rel.strip():
        rels.append(audio_rel.strip())
    if cover_rel.strip():
        rels.append(cover_rel.strip())
    try:
        payload = json.loads(payload_json) if payload_json else {}
    except Exception:
        payload = {}
    album = payload.get("albumTracks") if isinstance(payload, dict) else None
    if isinstance(album, list):
        for t in album:
            if not isinstance(t, dict):
                continue
            for k in ("audioRelPath", "coverRelPath"):
                p = t.get(k)
                if isinstance(p, str) and p.strip():
                    rels.append(p.strip())
    return rels


url = db_url()
drafts_dir = Path("/data/uploads/upload-drafts")

print("=== DB upload_drafts by status ===")
print(
    psql(
        url,
        """
SELECT status,
       COUNT(*) AS n,
       COUNT(*) FILTER (WHERE expires_at < NOW()) AS past_expires,
       COUNT(*) FILTER (WHERE expires_at >= NOW()) AS future_expires
FROM upload_drafts
GROUP BY status
ORDER BY n DESC;
""",
    )
)

print("=== Live active (KEEP) ===")
print(
    psql(
        url,
        """
SELECT status, COUNT(*) AS n, MIN(expires_at) AS soonest, MAX(expires_at) AS latest
FROM upload_drafts
WHERE status IN ('collecting','awaiting_payment','paid')
  AND expires_at >= NOW()
GROUP BY status
ORDER BY status;
""",
    )
)

print("=== Overdue active (cron should expire) ===")
print(
    psql(
        url,
        """
SELECT status, COUNT(*) AS n
FROM upload_drafts
WHERE status IN ('collecting','awaiting_payment','paid')
  AND expires_at < NOW()
GROUP BY status
ORDER BY status;
""",
    )
)

# All drafts for path collection
all_rows = psql(
    url,
    """
SELECT id, status, audio_rel_path, cover_rel_path, payload_json,
       (expires_at >= NOW()) AS not_expired
FROM upload_drafts;
""",
    tuples=True,
)

live_rows = psql(
    url,
    """
SELECT id, status, audio_rel_path, cover_rel_path, payload_json
FROM upload_drafts
WHERE status IN ('collecting','awaiting_payment','paid')
  AND expires_at >= NOW();
""",
    tuples=True,
)

keep_names: set[str] = set()
keep_draft_ids: set[str] = set()
for line in live_rows.splitlines():
    if not line.strip():
        continue
    parts = line.split("\x1f")
    if len(parts) < 5:
        continue
    draft_id, _status, audio_rel, cover_rel, payload_json = parts[:5]
    keep_draft_ids.add(draft_id)
    for rel in collect_rels(audio_rel or "", cover_rel or "", payload_json or ""):
        keep_names.add(os.path.basename(rel))

by_status = defaultdict(lambda: {"files": 0, "bytes": 0})
for line in all_rows.splitlines():
    if not line.strip():
        continue
    parts = line.split("\x1f")
    if len(parts) < 6:
        continue
    draft_id, status, audio_rel, cover_rel, payload_json, _not_expired = parts[:6]
    bytes_sum = 0
    files_sum = 0
    for rel in collect_rels(audio_rel or "", cover_rel or "", payload_json or ""):
        fp = drafts_dir / os.path.basename(rel)
        try:
            bytes_sum += fp.stat().st_size
            files_sum += 1
        except OSError:
            pass
    legacy = drafts_dir / draft_id
    if legacy.is_dir():
        for root, _dirs, files in os.walk(legacy):
            for f in files:
                try:
                    bytes_sum += (Path(root) / f).stat().st_size
                    files_sum += 1
                except OSError:
                    pass
    by_status[status]["files"] += files_sum
    by_status[status]["bytes"] += bytes_sum

print("=== Referenced media still on disk by status ===")
print(f"{'status':<20} {'files':>8} {'size':>12}")
for st, v in sorted(by_status.items(), key=lambda kv: kv[1]["bytes"], reverse=True):
    print(f"{st:<20} {v['files']:>8} {human(v['bytes']):>12}")

if not drafts_dir.is_dir():
    print("drafts dir missing")
    sys.exit(0)

total = int(subprocess.check_output(["du", "-sb", str(drafts_dir)], text=True).split()[0])

keep_bytes = 0
keep_files = 0
reclaim_bytes = 0
reclaim_files = 0
for root, _dirs, files in os.walk(drafts_dir):
    for f in files:
        fp = Path(root) / f
        try:
            sz = fp.stat().st_size
        except OSError:
            continue
        rel = str(fp.relative_to(drafts_dir))
        top = rel.split("/")[0]
        keep = f in keep_names or top in keep_draft_ids
        if keep:
            keep_bytes += sz
            keep_files += 1
        else:
            reclaim_bytes += sz
            reclaim_files += 1

print("\n=== SUMMARY ===")
print(f"Folder total:     {human(total)}")
print(f"KEEP (live):      {human(keep_bytes)}  / {keep_files} files  ({len(keep_draft_ids)} drafts)")
print(f"CAN DELETE:       {human(reclaim_bytes)}  / {reclaim_files} files")
if total:
    print(f"Reclaim share:    {100.0 * reclaim_bytes / total:.1f}% of upload-drafts")

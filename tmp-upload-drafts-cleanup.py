#!/usr/bin/env python3
"""Delete reclaimable upload-draft files; keep live non-expired active drafts."""
from __future__ import annotations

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
if not drafts_dir.is_dir():
    raise SystemExit("drafts dir missing")

before = int(subprocess.check_output(["du", "-sb", str(drafts_dir)], text=True).split()[0])
print(f"BEFORE: {human(before)}")

# Mark overdue active drafts expired (files removed below if not in KEEP)
print("=== Expire overdue active drafts in DB ===")
print(
    psql(
        url,
        """
UPDATE upload_drafts
SET status = 'expired', updated_at = NOW()
WHERE status IN ('collecting','awaiting_payment','paid')
  AND expires_at < NOW();
""",
    )
)

live = psql(
    url,
    """
SELECT id, audio_rel_path, cover_rel_path, payload_json
FROM upload_drafts
WHERE status IN ('collecting','awaiting_payment','paid')
  AND expires_at >= NOW();
""",
    tuples=True,
)

keep_names: set[str] = set()
keep_draft_ids: set[str] = set()
for line in live.splitlines():
    if not line.strip():
        continue
    parts = line.split("\x1f")
    if len(parts) < 4:
        continue
    draft_id, audio_rel, cover_rel, payload_json = parts[0], parts[1], parts[2], parts[3]
    keep_draft_ids.add(draft_id)
    for rel in collect_rels(audio_rel or "", cover_rel or "", payload_json or ""):
        keep_names.add(os.path.basename(rel))

print(f"KEEP drafts: {len(keep_draft_ids)}")
print(f"KEEP basenames: {len(keep_names)}")

deleted_files = 0
deleted_bytes = 0
kept_files = 0
kept_bytes = 0
errors = 0

# Delete files first
for root, _dirs, files in os.walk(drafts_dir, topdown=False):
    root_p = Path(root)
    for f in files:
        fp = root_p / f
        try:
            sz = fp.stat().st_size
        except OSError:
            errors += 1
            continue
        rel = str(fp.relative_to(drafts_dir))
        top = rel.split("/")[0]
        keep = f in keep_names or top in keep_draft_ids
        if keep:
            kept_files += 1
            kept_bytes += sz
            continue
        try:
            fp.unlink()
            deleted_files += 1
            deleted_bytes += sz
        except OSError as e:
            errors += 1
            print(f"ERR unlink {fp}: {e}")

# Remove empty dirs (except drafts_dir itself); never remove kept legacy draft dirs if non-empty
for root, dirs, files in os.walk(drafts_dir, topdown=False):
    root_p = Path(root)
    if root_p == drafts_dir:
        continue
    rel = str(root_p.relative_to(drafts_dir))
    top = rel.split("/")[0]
    if top in keep_draft_ids:
        continue
    try:
        if not any(root_p.iterdir()):
            root_p.rmdir()
    except OSError:
        pass

after = int(subprocess.check_output(["du", "-sb", str(drafts_dir)], text=True).split()[0])
print("\n=== RESULT ===")
print(f"Deleted files: {deleted_files}, {human(deleted_bytes)}")
print(f"Kept files:    {kept_files}, {human(kept_bytes)}")
print(f"Errors:        {errors}")
print(f"AFTER:         {human(after)}")
print(f"Freed:         {human(before - after)}")

print("\n=== df -h / ===")
print(subprocess.check_output(["df", "-h", "/"], text=True))
print("=== du upload-drafts ===")
print(subprocess.check_output(["du", "-sh", str(drafts_dir)], text=True))

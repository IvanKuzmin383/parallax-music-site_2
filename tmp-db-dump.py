#!/usr/bin/env python3
from pathlib import Path
import subprocess
import sys
from datetime import datetime, timezone

stamp = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")
out = Path(f"/tmp/parallaxmusic-db-{stamp}.dump")


def db_url() -> str:
    text = Path("/var/www/parallaxmusic/.env").read_text()
    for line in text.splitlines():
        if line.startswith("DATABASE_URL="):
            return line.split("=", 1)[1].strip().strip('"').strip("'")
    raise SystemExit("DATABASE_URL missing")


url = db_url()
print(f"Dumping to {out} ...", flush=True)
r = subprocess.run(["pg_dump", url, "-Fc", "-f", str(out)], capture_output=True, text=True)
if r.returncode != 0:
    sys.stderr.write(r.stderr or r.stdout or "pg_dump failed\n")
    sys.exit(r.returncode)
size = out.stat().st_size
print(f"DONE_PATH={out}")
print(f"SIZE_BYTES={size}")
print(f"SIZE_MB={size / (1024 * 1024):.2f}")

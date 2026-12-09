#!/usr/bin/env python3
"""Show and update autopay plan for a user (Selectel)."""
from pathlib import Path
import subprocess
import sys

EMAIL = "zet.pravo74@mail.ru"
NEW_PLAN = "pro"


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
    return r.stdout.strip()


url = db_url()
email_sql = EMAIL.replace("'", "''")

print("=== BEFORE ===")
before = psql(
    url,
    f"""
SELECT id, email, subscription_name, subscription_expires_at,
       autopay_enabled, autopay_plan_id, autopay_period, autopay_periods_count,
       autopay_next_charge_at,
       tbank_rebill_id IS NOT NULL AS has_tbank,
       yookassa_payment_method_id IS NOT NULL AS has_yookassa
FROM cabinet_users
WHERE lower(email) = lower('{email_sql}');
""",
)
print(before or "(no user)")
if not before:
    sys.exit(1)

# update only autopay_plan_id
psql(
    url,
    f"""
UPDATE cabinet_users
SET autopay_plan_id = '{NEW_PLAN}'
WHERE lower(email) = lower('{email_sql}')
  AND autopay_plan_id IS DISTINCT FROM '{NEW_PLAN}';
""",
)

print("=== AFTER ===")
after = psql(
    url,
    f"""
SELECT id, email, subscription_name, subscription_expires_at,
       autopay_enabled, autopay_plan_id, autopay_period, autopay_periods_count,
       autopay_next_charge_at
FROM cabinet_users
WHERE lower(email) = lower('{email_sql}');
""",
)
print(after)

#!/usr/bin/env python3
"""Set autopay to Pro month x1 with next charge = subscription expiry for zet.pravo74@mail.ru."""
from pathlib import Path
import subprocess

EMAIL = "zet.pravo74@mail.ru"


def db_url() -> str:
    text = Path("/var/www/parallaxmusic/.env").read_text()
    for line in text.splitlines():
        if line.startswith("DATABASE_URL="):
            return line.split("=", 1)[1].strip().strip('"').strip("'")
    raise SystemExit("DATABASE_URL missing")


def psql(url: str, sql: str) -> str:
    r = subprocess.run(["psql", url, "-c", sql], capture_output=True, text=True)
    out = (r.stdout or "") + (r.stderr or "")
    if r.returncode != 0:
        raise SystemExit(out)
    return out


url = db_url()
e = EMAIL.replace("'", "''")

print("=== BEFORE ===")
print(
    psql(
        url,
        f"""
SELECT email, subscription_name, subscription_expires_at,
       autopay_enabled, autopay_plan_id, autopay_period, autopay_periods_count,
       autopay_next_charge_at,
       (tbank_rebill_id IS NOT NULL AND length(trim(tbank_rebill_id))>0) AS has_tbank
FROM cabinet_users WHERE lower(email)=lower('{e}');
""",
    )
)

print("=== LAST PAID ORDER ===")
print(
    psql(
        url,
        f"""
SELECT id, payment_id, plan_id, period, periods_count, total_amount, paid_at, is_recurring_renewal
FROM orders
WHERE lower(user_email)=lower('{e}') AND status='paid'
ORDER BY coalesce(paid_at, created_at) DESC
LIMIT 3;
""",
    )
)

# Restore schedule so next charge is Pro; do not invent rebill_id.
print("=== UPDATE ===")
print(
    psql(
        url,
        f"""
UPDATE cabinet_users
SET autopay_plan_id = 'pro',
    autopay_period = 'month',
    autopay_periods_count = 1,
    autopay_next_charge_at = subscription_expires_at,
    autopay_enabled = CASE
      WHEN tbank_rebill_id IS NOT NULL AND length(trim(tbank_rebill_id)) > 0 THEN true
      ELSE autopay_enabled
    END
WHERE lower(email)=lower('{e}');
""",
    )
)

print("=== AFTER ===")
print(
    psql(
        url,
        f"""
SELECT email, subscription_name, subscription_expires_at,
       autopay_enabled, autopay_plan_id, autopay_period, autopay_periods_count,
       autopay_next_charge_at,
       (tbank_rebill_id IS NOT NULL AND length(trim(tbank_rebill_id))>0) AS has_tbank
FROM cabinet_users WHERE lower(email)=lower('{e}');
""",
    )
)

#!/usr/bin/env python3
"""Set monthly Pro autopay (849 RUB) for aleftina.edelweiss13@gmail.com."""
from pathlib import Path
import subprocess
import sys

EMAIL = "aleftina.edelweiss13@gmail.com"
NEW_PLAN = "pro"
NEW_PERIOD = "month"
NEW_PERIODS = 1


def db_url() -> str:
    text = Path("/var/www/parallaxmusic/.env").read_text()
    for line in text.splitlines():
        if line.startswith("DATABASE_URL="):
            return line.split("=", 1)[1].strip().strip('"').strip("'")
    raise SystemExit("DATABASE_URL missing")


def psql(url: str, sql: str, tuples_only: bool = False) -> str:
    cmd = ["psql", url, "-c", sql]
    if tuples_only:
        cmd = ["psql", url, "-At", "-F", "\t", "-c", sql]
    r = subprocess.run(cmd, capture_output=True, text=True)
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
       (tbank_rebill_id IS NOT NULL AND length(trim(tbank_rebill_id))>0) AS has_tbank,
       (yookassa_payment_method_id IS NOT NULL AND length(trim(yookassa_payment_method_id))>0) AS has_yookassa
FROM cabinet_users
WHERE lower(email)=lower('{e}');
""",
    )
)

exists = psql(
    url,
    f"SELECT 1 FROM cabinet_users WHERE lower(email)=lower('{e}');",
    tuples_only=True,
).strip()
if not exists:
    print("USER NOT FOUND")
    sys.exit(1)

print("=== RECENT ORDERS ===")
print(
    psql(
        url,
        f"""
SELECT id, status, plan_id, period, periods_count, total_amount,
       created_at, paid_at, is_recurring_renewal
FROM orders
WHERE lower(user_email)=lower('{e}')
ORDER BY created_at DESC
LIMIT 8;
""",
    )
)

# Enable only if TBank binding exists (billing requires it).
print("=== UPDATE ===")
print(
    psql(
        url,
        f"""
UPDATE cabinet_users
SET autopay_plan_id = '{NEW_PLAN}',
    autopay_period = '{NEW_PERIOD}',
    autopay_periods_count = {NEW_PERIODS},
    autopay_next_charge_at = COALESCE(subscription_expires_at, autopay_next_charge_at, NOW()),
    autopay_enabled = CASE
      WHEN tbank_rebill_id IS NOT NULL AND length(trim(tbank_rebill_id)) > 0 THEN true
      ELSE false
    END,
    autopay_last_reminder_sent_at = NULL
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
FROM cabinet_users
WHERE lower(email)=lower('{e}');
""",
    )
)

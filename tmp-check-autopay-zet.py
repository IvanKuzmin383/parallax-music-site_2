#!/usr/bin/env python3
from pathlib import Path
import subprocess

EMAIL = "zet.pravo74@mail.ru"


def db_url() -> str:
    text = Path("/var/www/parallaxmusic/.env").read_text()
    for line in text.splitlines():
        if line.startswith("DATABASE_URL="):
            return line.split("=", 1)[1].strip().strip('"').strip("'")
    raise SystemExit("DATABASE_URL missing")


def psql(url: str, sql: str) -> None:
    r = subprocess.run(["psql", url, "-c", sql], capture_output=True, text=True)
    print(r.stdout)
    if r.stderr:
        print(r.stderr)


url = db_url()
e = EMAIL.replace("'", "''")

print("=== USER ===")
psql(
    url,
    f"""
SELECT email, subscription_name, subscription_expires_at,
       autopay_enabled, autopay_plan_id, autopay_period, autopay_periods_count,
       autopay_next_charge_at,
       (tbank_rebill_id IS NOT NULL AND length(tbank_rebill_id)>0) AS has_tbank,
       (yookassa_payment_method_id IS NOT NULL AND length(yookassa_payment_method_id)>0) AS has_yookassa
FROM cabinet_users
WHERE lower(email)=lower('{e}');
""",
)

print("=== PENDING AUTOPAY ===")
psql(
    url,
    f"""
SELECT email, plan_id, period, periods_count, created_at,
       (tbank_rebill_id IS NOT NULL) AS has_tbank,
       (yookassa_payment_method_id IS NOT NULL) AS has_yookassa
FROM pending_subscription_autopay
WHERE lower(email)=lower('{e}');
""",
)

print("=== RECENT ORDERS ===")
psql(
    url,
    f"""
SELECT id, order_type, status, plan_id, period, periods_count, total_amount,
       created_at, paid_at, is_recurring_renewal
FROM orders
WHERE lower(user_email)=lower('{e}')
ORDER BY created_at DESC
LIMIT 8;
""",
)

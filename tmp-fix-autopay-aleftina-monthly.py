#!/usr/bin/env python3
"""Align aleftina to real monthly Pro autopay (849): next charge = last paid + 1 month."""
from pathlib import Path
import subprocess
import sys

EMAIL = "aleftina.edelweiss13@gmail.com"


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


def psql_at(url: str, sql: str) -> str:
    r = subprocess.run(["psql", url, "-At", "-F", "\t", "-c", sql], capture_output=True, text=True)
    if r.returncode != 0:
        raise SystemExit(r.stderr or r.stdout)
    return (r.stdout or "").strip()


url = db_url()
e = EMAIL.replace("'", "''")

print("=== BEFORE ===")
print(
    psql(
        url,
        f"""
SELECT id, email, subscription_name, subscription_expires_at,
       autopay_enabled, autopay_plan_id, autopay_period, autopay_periods_count,
       autopay_next_charge_at,
       (tbank_rebill_id IS NOT NULL AND length(trim(tbank_rebill_id))>0) AS has_tbank
FROM cabinet_users WHERE lower(email)=lower('{e}');
""",
    )
)

row = psql_at(
    url,
    f"""
SELECT u.id,
       o.paid_at::text,
       (u.tbank_rebill_id IS NOT NULL AND length(trim(u.tbank_rebill_id))>0),
       (o.paid_at + interval '1 month')::text
FROM cabinet_users u
JOIN LATERAL (
  SELECT paid_at FROM orders
  WHERE lower(user_email)=lower(u.email)
    AND status='paid'
    AND order_type='subscription'
  ORDER BY paid_at DESC NULLS LAST
  LIMIT 1
) o ON true
WHERE lower(u.email)=lower('{e}');
""",
)
if not row:
    print("USER NOT FOUND or no paid subscription order")
    sys.exit(1)

user_id, paid_at_raw, has_tbank, next_raw = row.split("\t")
if has_tbank not in ("t", "true", "1"):
    print("No tbank binding; cannot enable autopay safely")
    sys.exit(1)

print(f"last_paid={paid_at_raw}")
print(f"next_charge={next_raw}")

print("=== UPDATE USER ===")
print(
    psql(
        url,
        f"""
UPDATE cabinet_users
SET subscription_name = 'Pro',
    subscription_expires_at = '{next_raw}'::timestamptz,
    autopay_enabled = true,
    autopay_plan_id = 'pro',
    autopay_period = 'month',
    autopay_periods_count = 1,
    autopay_next_charge_at = '{next_raw}'::timestamptz,
    autopay_last_reminder_sent_at = NULL
WHERE id = '{user_id}';
""",
    )
)

print("=== UPDATE ARTIST SLOTS (if any) ===")
print(
    psql(
        url,
        f"""
UPDATE cabinet_user_artist_subscriptions
SET subscription_name = 'Pro',
    subscription_expires_at = '{next_raw}'::timestamptz,
    updated_at = NOW()
WHERE user_id = '{user_id}';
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
FROM cabinet_users WHERE id = '{user_id}';
""",
    )
)
print(
    psql(
        url,
        f"""
SELECT artist_name, subscription_name, subscription_expires_at
FROM cabinet_user_artist_subscriptions
WHERE user_id = '{user_id}'
ORDER BY artist_name NULLS FIRST;
""",
    )
)

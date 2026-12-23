"""Collect Wordstat observations. Dry run unless --execute is provided."""

import argparse
import calendar
import csv
import hashlib
import json
import os
import time
from datetime import datetime, timezone
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import HTTPRedirectHandler, Request, build_opener

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / "seo-research" / "wordstat-data"
BASE = "https://searchapi.api.cloud.yandex.net/v2/wordstat/"
CREDENTIALS = ("YANDEX_FOLDER_ID", "YANDEX_API_KEY", "YANDEX_IAM_TOKEN")


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def credentials():
    values = {}
    for line in (ROOT / ".env").read_text(encoding="utf-8-sig").splitlines():
        name, _, value = line.partition("=")
        if name.strip() in CREDENTIALS:
            values[name.strip()] = value.strip().strip('"').strip("'")
    values.update({name: os.environ[name] for name in CREDENTIALS if name in os.environ})
    folder = values.get("YANDEX_FOLDER_ID")
    key, token = values.get("YANDEX_API_KEY"), values.get("YANDEX_IAM_TOKEN")
    if not folder or not (key or token):
        raise SystemExit("Нужны YANDEX_FOLDER_ID и YANDEX_API_KEY либо YANDEX_IAM_TOKEN в корневом .env")
    return folder, f"Api-Key {key}" if key else f"Bearer {token}"


def read_keywords(path):
    if path.suffix.lower() == ".csv":
        with path.open(encoding="utf-8-sig", newline="") as source:
            return [row["keyword"] for row in csv.DictReader(source)]
    return path.read_text(encoding="utf-8-sig").splitlines()


def tasks(args):
    keywords = [*args.phrase, *(read_keywords(args.input) if args.input else [])]
    for keyword in dict.fromkeys(" ".join(item.split()).lower() for item in keywords):
        if not keyword:
            continue
        if args.dynamics:
            yield keyword, "monthly", "dynamics", {
                "phrase": keyword, "period": "PERIOD_MONTHLY",
                "fromDate": args.dynamics[0] + "T00:00:00Z",
                "toDate": args.dynamics[1] + "T00:00:00Z",
            }
            continue
        if any(char in keyword for char in '"![]()|'):
            raise SystemExit("Передайте исходные фразы без операторов; режим задаётся параметрами скрипта")
        yield keyword, "broad", "topRequests", {"phrase": keyword, "numPhrases": 50}
        if not args.broad_only:
            yield keyword, "quoted", "topRequests", {"phrase": f'"{keyword}"', "numPhrases": 1}
        if args.exact_forms:
            fixed = " ".join(f"!{word}" for word in keyword.split())
            yield keyword, "exact_forms", "topRequests", {"phrase": f'"{fixed}"', "numPhrases": 1}


def atomic_json(path, value):
    temp = path.with_suffix(".tmp")
    temp.write_text(json.dumps(value, ensure_ascii=False, indent=2), encoding="utf-8")
    temp.replace(path)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path)
    parser.add_argument("--phrase", action="append", default=[])
    parser.add_argument("--region", default="225")
    parser.add_argument("--max-calls", type=int, default=6)
    parser.add_argument("--retries", type=int, default=1)
    parser.add_argument("--cache-days", type=int, default=14)
    parser.add_argument("--broad-only", action="store_true")
    parser.add_argument("--exact-forms", action="store_true")
    parser.add_argument("--dynamics", nargs=2, metavar=("FROM", "TO"))
    parser.add_argument("--execute", action="store_true")
    args = parser.parse_args()
    if not args.region.isdecimal() or min(args.max_calls, args.cache_days) < 1 or not 0 <= args.retries <= 3:
        parser.error("Некорректные регион, лимит, срок кеша или число повторов")
    if args.dynamics:
        start, end = (datetime.strptime(date, "%Y-%m-%d").date() for date in args.dynamics)
        if start >= end or start.day != 1 or end.day != calendar.monthrange(end.year, end.month)[1]:
            parser.error("Укажите первый день начального и последний день конечного месяца")
    queue = list(tasks(args))
    if not queue:
        parser.error("Укажите --input или --phrase")
    calls = min(args.max_calls, len(queue) * (1 + args.retries))
    print(f"Наблюдений: {len(queue)}. Максимум HTTP-попыток: {calls}, до {calls * 0.02:.2f} руб. по тарифу 20 руб./1000.")
    if not args.execute:
        return

    folder, auth = credentials()
    raw_dir = DATA / "raw"
    raw_dir.mkdir(parents=True, exist_ok=True)
    now = datetime.now(timezone.utc)
    stamp = now.strftime("%Y%m%dT%H%M%S%fZ") + f"-{os.getpid()}"
    opener = build_opener(NoRedirect)
    attempts = 0
    failed = False
    with (DATA / f"observations-{stamp}.csv").open("x", encoding="utf-8-sig", newline="") as output:
        writer = csv.writer(output, delimiter=";")
        writer.writerow(["keyword", "method", "query", "region", "device", "collected_at_utc", "period", "count", "raw_file"])
        for keyword, mode, endpoint, params in queue:
            body = {**params, "regions": [args.region], "devices": ["DEVICE_ALL"]}
            identity = json.dumps([endpoint, body], ensure_ascii=False, sort_keys=True).encode()
            digest = hashlib.sha256(identity).hexdigest()
            snapshots = sorted(raw_dir.glob(f"{digest}-*.json"), reverse=True)
            hit = snapshots[0] if snapshots else None
            if hit and time.time() - hit.stat().st_mtime <= args.cache_days * 86400:
                record = json.loads(hit.read_text(encoding="utf-8"))
            else:
                if attempts >= args.max_calls:
                    break
                for retry in range(args.retries + 1):
                    if attempts >= args.max_calls:
                        break
                    attempts += 1
                    request = Request(
                        BASE + endpoint, data=json.dumps({**body, "folderId": folder}).encode(),
                        headers={"Authorization": auth, "Content-Type": "application/json"}, method="POST",
                    )
                    try:
                        with opener.open(request, timeout=35) as response:
                            payload = json.load(response)
                        if endpoint == "topRequests":
                            if "totalCount" in payload:
                                int(payload["totalCount"])
                        elif not isinstance(payload["results"], list):
                            raise ValueError("Invalid dynamics response")
                    except (HTTPError, URLError, TimeoutError) as error:
                        code = getattr(error, "code", None)
                        if retry < args.retries and attempts < args.max_calls and (code is None or code in (429, 500, 502, 503, 504)):
                            time.sleep(2 ** (retry + 1))
                            continue
                        print(f"Сбор остановлен: HTTP {code}" if code else "Сбор остановлен: ошибка сети")
                        failed = True
                        break
                    except (KeyError, TypeError, ValueError):
                        print("Сбор остановлен: неожиданный формат ответа")
                        failed = True
                        break
                    record = {"collected_at_utc": datetime.now(timezone.utc).isoformat(), "method": endpoint, "request": body, "response": payload}
                    hit = raw_dir / f"{digest}-{stamp}.json"
                    atomic_json(hit, record)
                    time.sleep(0.15)
                    break
                if failed or not hit:
                    break
            response = record["response"]
            points = [("rolling_30_days_as_reported", response.get("totalCount"))] if endpoint == "topRequests" else [
                (point["date"], point.get("count")) for point in response["results"]
            ]
            for period, count in points:
                writer.writerow([keyword, mode, body["phrase"], args.region, "all", record["collected_at_utc"], period, count, hit.name])
            output.flush()
    print(f"HTTP-попыток: {attempts}. CSV: observations-{stamp}.csv")
    if failed:
        raise SystemExit(2)


if __name__ == "__main__":
    main()

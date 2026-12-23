"""Collect a capped, reproducible Yandex Search API desktop SERP sample."""

import argparse
import base64
import csv
import hashlib
import json
import time
from datetime import datetime, timezone
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import Request, build_opener
from xml.etree import ElementTree

from collect_wordstat import DATA, NoRedirect, atomic_json, credentials, read_keywords

URL = "https://searchapi.api.cloud.yandex.net/v2/web/search"
DESKTOP = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", type=Path)
    parser.add_argument("--max-calls", type=int, default=35)
    parser.add_argument("--execute", action="store_true")
    args = parser.parse_args()
    if args.max_calls < 1:
        parser.error("Invalid --max-calls")
    phrases = list(dict.fromkeys(p.strip() for p in read_keywords(args.input) if p.strip()))
    print(f"Queries: {len(phrases)}. Maximum HTTP attempts: {min(len(phrases), args.max_calls)}.")
    if not args.execute:
        return
    folder, auth = credentials()
    raw = DATA / "serp-raw"
    raw.mkdir(parents=True, exist_ok=True)
    opener = build_opener(NoRedirect)
    now = datetime.now(timezone.utc)
    attempts = 0
    with (DATA / "yandex-serp.csv").open("w", encoding="utf-8-sig", newline="") as file:
        writer = csv.writer(file, delimiter=";")
        writer.writerow(["keyword", "region", "device", "collected_at_utc", "position", "url", "title", "status"])
        for phrase in phrases:
            body = {
                "query": {"searchType": "SEARCH_TYPE_RU", "queryText": phrase, "page": "0"},
                "groupSpec": {"groupMode": "GROUP_MODE_FLAT", "groupsOnPage": "10", "docsInGroup": "1"},
                "region": "225", "userAgent": DESKTOP, "responseFormat": "FORMAT_XML",
            }
            key = hashlib.sha256(json.dumps(body, sort_keys=True).encode()).hexdigest()
            snapshot = raw / f"{now.date()}-{key}.json"
            if not snapshot.exists():
                if attempts >= args.max_calls:
                    break
                request = Request(URL, data=json.dumps({**body, "folderId": folder}).encode(),
                                  headers={"Authorization": auth, "Content-Type": "application/json"}, method="POST")
                attempts += 1
                try:
                    with opener.open(request, timeout=25) as response:
                        raw_data = json.load(response)["rawData"]
                    record = {"captured": datetime.now(timezone.utc).isoformat(), "request": body, "rawData": raw_data}
                    atomic_json(snapshot, record)
                    time.sleep(0.25)
                except (HTTPError, URLError, TimeoutError, ValueError, KeyError) as error:
                    print(f"Stopped at attempt {attempts}: {type(error).__name__} {getattr(error, 'code', '')}")
                    raise SystemExit(2)
            record = json.loads(snapshot.read_text(encoding="utf-8"))
            xml = ElementTree.fromstring(base64.b64decode(record["rawData"]))
            docs = xml.findall(".//group/doc")
            if not docs:
                writer.writerow([phrase, 225, "desktop", record["captured"], "", "", "", "API returned no organic documents"])
            for position, doc in enumerate(docs, 1):
                title = doc.find("title")
                writer.writerow([phrase, 225, "desktop", record["captured"], position, doc.findtext("url", ""),
                                 "".join(title.itertext()) if title is not None else "", "observed"])
            file.flush()
    print(f"Search API HTTP attempts: {attempts}")


if __name__ == "__main__":
    main()

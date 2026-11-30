"""Nieuws over nieuwe producten en zaken, via Google News-RSS (gratis).

Supermarkten en vakmedia melden nieuwe producten vaak eerder dan dat er
social posts over komen. Eigen RSS-feeds kun je toevoegen in Instellingen.
"""
from __future__ import annotations

import hashlib
import time
import xml.etree.ElementTree as ET
from email.utils import parsedate_to_datetime
from urllib.parse import quote_plus

import requests

from .. import db

GOOGLE_NEWS = "https://news.google.com/rss/search?q={q}+when:7d&hl=nl&gl=NL&ceid=NL:nl"
HEADERS = {"User-Agent": "Mozilla/5.0 (X11; CrOS x86_64) Snackspert-Trendradar/1.0"}
PAUSE_S = 2.0          # Google News geeft '429 Too Many Requests' bij te snel achter elkaar
BACKOFF_S = 30.0


def parse_feed(xml_text: str, query: str) -> list[dict]:
    root = ET.fromstring(xml_text)
    items = []
    for item in root.iter("item"):
        title = (item.findtext("title") or "").strip()
        link = (item.findtext("link") or "").strip()
        if not title:
            continue
        pub = item.findtext("pubDate")
        try:
            published = db.iso(parsedate_to_datetime(pub)) if pub else db.iso(db.now())
        except (TypeError, ValueError):
            published = db.iso(db.now())
        source = item.find("source")
        outlet = source.text.strip() if source is not None and source.text else ""
        if not outlet and " - " in title:
            outlet = title.rsplit(" - ", 1)[1]
        items.append({
            "id": "nieuws:" + hashlib.sha1((link or title).encode()).hexdigest()[:16],
            "title": title,
            "url": link,
            "outlet": outlet,
            "published_at": published,
            "query": query,
        })
    return items


def fetch(queries: list[str], extra_feeds: list[str]) -> tuple[list[dict], list[str]]:
    items: list[dict] = []
    errors: list[str] = []
    targets = [(q, GOOGLE_NEWS.format(q=quote_plus(f'"{q}"' if " " in q else q))) for q in queries]
    targets += [(url, url) for url in extra_feeds]
    google_blocked = False
    for i, (label, url) in enumerate(targets):
        is_google = url.startswith("https://news.google.com/")
        if is_google and google_blocked:
            continue
        if i and is_google:
            time.sleep(PAUSE_S)
        try:
            r = requests.get(url, headers=HEADERS, timeout=30)
            if r.status_code == 429 and is_google:
                # Even wachten en één keer opnieuw; blijft het 429, dan de rest van Google deze ronde overslaan.
                time.sleep(min(120.0, float(r.headers.get("Retry-After") or BACKOFF_S)))
                r = requests.get(url, headers=HEADERS, timeout=30)
                if r.status_code == 429:
                    google_blocked = True
                    left = sum(1 for _, u in targets[i:] if u.startswith("https://news.google.com/"))
                    errors.append(f"Google News vraagt om rustiger aan te doen (429): {left} zoekopdrachten "
                                  "overgeslagen, volgende ronde weer")
                    continue
            r.raise_for_status()
            items.extend(parse_feed(r.text, label))
        except (requests.RequestException, ET.ParseError) as exc:
            errors.append(f"nieuws '{label}': {exc}")
    return items, errors

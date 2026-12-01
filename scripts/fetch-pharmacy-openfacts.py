"""Download only public catalog metadata for a local pharmacy prompt preview.

No LLM calls. Photos are fetched later only for selected, matching products.
"""
import json
import re
import time
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "scratch" / "pharmacy-prompt-preview"
OUT.mkdir(parents=True, exist_ok=True)
SESSION = requests.Session()
SESSION.headers.update({"User-Agent": "CompanyGenLocalPreview/1.0 (product catalog audit)"})


def fetch(host, brazil=True, max_pages=6):
    collected = []
    for page in range(1, max_pages + 1):
        params = {
            "search_simple": 1, "action": "process", "json": 1, "page_size": 100, "page": page,
            "fields": "code,product_name,brands,image_front_url,categories_tags,quantity",
        }
        if brazil:
            params.update({"tagtype_0": "countries", "tag_contains_0": "contains", "tag_0": "brazil"})
        response = SESSION.get(f"https://world.{host}.org/cgi/search.pl", params=params, timeout=40)
        response.raise_for_status()
        page_data = response.json()
        collected.extend(page_data.get("products") or [])
        if page * 100 >= int(page_data.get("count") or 0):
            break
        time.sleep(0.2)
    return collected


def clean(text):
    return re.sub(r"\s+", " ", str(text or "")).strip()


def usable(item):
    name = clean(item.get("product_name"))
    image = clean(item.get("image_front_url"))
    return len(name) >= 7 and len(name) <= 140 and "�" not in name and image.startswith("https://images.") and item.get("code")


products = fetch("openproductsfacts")
beauty = fetch("openbeautyfacts")
global_beauty = fetch("openbeautyfacts", brazil=False, max_pages=4)
usable_products = [p for p in products if usable(p)]
usable_beauty = [p for p in beauty if usable(p)]
usable_global_beauty = [p for p in global_beauty if usable(p)]
for name, rows in [("openproductsfacts", usable_products), ("openbeautyfacts", usable_beauty), ("openbeautyfacts-global", usable_global_beauty)]:
    (OUT / f"{name}-candidates.json").write_text(json.dumps(rows, ensure_ascii=False, indent=2), encoding="utf-8")
    print(name, "usable", len(rows))
    for item in rows[:12]:
        print(" ", item.get("code"), clean(item.get("product_name")), "|", clean(item.get("brands")))

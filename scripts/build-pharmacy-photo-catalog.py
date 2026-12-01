"""Build a photo-matched, 200-item demo context from Open Facts records.

No LLM calls. Names and images retain their source barcode relationship.
"""
import base64
import hashlib
import json
import re
import unicodedata
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "scratch" / "pharmacy-prompt-preview"
ASSETS = OUT / "assets"
ASSETS.mkdir(parents=True, exist_ok=True)
HEADERS = {"User-Agent": "CompanyGenLocalPreview/1.0 (product photo audit)"}
DRUG_CODES = [
    "7896862926120", "7896094930254", "1590599298951", "7896015511166",
    "7896094921146", "7896094910553", "5889962943779", "7891142982186",
    "7891010255879", "7896016809026", "7899547537949", "7896714273587",
    "7896094918603", "7896015516970", "7896094910546", "7891058002848",
    "7896016808302", "9599460715841", "7896015560300", "7891058005993",
]
HERO_HIGH_RES_CODES = {"3337875597388", "0720212570626", "7891024134405"}


def norm(value):
    return "".join(c for c in unicodedata.normalize("NFD", str(value or "").lower()) if not unicodedata.combining(c))


def category(name):
    n = norm(name)
    if re.search(r"dental|dente|colgate|listerine|bucal|\boral\b|escova", n):
        return "Saúde bucal"
    if re.search(r"baby|bebe|infantil|fralda|toalhas umedecidas", n):
        return "Bebê"
    if re.search(r"shampoo|condicion|hair|capilar|cabelo|pente", n):
        return "Cabelos"
    if re.search(r"fps|solar|sunscreen|sunblock", n):
        return "Proteção solar"
    if re.search(r"sabonete|desodor|deodor|antitranspir|papel higien|absorvente|intim|barbear", n):
        return "Higiene pessoal"
    return "Pele e cuidados"


product_rows = json.loads((OUT / "openproductsfacts-candidates.json").read_text(encoding="utf-8"))
beauty_rows = json.loads((OUT / "openbeautyfacts-candidates.json").read_text(encoding="utf-8"))
global_beauty_rows = json.loads((OUT / "openbeautyfacts-global-candidates.json").read_text(encoding="utf-8"))
by_code = {str(row["code"]): row for row in product_rows}
drugs = [by_code[code] for code in DRUG_CODES if code in by_code]
assert len(drugs) == 20, f"Found {len(drugs)} medicine records, expected 20"

beauty = []
seen_codes = set(DRUG_CODES)
for row in beauty_rows + global_beauty_rows:
    name = str(row.get("product_name") or "").strip()
    code = str(row.get("code") or "")
    if code in seen_codes or len(name) < 12 or len(name.split()) < 2:
        continue
    seen_codes.add(code)
    beauty.append(row)
beauty.sort(key=lambda row: (not str(row["code"]).startswith("789"), category(row["product_name"]), row["product_name"].casefold()))


def download(record, source):
    code = str(record["code"])
    original_url = str(record["image_front_url"])
    url = original_url if code in HERO_HIGH_RES_CODES else re.sub(r"\.400\.(?:jpg|jpeg|png)$", ".200.jpg", original_url, flags=re.I)
    file_path = ASSETS / f"{source}-{code}{'-400' if code in HERO_HIGH_RES_CODES else ''}.jpg"
    if file_path.exists() and file_path.stat().st_size > 1000:
        data = file_path.read_bytes()
    else:
        response = requests.get(url, timeout=25, headers=HEADERS)
        if response.status_code != 200 or not response.headers.get("content-type", "").startswith("image/"):
            response = requests.get(original_url, timeout=25, headers=HEADERS)
        if response.status_code != 200 or not response.headers.get("content-type", "").startswith("image/"):
            return None
        data = response.content
        if len(data) < 1000 or len(data) > 1_000_000:
            return None
        file_path.write_bytes(data)
    return {"record": record, "source": source, "file": file_path, "bytes": data, "photoUrl": url, "sha256": hashlib.sha256(data).hexdigest()}


selected = []
with ThreadPoolExecutor(max_workers=6) as pool:
    for found in pool.map(lambda row: download(row, "openproductsfacts"), drugs):
        if found:
            selected.append(found)
    if len(selected) != 20:
        raise RuntimeError(f"Only {len(selected)}/20 medicine photos downloaded")
    for found in pool.map(lambda row: download(row, "openbeautyfacts"), beauty):
        if found and len(selected) < 200:
            selected.append(found)

if len(selected) != 200:
    raise RuntimeError(f"Only {len(selected)}/200 matched product photos available")

catalog = []
credits = []
short_codes = [str(found["record"]["code"])[-6:] for found in selected]
assert len(set(short_codes)) == len(short_codes), "A demo precisa de identificadores estáveis sem colisão"
display_name_by_barcode = {
    "0720212570626": "Johnson's Baby Shampoo",
    "3337875597388": "CeraVe Creme Hidratante",
}
for index, found in enumerate(selected, 1):
    record = found["record"]
    source_name = re.sub(r"\s+", " ", str(record["product_name"])).strip()
    name = source_name
    brand = re.sub(r"\s+", " ", str(record.get("brands") or "")).strip()
    is_med = index <= 20
    if is_med:
        name = re.sub(r"\bCPD\s*(\d+)\b", lambda match: f"{match.group(1)} comprimidos", name, flags=re.I)
        name = re.sub(r"\bDP\s*(\d+ml)\b", lambda match: f"{match.group(1)}", name, flags=re.I)
        name = re.sub(r"\b(\d+)\s*un\b", lambda match: f"{match.group(1)} unidades", name, flags=re.I)
        name = name.replace("Guaran�", "Guaraná").replace("MultiNoite", "Multi Noite")
    name = display_name_by_barcode.get(str(record["code"]), name)
    sku = f"VC-{str(record['code'])[-6:]}"
    photo = "data:image/jpeg;base64," + base64.b64encode(found["bytes"]).decode("ascii")
    catalog.append({
        "sku": sku,
        "nome": name[:200],
        **({"marca": brand[:100]} if brand else {}),
        "categoria": "Medicamentos" if is_med else category(name),
        "descricao": "Confirme apresentação, disponibilidade e condições com a farmácia." if is_med else "Confira a embalagem e consulte disponibilidade com a farmácia.",
        "especificacoes": [],
        "precoCentavos": None,
        "unidadeVenda": "unidade",
        "estoque": None,
        "variacoes": ["Padrão"],
        "fotoRealUrl": photo,
        "classeVenda": "desconhecido" if is_med else "nao_medicamento",
    })
    credits.append({
        "sku": sku, "barcode": str(record["code"]), "name": name, "sourceName": source_name, "source": found["source"],
        "productUrl": f"https://world.{found['source']}.org/product/{record['code']}",
        "photoUrl": found["photoUrl"], "photoSha256": found["sha256"],
        "license": "Open Facts product photo, CC BY-SA; catalog metadata ODbL",
    })

(OUT / "catalogo-200-fotografado.json").write_text(json.dumps(catalog, ensure_ascii=False, indent=2), encoding="utf-8")
(OUT / "fontes-e-creditos.json").write_text(json.dumps(credits, ensure_ascii=False, indent=2), encoding="utf-8")
summary = {"items": len(catalog), "medicine": 20, "photos": sum(bool(item["fotoRealUrl"]) for item in catalog), "categories": {name: sum(item["categoria"] == name for item in catalog) for name in sorted({item["categoria"] for item in catalog})}, "assetBytes": sum(len(item["fotoRealUrl"]) for item in catalog)}
(OUT / "catalogo-resumo.json").write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")
print(json.dumps(summary, ensure_ascii=False))

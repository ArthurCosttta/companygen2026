"""Bot 1 — LEITOR DE PRINTS (ETL com Python + Pillow)."""
import json
import os
import sys
from PIL import Image

from state_bus import update_bot_status

BOTS_DIR = os.path.dirname(os.path.abspath(__file__))
PRINTS_DIR = os.path.join(BOTS_DIR, "entrada", "prints")
SAIDA_DIR = os.path.join(BOTS_DIR, "saida")
DOM_CAPTURE_PATH = os.path.join(SAIDA_DIR, "dom-etapas.json")
OUT_PATH = os.path.join(SAIDA_DIR, "mapa-estado-atual.json")


def run() -> dict:
    update_bot_status("leitor_prints", "rodando", "Extraindo dimensões dos prints e estrutura DOM")
    os.makedirs(PRINTS_DIR, exist_ok=True)
    os.makedirs(SAIDA_DIR, exist_ok=True)

    prints_meta = []
    for fname in sorted(os.listdir(PRINTS_DIR)):
        if not fname.lower().endswith(".png"):
            continue
        fpath = os.path.join(PRINTS_DIR, fname)
        with Image.open(fpath) as img:
            w, h = img.size
            prints_meta.append({"arquivo": fname, "largura": w, "altura": h, "modo": img.mode})

    screens = {}
    if os.path.exists(DOM_CAPTURE_PATH):
        with open(DOM_CAPTURE_PATH, "r", encoding="utf-8") as fh:
            screens = json.load(fh)

    payload = {
        "prints_lidos": prints_meta,
        "telas": screens.get("telas", []),
        "origem": "dom+pillow",
    }
    with open(OUT_PATH, "w", encoding="utf-8") as fh:
        json.dump(payload, fh, ensure_ascii=False, indent=2)

    update_bot_status("leitor_prints", "pronto", f"{len(prints_meta)} print(s), {len(payload['telas'])} tela(s)")
    return payload


if __name__ == "__main__":
    try:
        res = run()
        print(json.dumps(res, ensure_ascii=False))
    except Exception as exc:
        update_bot_status("leitor_prints", "falhou", str(exc))
        sys.exit(1)

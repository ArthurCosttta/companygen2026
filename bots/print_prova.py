"""Bot 8 — PRINT DE PROVA (validação Pillow de resolução Desktop 1920x1080 e Mobile 390x844)."""
import json
import os
import sys
from PIL import Image

from state_bus import update_bot_status

BOTS_DIR = os.path.dirname(os.path.abspath(__file__))
PROVA_DIR = os.path.join(BOTS_DIR, "saida", "prints-prova")
OUT_PATH = os.path.join(BOTS_DIR, "saida", "prints-manifest.json")


def run() -> dict:
    update_bot_status("print_prova", "rodando", "Auditando PNGs Desktop e Mobile na pasta de entrega")
    os.makedirs(PROVA_DIR, exist_ok=True)
    files = sorted(f for f in os.listdir(PROVA_DIR) if f.lower().endswith(".png"))
    manifest = []
    for fname in files:
        fpath = os.path.join(PROVA_DIR, fname)
        with Image.open(fpath) as img:
            w, h = img.size
            manifest.append({"arquivo": fname, "largura": w, "altura": h, "tamanho_bytes": os.path.getsize(fpath)})

    desktop_count = sum(1 for m in manifest if m["largura"] == 1920 and m["altura"] == 1080)
    mobile_count = sum(1 for m in manifest if m["largura"] == 390 and m["altura"] == 844)
    ok = desktop_count >= 5 and mobile_count >= 5

    out = {"ok": ok, "desktop_1920x1080": desktop_count, "mobile_390x844": mobile_count, "arquivos": manifest}
    with open(OUT_PATH, "w", encoding="utf-8") as fh:
        json.dump(out, fh, ensure_ascii=False, indent=2)

    update_bot_status("print_prova", "pronto" if ok else "falhou", f"{desktop_count} desktop + {mobile_count} mobile")
    return out


if __name__ == "__main__":
    res = run()
    print(json.dumps(res, ensure_ascii=False))
    if not res["ok"]:
        sys.exit(1)

"""Bot 4 — VERIFICADOR DE ACEITE (policy checker sobre aceite.yaml)."""
import json
import os
import re
import sys
import yaml

from state_bus import update_bot_status

BOTS_DIR = os.path.dirname(os.path.abspath(__file__))
ROOT_DIR = os.path.dirname(BOTS_DIR)
ACEITE_PATH = os.path.join(BOTS_DIR, "aceite.yaml")
MAPA_PATH = os.path.join(BOTS_DIR, "saida", "mapa-estado-atual.json")
CONTAGEM_PATH = os.path.join(BOTS_DIR, "saida", "contagem.json")
CONTRAD_PATH = os.path.join(BOTS_DIR, "saida", "contradicoes.json")
OUT_PATH = os.path.join(BOTS_DIR, "saida", "aceite.json")


def run() -> dict:
    update_bot_status("verificador_aceite", "rodando", "Auditando regras de aceite YAML")
    with open(ACEITE_PATH, "r", encoding="utf-8") as fh:
        spec = yaml.safe_load(fh)
    with open(MAPA_PATH, "r", encoding="utf-8") as fh:
        mapa = json.load(fh)
    with open(CONTAGEM_PATH, "r", encoding="utf-8") as fh:
        contagem = json.load(fh)
    with open(CONTRAD_PATH, "r", encoding="utf-8") as fh:
        contrad = json.load(fh)

    telas = mapa.get("telas", [])
    step5_text = " ".join(t.get("textoVisivel", "") for t in telas if int(t.get("etapa") or 0) == 5)
    step45_text = " ".join(t.get("textoVisivel", "") for t in telas if int(t.get("etapa") or 0) in (4, 5))

    ignition_path = os.path.join(ROOT_DIR, "src", "components", "views", "onboarding", "OnboardingIgnitionView.tsx")
    with open(ignition_path, "r", encoding="utf-8") as fh:
        ignition_src = fh.read()

    checks = {
        "zero_live_preview": all(not t.get("temPreviewAoVivo", False) for t in telas),
        "max_3_blocks_per_screen": all(int(t.get("blocosVisiveis", 0)) <= 3 for t in telas),
        "one_hero_per_screen": all(int(t.get("heroisVisiveis", 1)) == 1 for t in telas),
        "lucide_2px_icons": "strokeWidth={2}" in ignition_src,
        "mckinsey_conclusion_titles": all(len(str(t.get("titulo", "")).strip()) >= 12 for t in telas),
        "mece_max_3_options": all(int(t.get("maxOpcoesGrupo", 3)) <= 3 for t in telas),
        "step5_max_150_words": contagem.get("ok", False),
        "step5_3_groups": all(lbl in step5_text for lbl in ["1. Capa", "2. Vitrine", "3. Fechamento"]),
        "zero_contradictions": contrad.get("ok", False),
        "zero_hex_exposed": not any("hex exposto" in e for e in contagem.get("erros", [])),
        "zero_sob_consulta": "sob consulta" not in step5_text.lower(),
        "zero_false_under_1_min": not bool(re.search(r"menos de 1 min", step45_text, re.IGNORECASE)),
    }

    items = []
    for rule in spec.get("rules", []):
        rid = rule["id"]
        items.append({
            "id": rid,
            "description": rule["description"],
            "passou": bool(checks.get(rid, False)),
        })

    ok = all(item["passou"] for item in items)
    result = {"ok": ok, "itens": items}
    with open(OUT_PATH, "w", encoding="utf-8") as fh:
        json.dump(result, fh, ensure_ascii=False, indent=2)

    update_bot_status("verificador_aceite", "pronto" if ok else "falhou", f"{sum(1 for i in items if i['passou'])}/{len(items)} regras OK")
    return result


if __name__ == "__main__":
    res = run()
    print(json.dumps(res, ensure_ascii=False))
    if not res["ok"]:
        sys.exit(1)

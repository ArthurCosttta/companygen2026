"""Bot 5 — MEDIDOR DE MOTION (validador da especificação 60fps)."""
import json
import os
import sys

from state_bus import update_bot_status

BOTS_DIR = os.path.dirname(os.path.abspath(__file__))
ROOT_DIR = os.path.dirname(BOTS_DIR)
SPEC_PATH = os.path.join(BOTS_DIR, "motion-spec.json")
MAPA_PATH = os.path.join(BOTS_DIR, "saida", "mapa-estado-atual.json")
PRIMITIVES_PATH = os.path.join(ROOT_DIR, "src", "components", "views", "onboarding", "OnboardingMotionPrimitives.tsx")
OUT_PATH = os.path.join(BOTS_DIR, "saida", "motion.json")


def run() -> dict:
    update_bot_status("medidor_motion", "rodando", "Validando MOTION_SPEC 60fps e momentos filmáveis")
    with open(SPEC_PATH, "r", encoding="utf-8") as fh:
        spec = json.load(fh)
    with open(MAPA_PATH, "r", encoding="utf-8") as fh:
        mapa = json.load(fh)
    with open(PRIMITIVES_PATH, "r", encoding="utf-8") as fh:
        prim_src = fh.read()

    spec_valid = (
        "fps: 60" in prim_src
        and "stiffness: 170, damping: 26" in prim_src
        and "easeOut" in prim_src
        and "easeInOut" in prim_src
        and "easeBackOut" in prim_src
    )

    resultados = []
    falhas = []
    if not spec_valid:
        falhas.append("MOTION_SPEC 60fps ausente ou divergente em OnboardingMotionPrimitives.tsx")

    for tela in mapa.get("telas", []):
        etapa = str(tela.get("etapa"))
        filmables = tela.get("momentosFilmaveis", [])
        ok_tela = len(filmables) >= 1
        if not ok_tela:
            falhas.append(f"Etapa {etapa} sem momento filmável visível no DOM")
        resultados.append({
            "etapa": tela.get("etapa"),
            "subtela": tela.get("subtela"),
            "momentosFilmaveis": filmables,
            "spring": spec["spring"],
            "passou": ok_tela and spec_valid,
        })

    ok = len(falhas) == 0 and len(resultados) > 0
    out = {"ok": ok, "spec_valid": spec_valid, "telas": resultados, "falhas": falhas}
    with open(OUT_PATH, "w", encoding="utf-8") as fh:
        json.dump(out, fh, ensure_ascii=False, indent=2)

    update_bot_status("medidor_motion", "pronto" if ok else "falhou", f"{len(resultados)} telas avaliadas")
    return out


if __name__ == "__main__":
    res = run()
    print(json.dumps(res, ensure_ascii=False))
    if not res["ok"]:
        sys.exit(1)

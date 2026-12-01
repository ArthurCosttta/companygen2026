"""Bot 6 — CLICADOR (RPA que executa ordem-cliques.json via Playwright real)."""
import json
import os
import subprocess
import sys

from state_bus import update_bot_status

BOTS_DIR = os.path.dirname(os.path.abspath(__file__))
ORDEM_PATH = os.path.join(BOTS_DIR, "entrada", "ordem-cliques.json")
RUNNER_PATH = os.path.join(BOTS_DIR, "_pw_runner.mjs")
OUT_PATH = os.path.join(BOTS_DIR, "saida", "resultado-cliques.json")


def run() -> dict:
    update_bot_status("clicador", "rodando", "Executando fluxo real no navegador Playwright")
    os.makedirs(os.path.join(BOTS_DIR, "saida", "prints-prova"), exist_ok=True)
    proc = subprocess.run(
        ["node", RUNNER_PATH, ORDEM_PATH],
        cwd=os.path.dirname(BOTS_DIR),
        capture_output=True,
        text=True,
        timeout=180,
    )
    if proc.returncode != 0:
        err_msg = (proc.stderr or proc.stdout or "Playwright runner falhou").strip()[:400]
        update_bot_status("clicador", "falhou", err_msg)
        return {"ok": False, "error": err_msg}

    with open(OUT_PATH, "r", encoding="utf-8") as fh:
        data = json.load(fh)
    update_bot_status("clicador", "pronto" if data.get("ok") else "falhou", f"{len(data.get('passos', []))} passos")
    return data


if __name__ == "__main__":
    res = run()
    print(json.dumps(res, ensure_ascii=False))
    if not res.get("ok"):
        sys.exit(1)

"""Bot 9 — AVISADOR (event emitter observando estado.json)."""
import json
import os
from datetime import datetime, timezone

from state_bus import load_state

BOTS_DIR = os.path.dirname(os.path.abspath(__file__))
EVENTOS_PATH = os.path.join(BOTS_DIR, "saida", "eventos.json")


def emit_event(bot_name: str, message: str) -> dict:
    os.makedirs(os.path.dirname(EVENTOS_PATH), exist_ok=True)
    state = load_state()
    eventos = []
    if os.path.exists(EVENTOS_PATH):
        with open(EVENTOS_PATH, "r", encoding="utf-8") as fh:
            eventos = json.load(fh)
    ev = {
        "at": datetime.now(timezone.utc).isoformat(),
        "bot": bot_name,
        "status": state.get("bots", {}).get(bot_name, {}).get("status", "desconhecido"),
        "mensagem": message[:180],
    }
    eventos.append(ev)
    with open(EVENTOS_PATH, "w", encoding="utf-8") as fh:
        json.dump(eventos, fh, ensure_ascii=False, indent=2)
    return ev

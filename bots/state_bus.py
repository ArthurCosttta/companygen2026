"""Barramento de estado serializado (1 escritor por vez) para os 9 bots."""
import json
import os
import threading
from datetime import datetime, timezone

BOTS_DIR = os.path.dirname(os.path.abspath(__file__))
STATE_PATH = os.path.join(BOTS_DIR, "estado.json")
_STATE_LOCK = threading.Lock()


def load_state() -> dict:
    with _STATE_LOCK:
        if not os.path.exists(STATE_PATH):
            return {"updatedAt": None, "bots": {}, "stages": {}}
        with open(STATE_PATH, "r", encoding="utf-8") as fh:
            return json.load(fh)


def update_bot_status(bot_name: str, status: str, detail: str = "") -> dict:
    assert status in {"pendente", "rodando", "pronto", "falhou"}
    with _STATE_LOCK:
        state = {"updatedAt": None, "bots": {}, "stages": {}}
        if os.path.exists(STATE_PATH):
            with open(STATE_PATH, "r", encoding="utf-8") as fh:
                state = json.load(fh)
        state["updatedAt"] = datetime.now(timezone.utc).isoformat()
        state.setdefault("bots", {})[bot_name] = {
            "status": status,
            "detail": detail,
            "at": state["updatedAt"],
        }
        tmp = STATE_PATH + ".tmp"
        with open(tmp, "w", encoding="utf-8") as fh:
            json.dump(state, fh, ensure_ascii=False, indent=2)
        os.replace(tmp, STATE_PATH)
        return state

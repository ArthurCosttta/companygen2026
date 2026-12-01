"""Bot 2 — CAÇADOR DE CONTRADIÇÃO (diff pure Python)."""
import json
import os
import re
import sys

from state_bus import update_bot_status

BOTS_DIR = os.path.dirname(os.path.abspath(__file__))
MAPA_PATH = os.path.join(BOTS_DIR, "saida", "mapa-estado-atual.json")
DADOS_PATH = os.path.join(BOTS_DIR, "entrada", "dados-reais-loja.json")
OUT_PATH = os.path.join(BOTS_DIR, "saida", "contradicoes.json")


def run() -> dict:
    update_bot_status("cacador_contradicao", "rodando", "Comparando telas contra dados reais da loja")
    with open(MAPA_PATH, "r", encoding="utf-8") as fh:
        mapa = json.load(fh)
    with open(DADOS_PATH, "r", encoding="utf-8") as fh:
        reais = json.load(fh)

    divergencias = []
    for tela in mapa.get("telas", []):
        etapa = tela.get("etapa")
        texto = tela.get("textoVisivel", "")

        if re.search(r"0\s+produto\(s\)|Nenhum\s+SKU\s+cadastrado", texto, re.IGNORECASE):
            divergencias.append({
                "etapa": etapa,
                "encontrado": "0 produtos / nenhum SKU",
                "correto": f"{reais['totalItems']} itens",
                "gravidade": "alta",
            })

        if re.search(r"WhatsApp\s+(comercial\s+oficial\s+)?(ainda\s+)?n[aã]o\s+informado", texto, re.IGNORECASE):
            divergencias.append({
                "etapa": etapa,
                "encontrado": "WhatsApp não informado",
                "correto": reais["whatsappDisplay"],
                "gravidade": "alta",
            })

        if int(etapa or 0) == 5:
            if re.search(r"\bMinha\s+Loja\b", texto) and reais["businessName"] not in texto:
                divergencias.append({
                    "etapa": 5,
                    "encontrado": "Minha Loja genérico",
                    "correto": reais["businessName"],
                    "gravidade": "alta",
                })
            if re.search(r"\bGeral\b", texto) and reais["segment"] not in texto:
                divergencias.append({
                    "etapa": 5,
                    "encontrado": "Nicho Geral",
                    "correto": reais["segment"],
                    "gravidade": "alta",
                })

    result = {"ok": len(divergencias) == 0, "total_divergencias": len(divergencias), "divergencias": divergencias}
    with open(OUT_PATH, "w", encoding="utf-8") as fh:
        json.dump(result, fh, ensure_ascii=False, indent=2)

    if divergencias:
        update_bot_status("cacador_contradicao", "falhou", f"{len(divergencias)} contradição(ões)")
    else:
        update_bot_status("cacador_contradicao", "pronto", "0 contradições")
    return result


if __name__ == "__main__":
    res = run()
    print(json.dumps(res, ensure_ascii=False))
    if not res["ok"]:
        sys.exit(1)

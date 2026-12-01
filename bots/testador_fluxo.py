"""Bot 7 — TESTADOR DE FLUXO (asserts estilo pytest sobre o onboarding completo)."""
import json
import os
import re
import sys

from state_bus import update_bot_status

BOTS_DIR = os.path.dirname(os.path.abspath(__file__))
MAPA_PATH = os.path.join(BOTS_DIR, "saida", "mapa-estado-atual.json")
CLIQUES_PATH = os.path.join(BOTS_DIR, "saida", "resultado-cliques.json")
OUT_PATH = os.path.join(BOTS_DIR, "saida", "testes.json")


def run() -> dict:
    update_bot_status("testador_fluxo", "rodando", "Executando asserts E2E de fluxo")
    with open(MAPA_PATH, "r", encoding="utf-8") as fh:
        mapa = json.load(fh)
    with open(CLIQUES_PATH, "r", encoding="utf-8") as fh:
        cliques = json.load(fh)

    telas = mapa.get("telas", [])
    by_step = {}
    for t in telas:
        by_step.setdefault(int(t.get("etapa") or 0), []).append(t)

    assertions = []

    def check(name: str, cond: bool, msg: str):
        assertions.append({"teste": name, "passou": bool(cond), "erro": "" if cond else msg})

    check(
        "cinco_etapas_alcancadas",
        all(s in by_step for s in [1, 2, 3, 4, 5]),
        f"Etapas encontradas: {sorted(by_step.keys())}",
    )

    step5_text = " ".join(t.get("textoVisivel", "") for t in by_step.get(5, []))
    check(
        "etapa5_mostra_nome_e_nicho_real",
        "FarmaciaSub" in step5_text and "Farmácia & Drogaria" in step5_text,
        "Etapa 5 não exibiu FarmaciaSub + Farmácia & Drogaria",
    )
    check(
        "etapa5_mostra_resumo_creditos_e_total_13_ao_marcar_extra",
        bool(re.search(r"1 Tela Principal \(10 cr\)", step5_text)) and "0 cr se falhar" in step5_text,
        "Resumo transparente de créditos não encontrado na Etapa 5",
    )
    check(
        "saldo_creditos_visivel",
        cliques.get("creditBalanceVisible", False),
        "Badge de créditos não apareceu no cabeçalho",
    )
    check(
        "escolhas_etapa4_chegam_na_etapa5",
        cliques.get("step4ToStep5Propagated", False),
        "Escolhas de estilo/colunas/canal da Etapa 4 não refletiram na Etapa 5",
    )
    check(
        "whatsapp_obrigatorio_bloqueia_vazio",
        cliques.get("emptyWhatsappBlocked", False),
        "WhatsApp vazio deixou avançar para Etapa 4",
    )

    ok = all(a["passou"] for a in assertions)
    out = {"ok": ok, "total": len(assertions), "passou": sum(1 for a in assertions if a["passou"]), "testes": assertions}
    with open(OUT_PATH, "w", encoding="utf-8") as fh:
        json.dump(out, fh, ensure_ascii=False, indent=2)

    update_bot_status("testador_fluxo", "pronto" if ok else "falhou", f"{out['passou']}/{out['total']} testes")
    return out


if __name__ == "__main__":
    res = run()
    print(json.dumps(res, ensure_ascii=False))
    if not res["ok"]:
        sys.exit(1)

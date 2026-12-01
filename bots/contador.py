"""Bot 3 — CONTADOR (linter de palavras, blocos e termos proibidos)."""
import json
import os
import re
import sys

from state_bus import update_bot_status

BOTS_DIR = os.path.dirname(os.path.abspath(__file__))
MAPA_PATH = os.path.join(BOTS_DIR, "saida", "mapa-estado-atual.json")
LIMITES_PATH = os.path.join(BOTS_DIR, "limites.json")
OUT_PATH = os.path.join(BOTS_DIR, "saida", "contagem.json")


def run() -> dict:
    update_bot_status("contador", "rodando", "Contando palavras, blocos e restrições de limite")
    with open(MAPA_PATH, "r", encoding="utf-8") as fh:
        mapa = json.load(fh)
    with open(LIMITES_PATH, "r", encoding="utf-8") as fh:
        limites = json.load(fh)

    hex_re = re.compile(limites["forbidden_hex_regex"])
    erros = []
    resumo_telas = []

    for tela in mapa.get("telas", []):
        etapa = tela.get("etapa")
        sub = tela.get("subtela")
        texto = tela.get("textoVisivel", "")
        palavras = len(texto.split())
        blocos = int(tela.get("blocosVisiveis", 0))
        titulo = str(tela.get("titulo", ""))

        if blocos > limites["max_blocks_per_screen"]:
            erros.append(f"Etapa {etapa} ({sub}): {blocos} blocos > máximo {limites['max_blocks_per_screen']}")

        if int(etapa or 0) == 5 and palavras > limites["max_words_step5"]:
            erros.append(f"Etapa 5: {palavras} palavras > máximo {limites['max_words_step5']}")

        if len(titulo) > limites["max_title_chars"]:
            erros.append(f"Etapa {etapa}: título com {len(titulo)} chars > {limites['max_title_chars']}")

        if hex_re.search(texto):
            erros.append(f"Etapa {etapa}: código hex exposto visível ({hex_re.search(texto).group(0)})")

        for phrase in limites["forbidden_phrases"]:
            if re.search(rf"\b{re.escape(phrase)}\b", texto, re.IGNORECASE):
                erros.append(f"Etapa {etapa}: termo proibido encontrado ('{phrase}')")

        resumo_telas.append({
            "etapa": etapa,
            "subtela": sub,
            "palavras": palavras,
            "blocosVisiveis": blocos,
            "tituloChars": len(titulo),
        })

    result = {"ok": len(erros) == 0, "telas": resumo_telas, "erros": erros}
    with open(OUT_PATH, "w", encoding="utf-8") as fh:
        json.dump(result, fh, ensure_ascii=False, indent=2)

    if erros:
        update_bot_status("contador", "falhou", "; ".join(erros[:3]))
    else:
        update_bot_status("contador", "pronto", f"{len(resumo_telas)} telas dentro dos limites")
    return result


if __name__ == "__main__":
    res = run()
    print(json.dumps(res, ensure_ascii=False))
    if not res["ok"]:
        sys.exit(1)

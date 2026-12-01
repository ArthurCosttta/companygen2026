"""Orquestrador dos 9 bots (máximo 3 tentativas, estado serializado)."""
import json
import sys

import avisador
import cacador_contradicao
import clicador
import contador
import leitor_prints
import medidor_motion
import print_prova
import testador_fluxo
import verificador_aceite

PIPELINE = [
    ("clicador", clicador.run),
    ("print_prova", print_prova.run),
    ("leitor_prints", leitor_prints.run),
    ("cacador_contradicao", cacador_contradicao.run),
    ("contador", contador.run),
    ("medidor_motion", medidor_motion.run),
    ("verificador_aceite", verificador_aceite.run),
    ("testador_fluxo", testador_fluxo.run),
]


def main() -> int:
    for name, fn in PIPELINE:
        ok = False
        last_res = None
        for attempt in range(1, 4):
            last_res = fn()
            if isinstance(last_res, dict) and last_res.get("ok", True) and not last_res.get("erros") and not last_res.get("divergencias"):
                ok = True
                break
            avisador.emit_event(name, f"Tentativa {attempt}/3 falhou")
        if ok:
            avisador.emit_event(name, "Concluído com sucesso")
        else:
            avisador.emit_event(name, f"Travou após 3 tentativas: {json.dumps(last_res, ensure_ascii=False)[:140]}")
            print(f"[ORQUESTRADOR] Falha bloqueante em {name}: {json.dumps(last_res, ensure_ascii=False)}")
            return 1
    print("[ORQUESTRADOR] Todos os 9 bots executados e aprovados!")
    return 0


if __name__ == "__main__":
    sys.exit(main())

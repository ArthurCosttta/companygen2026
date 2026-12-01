"""Transcreve os 39 áudios locais de teste sem chamar API paga."""
import json
from pathlib import Path
from transcribe_audio import transcribe_file

root = Path(__file__).resolve().parent.parent / "scratch" / "thirteen-new-profiles"
manifest = json.loads((root / "manifest.json").read_text(encoding="utf-8"))
passed = 0
failed = 0
for profile in manifest["profiles"]:
    folder = root / Path(profile["file"]).parent
    audios_path = folder / "audios.json"
    audios = json.loads(audios_path.read_text(encoding="utf-8"))
    for audio in audios:
        result = transcribe_file(str(folder / audio["file"]), language="pt")
        audio["transcript"] = result["text"]
        audio["durationSeconds"] = result["duration"]
        audio["status"] = "TRANSCRICAO_OK" if len(result["text"].strip()) >= 12 else "TRANSCRICAO_VAZIA"
        passed += audio["status"] == "TRANSCRICAO_OK"
        failed += audio["status"] != "TRANSCRICAO_OK"
    audios_path.write_text(json.dumps(audios, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"{profile['name']}: {sum(a['status'] == 'TRANSCRICAO_OK' for a in audios)}/3 transcritos", flush=True)
print(json.dumps({"transcribed": passed, "failed": failed, "total": passed + failed}))
if failed:
    raise SystemExit(1)

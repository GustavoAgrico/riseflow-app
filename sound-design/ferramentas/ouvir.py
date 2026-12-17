"""Roda DENTRO do Python do Earshot (os modelos carregam uma vez só). Lê JSON [{path, words}] no stdin e
devolve JSON [{path, verdict, z, like}]. Chamado por biblioteca.py verificar."""
import json
import sys

import earshot

out = []
for item in json.load(sys.stdin):
    try:
        d = earshot.match(item["path"], item["words"])
        like = ", ".join(f"{c['term']} (z {c['z']:+.1f})" for c in (d.get("closest_vocab") or [])[:3])
        out.append({"path": item["path"], "verdict": d["verdict"], "z": round(d["z"], 2), "like": like})
    except Exception as e:  # noqa: BLE001
        out.append({"path": item["path"], "verdict": f"erro: {e}", "z": "", "like": ""})
    print(f"  {out[-1]['verdict']:<9} z {out[-1]['z']!s:>6}  {item['path'].split('/biblioteca/')[-1]}", file=sys.stderr)
json.dump(out, sys.stdout)

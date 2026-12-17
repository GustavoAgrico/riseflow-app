#!/usr/bin/env python3
"""Biblioteca local de efeitos: liga Openverse, Earshot e real-sfx.

  biblioteca.py gerar "a fast whoosh" --type whoosh [--seeds 3]    # Earshot faz o som → biblioteca/earshot
  biblioteca.py kit-earshot                                        # um kit gerado (o que faltar na Openverse)
  biblioteca.py verificar [--lib openverse|earshot|todas]          # Earshot ouve cada som e confere o tipo
  biblioteca.py licencas [--out LICENCAS.md]                       # todas as licenças da biblioteca
  biblioteca.py configurar-realsfx                                 # registra as bibliotecas na skill real-sfx

Cada biblioteca tem catalog.csv (formato da real-sfx: file, type, source...) e licencas.csv (fonte, autor,
licença, link). Nada é sobrescrito: um arquivo que já existe é pulado.
"""
import argparse
import csv
import json
import os
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(os.environ.get("SOUND_DESIGN_HOME") or Path.home() / "SoundDesign")
LIBS = {"openverse": ROOT / "biblioteca" / "openverse", "earshot": ROOT / "biblioteca" / "earshot"}
REALSFX = Path(os.environ.get("REAL_SFX_HOME") or Path.home() / ".claude" / "skills" / "real-sfx")
CAT_FIELDS = ["file", "type", "source", "hit", "hits_in_source", "by"]
LIC_FIELDS = ["file", "type", "openverse_id", "title", "creator", "creator_url", "source", "license", "license_version",
              "license_url", "page", "attribution", "duration_s", "sha256", "query", "downloaded_at"]
# como o Earshot descreve cada tipo (para conferir pelo ouvido dele)
TYPE_WORDS = {
    "sub_drop": "a deep sub bass drop", "coin": "a coin drop",
    "whoosh": "a whoosh transition", "impact": "a punchy impact hit", "riser": "a rising riser sweep",
    "pop": "a short pop", "chime": "a notification chime", "ui": "an interface click", "click": "a click",
    "typing": "keyboard typing", "camera": "a camera shutter click", "paper": "paper rustling",
    "glass": "glass clinking", "foley": "a foley sound", "water": "water splashing", "ambience": "a room ambience",
    "glitch": "a digital glitch", "error": "an error sound", "cartoon": "a cartoon boing", "nature": "nature sounds",
}
# papel que a real-sfx pede e a biblioteca não tem → (pedido ao Earshot, tipo no catálogo). O nome do arquivo leva as
# palavras do papel: um tipo fora da lista da real-sfx (sub_drop, coin) é reconhecido pelas palavras do nome.
ROLE_GEN = {
    "sub_drop": ("a deep sub drop boom", "sub_drop"), "hit": ("a punchy cinematic impact hit", "impact"),
    "whoosh": ("a fast whoosh transition", "whoosh"), "riser": ("a tension riser, 2 seconds", "riser"),
    "pop": ("a soft pop", "pop"), "click": ("a mouse click", "click"), "glitch": ("a short digital glitch", "glitch"),
    "ui": ("a soft notification chime", "chime"), "chime": ("a soft notification chime", "chime"),
    "camera": ("a camera shutter", "camera"), "paper": ("a page turn", "paper"), "typing": ("keyboard typing", "typing"),
    "coin": ("a coin drop", "coin"), "ambience": ("a quiet room tone", "ambience"), "error": ("an error sound", "error"),
    "glass": ("a glass clink", "glass"), "water": ("a water splash", "water"), "foley": ("a door knock", "foley"),
}


def gerar_papel(role, seeds=2):
    """Gera com o Earshot um som para um papel que falta na biblioteca (usado pelo sonorizar.py)."""
    if role not in ROLE_GEN:
        return []
    want, typ = ROLE_GEN[role]
    return gerar(want, typ, seeds)


KIT = [  # o que o Earshot faz bem e costuma faltar num banco pequeno
    ("a fast whoosh for a title transition", "whoosh"), ("a deep cinematic whoosh", "whoosh"),
    ("a heavy cinematic impact hit", "impact"), ("a soft thump when a card lands", "impact"),
    ("a tension riser, 2 seconds", "riser"), ("a soft pop", "pop"), ("a soft success chime", "chime"),
    ("a mouse click", "click"), ("a camera shutter", "camera"), ("a page turn", "paper"),
]


def read_rows(p):
    if not p.exists():
        return []
    with open(p, newline="", encoding="utf-8") as f:
        return list(csv.DictReader(f))


def write_rows(p, fields, rows):
    tmp = p.with_suffix(p.suffix + ".tmp")
    with open(tmp, "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=fields, extrasaction="ignore")
        w.writeheader()
        w.writerows(rows)
    tmp.replace(p)


def earshot(*args, timeout=600):
    r = subprocess.run(["earshot", *args], capture_output=True, text=True, timeout=timeout)
    if r.returncode != 0:
        raise RuntimeError((r.stderr or r.stdout).strip().splitlines()[-1] if (r.stderr or r.stdout).strip() else "earshot falhou")
    return r.stdout


def duration(path):
    out = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(path)],
                         capture_output=True, text=True).stdout.strip()
    return round(float(out), 3) if out else None


def gerar(want, typ, seeds=1):
    lib = LIBS["earshot"]
    lib.mkdir(parents=True, exist_ok=True)
    cat, lic = read_rows(lib / "catalog.csv"), read_rows(lib / "licencas.csv")
    have = {r["file"] for r in lic}
    slug = "_".join(w for w in want.lower().replace(",", " ").split() if w.isalnum())[:40] or "som"
    made = []
    for seed in range(1, seeds + 1):
        rel = Path(typ) / f"{slug}_{seed}.wav"
        if rel.as_posix() in have or (lib / rel).exists():
            continue
        (lib / rel).parent.mkdir(parents=True, exist_ok=True)
        line = earshot("make", want, "-o", str(lib / rel), "--seed", str(seed)).strip().splitlines()[0]
        design = line.split(": ", 1)[1].split(" ", 1)[0] if ": " in line else "?"
        row = {"file": rel.as_posix(), "type": typ, "openverse_id": "", "title": want, "creator": "Earshot (gerado neste computador)",
               "creator_url": "https://github.com/Leonxlnx/earshot", "source": f"earshot {design}",
               "license": "Gerado (Earshot, MIT): o som é seu, sem atribuição", "license_version": "",
               "license_url": "https://github.com/Leonxlnx/earshot/blob/main/LICENSE", "page": "",
               "attribution": f'"{want}" gerado com Earshot ({design})', "duration_s": duration(lib / rel), "sha256": "",
               "query": want, "downloaded_at": datetime.now(timezone.utc).isoformat(timespec="seconds")}
        lic.append(row)
        cat.append({"file": rel.as_posix(), "type": typ, "source": f"earshot {design}/{want}", "hit": 1,
                    "hits_in_source": 1, "by": "earshot"})
        made.append(row)
        print(f"  + {rel.as_posix()}  {row['duration_s']} s  ({design})")
    write_rows(lib / "catalog.csv", CAT_FIELDS, cat)
    write_rows(lib / "licencas.csv", LIC_FIELDS, lic)
    return made


def earshot_python():
    """O Python do Earshot, onde estão os modelos de escuta: o `python` ao lado do executável real (o uv põe um
    atalho em ~/.local/bin; em caminhos longos o executável começa com /bin/sh, então não dá para ler a 1ª linha)."""
    import shutil
    exe = shutil.which("earshot")
    if not exe:
        raise SystemExit("earshot não encontrado no PATH")
    real = Path(exe).resolve()
    for cand in (real.parent / "python", real.parent / "python.exe", real.parent / "python3"):
        if cand.exists():
            return str(cand)
    first = real.read_text(encoding="utf-8", errors="replace").splitlines()[0]
    if first.startswith("#!") and "python" in first:
        return first[2:].strip()
    raise SystemExit(f"não achei o Python do Earshot ao lado de {real}")


def verificar(which):
    """O Earshot ouve cada som e diz se ele soa como o tipo do catálogo (strong/plausible/weak/unlikely)."""
    names = list(LIBS) if which == "todas" else [which]
    for name in names:
        lib = LIBS[name]
        rows = read_rows(lib / "catalog.csv")
        if not rows:
            print(f"{name}: biblioteca vazia")
            continue
        old = {r["file"]: r for r in read_rows(lib / "verificacao.csv")}
        todo = [r for r in rows if r["file"] not in old]  # o que já foi verificado não é refeito
        res = {}
        if todo:
            print(f"{name}: ouvindo {len(todo)} som(ns) com o Earshot…")
            job = [{"path": str(lib / r["file"]), "words": TYPE_WORDS.get(r["type"], r["type"])} for r in todo]
            p = subprocess.run([earshot_python(), "-I", str(Path(__file__).with_name("ouvir.py"))], input=json.dumps(job),
                               capture_output=False, stdout=subprocess.PIPE, text=True, check=True)
            res = {Path(x["path"]).relative_to(lib).as_posix(): x for x in json.loads(p.stdout)}
        out = []
        for r in rows:
            if r["file"] in old:
                out.append(old[r["file"]])
                continue
            x = res.get(r["file"], {})
            out.append({"file": r["file"], "type": r["type"], "esperado": TYPE_WORDS.get(r["type"], r["type"]),
                        "veredito": x.get("verdict", "?"), "z": x.get("z", ""), "soa_como": x.get("like", "")})
        write_rows(lib / "verificacao.csv", ["file", "type", "esperado", "veredito", "z", "soa_como"], out)
        bad = [o for o in out if o["veredito"] not in ("strong", "plausible")]
        print(f"{name}: {len(out) - len(bad)}/{len(out)} soam como o tipo do catálogo; conferir: "
              + (", ".join(o["file"] for o in bad) or "nenhum"))


def licencas_md():
    lines = ["# Licenças da biblioteca de efeitos", ""]
    for name, lib in LIBS.items():
        rows = read_rows(lib / "licencas.csv")
        lines += [f"## {name} ({len(rows)} sons)", ""]
        for r in rows:
            lines.append(f"- `{name}/{r['file']}` — {r['license']} — {r['attribution']}" + (f" — {r['page']}" if r.get("page") else ""))
        lines.append("")
    return "\n".join(lines)


def realsfx_python():
    """A real-sfx precisa do Python 3.13+ (o argparse das versões anteriores recusa `sheet.py set ARQ --at T k=v`)."""
    import shutil
    for exe in (os.environ.get("REAL_SFX_PYTHON"), "python3.14", "python3.13"):
        if exe and shutil.which(exe):
            return shutil.which(exe)
    if sys.version_info >= (3, 13):
        return sys.executable
    raise SystemExit("a real-sfx precisa do Python 3.13 ou mais novo (instale e/ou defina REAL_SFX_PYTHON)")


def configurar_realsfx():
    """Registra as duas bibliotecas na real-sfx: Openverse = principal (gravações reais), Earshot = reserva."""
    setup = REALSFX / "scripts" / "setup.py"
    if not setup.exists():
        raise SystemExit(f"real-sfx não encontrada em {REALSFX}")
    cfg = json.loads((REALSFX / "config.json").read_text(encoding="utf-8"))
    names = {lib.get("name") for lib in cfg.get("libraries", [])}
    for name, tier in (("openverse", "main"), ("earshot", "extra")):
        if name in names:
            print(f"real-sfx já tem a biblioteca {name}: mantida como está")
            continue
        LIBS[name].mkdir(parents=True, exist_ok=True)
        subprocess.run([realsfx_python(), str(setup), "add-library", name, str(LIBS[name]), "--tier", tier],
                       cwd=REALSFX, check=True)
    subprocess.run([realsfx_python(), str(REALSFX / "scripts" / "build_index.py")], cwd=REALSFX, check=True)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    g = sub.add_parser("gerar")
    g.add_argument("want")
    g.add_argument("--type", required=True, choices=sorted(TYPE_WORDS))
    g.add_argument("--seeds", type=int, default=1, help="quantas versões (uma por semente)")
    sub.add_parser("kit-earshot")
    v = sub.add_parser("verificar")
    v.add_argument("--lib", default="todas", choices=["todas", *LIBS])
    lc = sub.add_parser("licencas")
    lc.add_argument("--out")
    sub.add_parser("configurar-realsfx")
    a = ap.parse_args()
    if a.cmd == "gerar":
        print(f"{len(gerar(a.want, a.type, a.seeds))} som(ns) novo(s)")
    elif a.cmd == "kit-earshot":
        n = sum(len(gerar(w, t, 2)) for w, t in KIT)
        print(f"kit Earshot: {n} som(ns) novo(s) em {LIBS['earshot']}")
    elif a.cmd == "verificar":
        verificar(a.lib)
    elif a.cmd == "licencas":
        md = licencas_md()
        if a.out:
            Path(a.out).write_text(md, encoding="utf-8")
            print(f"licenças em {a.out}")
        else:
            print(md)
    elif a.cmd == "configurar-realsfx":
        configurar_realsfx()


if __name__ == "__main__":
    main()

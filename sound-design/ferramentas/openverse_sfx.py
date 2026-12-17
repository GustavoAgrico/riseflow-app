#!/usr/bin/env python3
"""Openverse → biblioteca local de efeitos sonoros (só biblioteca padrão do Python).

Busca na API oficial (https://api.openverse.org/v1/audio/) só sons com licença que permite uso
comercial e edição (CC0, domínio público, CC BY, CC BY-SA), baixa para a biblioteca e registra,
para cada arquivo: fonte, autor, licença (com versão e link), página original, texto de crédito,
duração medida e sha256.

Na pasta da biblioteca ficam:
  <tipo>/<fonte>_<id>.<ext>   os sons (um subdiretório por tipo: whoosh, impact, riser, pop, ...)
  catalog.csv                 o catálogo no formato que a skill real-sfx lê (file, type, source, ...)
  licencas.csv / .json        uma linha por som: fonte, autor, licença, link, crédito
Nada é sobrescrito: um som que já está na biblioteca é pulado.

Uso:
  openverse_sfx.py search "whoosh" [-n 10]
  openverse_sfx.py download "whoosh" --type whoosh [-n 5] [--max-dur 6]
  openverse_sfx.py kit                     # um kit inicial (whoosh, impact, riser, pop, click, ...)
  openverse_sfx.py credits [--out CREDITOS.md]
Biblioteca: --library DIR, ou SFX_LIBRARY, ou ~/SoundDesign/biblioteca/openverse.
Limite sem cadastro: 100 pedidos/min e 1000/dia por endereço de internet. Com a credencial grátis
(OPENVERSE_CLIENT_ID e OPENVERSE_CLIENT_SECRET, ou OPENVERSE_TOKEN) o limite sobe. As buscas ficam 6 h
em cache (~/.cache/openverse_sfx).
"""
import argparse
import csv
import hashlib
import json
import os
import re
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

API = "https://api.openverse.org/v1/audio/"
UA = "sound-design-library/1.0 (openverse client)"
# licenças que permitem uso comercial e edição (o que um vídeo editado precisa)
OK_LICENSES = {"cc0": "CC0", "pdm": "Domínio público", "by": "CC BY", "by-sa": "CC BY-SA"}
# tipos que a skill real-sfx entende no catálogo (PACK_TYPE_ROLES)
TYPES = ["whoosh", "impact", "riser", "pop", "chime", "ui", "click", "typing", "error", "camera", "paper",
         "glass", "cartoon", "foley", "water", "ambience", "nature", "glitch", "other"]
KIT = [  # busca (em inglês, a língua das fichas do Freesound) → tipo
    ("whoosh transition", "whoosh"), ("swoosh fast", "whoosh"), ("impact hit cinematic", "impact"),
    ("riser tension", "riser"), ("pop bubble", "pop"), ("mouse click", "click"), ("keyboard typing", "typing"),
    ("camera shutter", "camera"), ("paper page turn", "paper"), ("notification chime", "chime"),
    ("glitch digital", "glitch"), ("room tone ambience", "ambience"),
]
CAT_FIELDS = ["file", "type", "source", "hit", "hits_in_source", "by"]
LIC_FIELDS = ["file", "type", "openverse_id", "title", "creator", "creator_url", "source", "license", "license_version",
              "license_url", "page", "attribution", "duration_s", "sha256", "query", "downloaded_at"]


def library_dir(arg):
    return Path(arg or os.environ.get("SFX_LIBRARY") or Path.home() / "SoundDesign" / "biblioteca" / "openverse")


CACHE_TTL = 6 * 3600  # respostas da busca ficam 6 h em disco: poupa a cota diária da Openverse
_token = None


def cache_dir():
    d = Path(os.environ.get("SFX_CACHE") or Path.home() / ".cache" / "openverse_sfx")
    d.mkdir(parents=True, exist_ok=True)
    return d


def access_token():
    """Token da Openverse: OPENVERSE_TOKEN pronto, ou OPENVERSE_CLIENT_ID + OPENVERSE_CLIENT_SECRET (o cadastro
    grátis em POST /v1/auth_tokens/register/) trocados por um token (vale ~12 h; guardado no cache)."""
    global _token
    if _token is not None:
        return _token
    _token = os.environ.get("OPENVERSE_TOKEN", "")
    cid, sec = os.environ.get("OPENVERSE_CLIENT_ID"), os.environ.get("OPENVERSE_CLIENT_SECRET")
    if not _token and cid and sec:
        f = cache_dir() / "token.json"
        try:
            t = json.loads(f.read_text())
            if t.get("client_id") == cid and t.get("expires_at", 0) > time.time() + 300:
                _token = t["access_token"]
                return _token
        except (OSError, ValueError, KeyError):
            pass
        body = urllib.parse.urlencode({"grant_type": "client_credentials", "client_id": cid, "client_secret": sec}).encode()
        req = urllib.request.Request("https://api.openverse.org/v1/auth_tokens/token/", data=body,
                                     headers={"User-Agent": UA, "Content-Type": "application/x-www-form-urlencoded"})
        with urllib.request.urlopen(req, timeout=30) as r:
            d = json.load(r)
        _token = d["access_token"]
        f.write_text(json.dumps({"client_id": cid, "access_token": _token, "expires_at": time.time() + int(d.get("expires_in", 3600))}))
        os.chmod(f, 0o600)
    return _token


def api_get(params, tries=4):
    url = API + "?" + urllib.parse.urlencode(sorted(params.items()))
    cf = cache_dir() / (hashlib.sha1(url.encode()).hexdigest() + ".json")
    if cf.exists() and time.time() - cf.stat().st_mtime < CACHE_TTL:
        return json.loads(cf.read_text(encoding="utf-8"))
    headers = {"User-Agent": UA}
    if access_token():
        headers["Authorization"] = f"Bearer {access_token()}"
    for attempt in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=30) as r:
                data = json.load(r)
            cf.write_text(json.dumps(data), encoding="utf-8")
            return data
        except urllib.error.HTTPError as e:
            body = e.read().decode("utf-8", "replace")
            if e.code == 429:
                m = re.search(r"available in (\d+) seconds", body)
                wait = int(m.group(1)) + 1 if m else 15 * (attempt + 1)
                if wait > 180 or attempt == tries - 1:
                    raise SystemExit(
                        f"a Openverse limitou os pedidos deste endereço (libera em {wait // 60} min). Sem cadastro o "
                        "limite é 100/min e 1000/dia por endereço de internet; com a credencial grátis "
                        "(OPENVERSE_CLIENT_ID e OPENVERSE_CLIENT_SECRET) ele sobe.")
                print(f"  (a Openverse pediu para esperar {wait} s)", file=sys.stderr)
                time.sleep(wait)
                continue
            raise SystemExit(f"Openverse respondeu {e.code}: {body[:200]}")
        except urllib.error.URLError as e:
            if attempt < tries - 1:
                time.sleep(3 * (attempt + 1))
                continue
            raise SystemExit(f"sem conexão com a Openverse: {e.reason}")
    raise SystemExit("a Openverse não respondeu")


def search(query, n=10, max_dur=None, min_dur=0.05, page_size=None):
    """Resultados com licença comercial + edição, dentro da duração pedida (s)."""
    # anônimo: até 20 por página; com credencial, 50
    page_size = page_size or (50 if access_token() else 20)
    out, page = [], 1
    while len(out) < n and page <= 5:
        d = api_get({"q": query, "license_type": "commercial,modification", "mature": "false",
                     "page_size": page_size, "page": page})
        for r in d.get("results", []):
            if r.get("license") not in OK_LICENSES or not r.get("url"):
                continue
            dur = (r.get("duration") or 0) / 1000
            if max_dur and dur and dur > max_dur:
                continue
            if dur and dur < min_dur:
                continue
            out.append(r)
            if len(out) >= n:
                break
        if page >= (d.get("page_count") or 1):
            break
        page += 1
    return out


def credit(r):
    lic = OK_LICENSES.get(r["license"], r["license"])
    ver = f" {r['license_version']}" if r.get("license_version") and r["license"] not in ("cc0", "pdm") else ""
    who = r.get("creator") or "autor desconhecido"
    return f'"{r.get("title") or "sem título"}" por {who} ({r.get("source")}), {lic}{ver}' + (
        f" — {r['license_url']}" if r.get("license_url") else "")


def probe_duration(path):
    try:
        out = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(path)],
                             capture_output=True, text=True, timeout=30).stdout.strip()
        return round(float(out), 3)
    except (OSError, ValueError, subprocess.TimeoutExpired):
        return None


def read_rows(path):
    if not path.exists():
        return []
    with open(path, newline="", encoding="utf-8") as f:
        return list(csv.DictReader(f))


def write_rows(path, fields, rows):
    tmp = path.with_suffix(path.suffix + ".tmp")
    with open(tmp, "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=fields, extrasaction="ignore")
        w.writeheader()
        w.writerows(rows)
    tmp.replace(path)


def download(query, typ, n, lib, max_dur=8.0):
    if typ not in TYPES:
        raise SystemExit(f"tipo desconhecido: {typ} (use um de: {', '.join(TYPES)})")
    lib.mkdir(parents=True, exist_ok=True)
    cat_path, lic_path = lib / "catalog.csv", lib / "licencas.csv"
    cat, lic = read_rows(cat_path), read_rows(lic_path)
    have = {row["openverse_id"] for row in lic}
    got = []
    for r in search(query, n=n * 3, max_dur=max_dur):
        if len(got) >= n:
            break
        if r["id"] in have:
            continue
        ext = (r.get("filetype") or Path(urllib.parse.urlparse(r["url"]).path).suffix.lstrip(".") or "mp3").lower()
        rel = Path(typ) / f"{r.get('source', 'openverse')}_{r['id'][:8]}.{ext}"
        dst = lib / rel
        if dst.exists():  # nunca sobrescreve
            continue
        dst.parent.mkdir(parents=True, exist_ok=True)
        try:
            req = urllib.request.Request(r["url"], headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=60) as resp:
                data = resp.read()
        except (urllib.error.URLError, TimeoutError) as e:
            print(f"  pulado {r['id'][:8]} (download falhou: {e})", file=sys.stderr)
            continue
        dst.write_bytes(data)
        dur = probe_duration(dst)
        if not dur:
            dst.unlink()
            print(f"  pulado {r['id'][:8]} (o arquivo não é áudio legível)", file=sys.stderr)
            continue
        row = {
            "file": rel.as_posix(), "type": typ, "openverse_id": r["id"], "title": r.get("title") or "",
            "creator": r.get("creator") or "", "creator_url": r.get("creator_url") or "", "source": r.get("source") or "",
            "license": OK_LICENSES[r["license"]], "license_version": r.get("license_version") or "",
            "license_url": r.get("license_url") or "", "page": r.get("foreign_landing_url") or "",
            "attribution": credit(r), "duration_s": dur, "sha256": hashlib.sha256(data).hexdigest(),
            "query": query, "downloaded_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        }
        lic.append(row)
        # catálogo do real-sfx: a "fonte" dá as palavras de busca (o título da ficha) e agrupa por gravação
        title = re.sub(r"[\\/:*?\"<>|]+", " ", row["title"]).strip() or rel.stem
        cat.append({"file": rel.as_posix(), "type": typ, "source": f"openverse {row['source']}/{title}",
                    "hit": 1, "hits_in_source": 1, "by": "openverse"})
        have.add(r["id"])
        got.append(row)
        print(f"  + {rel.as_posix()}  {dur:.2f} s  {row['license']}  {row['creator'] or '?'}")
    write_rows(cat_path, CAT_FIELDS, cat)
    write_rows(lic_path, LIC_FIELDS, lic)
    (lib / "licencas.json").write_text(json.dumps(lic, ensure_ascii=False, indent=1), encoding="utf-8")
    return got


def credits_md(lib):
    lic = read_rows(lib / "licencas.csv")
    need = [r for r in lic if r["license"] in ("CC BY", "CC BY-SA")]
    lines = ["# Créditos dos efeitos sonoros (Openverse)", "",
             f"{len(lic)} sons; {len(need)} pedem crédito (CC BY / CC BY-SA). CC0 e domínio público não pedem, "
             "mas estão listados para registro.", ""]
    for r in sorted(lic, key=lambda x: (x["license"] not in ("CC BY", "CC BY-SA"), x["file"])):
        lines.append(f"- `{r['file']}` — {r['attribution']} — {r['page']}")
    return "\n".join(lines) + "\n"


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--library", help="pasta da biblioteca (padrão: SFX_LIBRARY ou ~/SoundDesign/biblioteca/openverse)")
    sub = ap.add_subparsers(dest="cmd", required=True)
    s = sub.add_parser("search", help="buscar (não baixa)")
    s.add_argument("query")
    s.add_argument("-n", type=int, default=10)
    s.add_argument("--max-dur", type=float, default=None)
    d = sub.add_parser("download", help="buscar e baixar para a biblioteca")
    d.add_argument("query")
    d.add_argument("--type", required=True, choices=TYPES)
    d.add_argument("-n", type=int, default=5)
    d.add_argument("--max-dur", type=float, default=8.0)
    k = sub.add_parser("kit", help="kit inicial: alguns sons de cada tipo")
    k.add_argument("-n", type=int, default=3, help="sons por busca")
    c = sub.add_parser("credits", help="créditos (markdown) dos sons da biblioteca")
    c.add_argument("--out")
    a = ap.parse_args(argv)
    lib = library_dir(a.library)
    if a.cmd == "search":
        for r in search(a.query, n=a.n, max_dur=a.max_dur):
            dur = (r.get("duration") or 0) / 1000
            print(f"{r['id'][:8]}  {dur:6.2f} s  {OK_LICENSES[r['license']]:<16} {r.get('source', ''):<16} "
                  f"{(r.get('title') or '')[:50]}  — {r.get('creator') or '?'}")
    elif a.cmd == "download":
        got = download(a.query, a.type, a.n, lib, a.max_dur)
        print(f"{len(got)} som(ns) novo(s) em {lib}")
    elif a.cmd == "kit":
        total = 0
        for q, t in KIT:
            print(f"[{t}] {q}")
            total += len(download(q, t, a.n, lib))
        print(f"kit: {total} som(ns) novo(s) em {lib}")
    elif a.cmd == "credits":
        md = credits_md(lib)
        if a.out:
            Path(a.out).write_text(md, encoding="utf-8")
            print(f"créditos em {a.out}")
        else:
            print(md)


if __name__ == "__main__":
    main()

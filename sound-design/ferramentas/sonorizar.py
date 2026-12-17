#!/usr/bin/env python3
"""Sound design de um vídeo do começo ao fim: Openverse + Earshot (biblioteca) → real-sfx (pôr os sons) →
conferência e relatório.

  python3.13 sonorizar.py VIDEO.mp4 [--out PASTA] [--fino] [--sem-cortes] [--sem-voice-safe] [--plano]

Passos:
  1. real-sfx find_moments + suggest_cues: os momentos da imagem e um efeito para cada um;
  2. cortes secos (detecção de cena do FFmpeg) que ficaram sem som ganham um whoosh;
  3. todo efeito é encaixado no início de um quadro (o pico do som cai exatamente num frame);
  4. real-sfx mix com --voice-safe: a voz, os diálogos e a música originais ficam como estão; os efeitos
     abaixam sozinhos quando alguém fala;
  5. conferência medida: onde cada efeito realmente caiu no WAV (erro em ms e em quadros) e se o áudio
     original passou intacto (correlação e diferença de nível);
  6. relatório de sincronização e licenças (relatorio.md / relatorio.json / CREDITOS.txt).

Saída em PASTA (padrão: ~/SoundDesign/projetos/<nome>/resultado):
  <nome>_final.mp4      o vídeo com os efeitos
  <nome>_efeitos.wav    só os efeitos, exatamente como entraram na mistura (WAV separado)
  relatorio.md / relatorio.json / CREDITOS.txt
Precisa do Python 3.13+ (a real-sfx usa recursos do argparse dessa versão) com numpy, e do FFmpeg.
"""
import argparse
import csv
import json
import os
import re
import shutil
import subprocess
import sys
from datetime import datetime
from pathlib import Path

import numpy as np

HOME = Path(os.environ.get("SOUND_DESIGN_HOME") or Path.home() / "SoundDesign")
REALSFX = Path(os.environ.get("REAL_SFX_HOME") or Path.home() / ".claude" / "skills" / "real-sfx")
LIBS = {"openverse": HOME / "biblioteca" / "openverse", "earshot": HOME / "biblioteca" / "earshot"}
SR = 48000


def run(cmd, ok=(0,), **kw):
    r = subprocess.run([str(c) for c in cmd], capture_output=True, text=True, cwd=REALSFX, **kw)
    if r.returncode not in ok:
        raise SystemExit(f"falhou: {' '.join(map(str, cmd[:3]))} …\n{(r.stderr or r.stdout)[-1500:]}")
    return r.stdout + r.stderr


def probe(video):
    out = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
                          "stream=r_frame_rate:format=duration", "-of", "json", str(video)], capture_output=True, text=True)
    d = json.loads(out.stdout)
    num, den = d["streams"][0]["r_frame_rate"].split("/")
    return float(num) / float(den), float(d["format"]["duration"])


def scene_cuts(video, thresh=0.35):
    """Cortes secos pela detecção de cena do FFmpeg (s)."""
    r = subprocess.run(["ffmpeg", "-hide_banner", "-i", str(video), "-vf", f"select='gt(scene,{thresh})',showinfo",
                        "-an", "-f", "null", "-"], capture_output=True, text=True)
    return [float(m) for m in re.findall(r"pts_time:([\d.]+)", r.stderr)]


def pcm(path):
    """Áudio mono float32 a 48 kHz."""
    r = subprocess.run(["ffmpeg", "-v", "error", "-i", str(path), "-vn", "-ac", "1", "-ar", str(SR), "-f", "f32le", "-"],
                       capture_output=True)
    return np.frombuffer(r.stdout, dtype=np.float32).copy()


def licence_table():
    """caminho absoluto do som → linha de licença (das duas bibliotecas)."""
    table = {}
    for name, lib in LIBS.items():
        f = lib / "licencas.csv"
        if f.exists():
            with open(f, newline="", encoding="utf-8") as fh:
                for row in csv.DictReader(fh):
                    table[str((lib / row["file"]).resolve())] = {**row, "biblioteca": name}
    return table


def measure_sync(sfx, cues, fps):
    """Onde cada efeito realmente bate no WAV dos efeitos: o pico do envelope perto do instante pedido."""
    env = np.convolve(np.abs(sfx), np.ones(240) / 240, mode="same")  # envelope de 5 ms
    out = []
    times = [float(c["t"]) for c in cues]
    for i, c in enumerate(cues):
        anchor = c.get("anchor") or "peak"
        want = float(c["t"])  # com anchor=peak, t é onde o pico deve cair; com start, onde o som começa
        # posição calculada pela real-sfx: início do trecho + onde fica o pico dentro do som
        calc = (float(c["start"]) + float(c.get("peak_time") or 0)) if c.get("start") is not None and anchor == "peak" else (
            float(c["start"]) if c.get("start") is not None else None)
        juntos = any(j != i and abs(times[j] - want) < 0.3 for j in range(len(times)))
        a, b = int(max(0, (want - 0.12) * SR)), int(min(len(env), (want + 0.25) * SR))
        if b <= a:
            continue
        seg = env[a:b]
        if anchor == "peak":
            got = (a + int(np.argmax(seg))) / SR
        else:  # início audível: primeiro ponto acima de 10% do pico local
            got = (a + int(np.argmax(seg > seg.max() * 0.1))) / SR
        err_ms = (got - want) * 1000
        out.append({"t_pedido": round(want, 3), "t_medido": round(got, 3), "erro_ms": round(err_ms, 1),
                    "erro_quadros": round(err_ms / 1000 * fps, 2), "quadro": int(round(want * fps)),
                    "no_quadro": abs(want * fps - round(want * fps)) < 1e-3, "ancora": anchor,
                    "t_calculado": round(calc, 3) if calc is not None else None,
                    "medicao": "em conjunto (outro efeito a menos de 0,3 s)" if juntos else "individual"})
    return out


def measure_preservation(orig, final, sfx_mix, gain_db, speech_windows=None):
    """O original passou intacto? final − efeitos ≈ original (diferença só da compressão do MP4)."""
    n = min(len(orig), len(final), len(sfx_mix))
    o, f, s = orig[:n], final[:n], sfx_mix[:n]
    g = 10 ** (gain_db / 20)
    resid = f / g - s if g else f - s
    corr = float(np.corrcoef(o, resid)[0, 1]) if o.std() > 0 and resid.std() > 0 else 0.0
    win = SR // 2
    devs = []
    for i in range(0, n - win, win):
        ro, rr = np.sqrt(np.mean(o[i:i + win] ** 2)), np.sqrt(np.mean(resid[i:i + win] ** 2))
        if ro > 10 ** (-50 / 20):  # só onde há som original
            devs.append(20 * np.log10(max(rr, 1e-9) / ro))
    err = resid - o
    snr = 10 * np.log10(np.mean(o ** 2) / max(np.mean(err ** 2), 1e-20))
    return {"correlacao": round(corr, 5), "diferenca_nivel_db_max": round(float(np.max(np.abs(devs))) if devs else 0.0, 2),
            "diferenca_nivel_db_media": round(float(np.mean(np.abs(devs))) if devs else 0.0, 2),
            "original_vs_residuo_snr_db": round(float(snr), 1), "ganho_master_db": gain_db}


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("video")
    ap.add_argument("--out")
    ap.add_argument("--fino", action="store_true", help="animação suave (gradientes, cor): find_moments --fine")
    ap.add_argument("--sem-cortes", action="store_true", help="não acrescentar som nos cortes de cena")
    ap.add_argument("--sem-voice-safe", action="store_true", help="não abaixar os efeitos sob a fala")
    ap.add_argument("--plano", action="store_true", help="só mostra o que iria onde (mix.py --plan)")
    a = ap.parse_args()
    if sys.version_info < (3, 13):
        raise SystemExit("use o Python 3.13+: python3.13 sonorizar.py … (a real-sfx precisa dele)")
    video = Path(a.video).resolve()
    name = video.stem
    # padrão: ao lado do vídeo se ele já está numa pasta de projeto; senão ~/SoundDesign/projetos/<nome>
    in_proj = (HOME / "projetos").resolve() in video.parents
    out = Path(a.out).resolve() if a.out else (video.parent if in_proj else HOME / "projetos" / name) / "resultado"
    work = out.parent / "work"
    out.mkdir(parents=True, exist_ok=True)
    work.mkdir(parents=True, exist_ok=True)
    S = REALSFX / "scripts"
    py = sys.executable
    fps, dur = probe(video)
    print(f"vídeo: {video.name}  {dur:.2f} s  {fps:g} fps")

    # 1. momentos e efeitos sugeridos
    run([py, S / "find_moments.py", video, "--out", work / "moments", *(["--fine"] if a.fino else [])])
    print(run([py, S / "suggest_cues.py", work / "moments" / "moments.json", "--out", work / "cues.json"]).strip().splitlines()[0])
    sheet = json.loads((work / "cues.json").read_text(encoding="utf-8"))
    cues = sheet["cues"]

    # 2. cortes secos sem som
    added = []
    if not a.sem_cortes:
        for t in scene_cuts(video):
            if 0.3 < t < dur - 0.3 and not any(abs(float(c["t"]) - t) < 0.25 for c in cues):
                cues.append({"t": round(t, 3), "label": "corte de cena", "pick": {"role": "whoosh", "target_dur": 0.4, "max_dur": 0.8},
                             "gain_db": -8.5})
                added.append(round(t, 3))
        if added:
            print(f"cortes de cena sem som: {added} → whoosh")

    # 3. no quadro: cada efeito começa/bate exatamente num início de frame
    for c in cues:
        c["t_original"] = c["t"]
        c["t"] = round(round(float(c["t"]) * fps) / fps, 4)
    cues.sort(key=lambda c: c["t"])
    (work / "cues_quadros.json").write_text(json.dumps(sheet, ensure_ascii=False, indent=1), encoding="utf-8")

    # 4. papel que falta na biblioteca → o Earshot gera, ouve e a real-sfx reindexa (até 3 rodadas)
    mix_out = work / "mix" / f"{name}_sfx.mp4"
    flags = [] if a.sem_voice_safe else ["--voice-safe"]
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import biblioteca
    generated = []
    for _ in range(3):
        r = subprocess.run([py, S / "mix.py", work / "cues_quadros.json", "--out", mix_out, "--plan", *flags],
                           capture_output=True, text=True, cwd=REALSFX)
        miss = re.findall(r"nothing in the library matches pick \{'role': '([\w-]+)'", r.stdout + r.stderr)
        if r.returncode == 0 or not miss:
            break
        for role in dict.fromkeys(miss):
            made = biblioteca.gerar_papel(role)
            if not made:
                raise SystemExit(f"a biblioteca não tem som para o papel '{role}' e o Earshot não sabe gerá-lo: "
                                 "baixe um da Openverse (openverse_sfx.py download …) e rode de novo")
            generated += [{"papel": role, "arquivo": m["file"]} for m in made]
            print(f"faltava '{role}': o Earshot gerou {len(made)} som(ns)")
        biblioteca.verificar("earshot")
        run([py, S / "build_index.py"])

    # 5. mistura (o original fica; os efeitos abaixam sob a fala)
    txt = run([py, S / "mix.py", work / "cues_quadros.json", "--out", mix_out, *flags, *(["--plan"] if a.plano else [])])
    if a.plano:
        print(txt)
        return
    resolved = json.loads((work / "mix" / f"{name}_sfx_resolved_cues.json").read_text(encoding="utf-8"))
    sfx_in_mix = Path(resolved.get("sfx_ducked") or work / "mix" / f"{name}_sfx_sfx_track.wav")
    final_mp4, sfx_wav = out / f"{name}_final.mp4", out / f"{name}_efeitos.wav"
    shutil.copy2(mix_out, final_mp4)
    shutil.copy2(sfx_in_mix, sfx_wav)
    # a autocrítica sai com código 1 quando o placar fica abaixo da meta dela: é um veredito, não um erro
    crit = run([py, S / "critique.py", work / "mix" / f"{name}_sfx_resolved_cues.json", work / "mix" / f"{name}_sfx_sfx_track.wav"], ok=(0, 1))

    # 6. conferência medida
    placed = [c for c in resolved["cues"] if c.get("file")]
    sync = measure_sync(pcm(sfx_wav), placed, fps)
    gain = float((resolved.get("loudness") or {}).get("gain_db") or 0.0)
    keep = measure_preservation(pcm(video), pcm(final_mp4), pcm(sfx_wav), gain)

    # 7. licenças
    lic = licence_table()
    rows = []
    for c, s in zip(placed, sync):
        f = str(Path(c.get("source_file") or c["file"]).resolve())
        L = lic.get(f)
        if c.get("source") == "uisfx" or "uisfx" in f:
            L = {"biblioteca": "uisfx", "license": "CC0", "creator": "uisfx", "attribution": "uisfx (CC0, MIT)", "page": "https://www.npmjs.com/package/uisfx"}
        rows.append({**s, "rotulo": c.get("label", ""), "papel": c.get("role", ""), "arquivo": Path(f).name,
                     "biblioteca": (L or {}).get("biblioteca", c.get("library", "?")), "licenca": (L or {}).get("license", "DESCONHECIDA"),
                     "autor": (L or {}).get("creator", ""), "credito": (L or {}).get("attribution", ""), "pagina": (L or {}).get("page", ""),
                     "ganho_db": c.get("gain_applied_db")})
    solo = [r for r in rows if r["medicao"] == "individual"]
    worst = max((abs(r["erro_quadros"]) for r in solo), default=0)
    worst_calc = max((abs((r["t_calculado"] - r["t_pedido"]) * fps) for r in rows if r["t_calculado"] is not None), default=0)
    need_credit = sorted({r["credito"] for r in rows if r["licenca"] in ("CC BY", "CC BY-SA")})
    unknown = [r["arquivo"] for r in rows if r["licenca"] == "DESCONHECIDA"]
    report = {"video": str(video), "fps": fps, "duracao_s": dur, "gerado_em": datetime.now().isoformat(timespec="seconds"),
              "saidas": {"mp4_final": str(final_mp4), "wav_efeitos": str(sfx_wav)}, "cortes_acrescentados": added,
              "gerados_pelo_earshot": generated,
              "efeitos": rows, "sincronia": {"pior_erro_quadros_medido": worst, "pior_erro_quadros_calculado": round(worst_calc, 3),
                            "todos_no_quadro": all(r["no_quadro"] for r in rows), "medidos_individualmente": len(solo)},
              "preservacao_original": keep, "licencas": {"pedem_credito": need_credit, "sem_licenca_conhecida": unknown},
              "loudness": resolved.get("loudness")}
    (out / "relatorio.json").write_text(json.dumps(report, ensure_ascii=False, indent=1), encoding="utf-8")
    (out / "CREDITOS.txt").write_text(("Efeitos sonoros:\n" + "\n".join(need_credit) + "\n") if need_credit
                                      else "Nenhum efeito usado pede crédito (CC0, domínio público ou gerados).\n", encoding="utf-8")
    md = [f"# Relatório de sound design — {video.name}", "",
          f"{dur:.2f} s · {fps:g} fps · {len(rows)} efeitos · gerado em {report['gerado_em']}", "",
          f"- MP4 final: `{final_mp4}`", f"- WAV só dos efeitos: `{sfx_wav}`",
          *([f"- Cortes de cena que ganharam som: {added}"] if added else []),
          *([f"- Gerados pelo Earshot para papéis que faltavam: {generated}"] if generated else []), "",
          "## Sincronização (medida no WAV dos efeitos)", "",
          f"Todos os efeitos encaixados no início de um quadro: **{'sim' if report['sincronia']['todos_no_quadro'] else 'não'}**. "
          f"Posição calculada pela real-sfx: desvio máximo **{worst_calc:.2f} quadro**. Medido no WAV ({len(solo)} efeito(s) sem "
          f"outro por perto): desvio máximo **{worst:.2f} quadro**. Efeitos sobrepostos são medidos em conjunto (o pico do grupo).", "",
          "| quadro | t pedido (s) | t calculado (s) | t medido (s) | erro medido (ms) | erro (quadros) | medição | efeito | arquivo | biblioteca |",
          "|---|---|---|---|---|---|---|---|---|---|"]
    md += [f"| {r['quadro']} | {r['t_pedido']:.3f} | {r['t_calculado'] if r['t_calculado'] is not None else '—'} | {r['t_medido']:.3f} | {r['erro_ms']:+.1f} | {r['erro_quadros']:+.2f} | {r['medicao']} | {r['papel']} ({r['rotulo']}) | {r['arquivo']} | {r['biblioteca']} |" for r in rows]
    md += ["", "## Voz, diálogos e música originais", "",
           f"Final menos os efeitos comparado com o áudio original: correlação **{keep['correlacao']}**, diferença de nível "
           f"média {keep['diferenca_nivel_db_media']} dB (máx. {keep['diferenca_nivel_db_max']} dB), ganho do master {keep['ganho_master_db']:+.1f} dB. "
           "A pequena diferença que sobra vem da compressão AAC do MP4.", "",
           "## Licenças", "", "| arquivo | biblioteca | licença | autor | página |", "|---|---|---|---|---|"]
    for f in sorted({(r["arquivo"], r["biblioteca"], r["licenca"], r["autor"], r["pagina"]) for r in rows}):
        md.append("| " + " | ".join(f) + " |")
    md += ["", "Pedem crédito na descrição: " + ("; ".join(need_credit) if need_credit else "nenhum."),
           *([f"**Sem licença conhecida (não publicar sem conferir):** {', '.join(unknown)}"] if unknown else []),
           "", "## Autocrítica da real-sfx", "", "```", crit.strip()[-3000:], "```"]
    (out / "relatorio.md").write_text("\n".join(md) + "\n", encoding="utf-8")
    print(f"\nefeitos: {len(rows)}  · desvio máx. calculado {worst_calc:.2f} quadro, medido {worst:.2f} quadro · original: correlação {keep['correlacao']}")
    print(f"MP4 final:  {final_mp4}\nWAV efeitos: {sfx_wav}\nrelatório:  {out / 'relatorio.md'}")


if __name__ == "__main__":
    main()

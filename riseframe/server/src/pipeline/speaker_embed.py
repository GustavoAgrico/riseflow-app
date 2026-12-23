"""Impressão da voz de cada fala (CAM++ do WeSpeaker, ONNX, Apache-2.0).

uso: speaker_embed.py modelo.onnx audio_16k_mono.s16   (stdin: JSON [[início, fim], ...])
saída: JSON {"ok": true, "embs": [[...]|null, ...]} — vetor unitário por fala; null = curta demais.
Só numpy + onnxruntime (que o faster-whisper já instala).
"""
import json
import sys

import numpy as np

SR, WIN, HOP, NFFT, MELS = 16000, 400, 160, 512, 80


def mel_bank():
    mel = lambda f: 1127.0 * np.log(1.0 + f / 700.0)
    lo, hi = mel(20.0), mel(SR / 2)
    d = (hi - lo) / (MELS + 1)
    m = mel(np.arange(NFFT // 2) * SR / NFFT)
    left = lo + np.arange(MELS)[:, None] * d
    up, down = (m - left) / d, (left + 2 * d - m) / d
    return np.maximum(0.0, np.minimum(up, down)).astype(np.float32)


BANK = mel_bank()
POVEY = ((0.5 - 0.5 * np.cos(2 * np.pi * np.arange(WIN) / (WIN - 1))) ** 0.85).astype(np.float32)


def fbank(x):
    """80 bandas mel como as do Kaldi (o que o modelo espera), já sem a média."""
    n = 1 + (len(x) - WIN) // HOP
    f = x[np.arange(WIN)[None] + HOP * np.arange(n)[:, None]].astype(np.float32)
    f -= f.mean(1, keepdims=True)
    f = np.concatenate([f[:, :1] * 0.03, f[:, 1:] - 0.97 * f[:, :-1]], 1) * POVEY
    p = np.abs(np.fft.rfft(f, NFFT)[:, :NFFT // 2]) ** 2
    m = np.log(np.maximum(p.astype(np.float32) @ BANK.T, 1.19e-7))
    return m - m.mean(0, keepdims=True)


def main():
    import onnxruntime as ort
    opts = ort.SessionOptions()
    opts.log_severity_level = 3
    sess = ort.InferenceSession(sys.argv[1], sess_options=opts, providers=['CPUExecutionProvider'])
    x = np.fromfile(sys.argv[2], dtype='<i2').astype(np.float32)
    embs = []
    for a, b in json.load(sys.stdin):
        i, j = max(0, int(a * SR)), min(len(x), int(b * SR))
        if j - i < int(0.45 * SR):
            embs.append(None)
            continue
        # fala longa: janelas de 2 s com meio passo; a impressão é a média
        w, vs = 2 * SR, []
        starts = [i] if j - i <= w else list(range(i, j - w + 1, SR)) + [j - w]
        for s in starts:
            v = sess.run(None, {'feats': fbank(x[s:min(j, s + w)])[None]})[0][0]
            vs.append(v / (np.linalg.norm(v) + 1e-9))
        v = np.mean(vs, 0)
        embs.append([round(float(k), 5) for k in v / (np.linalg.norm(v) + 1e-9)])
    print(json.dumps({'ok': True, 'embs': embs}))


if __name__ == '__main__':
    try:
        main()
    except Exception as e:  # noqa: BLE001 — o Node trata: segue sem separar as vozes
        print(json.dumps({'ok': False, 'error': str(e)[:300]}))

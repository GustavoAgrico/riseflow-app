#!/usr/bin/env python3
"""Worker de análise do Sound Design do Riseframe.

Uso:
  sound_worker.py check                      -> bibliotecas disponíveis
  sound_worker.py video <arquivo> [--fps 6] [--width 192] [--ocr] [--max-sec 900]
  sound_worker.py audio <arquivo> [--max-sec 600]

Sempre imprime UM JSON em stdout. Só lê o arquivo (nunca altera a mídia de origem).

video: cortes (PySceneDetect ContentDetector), transições graduais (fade para preto e
dissolve pela diferença de histograma), movimento por fluxo óptico (OpenCV Farneback:
intensidade, pan/tilt e zoom pela divergência), rosto (MediaPipe se instalado, senão Haar do
OpenCV) e, com --ocr e PaddleOCR instalado, o texto na tela.
audio: BPM e batidas (Essentia RhythmExtractor2013 se instalado, senão Librosa), onsets,
centroide/rolloff/planicidade espectral, faixa dinâmica (RMS) e cristas.
"""
import json
import sys


def _has(mod):
    try:
        __import__(mod)
        return True
    except Exception:
        return False


def libs():
    return {
        'opencv': _has('cv2'), 'scenedetect': _has('scenedetect'), 'librosa': _has('librosa'),
        'essentia': _has('essentia'), 'paddleocr': _has('paddleocr'), 'mediapipe': _has('mediapipe'),
        'numpy': _has('numpy'),
    }


def arg(name, default, cast=float):
    if name in sys.argv:
        i = sys.argv.index(name)
        if i + 1 < len(sys.argv):
            try:
                return cast(sys.argv[i + 1])
            except Exception:
                return default
    return default


def r3(v):
    return round(float(v), 3)


# ──────────────────────────────── vídeo ────────────────────────────────
def analyze_video(path):
    import cv2
    import numpy as np

    fps_s = max(2.0, min(12.0, arg('--fps', 6.0)))
    width = int(max(96, min(320, arg('--width', 192.0))))
    max_sec = arg('--max-sec', 900.0)
    want_ocr = '--ocr' in sys.argv

    cap = cv2.VideoCapture(path)
    if not cap.isOpened():
        raise RuntimeError('não abriu o vídeo')
    src_fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
    n_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
    duration = n_frames / src_fps if n_frames > 0 else 0.0
    step = max(1, int(round(src_fps / fps_s)))

    # rosto: MediaPipe quando instalado; senão o Haar que vem com o OpenCV
    face_engine = 'haar'
    mp_face = None
    if _has('mediapipe'):
        try:
            import mediapipe as mp
            mp_face = mp.solutions.face_detection.FaceDetection(model_selection=1, min_detection_confidence=0.5)
            face_engine = 'mediapipe'
        except Exception:
            mp_face = None
    haar = None
    if mp_face is None:
        try:
            haar = cv2.CascadeClassifier(cv2.data.haarcascades + 'haarcascade_frontalface_default.xml')
        except Exception:
            haar = None
            face_engine = 'none'

    ocr = None
    ocr_engine = 'none'
    if want_ocr and _has('paddleocr'):
        try:
            from paddleocr import PaddleOCR
            ocr = PaddleOCR(use_angle_cls=False, lang='pt', show_log=False)
            ocr_engine = 'paddleocr'
        except Exception:
            ocr = None

    samples = []
    ocr_out = []
    prev_gray = None
    prev_hist = None
    idx = 0
    h = None
    xs = ys = None
    ocr_every = max(1, int(round(fps_s * 0.5)))
    k = 0
    while True:
        ok = cap.grab()
        if not ok:
            break
        if idx % step:
            idx += 1
            continue
        ok, frame = cap.retrieve()
        if not ok:
            break
        t = idx / src_fps
        idx += 1
        if t > max_sec:
            break
        if h is None:
            fh, fw = frame.shape[:2]
            h = max(32, int(round(fh * width / fw)))
            gy, gx = np.mgrid[0:h, 0:width].astype(np.float32)
            xs = gx - width / 2.0
            ys = gy - h / 2.0
            hann = cv2.createHanningWindow((width, h), cv2.CV_32F)
        small = cv2.resize(frame, (width, h), interpolation=cv2.INTER_AREA)
        gray = cv2.cvtColor(small, cv2.COLOR_BGR2GRAY)
        hsv = cv2.cvtColor(small, cv2.COLOR_BGR2HSV)
        hist = cv2.calcHist([hsv], [0, 1, 2], None, [16, 8, 8], [0, 180, 0, 256, 0, 256])
        cv2.normalize(hist, hist)
        row = {'t': r3(t), 'luma': r3(gray.mean() / 255.0)}
        # cor dominante (para o clima do ambiente: verde = natureza, azul = céu/água/externo)
        hh, ss = hsv[..., 0], hsv[..., 1]
        row['sat'] = r3(ss.mean() / 255.0)
        row['green'] = r3(float(((hh >= 35) & (hh <= 85) & (ss > 60)).mean()))
        row['blue'] = r3(float(((hh >= 90) & (hh <= 130) & (ss > 60)).mean()))
        if prev_hist is not None:
            row['diff'] = r3(cv2.compareHist(prev_hist, hist, cv2.HISTCMP_BHATTACHARYYA))
        if prev_gray is not None:
            # fração da tela que mudou de repente (texto/gráfico entrando sem câmera mexer)
            row['chg'] = r3(float((cv2.absdiff(prev_gray, gray) > 28).mean()))
            flow = cv2.calcOpticalFlowFarneback(prev_gray, gray, None, 0.5, 3, 15, 3, 5, 1.2, 0)
            fx = flow[..., 0]
            fy = flow[..., 1]
            mag = np.sqrt(fx * fx + fy * fy)
            # só onde há textura o fluxo é confiável (área lisa dá fluxo zero e puxa a média)
            gx = cv2.Sobel(gray, cv2.CV_32F, 1, 0, ksize=3)
            gy2 = cv2.Sobel(gray, cv2.CV_32F, 0, 1, ksize=3)
            grad = np.sqrt(gx * gx + gy2 * gy2)
            w = (grad > max(8.0, float(np.percentile(grad, 70)))).astype(np.float32)
            if w.sum() < 50:
                w = np.ones_like(w)
            ws = float(w.sum())
            # translação da câmera: correlação de fase (robusta a textura repetida e áreas lisas);
            # sem pico confiável, a média ponderada do fluxo
            (pcx, pcy), resp = cv2.phaseCorrelate(prev_gray.astype(np.float32), gray.astype(np.float32), hann)
            if resp > 0.08:
                tx, ty = float(pcx), float(pcy)
            else:
                tx = float((fx * w).sum() / ws)
                ty = float((fy * w).sum() / ws)
            # zoom = componente radial (divergência) do que sobra depois da translação
            rx = fx - tx
            ry = fy - ty
            rr = (xs * xs + ys * ys) * w + 1e-6
            zoom = float(((rx * xs + ry * ys) * w).sum() / rr.sum())
            dt = step / src_fps
            # por segundo, em fração da largura (pan) e da escala (zoom)
            row['mag'] = r3(float(mag.mean()) / width / dt)
            row['pan'] = r3(tx / width / dt)
            row['tilt'] = r3(ty / width / dt)
            row['zoom'] = r3(zoom / dt)
        if k % max(1, int(round(fps_s))) == 0:
            faces = 0
            if mp_face is not None:
                res = mp_face.process(cv2.cvtColor(small, cv2.COLOR_BGR2RGB))
                faces = len(res.detections or [])
            elif haar is not None:
                faces = len(haar.detectMultiScale(gray, 1.15, 4, minSize=(max(12, width // 12), max(12, width // 12))))
            row['faces'] = int(faces)
        if ocr is not None and k % ocr_every == 0:
            try:
                res = ocr.ocr(frame, cls=False) or []
                lines = []
                for page in res:
                    for item in page or []:
                        box, (text, conf) = item[0], item[1]
                        if conf >= 0.6 and str(text).strip():
                            xsb = [p[0] for p in box]
                            ysb = [p[1] for p in box]
                            fh, fw = frame.shape[:2]
                            lines.append({'text': str(text)[:80], 'conf': r3(conf),
                                          'box': [r3(min(xsb) / fw), r3(min(ysb) / fh), r3(max(xsb) / fw), r3(max(ysb) / fh)]})
                ocr_out.append({'t': r3(t), 'lines': lines[:12]})
            except Exception:
                pass
        samples.append(row)
        prev_gray = gray
        prev_hist = hist
        k += 1
    cap.release()

    scenes = []
    scene_engine = 'histogram'
    if _has('scenedetect'):
        try:
            from scenedetect import detect, ContentDetector
            lst = detect(path, ContentDetector(threshold=27.0, min_scene_len=8), show_progress=False, end_time=max_sec if max_sec else None)
            scenes = [{'start': r3(getattr(a, 'seconds', None) if not callable(getattr(a, 'seconds', None)) else a.get_seconds()), 'end': r3(getattr(b, 'seconds', None) if not callable(getattr(b, 'seconds', None)) else b.get_seconds())} for a, b in lst]
            scene_engine = 'pyscenedetect'
        except Exception:
            scenes = []
    return {
        'ok': True, 'kind': 'video', 'duration': r3(duration), 'fps': r3(src_fps), 'sampleFps': r3(src_fps / step),
        'width': width, 'samples': samples, 'scenes': scenes, 'ocr': ocr_out,
        'engine': {'scenes': scene_engine, 'motion': 'opencv-farneback', 'faces': face_engine, 'ocr': ocr_engine},
    }


# ──────────────────────────────── áudio ────────────────────────────────
def analyze_audio(path):
    import numpy as np
    import librosa

    max_sec = arg('--max-sec', 600.0)
    y, sr = librosa.load(path, sr=22050, mono=True, duration=max_sec)
    if y.size < sr * 0.05:
        return {'ok': True, 'kind': 'audio', 'duration': r3(y.size / sr), 'empty': True, 'engine': {'features': 'librosa'}}
    dur = y.size / sr
    out = {'ok': True, 'kind': 'audio', 'duration': r3(dur), 'engine': {'features': 'librosa'}}
    onset_env = librosa.onset.onset_strength(y=y, sr=sr)
    onsets = librosa.onset.onset_detect(onset_envelope=onset_env, sr=sr, units='time', backtrack=False)
    out['onsets'] = [r3(t) for t in onsets[:400]]
    # pico de energia (onde o som "bate"): o efeito é alinhado por aqui
    rms = librosa.feature.rms(y=y, frame_length=1024, hop_length=256)[0]
    times = librosa.frames_to_time(np.arange(rms.size), sr=sr, hop_length=256)
    out['peakAt'] = r3(times[int(np.argmax(rms))]) if rms.size else 0
    db = 20 * np.log10(rms + 1e-9)
    loud = db[db > -70]
    if loud.size:
        out['dynamicRangeDb'] = r3(np.percentile(loud, 95) - np.percentile(loud, 10))
        out['crestDb'] = r3(20 * np.log10((np.max(np.abs(y)) + 1e-9) / (np.sqrt(np.mean(y * y)) + 1e-9)))
    out['centroidHz'] = r3(np.mean(librosa.feature.spectral_centroid(y=y, sr=sr)))
    out['rolloffHz'] = r3(np.mean(librosa.feature.spectral_rolloff(y=y, sr=sr, roll_percent=0.85)))
    out['flatness'] = r3(np.mean(librosa.feature.spectral_flatness(y=y)))
    # ataque: quanto tempo do começo até 90% do pico (efeitos de impacto têm ataque curto)
    if rms.size:
        peak = float(np.max(rms))
        first = int(np.argmax(rms >= 0.9 * peak))
        out['attackSec'] = r3(times[first])
    if dur >= 6:
        bpm = None
        beats = []
        if _has('essentia'):
            try:
                import essentia.standard as es
                y44 = librosa.resample(y, orig_sr=sr, target_sr=44100).astype('float32')
                bpm, ticks, conf, _, _ = es.RhythmExtractor2013(method='multifeature')(y44)
                beats = [float(t) for t in ticks]
                out['engine']['tempo'] = 'essentia'
                out['tempoConfidence'] = r3(conf)
            except Exception:
                bpm = None
        if bpm is None:
            tempo, frames = librosa.beat.beat_track(onset_envelope=onset_env, sr=sr)
            bpm = float(np.atleast_1d(tempo)[0])
            beats = librosa.frames_to_time(frames, sr=sr).tolist()
            out['engine']['tempo'] = 'librosa'
        out['bpm'] = r3(bpm)
        out['beats'] = [r3(t) for t in beats[:1200]]
    return out


def main():
    if len(sys.argv) < 2:
        print(json.dumps({'ok': False, 'error': 'uso: sound_worker.py check|video|audio <arquivo>'}))
        return
    cmd = sys.argv[1]
    try:
        if cmd == 'check':
            print(json.dumps({'ok': True, 'libs': libs(), 'python': sys.version.split()[0]}))
        elif cmd == 'video':
            print(json.dumps(analyze_video(sys.argv[2])))
        elif cmd == 'audio':
            print(json.dumps(analyze_audio(sys.argv[2])))
        else:
            print(json.dumps({'ok': False, 'error': f'comando desconhecido: {cmd}'}))
    except Exception as e:  # o Node decide o que fazer (cai no FFmpeg)
        print(json.dumps({'ok': False, 'error': str(e)[:300]}))


if __name__ == '__main__':
    main()

"""LumaConductor deep music analysis.

Runs inside the optional Analysis Pack environment, never inside the editor's
own Python. It prints one JSON progress object per line and writes the result
to --out. Every stage degrades gracefully: when an AI model is missing or
fails, a classic signal-processing method takes its place and the result says
which method was used.

    python deep_analyze.py --audio song.mp3 --out result.json --work tmpdir
    python deep_analyze.py --prefetch          # download the models once
    python deep_analyze.py --check             # report which components load
"""

import argparse
import json
import math
import os
import sys
import time
import traceback

VERSION = 2
SR = 44100          # analysis sample rate for stems and drums
FPS = 40            # LumaConductor frame rate (25 ms)
HOP = 441           # 100 feature frames per second at 44.1 kHz
NAMES = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"]


def emit(stage, progress, message="", **extra):
    print(json.dumps({"stage": stage, "progress": round(float(progress), 3),
                      "message": message, **extra}), flush=True)


def note(message):
    emit("note", -1, message)


# --------------------------------------------------------------------------- audio

def decode(path, sr=SR):
    """Decode any common audio file to float32 stereo (2, n) at sr."""
    import numpy as np
    try:
        import av
        container = av.open(path)
        stream = container.streams.audio[0]
        resampler = av.AudioResampler(format="fltp", layout="stereo", rate=sr)
        chunks = []
        for frame in container.decode(stream):
            for out in resampler.resample(frame):
                chunks.append(out.to_ndarray())
        for out in resampler.resample(None):
            chunks.append(out.to_ndarray())
        container.close()
        if chunks:
            return np.concatenate(chunks, axis=1).astype(np.float32)
    except Exception as exc:  # fall back to soundfile / librosa
        note(f"PyAV could not decode the file ({exc}); trying another decoder.")
    import librosa
    y, _ = librosa.load(path, sr=sr, mono=False)
    if y.ndim == 1:
        y = np.stack([y, y])
    return y.astype(np.float32)


def mono(x):
    return x.mean(axis=0) if x.ndim == 2 else x


# --------------------------------------------------------------------------- device

def cuda_works(torch):
    """A card can be visible yet too new for this PyTorch build, so run a small real job."""
    try:
        with torch.no_grad():
            layer = torch.nn.Conv1d(1, 4, 3).to("cuda")
            return bool(torch.isfinite(layer(torch.ones(1, 1, 64, device="cuda"))).all())
    except Exception:
        return False


def with_processor(job, device, what):
    """Run on the chosen device. If the graphics card fails, retry on the processor."""
    try:
        return job(device)
    except Exception as exc:
        if device != "cuda":
            raise
        note(f"{what} did not run on the graphics card ({type(exc).__name__}); "
             "trying the processor. This takes longer.")
    try:
        import torch
        torch.cuda.empty_cache()
    except Exception:
        pass
    return job("cpu")


def pick_device(choice):
    if choice in ("cpu", "cuda", "mps"):
        return choice
    try:
        import torch
        if torch.cuda.is_available():
            if cuda_works(torch):
                return "cuda"
            note("This graphics card is not supported by the installed audio engine; "
                 "using the processor instead.")
            return "cpu"
        if getattr(torch.backends, "mps", None) and torch.backends.mps.is_available():
            return "mps"
    except Exception:
        pass
    return "cpu"


# --------------------------------------------------------------------------- stems

def separate(audio, device, use_ai=True):
    """Return dict of stems (each (2, n) float32) and the method used."""
    import numpy as np
    try:
        if not use_ai:
            raise RuntimeError("AI separation turned off")
        import torch
        from demucs.pretrained import get_model
        from demucs.apply import apply_model
        model = get_model("htdemucs")
        model.eval()
        wav = torch.from_numpy(audio)
        ref = wav.mean(0)
        mean, std = ref.mean(), ref.std() + 1e-8
        wav = (wav - mean) / std
        dev = "cpu" if device == "mps" else device  # demucs on mps is unreliable

        def split(where):
            with torch.no_grad():
                return apply_model(model, wav[None], device=where, shifts=1, split=True,
                                   overlap=0.25, progress=False)[0]

        out = with_processor(split, dev, "Instrument separation")
        out = out * std + mean
        stems = {name: out[i].cpu().numpy().astype(np.float32)
                 for i, name in enumerate(model.sources)}
        return stems, "demucs-htdemucs"
    except Exception as exc:
        note(f"Instrument separation model unavailable ({type(exc).__name__}); "
             "using harmonic/percussive separation instead.")
    import librosa
    import scipy.signal as sg
    y = mono(audio)
    harmonic, percussive = librosa.effects.hpss(y, margin=(1.0, 2.0))
    b, a = sg.butter(4, 180 / (SR / 2), "low")
    bass = sg.filtfilt(b, a, harmonic).astype(np.float32)
    other = (harmonic - bass).astype(np.float32)
    two = lambda v: np.stack([v, v]).astype(np.float32)
    return {"drums": two(percussive), "bass": two(bass), "other": two(other)}, "hpss"


# --------------------------------------------------------------------------- helpers

def frames_40(duration):
    return int(math.ceil(duration * FPS))


def resample_curve(values, src_fps, n_out):
    import numpy as np
    values = np.asarray(values, dtype=np.float64)
    if len(values) == 0:
        return np.zeros(n_out)
    t_src = np.arange(len(values)) / src_fps
    t_out = np.arange(n_out) / FPS
    return np.interp(t_out, t_src, values)


def rms_curve(y, hop=HOP, frame=2048):
    import librosa
    return librosa.feature.rms(y=y, frame_length=frame, hop_length=hop, center=True)[0]


def norm01(x, q=0.98):
    import numpy as np
    x = np.asarray(x, dtype=np.float64)
    ref = np.quantile(x, q) if len(x) else 1.0
    return np.clip(x / (ref + 1e-9), 0, 1)


def to_u8(x):
    import numpy as np
    return [int(v) for v in np.clip(np.round(np.asarray(x) * 255), 0, 255)]


def smooth(x, width):
    import numpy as np
    width = max(1, int(width))
    if width <= 1:
        return np.asarray(x, dtype=np.float64)
    kernel = np.hanning(width + 2)[1:-1]
    kernel /= kernel.sum()
    return np.convolve(np.asarray(x, dtype=np.float64), kernel, mode="same")


# --------------------------------------------------------------------------- beats

def beats_ai(y_mix, device):
    from beat_this.inference import Audio2Beats
    a2b = Audio2Beats(checkpoint_path="final0", device="cpu" if device == "mps" else device,
                      dbn=False)
    beats, downbeats = a2b(y_mix, SR)
    return [float(t) for t in beats], [float(t) for t in downbeats]


def beats_classic(y_mix, drums):
    import numpy as np
    import librosa
    source = mono(drums) if drums is not None else y_mix
    env = librosa.onset.onset_strength(y=source, sr=SR, hop_length=HOP, aggregate=np.median)
    env_mix = librosa.onset.onset_strength(y=y_mix, sr=SR, hop_length=HOP)
    env = env / (env.max() + 1e-9) + 0.5 * env_mix / (env_mix.max() + 1e-9)
    tempo, frames = librosa.beat.beat_track(onset_envelope=env, sr=SR, hop_length=HOP,
                                            tightness=120, units="frames", trim=False)
    # The tracker's period is quantised; move each beat onto the attack it belongs to.
    snapped = []
    for f in frames:
        lo, hi = max(0, f - 4), min(len(env), f + 5)
        snapped.append(lo + int(np.argmax(env[lo:hi])) if env[lo:hi].max() > 0.1 * env.max() else f)
    frames = np.array(sorted(set(snapped)))
    # Downbeat phase: the beat position with the strongest low-frequency attacks.
    # Downbeat phase. Four-on-the-floor kicks are ambiguous, so combine: low attacks on
    # the downbeat, the backbeat (snare) one beat later, and harmonic change at bar starts.
    low = librosa.onset.onset_strength(y=source, sr=SR, hop_length=HOP, fmax=180, n_mels=16)
    mid = librosa.onset.onset_strength(y=source, sr=SR, hop_length=HOP, fmin=200, fmax=4000)
    chroma = librosa.feature.chroma_stft(y=y_mix, sr=SR, hop_length=HOP)
    change = np.r_[0, np.linalg.norm(np.diff(chroma, axis=1), axis=0)]
    frames = frames[frames < len(low)]

    def at(curve, idx, width=3):
        return np.array([curve[max(0, i - width):i + width + 1].max() for i in idx])

    scores = []
    for meter in (4, 3):
        lo_all, mid_all, ch_all = at(low, frames), at(mid, frames), at(change, frames, 6)
        for phase in range(meter):
            pos = (np.arange(len(frames)) - phase) % meter
            if (pos == 0).sum() < 4:
                continue
            norm = lambda v: v / (v.mean() + 1e-9)
            lo, md, ch = norm(lo_all), norm(mid_all), norm(ch_all)
            score = (lo[pos == 0].mean() - lo[pos != 0].mean()
                     + 0.8 * (ch[pos == 0].mean() - ch[pos != 0].mean())
                     - 0.6 * (md[pos == 0].mean() - md[pos != 0].mean()))
            if meter == 4:
                score += 0.6 * (md[pos % 2 == 1].mean() - md[pos % 2 == 0].mean())
            scores.append((score * (1.0 if meter == 4 else 0.85), meter, phase))
    beats_t = librosa.frames_to_time(frames, sr=SR, hop_length=HOP)
    _, meter, phase = max(scores) if scores else (0, 4, 0)
    downbeats = beats_t[phase::meter]
    return [float(t) for t in beats_t], [float(t) for t in downbeats]


def tempo_info(beats):
    import numpy as np
    if len(beats) < 4:
        return {"bpm": 120.0, "steady": False, "curve": []}
    ibi = np.diff(beats)
    ibi = ibi[(ibi > 0.2) & (ibi < 2.0)]
    bpm = 60.0 / float(np.median(ibi))
    # A straight-line fit through the beat times is far more precise than the median
    # gap (beat times are quantised to 10 ms). Use it when the tempo is steady.
    b = np.asarray(beats, dtype=np.float64)
    period = 60.0 / bpm
    # Count beats step by step so a missed or doubled beat does not shift the count.
    steps = np.maximum(1, np.round(np.diff(b) / period))
    idx = np.r_[0, np.cumsum(steps)]
    residual = np.abs(np.diff(b) - steps * period)
    keep = np.r_[True, residual < period * 0.2]
    if keep.sum() > 16:
        slope, _ = np.polyfit(idx[keep], b[keep], 1)
        fitted = 60.0 / slope
        if abs(fitted - bpm) / bpm < 0.03:
            bpm = fitted
    curve = []
    for i in range(0, len(beats) - 1, 4):
        window = np.diff(beats[max(0, i - 8):i + 9])
        window = window[(window > 0.2) & (window < 2.0)]
        if len(window):
            curve.append([round(float(beats[i]), 3), round(60.0 / float(np.median(window)), 2)])
    values = np.array([c[1] for c in curve]) if curve else np.array([bpm])
    steady = bool(np.quantile(values, 0.9) / max(1e-6, np.quantile(values, 0.1)) < 1.04)
    return {"bpm": round(bpm, 2), "steady": steady, "curve": curve}


def meter_of(beats, downbeats):
    import numpy as np
    if len(downbeats) < 3:
        return 4
    counts = [sum(1 for b in beats if downbeats[i] - 0.05 <= b < downbeats[i + 1] - 0.05)
              for i in range(len(downbeats) - 1)]
    m = int(np.median(counts)) if counts else 4
    return m if m in (2, 3, 4, 5, 6, 7) else 4


# --------------------------------------------------------------------------- drum model

# Drum transcription model "ADTOF Frame RNN" by M. Zehren, M. Alunno and P. Bientinesi
# (https://github.com/MZehren/ADTOF), licensed CC BY-NC-SA 4.0: free, non-commercial use.
# The weights are the PyTorch conversion by Xavier Riley. They are downloaded once to the
# user's computer from a fixed revision, checked, and never shipped with LumaConductor.
DRUM_URL = ("https://raw.githubusercontent.com/xavriley/ADTOF-pytorch/"
            "85c192e78f716ea0b111cc8a5ee4a8f6a3a4f8a9/data/adtof_frame_rnn_pytorch_weights.pth")
DRUM_SHA256 = "1bc986e596ec47ba0b44916f87cd4a39f0b2bec23596df3fb5d0e87749217320"
DRUMS = ("kick", "snare", "toms", "hats", "cymbals")     # order of the model's outputs
# Peak thresholds, chosen on MDB Drums. "both" averages the full song and the drum stem.
DRUM_THRESHOLDS = {"both": (0.30, 0.18, 0.54, 0.32, 0.42), "mix": (0.34, 0.14, 0.72, 0.28, 0.40)}
# Frequency range used only to measure how hard each detected drum was hit.
DRUM_BANDS = {"kick": (30, 140), "snare": (150, 2000), "toms": (60, 500),
              "hats": (6000, 16000), "cymbals": (4000, 16000)}


def drum_weights(models_dir, download=True):
    """Path of the verified weights file, downloading it (under 4 MB) when allowed."""
    return model_file(models_dir, "adtof", "adtof_frame_rnn.pth", DRUM_URL, DRUM_SHA256, download)


def model_file(models_dir, kind, name, url, sha256, download=True):
    """Path of a small model file that matches its checksum, or None."""
    import hashlib
    from urllib.request import Request, urlopen
    folder = os.path.join(models_dir or os.path.join(os.path.expanduser("~"), ".cache", "lumaconductor"),
                          kind)
    path = os.path.join(folder, name)

    def valid(data):
        return hashlib.sha256(data).hexdigest() == sha256

    if os.path.isfile(path):
        with open(path, "rb") as f:
            if valid(f.read()):
                return path
    if not download:
        return None
    with urlopen(Request(url, headers={"User-Agent": "LumaConductor"}), timeout=60) as res:
        data = res.read(20_000_000)
    if not valid(data):
        raise ValueError(f"the download of {name} did not match its checksum")
    os.makedirs(folder, exist_ok=True)
    tmp = path + "." + str(os.getpid()) + ".part"
    with open(tmp, "wb") as f:
        f.write(data)
    os.replace(tmp, path)
    return path


def drum_filterbank(n_fft=2048):
    """Triangular filters, 12 per octave from 20 Hz to 20 kHz, on FFT bins."""
    import numpy as np
    count = int(math.floor(12 * math.log2(20000 / 20) + 1e-9)) + 1
    return triangles(20.0 * 2.0 ** (np.arange(count) / 12), n_fft)


def triangles(centres, n_fft):
    import numpy as np
    freqs = np.arange(n_fft // 2) * SR / n_fft
    bins = np.unique([int(np.argmin(np.abs(freqs - c))) for c in centres])
    bank = np.zeros((len(bins) - 2, n_fft // 2), dtype=np.float32)
    for i, (left, mid, right) in enumerate(zip(bins[:-2], bins[1:-1], bins[2:])):
        bank[i, left:mid] = (np.arange(left, mid) - left) / (mid - left)
        bank[i, mid] = 1
        bank[i, mid + 1:right] = (right - np.arange(mid + 1, right)) / (right - mid)
    return bank / bank.sum(axis=1, keepdims=True)


def spectrum_blocks(y, window="hann", block=6000):
    """Magnitude spectrum in one-minute blocks (bins, frames), 100 frames a second."""
    import numpy as np
    import librosa
    total = 1 + len(y) // HOP
    padded = np.pad(y, 1024)
    for start in range(0, total, block):
        count = min(block, total - start)
        piece = padded[start * HOP:(start + count - 1) * HOP + 2048]
        yield np.abs(librosa.stft(piece, n_fft=2048, hop_length=HOP, window=window, center=False))


def drum_features(y, bank):
    import numpy as np
    window = np.hanning(2048).astype(np.float32)
    return np.concatenate([np.log10(1 + bank @ S[:1024]).T.astype(np.float32)
                           for S in spectrum_blocks(y, window)])


def drum_network(path, n_bins):
    import torch
    from torch import nn

    # Max-pool 3 bins. Zero padding matches the PyTorch port; the original model ignores padding,
    # which scored lower on kicks (0.896 against 0.911) and about the same on other drums.
    class Pool(nn.Module):
        def forward(self, x):
            pad = -x.shape[-1] % 3
            return nn.functional.max_pool2d(nn.functional.pad(x, (pad // 2, pad - pad // 2)), (1, 3))

    def block(a, b):
        return nn.Sequential(nn.Conv2d(a, b, 3, padding=1), nn.ReLU(), nn.BatchNorm2d(b, eps=1e-3),
                             nn.Conv2d(b, b, 3, padding=1), nn.ReLU(), nn.BatchNorm2d(b, eps=1e-3), Pool())

    class Net(nn.Module):
        def __init__(self):
            super().__init__()
            self.cnn_blocks = nn.ModuleList([block(1, 32), block(32, 64)])
            width = 64 * math.ceil(math.ceil(n_bins / 3) / 3)
            self.gru_layers = nn.ModuleList([nn.GRU(size, 60, batch_first=True, bidirectional=True)
                                             for size in (width, 120, 120)])
            self.output_layer = nn.Linear(120, len(DRUMS))

        def forward(self, x):       # (1, time, bins) -> (time, drums)
            x = x[:, None]
            for b in self.cnn_blocks:
                x = b(x)
            x = x.permute(0, 2, 3, 1).flatten(2)
            for g in self.gru_layers:
                x = g(x)[0]
            return torch.sigmoid(self.output_layer(x))[0]

    weights = torch.load(path, map_location="cpu", weights_only=True)
    net = Net()
    net.load_state_dict(weights.get("model_weights", weights), strict=True)
    return net.eval()


def drum_activations(net, features, device, chunk=6000, margin=500):
    """Run in one-minute pieces with 5 s of context each side, so long songs fit in memory."""
    import numpy as np
    import torch
    out = []
    with torch.no_grad():
        for start in range(0, len(features), chunk):
            lo, hi = max(0, start - margin), min(len(features), start + chunk + margin)
            y = net(torch.from_numpy(features[None, lo:hi]).to(device)).cpu().numpy()
            out.append(y[start - lo:min(len(features), start + chunk) - lo])
    return np.concatenate(out)


def pick_peaks(curve, threshold):
    import numpy as np
    c = np.asarray(curve)
    p = np.pad(c, 2, mode="edge")
    top = np.max([p[i:i + len(c)] for i in range(5)], axis=0)
    keep = []
    for i in np.flatnonzero((c >= top) & (c >= threshold)):
        if not keep or i - keep[-1] > 3:
            keep.append(int(i))
    return keep


def hit_strengths(drums, frames_by_drum):
    """How hard each hit was, 0..1, on the same scale the band detector uses."""
    import numpy as np
    import librosa
    freqs = librosa.fft_frequencies(sr=SR, n_fft=2048)
    masks = {name: (freqs >= DRUM_BANDS[name][0]) & (freqs < DRUM_BANDS[name][1]) for name in frames_by_drum}
    parts = [{name: S[m].sum(axis=0) for name, m in masks.items()} for S in spectrum_blocks(drums)]
    events = {}
    for name, frames in frames_by_drum.items():
        flux = attack_curve(np.concatenate([p[name] for p in parts]))
        events[name] = [[round(f / 100.0, 3), round(float(np.clip(flux[max(0, f - 2):f + 4].max(initial=0),
                                                                0.1, 1)), 3)] for f in frames]
    return events


def merge_hits(*lists, gap=0.03):
    """One sorted list; hits closer than gap count once, at the first time and the greater strength."""
    out = []
    for t, s in sorted(h for hits in lists for h in hits):
        if out and round(t - out[-1][0], 3) <= gap:
            out[-1][1] = max(out[-1][1], s)
        else:
            out.append([t, s])
    return out


def drum_hits_ai(y_mix, stems, device, models_dir, has_ai_stems):
    """Kick, snare, toms, hats and cymbals from the drum transcription model."""
    dev = "cuda" if device == "cuda" else "cpu"
    bank = drum_filterbank()
    net = drum_network(drum_weights(models_dir), len(bank)).to(dev)
    act = drum_activations(net, drum_features(y_mix, bank), dev)
    drums = mono(stems["drums"])
    if has_ai_stems:
        stem = drum_activations(net, drum_features(drums, bank), dev)
        n = min(len(act), len(stem))
        act = 0.5 * (act[:n] + stem[:n])
    limits = DRUM_THRESHOLDS["both" if has_ai_stems else "mix"]
    peaks = {name: pick_peaks(act[:, i], limits[i]) for i, name in enumerate(DRUMS)}
    events = hit_strengths(drums, peaks)
    # Separation often puts a deep 808 kick in the bass stem, so also measure kicks in the full song.
    for hit, (_, strength) in zip(events["kick"], hit_strengths(y_mix, {"kick": peaks["kick"]})["kick"]):
        hit[1] = max(hit[1], strength)
    if has_ai_stems:
        events["snare"] = merge_hits(events["snare"], missed_claps(y_mix, drums, events))
    # "hats" keeps its meaning in the editor: every hi-hat and cymbal hit.
    events["hats"] = merge_hits(events["hats"], events["cymbals"])
    return events


def steady_runs(times, anchors, tol=0.03, own=()):
    """Which times belong to a run of at least five evenly spaced hits (0.25 to 1.1 s apart).
    Anchors can be part of a run but are not returned, and three of the hits must not be anchors."""
    from bisect import bisect_left
    own = {*times, *own}
    pool = sorted(own | set(anchors))

    def near(at):
        i = bisect_left(pool, at)
        best = min(pool[max(0, i - 1):i + 1], key=lambda x: abs(x - at))
        return best if abs(best - at) <= tol else None

    def steady(t, gap):
        run = [t]
        for way in (-1, 1):
            at = t
            for _ in range(4):
                at = near(at + way * gap)
                if at is None:
                    break
                run.append(at)
        return len(run) >= 5 and sum(x in own for x in run) >= 3

    keep = set()
    for t in times:
        around = pool[bisect_left(pool, t - 1.1):bisect_left(pool, t + 1.1)]
        if any(steady(t, g) for g in {round(abs(x - t), 2) for x in around} if g >= 0.25):
            keep.add(t)
    return keep


def missed_claps(y_mix, drums, events):
    """Steady claps and snaps the drum model does not know, such as a snap on every beat in trap.
    A hit counts only if no other model drum is near it, it jumps out at 2-6 kHz, the drum stem
    carries that sound in the full song, and it is part of an evenly spaced run. A hi-hat may land on
    some of the claps, but a run needs hits without one, so a plain hi-hat pattern is not a clap."""
    from bisect import bisect_left
    import numpy as np
    import librosa
    freqs = librosa.fft_frequencies(sr=SR, n_fft=2048)
    mask = (freqs >= 2000) & (freqs < 6000)
    stem, song = (np.concatenate([S[mask].sum(axis=0) for S in spectrum_blocks(y)]) for y in (drums, y_mix))
    loud = np.quantile(stem, 0.99) + 1e-9
    flux = attack_curve(stem)
    known = np.array([t for k in ("kick", "snare", "toms", "cymbals") for t, _ in events[k]] or [-9.0])
    found = {}
    for t, _ in band_onsets(drums, 150, 2000, frames_40(len(drums) / SR), delta=0.10, wait_s=0.08)[0]:
        i = int(round(t * 100))
        top = stem[i:i + 6].max(initial=0)
        jump = (top - stem[max(0, i - 6):max(1, i - 1)].mean()) / loud
        if (np.abs(known - t).min() > 0.06 and jump >= 0.3 and
                top >= 0.5 * song[i:i + 6].max(initial=0)):
            found[t] = round(float(np.clip(flux[max(0, i - 2):i + 6].max(initial=0), 0.1, 1)), 3)
    hats = np.array([t for t, _ in events["hats"]] or [-9.0])
    alone = [t for t in found if np.abs(hats - t).min() > 0.06]
    snares = [t for t, _ in events["snare"]]
    keep = steady_runs(alone, snares + [t for t in found if t not in alone])
    # A clap that shares its moment with a hi-hat counts when it continues a run of clear claps.
    shared = [t for t in found if t not in keep and t not in alone]
    clear = sorted(keep)
    for t in shared:
        lo, hi = bisect_left(clear, t - 4.6), bisect_left(clear, t + 4.6)
        if hi - lo >= 2 and t in steady_runs([t], [*clear[lo:hi], *(s for s in snares if abs(s - t) < 4.6)], own=clear[lo:hi]):
            keep.add(t)
    return [[t, found[t]] for t in sorted(keep)]


def snare_roll(snares, start, end, beat_len, meter):
    """A fast roll in the last four bars, even if it stops for a breath before the drop."""
    bar = beat_len * meter
    times = [t for t, _ in snares if max(start, end - 4 * bar) <= t < end]
    if sum(1 for t in times if t >= end - bar) >= 1.5 * meter:
        return True
    return any(sum(1 for u in times if t <= u < t + bar) >= 3 * meter for t in times)


def hit_envelope(events, n_out):
    import numpy as np
    env, out = np.zeros(n_out), np.zeros(n_out)
    for t, s in events:
        f = int(round(t * FPS))
        if 0 <= f < n_out:
            env[f] = max(env[f], s)
    decay, tail = math.exp(-1.0 / (0.09 * FPS)), 0.0
    for i in range(n_out):
        tail = out[i] = max(env[i], tail * decay)
    return out


# --------------------------------------------------------------------------- hits

def attack_curve(energy):
    """Attack size per frame, relative to the strongest attacks nearby."""
    import numpy as np
    from scipy.ndimage import maximum_filter1d
    # Attacks measured on amplitude, not decibels: a kick on top of a held bass note
    # is a big jump in amplitude but a small one on a log scale.
    amp = np.sqrt(energy)
    flux = np.maximum(0, np.diff(amp, prepend=amp[:1]))
    # Normalise against the strongest attacks nearby so quieter sections keep their hits.
    nearby = maximum_filter1d(flux, size=1600, mode="nearest")
    return flux / (0.7 * nearby + 0.3 * np.quantile(flux, 0.995) + 1e-9)


def band_onsets(y, lo, hi, n_out, delta=0.07, wait_s=0.06):
    """Onset events and a decaying 40 fps envelope for one frequency band."""
    import numpy as np
    import librosa
    freqs = librosa.fft_frequencies(sr=SR, n_fft=2048)
    mask = (freqs >= lo) & (freqs < hi)
    if not mask.any():
        return [], np.zeros(n_out), np.zeros(n_out)
    band = np.concatenate([S[mask].sum(axis=0) for S in spectrum_blocks(y)])
    from scipy.ndimage import maximum_filter1d, uniform_filter1d
    energy = np.log1p(100 * band)
    flux = attack_curve(band)
    peaks = librosa.util.peak_pick(flux, pre_max=3, post_max=3, pre_avg=10, post_avg=10,
                                   delta=delta, wait=int(wait_s * 100))
    level = energy / (np.quantile(energy, 0.99) + 1e-9)
    # Gate on linear band energy: faint spill from other instruments is not a hit.
    # Compare with the loudest moments nearby (about 8 s) so quiet verses keep their hits,
    # plus a small whole-song floor so near-silence never counts.
    linear = uniform_filter1d(band, 3)
    local = maximum_filter1d(linear, size=1600, mode="nearest")
    floor = 0.04 * np.quantile(linear, 0.99)
    events = []
    for p in peaks:
        top = linear[max(0, p - 1):p + 4].max()
        if top > 0.2 * local[p] and top > floor:
            events.append([round(p / 100.0, 3), round(float(min(1.0, flux[p])), 3)])
    out = hit_envelope(events, n_out)
    presence = resample_curve(smooth(level, 50), 100, n_out)
    return events, out, np.clip(presence, 0, 1)


def instrument_hits(stems, n_out, has_ai_stems):
    drums = mono(stems["drums"])
    kick, kick_env, kick_presence = band_onsets(drums, 30, 140, n_out, delta=0.08, wait_s=0.09)
    snare, snare_env, _ = band_onsets(drums, 150, 2000, n_out, delta=0.10, wait_s=0.08)
    hats, hats_env, _ = band_onsets(drums, 6000, 16000, n_out, delta=0.06, wait_s=0.045)
    return {
        "kick": kick, "snare": snare, "hats": hats, "bass": bass_hits(stems, n_out),
    }, [kick_env, snare_env, hats_env], kick_presence


def bass_hits(stems, n_out):
    return band_onsets(mono(stems["bass"]), 30, 400, n_out, delta=0.09, wait_s=0.08)[0]


# --------------------------------------------------------------------------- energy

def energy_curves(audio, stems, n_out):
    curves = {}
    mix = rms_curve(mono(audio))
    ref = float(max(1e-9, __import__("numpy").quantile(mix, 0.98)))
    curves["mix"] = resample_curve(mix / ref, 100, n_out).clip(0, 1)
    for name in ("drums", "bass", "vocals", "other"):
        if name in stems:
            c = rms_curve(mono(stems[name]))
            # Scale stems against the mix so "how much drums" is comparable.
            curves[name] = resample_curve(c / ref, 100, n_out).clip(0, 1)
    return curves


def brightness_curve(y, n_out):
    import librosa
    import numpy as np
    cent = librosa.feature.spectral_centroid(y=y, sr=SR, hop_length=HOP)[0]
    return resample_curve(np.clip(cent / 8000.0, 0, 1), 100, n_out)


def silences(mix_curve, duration):
    import numpy as np
    x = np.asarray(mix_curve)
    peak = max(1e-6, float(np.quantile(x, 0.99)))
    quiet = x < peak * 0.02
    spans, i = [], 0
    while i < len(x):
        if not quiet[i]:
            i += 1
            continue
        j = i
        while j < len(x) and quiet[j]:
            j += 1
        if (j - i) / FPS >= 0.6:
            spans.append([round(i / FPS, 3), round(min(duration, j / FPS), 3)])
        i = j
    return spans


# --------------------------------------------------------------------------- vocals

def vocal_activity(curves, n_out):
    import numpy as np
    if "vocals" not in curves:
        return [], np.zeros(n_out)
    v = smooth(curves["vocals"], 8)
    thr = max(0.02, 0.25 * float(np.quantile(v, 0.95)))
    active = v > thr
    spans, i = [], 0
    while i < n_out:
        if not active[i]:
            i += 1
            continue
        j = i
        while j < n_out and (active[j] or (j + 12 < n_out and active[j:j + 12].any())):
            j += 1
        if (j - i) / FPS >= 0.35:
            spans.append([round(i / FPS, 3), round(j / FPS, 3)])
        i = j
    presence = np.clip(v / (np.quantile(v, 0.95) + 1e-9), 0, 1)
    return spans, presence


# --------------------------------------------------------------------------- notes

def track_notes(y, sr_in, fmin, fmax, sr_work, min_len=0.08):
    """Monophonic note events with pYIN. Returns notes and a 40 fps midi contour."""
    import numpy as np
    import librosa
    y = librosa.resample(librosa.util.normalize(y), orig_sr=sr_in, target_sr=sr_work)
    hop = sr_work // 100
    f0, voiced, prob = librosa.pyin(y, fmin=fmin, fmax=fmax, sr=sr_work,
                                    frame_length=2048 if sr_work >= 16000 else 1024,
                                    hop_length=hop, fill_na=np.nan)
    midi = librosa.hz_to_midi(f0)
    midi = np.where(voiced & (prob > 0.35), midi, np.nan)
    notes, i, n = [], 0, len(midi)
    while i < n:
        if np.isnan(midi[i]):
            i += 1
            continue
        j, pitch = i, round(midi[i])
        while j < n and not np.isnan(midi[j]) and abs(midi[j] - pitch) < 0.7:
            j += 1
        if (j - i) / 100 >= min_len:
            m = int(round(float(np.nanmedian(midi[i:j]))))
            notes.append({"start": round(i / 100, 3), "end": round(j / 100, 3), "midi": m,
                          "name": NAMES[m % 12] + str(m // 12 - 1)})
        i = max(j, i + 1)
    return notes, midi


def contour_40(midi_100, n_out):
    import numpy as np
    x = np.nan_to_num(midi_100, nan=0.0)
    out = resample_curve(x, 100, n_out)
    held = np.isnan(midi_100)
    mask = resample_curve((~held).astype(float), 100, n_out) > 0.5
    return [int(round(v)) if ok else 0 for v, ok in zip(out, mask)]


# --------------------------------------------------------------------------- key

MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88]
MINOR = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17]


def key_scores(chroma_mean):
    import numpy as np
    c = np.asarray(chroma_mean, dtype=np.float64)
    if c.std() < 1e-9:
        return None
    out = []
    for mode, prof in (("major", MAJOR), ("minor", MINOR)):
        p = np.asarray(prof)
        for tonic in range(12):
            out.append((float(np.corrcoef(c, np.roll(p, tonic))[0, 1]), tonic, mode))
    return sorted(out, reverse=True)


def key_name(tonic, mode):
    return NAMES[tonic] + (" major" if mode == "major" else " minor")


def keys(harmonic, downbeats, duration):
    import numpy as np
    import librosa
    y = librosa.resample(harmonic, orig_sr=SR, target_sr=22050)
    chroma = librosa.feature.chroma_cqt(y=y, sr=22050, hop_length=512)
    fps = 22050 / 512
    best = key_scores(chroma.mean(axis=1))
    if not best:
        return {"global": None, "changes": []}
    score, tonic, mode = best[0]
    second = best[1][0]
    result = {"global": {"name": key_name(tonic, mode), "tonic": NAMES[tonic], "mode": mode,
                         "confidence": round(max(0.0, min(1.0, (score - second) * 6 + score * 0.5)), 2)}}
    # Windowed keys over 8 bars, kept only when they persist.
    marks = list(downbeats[::8]) if len(downbeats) > 16 else list(np.arange(0, duration, 16.0))
    marks = [0.0] + [m for m in marks if m > 0.5] + [duration]
    windows = []
    for a, b in zip(marks[:-1], marks[1:]):
        lo, hi = int(a * fps), int(b * fps)
        if hi - lo < fps * 3:
            continue
        s = key_scores(chroma[:, lo:hi].mean(axis=1))
        if s:
            windows.append((a, b, s[0][1], s[0][2], s[0][0]))
    changes, current = [], (tonic, mode)
    for i, (a, b, t, m, sc) in enumerate(windows):
        nxt = windows[i + 1] if i + 1 < len(windows) else None
        if (t, m) != current and sc > 0.55 and (nxt is None or (nxt[2], nxt[3]) == (t, m)):
            changes.append({"time": round(a, 3), "name": key_name(t, m)})
            current = (t, m)
    spans = []
    start, name = 0.0, result["global"]["name"]
    if changes and changes[0]["time"] < 1:
        name = changes.pop(0)["name"]
    for c in changes:
        spans.append({"start": round(start, 3), "end": c["time"], "name": name})
        start, name = c["time"], c["name"]
    spans.append({"start": round(start, 3), "end": round(duration, 3), "name": name})
    result["changes"] = changes
    result["spans"] = spans
    return result


# --------------------------------------------------------------------------- structure

def bar_grid(beats, downbeats, duration, meter):
    import numpy as np
    if len(downbeats) >= 4:
        bars = list(downbeats)
    elif len(beats) >= 8:
        bars = list(beats[::meter])
    else:
        bars = list(np.arange(0, duration, 2.0))
    if bars[0] > 0.3:
        # Lead-in before the first bar is its own short bar.
        bars = [0.0] + bars
    else:
        bars[0] = 0.0
    if duration - bars[-1] > 0.3:
        bars.append(duration)
    else:
        bars[-1] = duration
    return [float(b) for b in bars]


def bar_features(audio_mix, stems, bars):
    """Per-bar timbre/harmony vectors plus energy measurements."""
    import numpy as np
    import librosa
    y = librosa.resample(audio_mix, orig_sr=SR, target_sr=22050)
    hop = 512
    fps = 22050 / hop
    chroma = librosa.feature.chroma_cqt(y=y, sr=22050, hop_length=hop)
    mfcc = librosa.feature.mfcc(y=y, sr=22050, n_mfcc=14, hop_length=hop)[1:]
    rms = librosa.feature.rms(y=y, hop_length=hop)[0]
    cent = librosa.feature.spectral_centroid(y=y, sr=22050, hop_length=hop)[0]
    stem_rms = {k: librosa.feature.rms(y=librosa.resample(mono(v), orig_sr=SR, target_sr=22050),
                                       hop_length=hop)[0] for k, v in stems.items()}
    feats, info = [], []
    for a, b in zip(bars[:-1], bars[1:]):
        lo, hi = int(a * fps), max(int(a * fps) + 1, int(b * fps))
        c = chroma[:, lo:hi].mean(axis=1)
        m = mfcc[:, lo:hi].mean(axis=1)
        feats.append(np.concatenate([c / (np.linalg.norm(c) + 1e-9), m / 60.0]))
        row = {"rms": float(rms[lo:hi].mean()), "bright": float(cent[lo:hi].mean())}
        for k, v in stem_rms.items():
            row[k] = float(v[lo:hi].mean())
        info.append(row)
    return np.array(feats), info


def novelty(feats, kernel):
    import numpy as np
    n = len(feats)
    if n < 2 * kernel + 1:
        return np.zeros(n)
    f = feats - feats.mean(axis=0)
    f /= (np.linalg.norm(f, axis=1, keepdims=True) + 1e-9)
    S = f @ f.T
    g = np.outer(np.hanning(2 * kernel), np.hanning(2 * kernel))
    sign = np.ones((2 * kernel, 2 * kernel))
    sign[:kernel, kernel:] = -1
    sign[kernel:, :kernel] = -1
    K = g * sign
    out = np.zeros(n)
    pad = np.pad(S, kernel, mode="edge")
    for i in range(n):
        out[i] = (pad[i:i + 2 * kernel, i:i + 2 * kernel] * K).sum()
    out = np.maximum(out, 0)
    return out / (out.max() + 1e-9)


def segment(bars, feats, info, silent_spans):
    """Choose section boundaries (bar indices) from novelty and energy jumps."""
    import numpy as np
    n = len(bars) - 1
    if n <= 2:
        return [0, n], [1.0, 1.0]
    nov = 0.6 * novelty(feats, 4) + 0.4 * novelty(feats, 8) if n > 9 else novelty(feats, 2)
    energy = np.array([r["rms"] for r in info])
    energy = energy / (np.quantile(energy, 0.95) + 1e-9)
    drums = np.array([r.get("drums", 0) for r in info])
    drums = drums / (np.quantile(drums, 0.95) + 1e-9)
    bass = np.array([r.get("bass", 0) for r in info])
    bass = bass / (np.quantile(bass, 0.95) + 1e-9)
    jump = np.zeros(n)
    for i in range(1, n):
        before = slice(max(0, i - 2), i)
        after = slice(i, min(n, i + 2))
        jump[i] = (abs(energy[after].mean() - energy[before].mean())
                   + 0.8 * abs(drums[after].mean() - drums[before].mean())
                   + 0.5 * abs(bass[after].mean() - bass[before].mean()))
    jump = jump / (jump.max() + 1e-9)
    score = 0.55 * nov + 0.45 * jump
    # Prefer phrase lengths of 4 and 8 bars counted from the first full bar.
    first = 1 if bars[1] - bars[0] < 0.6 * (bars[2] - bars[1]) else 0
    phrase = np.array([1.0 if (i - first) % 8 == 0 else 0.75 if (i - first) % 4 == 0 else 0.45
                       for i in range(n)])
    candidates = sorted(range(2, n - 1), key=lambda i: -(score[i] * phrase[i]))
    chosen = []
    min_gap = 4 if n >= 24 else 2
    limit = max(3, int(n / 6))
    for i in candidates:
        value = score[i] * phrase[i]
        if value < 0.18 or len(chosen) >= limit:
            break
        if all(abs(i - c) >= min_gap for c in chosen):
            chosen.append(i)
    # Silences always cut.
    for a, b in silent_spans:
        for t in (a, b):
            i = int(np.argmin([abs(x - t) for x in bars]))
            if 0 < i < n and all(abs(i - c) >= 1 for c in chosen):
                chosen.append(i)
    bounds = sorted(set([0, n] + chosen))
    conf = [1.0] + [round(float(min(1.0, score[i] * phrase[i] * 1.6)), 2) for i in bounds[1:-1]] + [1.0]
    return bounds, conf


def group_segments(feats, bounds):
    """Letter each segment so repeats share a letter (A, B, A, C ...)."""
    import numpy as np
    vecs = []
    for a, b in zip(bounds[:-1], bounds[1:]):
        v = feats[a:b].mean(axis=0)
        vecs.append(v / (np.linalg.norm(v) + 1e-9))
    groups, reps = [], []
    for v in vecs:
        sims = [float(v @ r) for r in reps]
        if sims and max(sims) > 0.93:
            groups.append(int(np.argmax(sims)))
        else:
            reps.append(v)
            groups.append(len(reps) - 1)
    letters = [chr(65 + g) if g < 26 else "Z" for g in groups]
    return letters


def label_sections(bars, bounds, info, letters, vocal_presence_bar, kick_rate_bar,
                   snare_rate_bar, riser_bar, silent_spans):
    import numpy as np
    segs = []
    energy = np.array([r["rms"] for r in info])
    ref = float(np.quantile(energy, 0.95) + 1e-9)
    drums = np.array([r.get("drums", 0) for r in info])
    dref = float(np.quantile(drums, 0.95) + 1e-9)
    bass = np.array([r.get("bass", 0) for r in info])
    bref = float(np.quantile(bass, 0.95) + 1e-9)
    counts = {}
    for l in letters:
        counts[l] = counts.get(l, 0) + 1
    for k, (a, b) in enumerate(zip(bounds[:-1], bounds[1:])):
        e = float(energy[a:b].mean() / ref)
        start_e = float(energy[a:min(b, a + 2)].mean() / ref)
        d = float(drums[a:b].mean() / dref)
        bs = float(bass[a:b].mean() / bref)
        slope = float(np.polyfit(np.arange(b - a), energy[a:b] / ref, 1)[0]) if b - a >= 3 else 0.0
        segs.append(dict(a=a, b=b, energy=e, start_energy=start_e, drums=d, bass=bs, slope=slope,
                         vocals=float(np.mean(vocal_presence_bar[a:b])),
                         kick=float(np.mean(kick_rate_bar[a:b])),
                         snare_trend=float(np.mean(snare_rate_bar[max(a, b - 2):b]) -
                                           np.mean(snare_rate_bar[a:max(a + 1, b - 2)])),
                         riser=float(np.max(riser_bar[a:b])) if b > a else 0.0,
                         group=letters[k], repeats=counts[letters[k]]))
    top = max([s["energy"] for s in segs]) if segs else 1
    high = top * 0.85
    labels = []
    for k, s in enumerate(segs):
        t0, t1 = bars[s["a"]], bars[s["b"]]
        silent = any(a <= t0 + 0.2 and b >= t1 - 0.2 for a, b in silent_spans)
        nxt = segs[k + 1] if k + 1 < len(segs) else None
        prev = segs[k - 1] if k else None
        if silent or s["energy"] < 0.06:
            label = "Silence"
        elif k == 0 and s["energy"] < high * 0.85:
            label = "Intro"
        elif (len(segs) > 2 and s["energy"] < high * 0.9 and
              all(x["energy"] < 0.06 for x in segs[k + 1:])):
            label = "Outro"
        elif (prev is not None and s["start_energy"] - prev["energy"] > 0.22 and
              s["energy"] >= high and s["bass"] > 0.6 and s["kick"] > 0.4 and
              (prev["energy"] < 0.62 * s["energy"] or prev["riser"] > 0.5)):
            label = "Drop" if s["vocals"] < 0.45 or prev["energy"] < 0.45 else "Chorus"
        elif (nxt is not None and nxt["start_energy"] - s["energy"] > 0.15 and
              (s["slope"] > 0.012 or s["snare_trend"] > 0.15 or s["riser"] > 0.5)):
            label = "Build"
        elif s["kick"] < 0.2 and s["energy"] < high * 0.75 and 0 < k < len(segs) - 1:
            label = "Breakdown"
        elif s["energy"] >= high:
            label = "Chorus" if s["vocals"] > 0.35 else "Drop"
        elif s["vocals"] > 0.35:
            label = "Verse"
        elif s["repeats"] == 1 and 0 < k < len(segs) - 1 and s["energy"] < high:
            label = "Bridge"
        else:
            label = "Instrumental"
        labels.append(label)
    # A "Drop" only makes sense after something lower; promote the louder of repeated
    # choruses when no vocals are present at all (instrumental dance music).
    if all(s["vocals"] < 0.2 for s in segs):
        labels = ["Drop" if l == "Chorus" else l for l in labels]
    # Pre-chorus: a verse-like segment right before a chorus that rises.
    for k in range(len(labels) - 1):
        if labels[k] == "Verse" and labels[k + 1] == "Chorus" and segs[k]["slope"] > 0.01:
            labels[k] = "Pre-chorus"
    return segs, labels


APP_LABEL = {"Intro": "Intro", "Verse": "Verse", "Pre-chorus": "Build", "Build": "Build",
             "Chorus": "Chorus", "Drop": "Drop", "Breakdown": "Break", "Bridge": "Verse",
             "Instrumental": "Verse", "Outro": "Break", "Silence": "Break"}


def per_bar(values_40, bars, reducer):
    import numpy as np
    out = []
    for a, b in zip(bars[:-1], bars[1:]):
        lo, hi = int(a * FPS), max(int(a * FPS) + 1, int(b * FPS))
        out.append(reducer(np.asarray(values_40[lo:hi])) if hi > lo else 0.0)
    return np.array(out)


def rate_per_bar(events, bars, beats_per_bar):
    import numpy as np
    out = []
    for a, b in zip(bars[:-1], bars[1:]):
        count = sum(1 for t, _ in events if a <= t < b)
        out.append(count / max(1, beats_per_bar))
    out = np.array(out, dtype=float)
    return out / (np.quantile(out, 0.95) + 1e-9) if len(out) else out


def risers(other, n_out, bars):
    """Rising brightness + rising level across at least two bars."""
    import numpy as np
    bright = brightness_curve(mono(other), n_out)
    level = resample_curve(rms_curve(mono(other)), 100, n_out)
    level = level / (np.quantile(level, 0.98) + 1e-9)
    out = []
    for a, b in zip(bars[:-1], bars[1:]):
        lo, hi = int(a * FPS), int(b * FPS)
        lo2 = max(0, lo - (hi - lo))
        if hi - lo2 < 8:
            out.append(0.0)
            continue
        db = bright[lo:hi].mean() - bright[lo2:lo].mean() if lo > lo2 else 0
        dl = level[lo:hi].mean() - level[lo2:lo].mean() if lo > lo2 else 0
        out.append(float(np.clip(db * 6 + dl * 1.5, 0, 1)))
    return np.array(out)


def refine_drop(t, kick_events, bass_events, beat_len):
    """Move a drop boundary onto the strongest nearby kick/bass attack."""
    near = [(s, e) for e, s in kick_events + bass_events if abs(e - t) <= beat_len * 0.6]
    if not near:
        return t
    return max(near)[1]


# --------------------------------------------------------------------------- section model
# All-In-One (Taejun Kim and Juhan Nam, 2023, github.com/mir-aidj/all-in-one, MIT code). The author's
# model card says the weights are MIT too, but a later fork lists them as CC BY-NC-SA 4.0. To be safe
# they are treated as non-commercial, downloaded once and never shipped. The network below is a compact
# rewrite that keeps memory low on long songs; it gives the same result as the original.
#
# All-In-One code: Copyright (c) 2023 Taejun Kim. MIT License:
# Permission is hereby granted, free of charge, to any person obtaining a copy of this software and
# associated documentation files (the "Software"), to deal in the Software without restriction,
# including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense,
# and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so,
# subject to the following conditions: The above copyright notice and this permission notice shall be
# included in all copies or substantial portions of the Software. THE SOFTWARE IS PROVIDED "AS IS",
# WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
# MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS
# OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF
# CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR
# OTHER DEALINGS IN THE SOFTWARE.

SECTION_URL = "https://huggingface.co/taejunkim/allinone/resolve/379e5fd010b3fdd0ee8381ff8cbcfa51d70b5c19/"
SECTION_FILES = {
    "harmonix-fold0-0vra4ys2.pth":
        "0db596dfb0995f41d62f6267d76a9d54c046f1649bd35e1dbeca0c5f9a7b8acd",
    "harmonix-fold1-3ozjhtsj.pth":
        "607b4864eaabccd4f6951410d5ea6676666ad1cfa6ce2e18bc99f3824b77c3b7",
    "harmonix-fold2-gmgo0nsy.pth":
        "67c28ec7ca612d365e5fcb152f6530eb53e34c4303940afb30fd17a295c958a4",
    "harmonix-fold3-i92b7m8p.pth":
        "446d05672b2669cdb7d9b8bbbc228a4f3592484335a7995cca89a744e3950ddc",
    "harmonix-fold4-1bql5qo0.pth":
        "96327222ab9b33c005388b788ba602f529aa03cc4dde1c859c011f1004490493",
    "harmonix-fold5-x4z5zeef.pth":
        "c87f162a1090290bcbb863688746784919cf912c56744fb3d81a1a7dba3b114e",
    "harmonix-fold6-x7t226rq.pth":
        "13e7e639bf30fcd3fa049ad863088773a4e57b06d7c68581385b3ef625c60688",
    "harmonix-fold7-qwwskhg6.pth":
        "b888b7fba95efa3d5a37ca013fe7efe2741621ea9ca335e6b2723e4fd0fade57",
}
SECTION_NAMES = ("start", "end", "intro", "outro", "break", "bridge", "inst", "solo", "verse", "chorus")


def section_weights(models_dir, download=True):
    """Paths of the eight verified weights files (11 MB in all), or None."""
    paths = [model_file(models_dir, "allinone", name, SECTION_URL + name, sha, download)
             for name, sha in SECTION_FILES.items()]
    return paths if all(paths) else None


def section_filterbank(n_fft=2048):
    """Triangular filters, 12 per octave tuned to A440, 30 Hz to 17 kHz."""
    import numpy as np
    centres = 440.0 * 2.0 ** (np.arange(-60, 72) / 12)
    return triangles(centres[(centres >= 30) & (centres <= 17000)], n_fft)


def section_network(path):
    import torch
    from torch import nn
    size, heads, near = 24, 2, 5

    def window(length, gap, device):
        """For each position: its five neighbours, gap apart, and how far away each one is."""
        i = torch.arange(length, device=device)
        place, rest = i // gap, i % gap
        count = (length - rest + gap - 1) // gap
        first = torch.minimum((place - near // 2).clamp(min=0), count - near)
        rows = first[:, None] + torch.arange(near, device=device)
        return rows * gap + rest[:, None], rows - place[:, None] + near - 1

    class Look(nn.Module):              # attention over nearby frames, or nearby frames and instruments
        def __init__(self, gap, flat):
            super().__init__()
            self.gap, self.flat = gap, flat
            for name in ("query", "key", "value"):
                setattr(self, name, nn.Linear(size, size))
            self.rpb = nn.Parameter(torch.zeros(heads, *[2 * near - 1] * (1 if flat else 2)))

        def forward(self, x):           # (instruments, time, size)
            k, t, _ = x.shape
            q, key, v = (f(x).view(k, t, heads, -1) for f in (self.query, self.key, self.value))
            q = q / math.sqrt(size // heads)
            cols, dc = window(t, self.gap, x.device)
            if self.flat:
                spots = [(slice(None), cols[:, j], self.rpb[:, dc[:, j]].T) for j in range(near)]
            else:
                rows, dr = window(k, 1, x.device)
                spots = [(rows[:, i], cols[:, j], self.rpb[:, dr[:, i]][:, :, dc[:, j]].permute(1, 2, 0))
                         for i in range(near) for j in range(near)]
            score = torch.stack([(q * key[r][:, c]).sum(-1) + bias for r, c, bias in spots])
            score = score.softmax(0)
            out = torch.zeros_like(v)
            for s, (r, c, _) in zip(score, spots):
                out += s[..., None] * v[r][:, c]
            return out.reshape(k, t, size)

    class Dense(nn.Module):
        def __init__(self, a, b):
            super().__init__()
            self.dense = nn.Linear(a, b)

        def forward(self, x):
            return self.dense(x)

    class Attention(nn.Module):
        def __init__(self, gap, flat):
            super().__init__()
            self.self = Look(gap, flat)
            self.output = Dense(size, size)

        def forward(self, x):
            return self.output(self.self(x))

    class Layer(nn.Module):
        def __init__(self, gap, flat):
            super().__init__()
            wide = size * (2 if flat else 1)
            self.flat, self.reach = flat, near * gap * (2 if flat else 1)
            self.layernorm_before = nn.LayerNorm(size, eps=1e-5)
            self.layernorm_after = nn.LayerNorm(wide, eps=1e-5)
            self.attention = Attention(gap, flat)
            if flat:
                self.attention2 = Attention(gap * 2, flat)
            self.intermediate = Dense(wide, wide * 4)
            self.output = Dense(wide * 4, size)

        def forward(self, x):
            k, t, _ = x.shape
            y = self.layernorm_before(x)
            y = nn.functional.pad(y, (0, 0, 0, max(0, self.reach - t), 0, 0 if self.flat else max(0, near - k)))
            parts = [x + a(y)[:k, :t] for a in ([self.attention, self.attention2] if self.flat else [self.attention])]
            y = self.layernorm_after(torch.cat(parts, -1))
            return sum(parts) / len(parts) + self.output(nn.functional.gelu(self.intermediate(y)))

    class Block(nn.Module):
        def __init__(self, gap):
            super().__init__()
            self.timelayer, self.instlayer = Layer(gap, True), Layer(1, False)

        def forward(self, x):
            return self.instlayer(self.timelayer(x))

    class Embed(nn.Module):
        def __init__(self):
            super().__init__()
            self.conv0 = nn.Conv2d(1, size // 2, 3, padding=(1, 0))
            self.conv1 = nn.Conv2d(size // 2, size, (1, 12))
            self.conv2 = nn.Conv2d(size, size, 3, padding=(1, 0))
            self.norm = nn.LayerNorm(size)

        def forward(self, x, piece=6000):      # (time, bins); two frames of overlap each side
            return torch.cat([self.part(x[max(0, a - 2):a + piece + 2])[min(a, 2):][:piece]
                              for a in range(0, len(x), piece)])

        def part(self, x):
            x = x[None, None]
            for conv in (self.conv0, self.conv1, self.conv2):
                x = nn.functional.elu(nn.functional.max_pool2d(conv(x), (1, 3)))
            return self.norm(x[0, :, :, 0].T)

    class Head(nn.Module):
        def __init__(self, n):
            super().__init__()
            self.classifier = nn.Linear(4 * size, n)

    class Net(nn.Module):
        def __init__(self):
            super().__init__()
            self.embeddings = Embed()
            self.encoder = nn.Module()
            self.encoder.layers = nn.ModuleList([Block(2 ** i) for i in range(11)])
            self.norm = nn.LayerNorm(size, eps=1e-5)
            for name, n in (("beat", 1), ("downbeat", 1), ("section", 1), ("function", len(SECTION_NAMES))):
                setattr(self, name + "_classifier", Head(n))

        def forward(self, x):           # (instruments, time, bins)
            x = torch.stack([self.embeddings(one) for one in x])
            for layer in self.encoder.layers:
                x = layer(x)
            x = self.norm(x).permute(1, 0, 2).flatten(1)
            return self.section_classifier.classifier(x)[:, 0], self.function_classifier.classifier(x)

    net = Net()
    net.load_state_dict(torch.load(path, map_location="cpu", weights_only=True)["state_dict"], strict=True)
    return net.eval()


def section_cuts(edge):
    """Frames where a section starts: the strongest point within 12 seconds each way."""
    import numpy as np
    from scipy.ndimage import maximum_filter1d
    edge = np.where(edge == maximum_filter1d(edge, 97, mode="constant"), edge, 0)
    peaks = np.flatnonzero((edge > 0) & (edge == maximum_filter1d(edge, 2401, mode="constant")))
    total = np.concatenate([[0], np.cumsum(np.pad(edge.astype(np.float64), 1200))])
    around = [(total[p + 2401] - total[p] - edge[p]) / 2400 for p in peaks]
    return [int(p) for p, mean in zip(peaks, around) if edge[p] > mean]


def model_sections(stems, device, models_dir):
    """[start, end, name, how sure the start is] for each section the All-In-One model hears."""
    import numpy as np
    import torch
    dev = "cuda" if device == "cuda" else "cpu"
    bank = section_filterbank()
    # The model learned from 16-bit stems, so match their rounding.
    x = np.stack([drum_features(np.clip(np.round(mono(stems[k]) * 32767), -32768, 32767).astype(np.float32) / 32767, bank)
                  for k in ("bass", "drums", "other", "vocals")])
    x = torch.from_numpy(x).to(dev)
    edge = name = 0
    with torch.no_grad():
        for path in section_weights(models_dir):
            e, n = section_network(path).to(dev)(x)
            edge, name = edge + e / len(SECTION_FILES), name + n / len(SECTION_FILES)
        edge, name = torch.sigmoid(edge).cpu().numpy(), torch.softmax(name, 1).cpu().numpy()
    cuts = [0, *[c for c in section_cuts(edge) if c > 0], len(edge)]
    return [[a / 100, b / 100, SECTION_NAMES[int(name[a:b].mean(axis=0).argmax())],
             round(float(edge[a]), 2) if a else 1.0]
            for a, b in zip(cuts[:-1], cuts[1:]) if b > a]


def join_sections(bars, model, segs, labels):
    """Verse, chorus, intro and outro from the model; silences, builds and drops from the app.
    Returns bar boundaries and one label for each section."""
    n = len(bars) - 1
    middle = lambda a, b: (bars[a] + bars[b]) / 2

    def heard(t):
        return next((m[2] for m in model if m[0] <= t < m[1]), model[-1][2])

    def kept(s, label):
        if label == "Silence":
            return True
        start, end = bars[s["a"]], bars[s["b"]]
        open_time = sum(max(0, min(end, m[1]) - max(start, m[0])) for m in model
                        if m[2] in ("inst", "solo", "break", "bridge"))
        free = open_time >= 0.5 * (end - start)
        return label == "Build" and (free or s["b"] - s["a"] <= 4) or label == "Drop" and free

    edges = [min(range(n + 1), key=lambda k: abs(bars[k] - m[0])) for m in model]
    firm, drops = set(), []
    for s, label in zip(segs, labels):
        if kept(s, label):
            firm.add(s["a"])
            if label == "Drop":
                drops.append((s["a"], s["b"]))
            else:
                firm.add(s["b"])
    cuts, used = set(firm), set()
    for i in edges:
        if 2 <= i <= n - 2 and all(abs(i - f) >= 2 for f in firm):
            cuts.add(i)
            used.add(i)
    # A drop ends on the model's own edge when one was used a bar away, otherwise on its own.
    for a, b in drops:
        if not any(abs(c - b) < 2 and c >= a + 2 for c in used):
            cuts.add(b)
    bounds = sorted(cuts | {0, n})
    names = []
    for a, b in zip(bounds[:-1], bounds[1:]):
        t = middle(a, b)
        s, own = next((s, l) for s, l in zip(segs, labels) if bars[s["a"]] <= t < bars[s["b"]])
        name = heard(t)
        if own in ("Silence", "Build", "Drop") and kept(s, own):
            names.append(own)
        elif name in ("verse", "chorus"):
            names.append(name.capitalize())
        elif name in ("start", "intro"):
            names.append("Intro")
        elif name in ("end", "outro"):
            names.append("Outro")
        elif own == "Breakdown":
            names.append(own)
        else:
            names.append({"break": "Breakdown", "bridge": "Bridge"}.get(name, "Instrumental"))
    return bounds, names


# --------------------------------------------------------------------------- motifs

def motifs(other, bars, n_bars_min=3):
    import numpy as np
    import librosa
    if len(bars) < 10:
        return []
    y = librosa.resample(mono(other), orig_sr=SR, target_sr=22050)
    hop = 512
    fps = 22050 / hop
    chroma = librosa.feature.chroma_cqt(y=y, sr=22050, hop_length=hop)
    onset = librosa.onset.onset_strength(y=y, sr=22050, hop_length=hop)
    rms = librosa.feature.rms(y=y, hop_length=hop)[0]
    vecs, levels = [], []
    for a, b in zip(bars[:-1], bars[1:]):
        lo, hi = int(a * fps), max(int(a * fps) + 2, int(b * fps))
        c = chroma[:, lo:hi]
        # 16-step rhythm pattern + 4 quarter-bar chroma snapshots: a riff fingerprint.
        steps = np.array_split(onset[lo:hi], 16)
        rhythm = np.array([s.mean() if len(s) else 0 for s in steps])
        quarters = np.concatenate([q.mean(axis=1) if q.shape[1] else np.zeros(12)
                                   for q in np.array_split(c, 4, axis=1)])
        v = np.concatenate([rhythm / (np.linalg.norm(rhythm) + 1e-9),
                            quarters / (np.linalg.norm(quarters) + 1e-9)])
        vecs.append(v / (np.linalg.norm(v) + 1e-9))
        levels.append(float(rms[lo:hi].mean()))
    V = np.array(vecs)
    levels = np.array(levels)
    active = levels > 0.2 * np.quantile(levels, 0.95)
    S = V @ V.T
    n = len(V)
    thr = max(0.9, float(np.quantile(S[np.triu_indices(n, 2)], 0.93))) if n > 3 else 0.95
    label = -np.ones(n, dtype=int)
    clusters = []
    for i in np.argsort(-levels):
        if not active[i] or label[i] >= 0:
            continue
        members = [j for j in range(n) if active[j] and label[j] < 0 and S[i, j] >= thr]
        if len(members) >= n_bars_min:
            for j in members:
                label[j] = len(clusters)
            clusters.append(members)
    result = []
    for ci, members in enumerate(clusters):
        spans = []
        for j in sorted(members):
            if spans and spans[-1][1] == j:
                spans[-1][1] = j + 1
            else:
                spans.append([j, j + 1])
        if len(spans) < 2:
            continue
        result.append({"occurrences": [[round(bars[a], 3), round(bars[b], 3)] for a, b in spans],
                       "bars": len(members)})
    result.sort(key=lambda m: -m["bars"])
    for i, m in enumerate(result[:8]):
        m["name"] = "Motif " + chr(65 + i)
    return result[:8]


# --------------------------------------------------------------------------- lyrics

def lyrics_format(device):
    """Number format for the lyrics model. Older cards, such as the GTX 10 series, cannot use float16."""
    if device != "cuda":
        return "int8"
    import ctranslate2
    offered = ctranslate2.get_supported_compute_types("cuda")
    return next((kind for kind in ("float16", "int8") if kind in offered), "float32")


def lyrics(vocals, model_name, device, activity, models_dir):
    import numpy as np
    import librosa
    from faster_whisper import WhisperModel
    y = librosa.resample(mono(vocals), orig_sr=SR, target_sr=16000).astype(np.float32)
    dev = "cuda" if device == "cuda" else "cpu"
    if dev == "cuda":
        import torch    # also loads the NVIDIA files the lyrics model needs on Windows
        torch.cuda.empty_cache()
    model = WhisperModel(model_name, device=dev, compute_type=lyrics_format(dev),
                         download_root=models_dir)
    segments, _ = model.transcribe(y, language="en", word_timestamps=True, vad_filter=True,
                                   condition_on_previous_text=False, beam_size=5,
                                   no_speech_threshold=0.5)
    words, lines = [], []

    def sung(t0, t1):
        return any(a - 0.3 <= t0 and t1 <= b + 0.3 for a, b in activity) if activity else True

    for seg in segments:
        seg_words = []
        for w in seg.words or []:
            text = w.word.strip()
            if not text or w.end <= w.start or not sung(w.start, w.end):
                continue
            seg_words.append({"word": text, "start": round(w.start, 3), "end": round(w.end, 3),
                              "p": round(float(w.probability), 2)})
        if seg_words:
            words.extend(seg_words)
            lines.append({"text": " ".join(x["word"] for x in seg_words).strip(),
                          "start": seg_words[0]["start"], "end": seg_words[-1]["end"]})
    return {"words": words, "lines": lines, "model": model_name}


# --------------------------------------------------------------------------- main

def analyze(args):
    import numpy as np
    t_start = time.time()
    device = pick_device(args.device)
    methods = {}
    emit("load", 0.02, "Reading the song")
    audio = decode(args.audio)
    duration = audio.shape[1] / SR
    if duration < 1 or duration > 1800:
        raise ValueError("Use a song between 1 second and 30 minutes.")
    n_out = frames_40(duration)
    y_mix = mono(audio)

    emit("stems", 0.05, "Separating drums, bass, vocals and other instruments"
         + (" (graphics card)" if device == "cuda" else " (this is the longest step)"))
    stems, methods["stems"] = separate(audio, device, args.stems)
    ai_stems = methods["stems"].startswith("demucs")
    if args.keep_stems and ai_stems:
        try:
            import soundfile as sf
            os.makedirs(args.keep_stems, exist_ok=True)
            for name, s in stems.items():
                sf.write(os.path.join(args.keep_stems, name + ".wav"), s.T, SR, subtype="PCM_16")
        except Exception as exc:
            note(f"Could not save stems ({exc}).")

    emit("beats", 0.42, "Finding beats, bars and downbeats")
    try:
        beats, downbeats = with_processor(lambda d: beats_ai(y_mix, d), device, "Beat tracking")
        methods["beats"] = "beat-this"
        if len(beats) < 8:
            raise ValueError("too few beats")
    except Exception as exc:
        if not isinstance(exc, ValueError):
            note(f"Beat model unavailable ({type(exc).__name__}); using classic beat tracking.")
        beats, downbeats = beats_classic(y_mix, stems.get("drums"))
        methods["beats"] = "librosa"
    meter = meter_of(beats, downbeats)
    tempo = tempo_info(beats)
    beat_len = 60.0 / tempo["bpm"]

    emit("hits", 0.5, "Detecting kicks, snares, toms, cymbals and bass notes")
    events = None
    if args.drums != "bands":
        try:
            drum_weights(args.models)  # a failed download is not a graphics card problem
            events = with_processor(lambda d: drum_hits_ai(y_mix, stems, d, args.models, ai_stems),
                                    device, "Drum detection")
            events["bass"] = bass_hits(stems, n_out)
            hit_envs = [hit_envelope(events[k], n_out) for k in ("kick", "snare", "hats")]
            methods["drums"] = "adtof"
        except Exception as exc:
            events = None
            note(f"Drum model unavailable ({type(exc).__name__}: {exc}); using frequency bands instead.")
    if events is None:
        events, hit_envs, _ = instrument_hits(stems, n_out, ai_stems)
        methods["drums"] = "bands"
    curves = energy_curves(audio, stems, n_out)
    quiet = silences(curves["mix"], duration)
    vocal_spans, vocal_presence = vocal_activity(curves, n_out)

    emit("notes", 0.56, "Following the melody and bass line")
    melody, bassline, melody_contour, bass_contour = [], [], [], []
    try:
        lead = stems["vocals"] if "vocals" in stems and len(vocal_spans) > 2 else stems["other"]
        melody, m100 = track_notes(mono(lead), SR, 80, 1050, 16000)
        melody_contour = contour_40(m100, n_out)
        bassline, b100 = track_notes(mono(stems["bass"]), SR, 30, 260, 8000, min_len=0.1)
        bass_contour = contour_40(b100, n_out)
        methods["notes"] = "pyin"
    except Exception as exc:
        note(f"Note tracking skipped ({type(exc).__name__}).")
        methods["notes"] = "off"

    emit("key", 0.66, "Finding the key and key changes")
    harmonic = mono(stems["other"]) + mono(stems["bass"]) + (mono(stems["vocals"]) if "vocals" in stems else 0)
    try:
        key = keys(harmonic, downbeats, duration)
    except Exception as exc:
        note(f"Key detection skipped ({type(exc).__name__}).")
        key = {"global": None, "changes": [], "spans": []}

    emit("structure", 0.72, "Mapping intro, verses, choruses, builds, drops and breakdowns")
    bars = bar_grid(beats, downbeats, duration, meter)
    feats, info = bar_features(y_mix, stems, bars)
    bounds, conf = segment(bars, feats, info, quiet)
    letters = group_segments(feats, bounds)
    vp_bar = per_bar(vocal_presence, bars, lambda x: float(x.mean()) if len(x) else 0.0)
    kick_bar = rate_per_bar(events["kick"], bars, meter)
    snare_bar = rate_per_bar(events["snare"], bars, meter)
    riser_bar = risers(stems["other"], n_out, bars)
    segs, labels = label_sections(bars, bounds, info, letters, vp_bar, kick_bar, snare_bar,
                                  riser_bar, quiet)
    methods["sections"] = "energy"
    if args.sections != "energy" and ai_stems:
        try:
            section_weights(args.models)
            heard = with_processor(lambda d: model_sections(stems, d, args.models), device, "Section detection")
            # Without a verse or chorus (most instrumentals) the app's own names say more.
            if any(h[2] in ("verse", "chorus") for h in heard):
                sure = dict(zip(bounds, conf))
                for h in heard:
                    i = int(np.argmin([abs(b - h[0]) for b in bars]))
                    sure[i] = max(sure.get(i, 0), h[3])
                bounds, labels = join_sections(bars, heard, segs, labels)
                segs, _ = label_sections(bars, bounds, info, group_segments(feats, bounds), vp_bar, kick_bar,
                                         snare_bar, riser_bar, quiet)
                conf = [sure.get(b, 0.5) for b in bounds]
                methods["sections"] = "all-in-one"
        except Exception as exc:
            note(f"Section model unavailable ({type(exc).__name__}: {exc}); using energy changes instead.")
    # A snare roll that leads into a drop or chorus is a build, whatever the energy does.
    for k in range(len(segs) - 1):
        if (labels[k] in ("Instrumental", "Breakdown", "Bridge") and labels[k + 1] in ("Drop", "Chorus") and
                snare_roll(events["snare"], bars[segs[k]["a"]], bars[segs[k]["b"]], beat_len, meter)):
            labels[k] = "Build"
    sections, builds = [], []
    for k, (s, label) in enumerate(zip(segs, labels)):
        start, end = bars[s["a"]], bars[s["b"]]
        if label == "Drop" and k:
            start = refine_drop(start, events["kick"], events["bass"], beat_len)
            if sections:
                if sections[-1]["label"] == "Build":
                    builds[-1]["end"] = builds[-1]["drop"] = round(start, 3)
                sections[-1]["end"] = round(start, 3)
        sections.append({"start": round(start, 3), "end": round(end, 3), "label": label,
                         "app": APP_LABEL[label], "group": s["group"],
                         "confidence": conf[k] if k < len(conf) else 0.5,
                         "energy": round(min(1.0, s["energy"]), 2),
                         "vocals": round(s["vocals"], 2), "bars": s["b"] - s["a"]})
        if label == "Build":
            builds.append({"start": round(start, 3), "end": round(end, 3),
                           "riser": s["riser"] > 0.5, "roll": False,
                           "drop": round(end, 3) if k + 1 < len(labels) and
                           labels[k + 1] in ("Drop", "Chorus") else None})
    for b in builds:    # after drops have moved to their final place
        b["roll"] = snare_roll(events["snare"], b["start"], b["end"], beat_len, meter)
    sections[0]["start"] = 0.0
    sections[-1]["end"] = round(duration, 3)
    drops = [s["start"] for s in sections if s["label"] == "Drop"]

    emit("motifs", 0.8, "Looking for repeating riffs and hooks")
    try:
        motif_list = motifs(stems["other"], bars)
    except Exception as exc:
        note(f"Motif search skipped ({type(exc).__name__}).")
        motif_list = []

    words = {"words": [], "lines": [], "model": None}
    if args.lyrics != "off" and "vocals" in stems and vocal_spans:
        emit("lyrics", 0.84, "Listening for the words (English)")
        try:
            words = with_processor(
                lambda d: lyrics(stems["vocals"], args.lyrics, d, vocal_spans, args.models),
                device, "Lyrics")
            methods["lyrics"] = "faster-whisper " + args.lyrics
        except Exception as exc:
            note(f"Lyrics skipped ({type(exc).__name__}: {exc}).")
            methods["lyrics"] = "off"
    else:
        methods["lyrics"] = "off" if args.lyrics == "off" else "no vocals found"

    emit("save", 0.97, "Saving the analysis")
    result = {
        "format": "LumaAnalysis/1",
        "version": VERSION,
        "duration": round(duration, 3),
        "fps": FPS,
        "methods": methods,
        "device": device,
        "seconds": round(time.time() - t_start, 1),
        "tempo": tempo,
        "meter": meter,
        "beats": [round(t, 3) for t in beats],
        "downbeats": [round(t, 3) for t in downbeats],
        "bars": [round(t, 3) for t in bars],
        "key": key,
        "sections": sections,
        "builds": builds,
        "drops": drops,
        "silences": quiet,
        "events": events,
        "vocals": vocal_spans,
        "notes": {"melody": melody[:4000], "bass": bassline[:4000]},
        "lyrics": words,
        "motifs": motif_list,
        "curves": {
            "hits": [to_u8(e) for e in hit_envs],
            "energy": {k: to_u8(v) for k, v in curves.items()},
            "vocalPresence": to_u8(vocal_presence),
            "melody": melody_contour,
            "bass": bass_contour,
        },
    }
    tmp = args.out + ".part"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(result, f, separators=(",", ":"))
    os.replace(tmp, args.out)
    emit("done", 1.0, "Analysis complete")


def check(args):
    report = {}
    for name in ("numpy", "scipy", "librosa", "soundfile", "av", "torch", "demucs",
                 "beat_this", "faster_whisper"):
        try:
            module = __import__(name)
            report[name] = getattr(module, "__version__", "ok")
        except Exception as exc:
            report[name] = None
            report[name + "_error"] = type(exc).__name__
    try:
        import torch
        report["cuda"] = bool(torch.cuda.is_available())
    except Exception:
        report["cuda"] = False
    report["drum_model"] = bool(drum_weights(args.models, download=False))
    report["section_model"] = bool(section_weights(args.models, download=False))
    print(json.dumps(report), flush=True)


def prefetch(args):
    failed = []

    def missed(name, exc):
        failed.append(name)
        note(f"{name} model download failed: {exc}")

    emit("prefetch", 0.1, "Downloading the instrument separation model")
    try:
        from demucs.pretrained import get_model
        get_model("htdemucs")
    except Exception as exc:
        missed("Separation", exc)
    emit("prefetch", 0.45, "Downloading the beat model")
    try:
        from beat_this.inference import Audio2Beats
        Audio2Beats(checkpoint_path="final0", device="cpu", dbn=False)
    except Exception as exc:
        missed("Beat", exc)
    emit("prefetch", 0.65, "Downloading the drum model")
    try:
        drum_weights(args.models)
    except Exception as exc:
        missed("Drum", exc)
    emit("prefetch", 0.68, "Downloading the song section model")
    try:
        section_weights(args.models)
    except Exception as exc:
        missed("Section", exc)
    emit("prefetch", 0.7, "Downloading the lyrics model")
    try:
        from faster_whisper import WhisperModel
        WhisperModel(args.lyrics if args.lyrics != "off" else "small.en", device="cpu",
                     compute_type="int8", download_root=args.models)
    except Exception as exc:
        missed("Lyrics", exc)
    emit("done", 1.0, "Not downloaded: " + ", ".join(failed) if failed else "Models ready")


def main(argv=None):
    p = argparse.ArgumentParser()
    p.add_argument("--audio")
    p.add_argument("--out")
    p.add_argument("--device", default="auto")
    p.add_argument("--lyrics", default="small.en",
                   choices=["off", "tiny.en", "base.en", "small.en", "medium.en", "distil-large-v3"])
    p.add_argument("--no-stems", dest="stems", action="store_false")
    p.add_argument("--keep-stems")
    p.add_argument("--drums", default="auto", choices=["auto", "bands"])
    p.add_argument("--sections", default="auto", choices=["auto", "energy"])
    p.add_argument("--models", default=None)
    p.add_argument("--check", action="store_true")
    p.add_argument("--prefetch", action="store_true")
    args = p.parse_args(argv)
    if args.models:
        os.makedirs(args.models, exist_ok=True)
        os.environ.setdefault("TORCH_HOME", os.path.join(args.models, "torch"))
        os.environ.setdefault("HF_HOME", os.path.join(args.models, "huggingface"))
    if args.check:
        return check(args)
    if args.prefetch:
        return prefetch(args)
    if not args.audio or not args.out:
        p.error("--audio and --out are required")
    try:
        analyze(args)
    except Exception as exc:
        emit("error", 1.0, f"{type(exc).__name__}: {exc}", trace=traceback.format_exc()[-2000:])
        sys.exit(1)


if __name__ == "__main__":
    main()

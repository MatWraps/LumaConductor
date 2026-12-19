"""Offline English lyrics. Only the latest aligned word list lives in RAM."""
import hashlib
import json
from pathlib import Path
import os
import re
import subprocess
import tempfile
import threading
import wave

ROOT = Path.home() / "LumaConductor Library" / "Speech"
BUSY = threading.Lock()
_cached = (None, None)

def transcribe(pcm):
    global _cached
    if not 16000 <= len(pcm) <= 1800*32000 or len(pcm)%2:
        raise ValueError("Use 0.5 to 1800 seconds of mono audio.")
    key = hashlib.sha256(pcm).digest()
    if not BUSY.acquire(blocking=False):
        raise ValueError("A lyric scan is already running. Try again when it finishes.")
    try:
        if key == _cached[0]:
            return _cached[1]
        exe = ROOT / ("whisper-cli.exe" if os.name=="nt" else "whisper-cli")
        model = ROOT / "small.en.bin"
        if not exe.is_file() or not model.is_file():
            raise ValueError("Optional speech engine missing. See User guide for Whisper setup or import a timed LRC file below.")
        def run(args):
            subprocess.run(args, cwd=ROOT, check=True, timeout=1800,
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                           creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        with tempfile.TemporaryDirectory(prefix="luma-words-") as folder:
            path = Path(folder)
            audio = path/"mono.wav"
            with wave.open(str(audio),"wb") as wav:
                wav.setparams((1,2,16000,0,"NONE","NONE"))
                wav.writeframes(pcm)
            run([exe,"-m",model,"-t","5","-l","en","-f",audio,"-ojf","-of",path/"voice","-bs","3","-np"])
            result = json.loads((path/"voice.json").read_text(encoding="utf8"))
            words = []
            for segment in result["transcription"]:
                text = re.sub(r"\[.*?\]|\(.*?\)", "", segment["text"])
                tokens = re.findall(r"[a-z']+",text.lower())
                start, end = segment["offsets"]["from"], segment["offsets"]["to"]
                for i, word in enumerate(tokens):
                    words.append({"word":word,"time":(start+(end-start)*i/len(tokens))/1000})
            _cached = (key,words)
            return words
    except (subprocess.SubprocessError, OSError, KeyError, ValueError) as exc:
        raise ValueError("Lyric scan failed. Try a shorter track or load a timed lyric file.") from exc
    finally:
        BUSY.release()

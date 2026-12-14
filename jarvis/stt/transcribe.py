"""Local speech-to-text worker for Jarvis (faster-whisper).

Jarvis starts this once and keeps it running so the model loads only once.
Protocol: one WAV path per line on stdin -> one JSON line on stdout.
Audio never leaves your computer.

Settings (environment):
  JARVIS_STT_MODEL  tiny | base | small | medium | large-v3   (default: small)
                    Bigger is more accurate and slower. For Swahili, use small or larger.
  JARVIS_STT_LANG   e.g. en, sw. Empty = auto-detect each utterance.
  JARVIS_STT_DEVICE cpu | cuda | auto (default: auto)
"""
import json
import os
import sys


def emit(obj):
    sys.stdout.write(json.dumps(obj) + "\n")
    sys.stdout.flush()


try:
    from faster_whisper import WhisperModel
except ImportError:
    emit({"error": "faster-whisper is not installed. Run: pip install faster-whisper"})
    sys.exit(1)

model_name = os.environ.get("JARVIS_STT_MODEL") or "small"
language = os.environ.get("JARVIS_STT_LANG") or None
device = os.environ.get("JARVIS_STT_DEVICE") or "auto"

try:
    # The first run downloads the model (~75 MB for base, ~480 MB for small).
    model = WhisperModel(model_name, device=device, compute_type="int8")
except Exception as e:  # noqa: BLE001 - report any load failure to Jarvis
    emit({"error": f"Could not load Whisper model '{model_name}': {e}"})
    sys.exit(1)

emit({"ready": True, "model": model_name})

for line in sys.stdin:
    path = line.strip()
    if not path:
        continue
    try:
        segments, info = model.transcribe(path, language=language, vad_filter=True, beam_size=5)
        text = " ".join(s.text.strip() for s in segments).strip()
        emit({"text": text, "language": info.language})
    except Exception as e:  # noqa: BLE001
        emit({"error": str(e)})

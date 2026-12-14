# Stand-in for faster-whisper in tests: "transcribes" by returning the file name.
import os
class _Seg:
    def __init__(self, text): self.text = text
class _Info:
    language = "en"
class WhisperModel:
    def __init__(self, name, device="auto", compute_type="int8"):
        if name == "missing":
            raise RuntimeError("no such model")
    def transcribe(self, path, language=None, vad_filter=True, beam_size=5):
        if not os.path.exists(path):
            raise FileNotFoundError(path)
        return iter([_Seg(" heard "), _Seg(os.path.basename(path) + " ")]), _Info()

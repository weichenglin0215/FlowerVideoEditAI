# 本機配音服務：用 Qwen3-TTS 產生語音，給 Toonflow 的 qwenTtsLocal 供應商呼叫。
# 只聽 127.0.0.1；同一時間只載入一個模型，閒置後自動卸載，把顯存還給 ComfyUI 與 Ollama。
# 啟動方式見 localStack/readme.md（start.ps1 會自動啟動）。
import argparse
import base64
import gc
import json
import os
import tempfile
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from io import BytesIO

import librosa
import soundfile
import torch
from qwen_tts import Qwen3TTSModel

modelKinds = {"preset": "CustomVoice", "design": "VoiceDesign", "clone": "Base"}
languageNames = {"zh-CN": "Chinese", "zh": "Chinese", "en": "English", "auto": "Auto"}


class Engine:
    def __init__(self, modelsDir, idleSeconds):
        self.modelsDir = modelsDir
        self.idleSeconds = idleSeconds
        self.lock = threading.Lock()
        self.kind = None
        self.model = None
        self.lastUsed = 0.0
        threading.Thread(target=self.watchIdle, daemon=True).start()

    def load(self, kind):
        if self.kind == kind:
            return self.model
        self.unload()
        path = os.path.join(self.modelsDir, f"Qwen3-TTS-12Hz-1.7B-{modelKinds[kind]}")
        if not os.path.isdir(path):
            raise ValueError(f"找不到模型資料夾 {path}，請先執行 localStack\\tts\\setup.ps1")
        # Windows 沒有 FlashAttention 2，改用 PyTorch 內建的 SDPA。
        self.model = Qwen3TTSModel.from_pretrained(path, device_map="cuda:0", dtype=torch.bfloat16, attn_implementation="sdpa")
        self.kind = kind
        return self.model

    def unload(self):
        if self.model is None:
            return
        self.model = None
        self.kind = None
        gc.collect()
        torch.cuda.empty_cache()

    def watchIdle(self):
        while True:
            time.sleep(5)
            with self.lock:
                if self.model is not None and time.time() - self.lastUsed > self.idleSeconds:
                    self.unload()

    def speak(self, body):
        mode = body.get("mode")
        text = str(body.get("text") or "").strip()
        if mode not in modelKinds:
            raise ValueError("mode 必須是 preset、design 或 clone")
        if not text:
            raise ValueError("沒有要念的文字")
        language = languageNames.get(str(body.get("language") or "auto"), "Auto")
        with self.lock:
            model = self.load(mode)
            try:
                if mode == "preset":
                    wavs, rate = model.generate_custom_voice(text=text, language=language, speaker=str(body.get("speaker") or "Serena"),
                                                             instruct=str(body.get("instruct") or ""))
                elif mode == "design":
                    instruct = str(body.get("instruct") or "").strip()
                    if not instruct:
                        raise ValueError("聲音設計需要聲音描述")
                    wavs, rate = model.generate_voice_design(text=text, language=language, instruct=instruct)
                else:
                    reference = readReference(body.get("refAudio"))
                    refText = str(body.get("refText") or "").strip()
                    wavs, rate = model.generate_voice_clone(text=text, language=language, ref_audio=reference,
                                                            ref_text=refText or None, x_vector_only_mode=not refText)
            finally:
                self.lastUsed = time.time()
        output = BytesIO()
        soundfile.write(output, wavs[0], rate, format="WAV", subtype="PCM_16")
        return output.getvalue()


def readReference(encoded):
    if not encoded:
        raise ValueError("複製聲音需要一段參考音訊")
    data = base64.b64decode(encoded)
    # librosa 依檔頭判斷 WAV、MP3、FLAC 等格式，需要真實檔案路徑。
    handle, path = tempfile.mkstemp(suffix=".audio")
    try:
        with os.fdopen(handle, "wb") as file:
            file.write(data)
        samples, rate = librosa.load(path, sr=None, mono=True)
    finally:
        os.remove(path)
    if len(samples) < rate:
        raise ValueError("參考音訊太短，至少需要 1 秒（建議 3–10 秒的清楚人聲）")
    return samples, rate


def makeHandler(engine):
    class Handler(BaseHTTPRequestHandler):
        def sendJson(self, status, payload):
            data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def do_GET(self):
            if self.path == "/health":
                self.sendJson(200, {"ok": True, "loaded": engine.kind})
            else:
                self.sendJson(404, {"error": "not found"})

        def do_POST(self):
            try:
                length = int(self.headers.get("Content-Length") or 0)
                body = json.loads(self.rfile.read(length) or b"{}")
                if self.path == "/free":
                    with engine.lock:
                        engine.unload()
                    self.sendJson(200, {"ok": True})
                    return
                if self.path != "/tts":
                    self.sendJson(404, {"error": "not found"})
                    return
                audio = engine.speak(body)
            except ValueError as error:
                self.sendJson(400, {"error": str(error)})
                return
            except Exception as error:  # 模型或 CUDA 錯誤：回給 Toonflow 顯示，服務繼續執行。
                self.sendJson(500, {"error": f"{type(error).__name__}: {error}"})
                return
            self.send_response(200)
            self.send_header("Content-Type", "audio/wav")
            self.send_header("Content-Length", str(len(audio)))
            self.end_headers()
            self.wfile.write(audio)

        def log_message(self, format, *args):
            print(f"[{time.strftime('%H:%M:%S')}] {self.command} {self.path} {args[1] if len(args) > 1 else ''}", flush=True)

    return Handler


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=8190)
    parser.add_argument("--models", default=os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "data", "localStack", "qwenTts", "models"))
    parser.add_argument("--idle", type=int, default=120, help="閒置幾秒後卸載模型")
    options = parser.parse_args()
    engine = Engine(os.path.abspath(options.models), options.idle)
    print(f"Qwen3-TTS 本機服務：http://127.0.0.1:{options.port}（模型 {engine.modelsDir}，閒置 {options.idle} 秒卸載）", flush=True)
    ThreadingHTTPServer(("127.0.0.1", options.port), makeHandler(engine)).serve_forever()

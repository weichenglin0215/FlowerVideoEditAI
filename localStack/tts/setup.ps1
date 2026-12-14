# 安裝本機配音（Qwen3-TTS）：獨立的 Python 環境與模型都放在 data\localStack\qwenTts\，不動 ComfyUI。
# 用法（在 Toonflow-app 資料夾）： powershell -ExecutionPolicy Bypass -File localStack\tts\setup.ps1
# 可重複執行；已安裝的套件與已下載的模型檔會略過。需要先安裝 uv（https://docs.astral.sh/uv/）。
param(
  [string[]]$Models = @("CustomVoice", "Base", "VoiceDesign")
)

$ErrorActionPreference = "Stop"
$repo = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$root = Join-Path $repo "data\localStack\qwenTts"
$python = Join-Path $root "venv\Scripts\python.exe"
$env:UV_LINK_MODE = "copy"
# Python 本體也放在 $root 底下。uv 預設放 %APPDATA%，在 MSIX 打包的 App（例如 Claude 桌面版）裡執行時，
# 檔案會被導向該 App 的私有資料夾，之後從一般視窗啟動配音服務就會出現「No Python at …」。
$env:UV_PYTHON_INSTALL_DIR = Join-Path $root "python"

function Invoke-Checked([scriptblock]$command) {
  & $command
  if ($LASTEXITCODE) { throw "指令失敗（代碼 $LASTEXITCODE）：$command" }
}

New-Item -ItemType Directory -Force $root | Out-Null
# 用 uv 自己管理的 Python，不依賴系統上的其他 Python。
if (-not (Test-Path $python)) { Invoke-Checked { uv venv --managed-python --python 3.12 (Join-Path $root "venv") } }
# 先從 PyTorch 官方來源裝 CUDA 版，qwen-tts 只依賴 torchaudio，不會再換成 CPU 版。
Invoke-Checked { uv pip install --python $python torch torchaudio --index-url https://download.pytorch.org/whl/cu128 }
Invoke-Checked { uv pip install --python $python qwen-tts "huggingface_hub[cli]" }
foreach ($name in $Models) {
  $target = Join-Path $root "models\Qwen3-TTS-12Hz-1.7B-$name"
  Invoke-Checked { & (Join-Path $root "venv\Scripts\hf.exe") download "Qwen/Qwen3-TTS-12Hz-1.7B-$name" --local-dir $target }
}
Invoke-Checked { & $python -c "import torch; assert torch.cuda.is_available(), 'PyTorch 看不到 GPU'; print('完成：', torch.__version__, torch.cuda.get_device_name(0))" }

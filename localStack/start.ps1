# 一鍵啟動本機版 Toonflow：ComfyUI、Qwen3-TTS 配音服務、Toonflow Server、Toonflow Web，各開一個視窗。
# 用法（在 Toonflow-app 資料夾）： powershell -ExecutionPolicy Bypass -File localStack\start.ps1
# 不需要 ComfyUI 時加 -NoComfy，不需要配音時加 -NoTts。
param(
  [string]$ComfyRoot = "D:\ComfyUI_windows_portable_Video",
  [switch]$NoComfy,
  [switch]$NoTts
)

$ErrorActionPreference = "Stop"
$repo = Split-Path -Parent $PSScriptRoot
$bun = Join-Path $env:USERPROFILE ".bun\bin\bun.exe"
if (-not (Test-Path $bun)) { throw "找不到 Bun：$bun。請先安裝 Bun 1.4.5（見 localStack\readme.md）。" }

function Test-Port([int]$port) {
  [bool](Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue)
}

if (-not $NoComfy) {
  if (Test-Port 8188) { Write-Host "ComfyUI 已在 8188 埠執行，略過。" }
  else {
    # 與 run_nvidia_gpu.bat 相同的啟動參數，但不帶最後的 pause。
    Start-Process -FilePath (Join-Path $ComfyRoot "python_embeded\python.exe") `
      -ArgumentList "-s", "ComfyUI\main.py", "--windows-standalone-build", "--output-directory", "E:\ComfyUI_Output" `
      -WorkingDirectory $ComfyRoot
  }
}

# 配音服務只在裝過（localStack\tts\setup.ps1）時啟動；模型閒置 2 分鐘後自動卸載，平時不佔顯存。
$ttsPython = Join-Path $repo "data\localStack\qwenTts\venv\Scripts\python.exe"
if (-not $NoTts -and (Test-Path $ttsPython)) {
  if (Test-Port 8190) { Write-Host "Qwen3-TTS 已在 8190 埠執行，略過。" }
  else { Start-Process -FilePath $ttsPython -ArgumentList "localStack\tts\qwenTtsServer.py" -WorkingDirectory $repo }
}

# ACT: 上游的 `bun run dev` 用 --filter 依相依順序執行，web 相依 server，
# 而 server 的 dev 永遠不會結束，web 就一直不會啟動（Windows 上實測）。所以分成兩個視窗各自啟動。
if (Test-Port 3000) { Write-Host "Toonflow Server 已在 3000 埠執行，略過。" }
else { Start-Process -FilePath $bun -ArgumentList "run", "dev:server" -WorkingDirectory $repo }

if (Test-Port 5173) { Write-Host "Toonflow Web 已在 5173 埠執行，略過。" }
else { Start-Process -FilePath $bun -ArgumentList "run", "dev:web" -WorkingDirectory $repo }

# Web 通常比 Server 早好；Server 還沒起來時開網頁，Web 視窗會印 ECONNREFUSED 127.0.0.1:3000。所以兩個都等。
Write-Host "等待 Toonflow Server 與 Web 啟動..."
for ($i = 0; $i -lt 90 -and -not ((Test-Port 3000) -and (Test-Port 5173)); $i++) { Start-Sleep -Seconds 1 }
Start-Process "http://localhost:5173"

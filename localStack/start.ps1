# 一鍵啟動本機版 Toonflow：ComfyUI、Qwen3-TTS 配音服務、Toonflow Server、Toonflow Web，各開一個視窗。
# 用法（在 Toonflow-app 資料夾）： powershell -ExecutionPolicy Bypass -File localStack\start.ps1
# 不需要 ComfyUI 時加 -NoComfy，不需要配音時加 -NoTts。
param(
  [string]$ComfyRoot = "",
  [string]$ComfyOutput = "",
  [switch]$NoComfy,
  [switch]$NoTts
)

$ErrorActionPreference = "Stop"

# 各台電腦的 ComfyUI 與輸出資料夾位置不同；沒指定參數時，取清單中第一個存在的。
$machines = @(
  @{ Root = "D:\ComfyUI_windows_portable_Video"; Output = "E:\ComfyUI_Output" },
  @{ Root = "E:\ComfyUI_windows_portable_Video"; Output = "D:\ComfyUI_Output" }
)
if (-not $ComfyRoot) {
  $ComfyRoot = $machines | ForEach-Object { $_.Root } | Where-Object { Test-Path (Join-Path $_ "python_embeded\python.exe") } | Select-Object -First 1
  if (-not $ComfyRoot -and -not $NoComfy) { throw "找不到 ComfyUI。請用 -ComfyRoot 指定資料夾，或加 -NoComfy。" }
}
if (-not $ComfyOutput) {
  $ComfyOutput = $machines | Where-Object { $_.Root -eq $ComfyRoot } | ForEach-Object { $_.Output } | Select-Object -First 1
}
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
    $comfyArgs = @("-s", "ComfyUI\main.py", "--windows-standalone-build")
    if ($ComfyOutput) { $comfyArgs += "--output-directory", $ComfyOutput }
    Start-Process -FilePath (Join-Path $ComfyRoot "python_embeded\python.exe") -ArgumentList $comfyArgs -WorkingDirectory $ComfyRoot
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

# 每次啟動都依 Ollama 目前裝的模型重建 Toonflow 的模型清單，下載或刪除模型後不用手動改設定。
# 在打開網頁之前做，才不會被頁面裡的舊設定蓋回去。Server 剛開埠時路由可能還沒載入，失敗就重試。
if (Test-Port 11434) {
  Write-Host "同步 Ollama 模型清單..."
  for ($i = 0; $i -lt 10; $i++) {
    & $bun (Join-Path $PSScriptRoot "syncOllamaModels.ts")
    if ($LASTEXITCODE -eq 0) { break }
    Start-Sleep -Seconds 2
  }
  if ($LASTEXITCODE -ne 0) { Write-Warning "Ollama 模型清單同步失敗，Toonflow 會沿用上次的清單。" }
}
else { Write-Warning "Ollama 沒有在 11434 埠執行，略過模型清單同步。" }

Start-Process "http://localhost:5173"

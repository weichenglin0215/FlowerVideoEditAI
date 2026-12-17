@echo off
chcp 65001 >nul
setlocal
rem 建立指定上下文長度 num_ctx 的 Ollama 模型版本，避免 Toonflow 右側對話「失憶」。
rem 用法：createHighNum_CTXModel.bat num_ctx數量 模型名稱:標籤
rem   例：createHighNum_CTXModel.bat 128k VladimirGav/gemma4-26b-16GB-VRAM-Uncensored:latest
rem num_ctx 可以寫 128k 或 131072。直接雙擊執行會逐一詢問。

set "CTXARG=%~1"
set "BASE=%~2"
if not defined CTXARG set /p "CTXARG=請輸入 num_ctx 數量，例如 64k、128k 或 65536："
if not defined BASE set /p "BASE=請輸入模型名稱，例如 gemma4:12b："

set "MISSING="
if not defined CTXARG set "MISSING=1"
if not defined BASE set "MISSING=1"
if defined MISSING (
  echo 用法：createHighNum_CTXModel.bat num_ctx數量 模型名稱:標籤
  echo.
  pause
  exit /b 1
)

echo %CTXARG%| findstr /r /i "^[1-9][0-9]*$ ^[1-9][0-9]*k$" >nul
if errorlevel 1 (
  echo [失敗] num_ctx 要寫成 131072 或 128k 這種格式，收到的是：%CTXARG%
  echo 參數順序是先 num_ctx，再模型名稱。
  echo.
  pause
  exit /b 1
)
if /i "%CTXARG:~-1%"=="k" (set /a NUM_CTX=%CTXARG:~0,-1%*1024) else (set /a NUM_CTX=%CTXARG%)

rem 新版本的標籤：整除 1024 時寫成 128k，否則寫原數字。
set /a KB=NUM_CTX/1024, REMAIN=NUM_CTX%%1024
set "LABEL=%NUM_CTX%"
if %REMAIN%==0 set "LABEL=%KB%k"

rem 保留原本的標籤，避免 gemma4:12b 和 gemma4:26b 都變成 gemma4:128k 而互相覆蓋。
for /f "tokens=1,2 delims=:" %%a in ("%BASE%") do (
  set "TARGET=%%a:%%b-%LABEL%"
  if "%%b"=="latest" set "TARGET=%%a:%LABEL%"
  if "%%b"=="" set "TARGET=%%a:%LABEL%"
)
set "MODELFILE=%TEMP%\toonflow-numctx.Modelfile"

ollama list >nul 2>&1
if errorlevel 1 (
  echo [失敗] 連不上 Ollama。請先安裝並啟動 Ollama，再執行一次。
  echo.
  pause
  exit /b 1
)

ollama show %BASE% >nul 2>&1
if errorlevel 1 (
  echo 這台電腦還沒有模型 %BASE%
  choice /c YN /m "要現在下載嗎？檔案可能超過 10 GB"
  if errorlevel 2 (
    echo 已取消，沒有建立任何東西。
    echo.
    pause
    exit /b 1
  )
  ollama pull %BASE%
  if errorlevel 1 (
    echo.
    echo [失敗] 下載模型沒有成功。請把上面的訊息貼給 Claude。
    pause
    exit /b 1
  )
)

echo.
echo 1/2 建立 %TARGET% ，num_ctx=%NUM_CTX% ...
> "%MODELFILE%" echo FROM %BASE%
>> "%MODELFILE%" echo PARAMETER num_ctx %NUM_CTX%
ollama create %TARGET% -f "%MODELFILE%"
if errorlevel 1 (
  echo.
  echo [失敗] 建立模型沒有成功。請把上面的訊息貼給 Claude。
  del "%MODELFILE%"
  pause
  exit /b 1
)
del "%MODELFILE%"

echo.
echo 2/2 更新 Toonflow 的模型清單...
curl.exe -s -o nul -m 5 http://127.0.0.1:3000
if errorlevel 1 (
  echo Toonflow 沒有在執行。下次用 start.ps1 啟動時會自動加入清單。
) else (
  bun "%~dp0syncOllamaModels.ts"
  if errorlevel 1 (
    echo [注意] 模型已建好，但沒有寫進 Toonflow。重新啟動 Toonflow 就會加入。
  )
)

echo.
echo 完成。在 Toonflow 右側對話框選擇 %TARGET%
if %NUM_CTX% GTR 65536 echo [注意] Toonflow 最多只使用 65536，超過的部分在右側對話框用不到，模型還會比較慢。
if %NUM_CTX% LSS 65536 echo [注意] Toonflow 仍當作有 65536 可用，對話變長後可能又會「失憶」。
echo.
pause

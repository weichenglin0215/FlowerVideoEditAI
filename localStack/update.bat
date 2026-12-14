@echo off
chcp 65001 >nul
cd /d "%~dp0.."
rem 整段包在括號裡，讓 cmd 一次讀完；git pull 就算改到這個檔案也不會讀亂。
(
  echo 1/2 從 GitHub 下載更新...
  git pull --ff-only origin main
  if errorlevel 1 (
    echo.
    echo [失敗] 下載更新沒有成功，沒有安裝任何東西。請把上面的訊息貼給 Claude。
  ) else (
    echo.
    echo 2/2 把本機的供應商、工具與技能安裝到 data 資料夾...
    if not exist data\providers mkdir data\providers
    if not exist data\tools mkdir data\tools
    if not exist data\skills mkdir data\skills
    copy /y localStack\providers\*.ts data\providers\ >nul && copy /y localStack\tools\*.tool.js data\tools\ >nul && xcopy localStack\skills data\skills /e /i /y /q >nul && (
      echo 完成。Toonflow 如果開著，請重新整理網頁。
    ) || (
      echo [失敗] 複製檔案時出錯，請把上面的訊息貼給 Claude。
    )
  )
  echo.
  pause
  exit /b
)

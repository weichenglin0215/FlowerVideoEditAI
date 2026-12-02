# FlowerVideoEditAI

把 [Toonflow](https://github.com/HBAI-Ltd/Toonflow-app) 改造成「只用本機模型」做完整短片：劇本、圖片、影片、字幕、配音、配樂、3D 全部在自己的電腦（RTX 4090 24 GB）上執行，不呼叫雲端 API。個人使用，非商業。

上游程式碼一行都不改，所有改造都放在 [`localStack/`](../localStack/readme.md)，所以可以持續合併官方更新。Toonflow 原本的說明在根目錄的 [README.md](../README.md)。

## 本機模型

| 環節 | 模型 | 執行在 |
| --- | --- | --- |
| 文字、劇本、字幕校正 | `qwen3.8:27b` | Ollama |
| 圖片（角色、場景、影片首幀） | Z-Image Turbo | ComfyUI |
| 影片（含同步對白與音效） | MiniMax-H3 | ComfyUI |
| 字幕 | Toonflow 內建 Whisper，再由 qwen3.8 依劇本校正 | Toonflow |
| 配音 | Qwen3-TTS（預設音色、聲音設計、複製聲音） | 獨立 Python 環境 |
| 配樂 | ACE-Step 1.5 Turbo、MiniMax Music3 | ComfyUI |
| 3D（圖片轉 GLB，放進白模預演） | TRELLIS.2 | ComfyUI |

## 資料夾怎麼對應

這個倉庫就是本機的 `Toonflow-app` 資料夾；外層資料夾不是 git 倉庫：

```text
FlowerVideoEditAI\
  Toonflow-app\   ← 這個 GitHub 倉庫
  workspace\      ← Toonflow 專案（劇本、畫布、生成的影片），只留在本機
  .claude\        ← Claude Code 的本機設定，只留在本機
```

## 沒有上傳的東西

`.gitignore` 已經排除下列內容，換電腦時照 [`localStack/readme.md`](../localStack/readme.md) 第二節重新安裝或下載：

| 內容 | 本機位置 | 大小 | 怎麼取得 |
| --- | --- | --- | --- |
| JavaScript 套件 | `Toonflow-app\node_modules\` | 數 GB | `bun install` |
| Toonflow 設定、已安裝的供應商與技能、Whisper、配音環境與模型 | `Toonflow-app\data\` | 約 19 GB | readme 第二節（`localStack\tts\setup.ps1` 會裝好配音） |
| ComfyUI 模型（Z-Image、H3、ACE-Step、Music3、TRELLIS.2） | `D:\ComfyUI_windows_portable_Video\ComfyUI\models\` | 約 96 GB | readme 第二節的模型表 |
| Ollama 模型 | Ollama | 17 GB | `ollama pull qwen3.8:27b` |
| Toonflow 專案與生成的影片 | `workspace\` | 依專案而定 | 不放 GitHub；影片很快就會超過 GitHub 的容量限制 |

## 開始使用

在 `Toonflow-app` 資料夾開 PowerShell，一鍵啟動 ComfyUI、配音服務與 Toonflow：

```powershell
powershell -ExecutionPolicy Bypass -File localStack\start.ps1
```

- 完整的安裝、設定、使用方式、實測紀錄與疑難排解：[`localStack/readme.md`](../localStack/readme.md)
- 上傳自己的修改、合併官方更新：同一份文件第四節

## 授權

Toonflow 以 MIT 授權釋出（見 [LICENSE](../LICENSE)），著作權屬於 HBAI-Ltd，本倉庫保留原授權檔。各模型（Z-Image、MiniMax-H3、MiniMax Music3、ACE-Step、Qwen3-TTS、Whisper、TRELLIS.2、BiRefNet）依各自的授權使用，模型檔不在這個倉庫裡。

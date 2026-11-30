# 本機模型版 Toonflow（localStack）

這個資料夾放的是「讓 Toonflow 只用本機模型」所需的設定與外掛。上游原始碼一行都沒改，所以之後 Toonflow 更新時可以直接合併。

| 環節 | 本機方案 | 狀態 |
| --- | --- | --- |
| 文字／劇本 | Ollama `qwen3.8:27b`（OpenAI 相容介面） | 可用 |
| 影片（含同步音訊） | ComfyUI + MiniMax-H3（`providers/comfyuiLocal.ts`） | 見下方「驗證紀錄」 |
| 字幕、音樂、3D | 尚未接入，見最後一節 | 規劃中 |

## 目錄

```text
localStack/
  readme.md                 # 本文件
  start.ps1                 # 一鍵啟動 ComfyUI + Toonflow
  providers/comfyuiLocal.ts # Toonflow 媒體供應商：本機 ComfyUI 跑 MiniMax-H3
```

## 一、每天啟動

在 `Toonflow-app` 資料夾開 PowerShell：

```powershell
powershell -ExecutionPolicy Bypass -File localStack\start.ps1
```

它會開三個視窗（ComfyUI、Toonflow Server、Toonflow Web），並打開 <http://localhost:5173>。關掉那三個視窗就是關閉。

> 為什麼不用官方的 `bun run dev`？它用 `--filter` 依相依順序執行，web 相依 server，而 server 的 dev 永遠不會結束，所以 web 永遠不會啟動。`start.ps1` 把兩者分開啟動。

## 二、首次安裝（已完成，重灌時參考）

1. 安裝 Bun 1.4.5（版本要和 `package.json` 的 `packageManager` 一致）：

   ```powershell
   $s = Invoke-RestMethod https://bun.sh/install.ps1; & ([ScriptBlock]::Create($s)) -Version 1.4.5
   ```

2. 安裝相依套件並建置外掛（外掛會同步到 `data/`）：

   ```powershell
   bun install
   ```

   ```powershell
   bun run dev:plugins
   ```

3. ComfyUI 需要 **0.30.0 以上**才有 MiniMax-H3 節點（目前已更新到 v0.46.4）。更新方式：

   ```powershell
   cmd /c "cd /d D:\ComfyUI_windows_portable_Video\update && update_comfyui_stable.bat nopause"
   ```

4. MiniMax-H3 模型檔（來源 <https://huggingface.co/Comfy-Org/MiniMax-H3>，共約 42 GB），放在 `D:\ComfyUI_windows_portable_Video\ComfyUI\models\` 下：

   | 子資料夾 | 檔名 | 大小 |
   | --- | --- | --- |
   | `diffusion_models` | `minimax_h3_fl2va_pruned_int8_convrot.safetensors` | 21.0 GB |
   | `text_encoders` | `qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors` | 15.7 GB |
   | `vae` | `minimax_h3_video_vae_int8_convrot.safetensors` | 2.8 GB |
   | `vae` | `minimax_h3_audio_vae_fp32.safetensors` | 0.6 GB |
   | `loras` | `minimax_h3_fl2v_turbo_8step_v1.0_comfyui_bf16.safetensors` | 2.0 GB |

   授權：MiniMax H3 Community License，個人非商業使用沒問題；商用需另外向 Comfy 申請。

## 三、Toonflow 內的設定（已完成，存在 `data/settings.json`）

### 文字模型：Ollama

設定 → 語言模型 → 新增自訂供應商：

| 欄位 | 值 |
| --- | --- |
| Provider ID | `ollama` |
| API 位址 | `http://127.0.0.1:11434/v1` |
| API 協議 | OpenAI Completions |
| API 金鑰 | **`ollama`（不能留空！）** |
| 模型 ID | `qwen3.8:27b` |
| 上下文長度 | `65536` |
| 最大輸出 | `16384` |
| 推理檔位 | 關閉=`none`、低=`low`、中=`medium`、高=`high` |

**之前一直接不上的主因**：介面寫「本地無鑑權服務可留空」，但金鑰留空時底層 SDK 會直接回 `No API key for provider: toonflow`。Ollama 不檢查金鑰，隨便填一個非空字串即可。

上下文長度要和 Ollama 實際使用的一致：Ollama 0.40 在這台 4090 上預設給 `qwen3.8:27b` 65536（用 `ollama ps` 的 CONTEXT 欄可以看）。Toonflow 若以為上下文更大，長對話會被 Ollama 默默截斷。若想固定不受顯存影響，可以設定系統環境變數 `OLLAMA_CONTEXT_LENGTH=65536` 後重開 Ollama。

### 影片模型：本機 ComfyUI（MiniMax-H3）

設定 → 媒體模型 → 已安裝「本機 ComfyUI（MiniMax-H3）」，提供兩個模型：

- **MiniMax-H3 Turbo（8 步）**：套用 8 步加速 LoRA，建議預設用這個。
- **MiniMax-H3 標準（20 步）**：官方範本預設，品質較好但慢約 2.5 倍。

支援：純文字生成、首幀、首尾幀、只有尾幀；4–15 秒；480p／768p；16:9、9:16、1:1、4:3、3:4；可開關同步音訊（H3 原生 32 kHz 立體聲，含對白）。影片節點的「種子」欄位填 -1 為隨機。

修改 `providers/comfyuiLocal.ts` 後，用下面這行同步到 Toonflow（或到媒體模型設定裡貼上新程式碼）：

```powershell
Copy-Item localStack\providers\comfyuiLocal.ts data\providers\comfyuiLocal.ts -Force
```

### 顯存交接（4090 只有 24 GB）

`qwen3.8:27b` 約佔 18 GB，H3 的 diffusion 模型 21 GB，兩者不能同時在顯存裡。供應商會自動處理：

1. 送出影片前，呼叫 Ollama `/api/ps` 找出已載入的模型，用 `keep_alive: 0` 卸載。
2. 影片完成後，如果 ComfyUI 佇列已經清空，就呼叫 `/free` 卸載 H3（佇列還有其他影片時不卸載，避免每支都重載 20 GB）。
3. 下次 Agent 用 Ollama 時會自動重新載入（約 15–20 秒）。

在 Toonflow 取消影片生成時，供應商只會取消自己的那個 ComfyUI 任務（依 `prompt_id`），不會中斷 ComfyUI 裡其他人的工作。

## 四、合併上游更新

本專案在 `local` 分支，`origin` 指向官方倉庫。所有本機改動都只在 `localStack/`，與上游檔案不重疊，合併不會衝突。

開發模式啟動時會重新產生 `apps/server/src/router.ts` 和 `apps/web/src/types/components.d.ts`（通常只有換行差異）。合併前先把它們還原，否則 git 會拒絕合併：

```powershell
git checkout -- apps/server/src/router.ts apps/web/src/types/components.d.ts
```

```powershell
git fetch origin
```

```powershell
git merge origin/master
```

```powershell
bun install
```

```powershell
bun run dev:plugins
```

`data/`（設定、已安裝的供應商、工作區清單）被 `.gitignore` 排除，合併不會動到。若上游改了供應商介面（`packages/providers/types.d.ts`），再回頭調整 `comfyuiLocal.ts`。

## 五、驗證紀錄（2026-12-01，RTX 4090 24 GB、RAM 64 GB、Ollama 0.40.6、ComfyUI 0.46.4）

範例專案在 `E:\3D_prj\VS2022_prj\FlowerVideoEditAI\workspace\flowerShopDemo`。

| 測試 | 結果 |
| --- | --- |
| Toonflow Agent 用 `qwen3.8:27b` 寫劇本 | 成功，Agent 以 `write` 工具存成 `劇本.md`；生成速度約 43 token/秒 |
| 文生影片 480p、5 秒、Turbo、含音訊 | 成功，864×480、24 fps、124 幀、AAC 32 kHz 立體聲；從送出到存進工作區 48 秒（含首次載入模型） |
| 首幀圖生影片 480p、5 秒 | 成功，第 0 幀與參考圖一致；48 秒 |
| 文生影片 768p、5 秒 | 成功，1344×768；158 秒（取樣每步約 17.5 秒），沒有顯存不足 |
| 顯存交接 | Ollama 已載入 18 GB 時送出影片 → 自動卸載；影片完成後 ComfyUI 自動釋放，顯存回到約 1.9 GB |
| 中途取消 | ComfyUI 只中斷該 `prompt_id`，2 秒內釋放顯存 |

尚未實測：標準 20 步模型、只有尾幀／首尾幀模式、5 秒以上的時長、直式比例、Toonflow 重啟後的任務恢復（`resumeTask`）。

### 使用提示

- **對白會被燒成字幕**：H3 會把台詞直接畫成畫面字幕。若之後要用 Toonflow 另外上字幕，在提示詞加「無字幕」。
- **跨鏡頭角色一致**：純文字生成每個鏡頭的人物都會不同。要讓同一角色延續，用「首幀」模式，把角色圖或上一鏡的最後一幀當首幀。
- **速度**：先用 480p + Turbo 試構圖，滿意再用 768p 出片。

## 六、疑難排解

| 症狀 | 處理 |
| --- | --- |
| 語言模型回 `No API key for provider` | API 金鑰填任意非空字串，例如 `ollama` |
| 執行 `bun run dev` 後 5173 打不開 | 改用 `localStack\start.ps1`（原因見第一節） |
| 頁面一直停在 Toonflow 載入動畫、主控台有 `504 (Outdated Optimize Dep)` | 關掉 Web 視窗，刪除 `apps\web\node_modules\.vite` 後重開；第一次進入首頁與畫布各會自動重新整理一次 |
| 按「選擇工作目錄」沒反應 | 本機開發模式會在桌面跳出 Windows 資料夾視窗，可能被其他視窗蓋住 |
| 影片失敗訊息含「無法連線到 127.0.0.1:8188」 | ComfyUI 沒開，執行 `start.ps1` 或 `run_nvidia_gpu.bat` |
| 想看 ComfyUI 實際收到的工作流 | 開 <http://127.0.0.1:8188>，佇列／歷史紀錄裡可以載入每次 Toonflow 送出的任務 |

## 七、後續可擴充（尚未實作）

- **字幕**：Toonflow 已內建本機 Whisper（`apps/server/src/utils/localModel/audio/whisper.ts`）與字幕預覽，可直接從 H3 影片的對白產生字幕。
- **配音／音樂**：可再寫一個音訊供應商，接 ComfyUI 的音訊模型（例如 ACE-Step）或本機 TTS。
- **3D**：Toonflow 內建「白模預演」；ComfyUI 已內建 Hunyuan3D 節點，可接成圖片轉 3D 模型。

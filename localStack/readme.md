# 本機模型版 Toonflow（localStack）

這個資料夾放的是「讓 Toonflow 只用本機模型」所需的設定與外掛。上游原始碼一行都沒改，所以之後 Toonflow 更新時可以直接合併。

| 環節 | 本機方案 | 狀態 |
| --- | --- | --- |
| 文字／劇本 | Ollama `qwen3.8:27b`（OpenAI 相容介面） | 可用 |
| 圖片 | ComfyUI + Z-Image Turbo 文字生圖；Qwen-Image-Edit-2511、FLUX 3 Image Klein 參考圖編輯（`providers/comfyuiLocal.ts`） | 可用，見第三節「圖片」與「參考圖編輯」 |
| 影片（含同步音訊） | ComfyUI + MiniMax-H3（`providers/comfyuiLocal.ts`） | 可用，見「驗證紀錄」 |
| 字幕 | Toonflow 內建本機 Whisper 產生時間碼 → `qwen3.8:27b` 依劇本校正（`skills/localSubtitles`）→ 燒進畫面 | 可用，見第三節「字幕」 |
| 配音 | Qwen3-TTS（獨立 Python 環境，`tts/qwenTtsServer.py` + `providers/qwenTtsLocal.ts`）：預設音色、聲音設計、複製聲音 | 可用，見第三節「配音與配樂」 |
| 音樂 | ComfyUI + ACE-Step 1.5 Turbo、MiniMax Music3（`providers/comfyuiLocal.ts`） | 可用，見第三節「配音與配樂」 |
| 3D | ComfyUI + TRELLIS.2 圖片轉 GLB（`tools/local3d.tool.js`），再匯入 Toonflow 內建的白模預演 | 可用，見第三節「3D」 |

## 目錄

```text
localStack/
  readme.md                         # 本文件
  start.ps1                         # 一鍵啟動 ComfyUI、配音服務、Toonflow
  syncOllamaModels.ts               # 依 ollama list 重建 Toonflow 的 Ollama 模型清單
  modelExtensionFaq.md              # 新增模型、LoRA、參考圖、自訂工作流的問答
  aiSeriesTutorial.md               # 練習教學：照內建 AI 漫劇 SOP 用本機模型做第一集
  providers/comfyuiLocal.ts         # Toonflow 媒體供應商：本機 ComfyUI 跑 Z-Image、Qwen-Image-Edit、FLUX 3 Klein 圖片、MiniMax-H3 影片、ACE-Step 與 MiniMax Music3 音樂
  providers/qwenTtsLocal.ts         # Toonflow 媒體供應商：呼叫本機 Qwen3-TTS 配音服務
  tools/local3d.tool.js             # Toonflow Agent 工具：本機 ComfyUI 跑 TRELLIS.2，圖片轉 GLB 3D 模型
  tts/qwenTtsServer.py              # Qwen3-TTS 本機服務（127.0.0.1:8190）
  tts/setup.ps1                     # 安裝配音服務的獨立 Python 環境與模型
  skills/localSubtitles/SKILL.md    # Toonflow Agent 技能：H3 對白提示詞寫法、依劇本校正字幕
  skills/localAudio/SKILL.md        # Toonflow Agent 技能：配音與配樂的模型選擇、寫法、合進影片
  skills/localImage3d/SKILL.md      # Toonflow Agent 技能：Z-Image 提示詞與角色一致、圖片轉 3D 放進白模預演
  skills/localModels/SKILL.md       # Toonflow Agent 技能：本機有哪些模型、預設選哪個（取代雲端的「全能圖片、Seedance」建議）
  workflows/*.json                  # 供參考的 ComfyUI 工作流（API 格式），說明見「ComfyUI 工作流與輸出位置」
```

## 一、每天啟動

在 `Toonflow-app` 資料夾開 PowerShell：

```powershell
powershell -ExecutionPolicy Bypass -File localStack\start.ps1
```

它會開四個視窗（ComfyUI、Qwen3-TTS 配音服務、Toonflow Server、Toonflow Web），依 Ollama 目前的模型同步 Toonflow 的模型清單，再打開 <http://localhost:5173>。關掉那些視窗就是關閉。配音服務只在裝過（第二節第 8 步）時才會啟動；不需要時加 `-NoTts`，不需要 ComfyUI 時加 `-NoComfy`。

> 為什麼不用官方的 `bun run dev`？它用 `--filter` 依相依順序執行，web 相依 server，而 server 的 dev 永遠不會結束，所以 web 永遠不會啟動。`start.ps1` 把兩者分開啟動。

**另一台電腦推了更新之後**：雙擊 `localStack\update.bat`。它會先 `git pull`，再把本機的供應商、工具與技能複製到 `data/`（會蓋掉 `data/` 裡的同名檔，要改請改 `localStack/` 的原始檔）。

## 二、首次安裝（已完成，重灌時參考）

1. 安裝 Bun 1.4.5（版本要和 `package.json` 的 `packageManager` 一致）：

   ```powershell
   $s = Invoke-RestMethod https://bun.sh/install.ps1; & ([ScriptBlock]::Create($s)) -Version 1.4.5
   ```

2. 安裝相依套件並建置外掛（外掛會同步到 `data/`）：

   ```powershell
   cd E:\FlowerVideoEditAIRoot\FlowerVideoEditAI
   bun install
   ```

   ```powershell
   cd E:\FlowerVideoEditAIRoot\FlowerVideoEditAI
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

5. 本機 Whisper（字幕用）：Toonflow 設定 → 本地模型，安裝「離線語音轉字幕」（`ggml-base-q5_1.bin`，60 MB）與「離線字幕運行庫」（whisper.cpp，3.8 MB）。檔案放在 `data/model/`，安裝時會驗 SHA-256。

6. Agent 技能（字幕、H3 對白寫法、配音配樂、圖片與 3D）：

   ```powershell
   Copy-Item localStack\skills\localSubtitles, localStack\skills\localAudio, localStack\skills\localImage3d, localStack\skills\localModels, localStack\skills\localCanvas data\skills\ -Recurse -Force
   ```

   `localCanvas`（本機畫布快速上手）是給小型語言模型的建節點、連線教學。`gemma4:12b` 常常不會自己讀技能，要在訊息開頭打 `/skill:localCanvas`。第二台電腦 2026-12-08 實測：照此下指令，一輪就建好劇本、圖片、影片三個節點、設定與連線（中途一次參數錯誤自行修正）；沒有測試讓它接著生成。

   複製後不用重啟，Toonflow 設定的技能清單會出現「本機對白與字幕」「本機配音與配樂」「本機圖片與 3D」「本機模型選擇」，預設啟用。

7. 音樂模型（ComfyUI 0.46 內建節點，放在 `D:\ComfyUI_windows_portable_Video\ComfyUI\models\`）：

   | 模型 | 子資料夾 | 檔名 | 大小 | 來源 |
   | --- | --- | --- | --- | --- |
   | ACE-Step 1.5 Turbo | `diffusion_models` | `acestep_v1.5_turbo.safetensors` | 4.79 GB | HuggingFace `Comfy-Org/ACE-Step-1.5` 的 `split_files/` |
   | | `text_encoders` | `qwen_0.6b_ace15.safetensors`、`qwen_1.7b_ace15.safetensors` | 1.19 + 3.71 GB | 同上 |
   | | `vae` | `ace_1.5_vae.safetensors` | 0.34 GB | 同上 |
   | MiniMax Music3 | `diffusion_models` | `minimax_music3_dit_int8_convrot.safetensors` | 2.5 GB | HuggingFace `Comfy-Org/MiniMax-Music-3` |
   | | `text_encoders` | `minimax_music3_text_encoder_pruned_int8_convrot.safetensors` | 9.2 GB | 同上 |
   | | `vae` | `minimax_music3_dav.safetensors` | 0.22 GB | 同上 |

8. 配音服務（Qwen3-TTS，Apache 2.0）。它要求 transformers 4.57.3，和 ComfyUI 的 5.0 衝突，所以裝在 `data\localStack\qwenTts\` 的獨立環境，不動 ComfyUI。需要先有 [uv](https://docs.astral.sh/uv/)：

   ```powershell
   powershell -ExecutionPolicy Bypass -File localStack\tts\setup.ps1
   ```

   會下載 PyTorch CUDA 版（約 3 GB）、qwen-tts 套件，以及 `Qwen/Qwen3-TTS-12Hz-1.7B-CustomVoice`、`-Base`、`-VoiceDesign` 三個模型（各約 4.5 GB）。可重複執行，已下載的會略過。

9. 圖片與 3D 模型（ComfyUI 0.46 內建節點，放在 `D:\ComfyUI_windows_portable_Video\ComfyUI\models\`）：

   | 模型 | 子資料夾 | 檔名 | 大小 | 來源 |
   | --- | --- | --- | --- | --- |
   | Z-Image Turbo | `diffusion_models` | `z_image_turbo_bf16.safetensors` | 11.5 GB | HuggingFace `Comfy-Org/Z-Image-Turbo` 的 `split_files/` |
   | | `text_encoders` | `qwen_3_4b.safetensors` | 7.5 GB | 同上 |
   | | `vae` | `ae.safetensors` | 0.3 GB | 同上 |
   | TRELLIS.2 | `diffusion_models` | `trellis_2_bf16.safetensors` | 9.6 GB | HuggingFace `Comfy-Org/TRELLIS.2` |
   | | `vae` | `trellis_2_shape_vae_bf16.safetensors`、`trellis_2_texture_vae_bf16.safetensors` | 1.0 + 0.9 GB | 同上 |
   | | `clip_vision` | `dino_v3_vit_l.safetensors` | 1.1 GB | 同上 |
   | BiRefNet 去背 | `background_removal` | `birefnet.safetensors` | 0.4 GB | HuggingFace `Comfy-Org/BiRefNet` |
   | Qwen-Image-Edit-2511 | `diffusion_models` | `qwen_image_edit_2511_int8_convrot.safetensors` | 20.5 GB | HuggingFace `Comfy-Org/Qwen-Image-Edit_ComfyUI` 的 `split_files/` |
   | | `text_encoders` | `qwen_2.5_vl_7b_fp8_scaled.safetensors` | 9.4 GB | HuggingFace `Comfy-Org/HunyuanVideo_1.5_repackaged` 的 `split_files/` |
   | | `vae` | `qwen_image_vae.safetensors` | 0.25 GB | HuggingFace `Comfy-Org/Qwen-Image_ComfyUI` 的 `split_files/` |
   | | `loras` | `Qwen-Image-Edit-2511-Lightning-4steps-V1.0-bf16.safetensors` | 0.85 GB | HuggingFace `lightx2v/Qwen-Image-Edit-2511-Lightning` |
   | | `loras` | `qwen-image-edit-2511-multiple-angles-lora.safetensors` | 0.3 GB | HuggingFace `fal/Qwen-Image-Edit-2511-Multiple-Angles-LoRA` |
   | FLUX 3 Image Klein | `diffusion_models` | `flux3-image-klein-int8-convrot.safetensors`（蒸餾版） | 5.8 GB | HuggingFace `black-forest-labs/flux-3-image-klein-comfy`（要登入並同意授權，見下方） |
   | | `text_encoders` | `qwen3vl_4b_int8_convrot.safetensors` | 4.9 GB | 同上 |
   | | `text_encoders` | `qwen3.5_9b_flux3_prompt_upsampler_w4a8.safetensors`（提示詞擴寫） | 6.7 GB | 同上 |
   | | `vae` | `flux2-vae.safetensors` | 0.34 GB | 同上 |

   授權：Z-Image 為 Apache 2.0；TRELLIS.2 為 MIT；BiRefNet 為 MIT；Qwen-Image-Edit 為 Apache 2.0；FLUX 3 Image Klein 為 FLUX Kommunity License。

   FLUX 3 Klein 的庫有授權保護：先在瀏覽器登入 Hugging Face、打開 `black-forest-labs/flux-3-image-klein-comfy` 按同意，再到 Settings → Access Tokens 建一個 Read 權限的 token，執行 `huggingface-cli login` 貼上。之後用 `huggingface-cli download black-forest-labs/flux-3-image-klein-comfy <檔案路徑> --local-dir <暫存資料夾>` 下載，庫裡的資料夾結構與 ComfyUI 的 `models\` 相同，下載完搬過去即可。Qwen 的檔案不用登入，直接下載。

10. 供應商與工具同步到 Toonflow（第一次或修改後）：

    ```powershell
    Copy-Item localStack\providers\comfyuiLocal.ts, localStack\providers\qwenTtsLocal.ts data\providers\ -Force
    ```

    ```powershell
    Copy-Item localStack\tools\local3d.tool.js data\tools\ -Force
    ```

    工具複製後要重新整理網頁；設定 → 工具會出現「本機 3D（TRELLIS.2）」，預設啟用。

### 第二台電腦（RTX 4060 Ti 16 GB、RAM 32 GB，2026-12-04 安裝）

和上面的步驟相同，差異如下。

| 項目 | 這台的情況 |
| --- | --- |
| 專案資料夾 | `E:\FlowerVideoEditAIRoot\FlowerVideoEditAI` |
| ComfyUI | `E:\ComfyUI_windows_portable_Video`，由 0.24.0 更新到 0.47.2，輸出到 `D:\ComfyUI_Output`；`start.ps1` 會自動選到。更新前的 Python 套件清單在該資料夾的 `update\preUpdate_20261204_pipFreeze.txt`，程式碼備份分支是 `backup_branch_2026-12-04_09_37_39` |
| Z-Image | 用另一套 ComfyUI（`E:\ComfyUI_windows_portable`）已有的檔案，在 `_Video` 的 `models\diffusion_models` 與 `models\text_encoders` 各建一個硬連結，不另佔空間。原因：模型在子資料夾，且 `extra_model_paths.yaml` 的 `models/clip/` 那行尾端有空格，讀不到 `qwen_3_4b` |
| MiniMax-H3 | 2026-12-07 已下載第二節第 4 步的五個檔（約 42 GB），放在 `_Video` 的 `models\` 對應子資料夾，大小與 HuggingFace 一致 |
| ACE-Step、Music3、TRELLIS.2、BiRefNet | 2026-12-07 已下載第二節第 7、9 步的 12 個檔（約 36 GB），大小與 HuggingFace 一致。ACE-Step 在 HuggingFace 的 `split_files/` 底下，已移到 `models\` 的對應子資料夾 |
| Qwen-Image-Edit-2511 | 2026-12-14 安裝：下載主模型（20.5 GB），文字編碼器、VAE、兩個 LoRA 從 `E:\ComfyUI_windows_portable` 建硬連結；五個檔的 SHA256 都與 HuggingFace 一致。直接呼叫供應商測試（1K、1:1，含載入模型）：改色並加一個茶杯 115 秒、多角度 LoRA 換視角 126 秒，結果正確。從 Toonflow 畫布送出尚未在這台測 |
| FLUX 3 Klein | 2026-12-14 安裝：下載主模型（5.8 GB），三個附屬檔從 `E:\ComfyUI_windows_portable` 建硬連結；四個檔的 SHA256 都與 HuggingFace 一致。直接呼叫供應商測試（1K，含載入模型）：16:9 文字生圖 77 秒（招牌中文字正確）、1:1 拿一張參考圖換場景 76 秒。從 Toonflow 畫布送出尚未在這台測 |
| Hugging Face 登入 | ComfyUI 內附的 `python_embeded\Scripts\hf.exe` 直接執行會失敗（裡面寫死打包時的 Python 路徑），要在前面加上 Python：`E:\ComfyUI_windows_portable_Video\python_embeded\python.exe E:\ComfyUI_windows_portable_Video\python_embeded\Scripts\hf.exe auth login`，下載時把 `auth login` 換成 `download …` |
| 文字模型 | 以 `gemma4:12b` 為主（排在 `ollama` 供應商第一個，新瀏覽器預設選它）。電腦上既有的第三方 Qwen3.8 27B Q3 量化版與其他支援工具呼叫的模型也在清單裡，可在對話的模型選單切換；上下文 65536、最大輸出 16384 |
| 字幕執行程式 | 預設下載來源失敗，改選 GitHub 來源後安裝成功 |

實測：Z-Image 1K 首張 85 秒（含載入）、第二張 51 秒；Qwen3-TTS 預設音色第一次 31 秒；Qwen3.8 Q3 約有 26% 跑在 CPU，生成 2.3 token/秒（ComfyUI、配音服務、Toonflow 同時開著）到 4.4 token/秒（ComfyUI 與配音服務關掉）；同條件的 `gemma4:12b` 全在顯卡上，18.7 token/秒。`gemma4:12b` 直接呼叫 Ollama 測試：推理關閉時能正確呼叫工具寫出繁體中文的 `劇本.md`（11 秒）；推理「低」做一組字幕校正（同音錯字改正、雜訊段落刪除）結果正確（8 秒）。在 Toonflow Agent 裡的實際對話尚未測。

MiniMax-H3（2026-12-07，直接把 `workflows/minimaxH3TurboTextToVideo.json` 送到 ComfyUI，只開 ComfyUI）：文生影片 480p、4 秒、Turbo 8 步、含音訊，成功，從送出到完成 212 秒（含第一次載入模型），取樣每步約 14 秒（共 1 分 52 秒）；輸出 864×480、24 fps、107 幀、AAC 32 kHz 立體聲。ComfyUI 0.47.2 自動啟用 DynamicVRAM，16 GB 顯存、32 GB 記憶體（分頁檔 5 GB）沒有出現記憶體不足。768p、首幀模式、從 Toonflow 畫布送出尚未在這台測。

音樂與 3D（2026-12-07，同樣直接把 `workflows/` 的 JSON 送到 ComfyUI；時間都含第一次載入模型）：

| 測試 | 結果 |
| --- | --- |
| ACE-Step 1.5 Turbo，30 秒純音樂 | 49 秒完成；48 kHz 立體聲 FLAC，剛好 30 秒 |
| MiniMax Music3，30 秒純音樂 | 101 秒完成；44.1 kHz 立體聲 FLAC，30 秒 |
| Z-Image 1024×1024 澆水壺產品照（3D 的輸入圖） | 84 秒完成 |
| TRELLIS.2 圖片轉 3D（含 BiRefNet 去背） | 223 秒完成；49998 面、3 張貼圖（顏色、金屬度／粗糙度、法線）、5.7 MB 的 GLB |

測試輸出在 `D:\ComfyUI_Output\toonflow\installTest\`。從 Toonflow 畫布與 Agent 工具送出的音樂與 3D 尚未在這台測。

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

模型清單不用手動維護：`start.ps1` 每次啟動時，會在打開網頁之前執行 `localStack\syncOllamaModels.ts`，依 Ollama 當下裝的模型重建清單，所以下載或刪除模型後，重新啟動就會更新。Ollama 沒在執行時會略過，沿用上次的清單。

Toonflow 已經開著、不想重開時，也可以手動跑：

```powershell
bun localStack\syncOllamaModels.ts
```

同步規則：
- 只收支援工具呼叫的模型。
- 上下文最多 `65536`。
- 已存在的模型保留原設定。
- 排第一的模型（新對話的預設）維持不變，所以兩台電腦可以各自用不同的預設模型；只有它被刪掉時，才改用 `qwen3.8:27b`。
- 沒有 `ollama` 供應商時，會用上表的值建立。

**手動跑完要立刻重新整理所有開著的 Toonflow 頁面（F5）。** 頁面會把記憶體裡的整份設定存回 `data/settings.json`，單人模式沒有版本檢查，舊頁面會把新清單蓋回去。直接改 `data/settings.json` 也有同樣的問題。

**之前一直接不上的主因**：介面寫「本地無鑑權服務可留空」，但金鑰留空時底層 SDK 會直接回 `No API key for provider: toonflow`。Ollama 不檢查金鑰，隨便填一個非空字串即可。

上下文長度要和 Ollama 實際使用的一致：Ollama 0.40 在這台 4090 上預設給 `qwen3.8:27b` 65536（用 `ollama ps` 的 CONTEXT 欄可以看）。Toonflow 若以為上下文更大，長對話會被 Ollama 默默截斷。若想固定不受顯存影響，可以設定系統環境變數 `OLLAMA_CONTEXT_LENGTH=65536` 後重開 Ollama。

**右側對話「失憶」**：有些打包好的模型在 Modelfile 裡寫死了較小的 `num_ctx`（`VladimirGav/gemma4-26b-16GB-VRAM-Uncensored` 是 8192），會蓋掉上面的環境變數。Toonflow 走的 `/v1` 介面無法改這個值，同步腳本也不讀它，Ollama 就默默丟掉對話歷史。用 `ollama show 模型名稱 --parameters` 檢查；用 `localStack\createHighNum_CTXModel.bat` 建立指定上下文長度的版本（沿用同一份權重），之後在對話框選它。兩個參數依序是 num_ctx 數量（`64k`、`128k` 或 `65536`）和模型名稱，直接雙擊則逐一詢問：

```powershell
.\localStack\createHighNum_CTXModel.bat 64k VladimirGav/gemma4-26b-16GB-VRAM-Uncensored:latest
```

`:latest` 模型的新版本標籤是 `:64k`，其他標籤是 `原標籤-64k`。同步腳本最多只讓 Toonflow 使用 65536，所以超過 64k 的版本在右側對話框用不到多出來的部分；低於 64k 則可能又失憶。

### 影片模型：本機 ComfyUI（MiniMax-H3）

設定 → 媒體模型 → 已安裝「本機 ComfyUI（圖片、H3 影片、音樂）」，影片有兩個模型：

- **MiniMax-H3 Turbo（8 步）**：套用 8 步加速 LoRA，建議預設用這個。
- **MiniMax-H3 標準（20 步）**：官方範本預設，品質較好但慢約 2.5 倍。

支援：純文字生成、首幀、首尾幀、只有尾幀；4–15 秒；480p／768p；16:9、9:16、1:1、4:3、3:4；可開關同步音訊（H3 原生 32 kHz 立體聲，含對白）。影片節點的「種子」欄位填 -1 為隨機。

解析度與時長在影片節點的「輸出設定」裡選（摘要列顯示「比例 · 解析度 · 秒數」），預設 480p；768p 約慢 2 倍以上。

修改 `providers/comfyuiLocal.ts` 後，用下面這行同步到 Toonflow（或到媒體模型設定裡貼上新程式碼）：

```powershell
Copy-Item localStack\providers\comfyuiLocal.ts data\providers\comfyuiLocal.ts -Force
```

### ComfyUI 工作流與輸出位置

- **工作流不是檔案**：供應商每次生成時用程式組出一張 ComfyUI 節點圖，直接以 API 格式 POST 到 `/prompt`，ComfyUI 的 `user/default/workflows` 裡不會有它。`localStack/workflows/` 是同一組節點圖匯出的 JSON（範例提示詞、固定種子），可以直接打開閱讀，也可嘗試拖進 ComfyUI 畫面（新版前端支援載入 API 格式，未逐一驗證）：圖片 `zImageTurbo`、影片 `minimaxH3Turbo*`／`minimaxH3Standard*`（文字與首幀）、音樂 `aceStep15Turbo`／`minimaxMusic3`、3D `trellis2ImageTo3d`。API 格式沒有節點座標，載入後節點會疊在一起，要自己按「整理節點」。
- **輸出位置**：成品一律先存進專案工作區（`assets/…`）；ComfyUI 自己也留一份在 `--output-directory` 底下，現在分成 `toonflow\<專案名稱>\<模型>_00001_.xxx`，專案名稱就是工作區資料夾名稱。這需要 `apps/server/src/utils/media/provider.ts` 的一行補丁（把工作區名稱交給供應商，搜尋 `workspaceName`）；沒有補丁時退回 `toonflow\<模型>_…`。補丁前產生的檔案仍留在 `toonflow\` 根目錄，不會自動搬動。

### 圖片：Z-Image Turbo

畫布上的「圖片生成」節點選「Z-Image Turbo 圖片（8 步，本機）」：

- 尺寸 `1K`（約 1 MP，16:9 = 1360x768，接近 H3 的 768p）或 `2K`（約 2.4 MP，16:9 = 2048x1152）；比例 16:9、9:16、1:1、4:3、3:4、3:2、2:3。「種子」填 -1 為隨機。
- 只能用文字生成：**不能連參考圖、不能局部重繪**（Z-Image Turbo 沒有這個能力），連了會直接報錯。
- 提示詞用完整的中文或英文句子描述主體、場景、光線、鏡頭與畫風；畫面上要出現的字用引號包起來。Turbo 沒有負面提示詞。
- 角色要在各鏡頭長得一樣：每個鏡頭都貼上同一段固定的角色外觀描述，並固定種子。`localImage3d` 技能已經教 Agent 這樣寫。
- 生成的圖片可以直接連到影片節點當首幀。
- 要依參考圖畫（同一角色換動作、換衣服、三視圖），改用下一節的兩個模型。

### 圖片：參考圖編輯（Qwen-Image-Edit-2511、FLUX 3 Image Klein）

兩個模型都可以把參考圖連到「圖片生成」節點，用一句話說要怎麼改或怎麼組合。比例與尺寸（`1K`、`2K`）和 Z-Image 相同，預設照節點設定輸出；開啟「輸出尺寸跟第一張參考圖相同」則不看節點設定。

| | Qwen-Image-Edit-2511（4 步） | FLUX 3 Image Klein（16 步） |
| --- | --- | --- |
| 參考圖 | 必須 1–3 張 | 0–10 張；不接就是純文字生圖 |
| 提示詞 | 中文直接寫，用「圖1」「圖2」或畫布的引用標記 `{{ref 1}}` 指參考圖 | 中文或英文，用 `{{ref 1}}` 或「第一張圖」指參考圖；預設先用 Qwen3.5 9B 擴寫成詳細英文再生成（官方建議一定要開） |
| 適合 | 頭部圖 + 衣著圖組合成角色、換姿勢、換視角、三視圖 | 多張參考圖組合、高解析、寫實照片風格 |
| 模型設定 | Lightning 4 步（關掉改 40 步，慢約 10 倍）；多角度 LoRA | 提示詞擴寫開關 |

**多角度 LoRA（Qwen）**：開啟後提示詞只寫視角，格式照 ComfyUI 的「Compose Camera Angle Prompt」節點：`<水平視角> <垂直角度> <景別>`，例如 `back view eye-level shot wide shot`、`left side view eye-level shot medium shot`。
- 水平視角：`front view`、`front-right quarter view`、`right side view`、`back-right quarter view`、`back view`、`back-left quarter view`、`left side view`、`front-left quarter view`
- 垂直角度：`low-angle shot`、`eye-level shot`、`elevated shot`、`high-angle shot`
- 景別：`wide shot`、`medium shot`、`close-up`

建議同時開「輸出尺寸跟第一張參考圖相同」，畫面比例才會和原圖一致。

**三視圖**：不開多角度 LoRA，比例選 16:9，提示詞寫「把圖1的角色畫成角色設定三視圖：由左到右依序是正面、正側面、背面三個全身站姿並排，同一個人、同一套服裝，純白背景」。

**建議的角色定妝流程**：Z-Image 生頭部特寫與衣著平鋪圖（純白背景）→ Qwen「讓圖1的女生穿上圖2的整套服裝，全身站姿」→ 用這張全身圖做三視圖與各角度 → 之後每個鏡頭的首幀都用 Qwen 或 FLUX 拿全身圖當參考來畫，再交給 H3。

### 3D：TRELLIS.2 與白模預演

Toonflow 的媒體節點只有圖片、影片、音訊三種，沒有 3D 類型，所以 3D 做成 Agent 工具「本機 3D（TRELLIS.2）」（`imageTo3d`），配合 Toonflow 內建的「白模預演」節點使用：

1. 準備一張單一物件或角色的圖：主體完整、背景單純、四分之三視角。可以先用 Z-Image 生成，提示詞加「純白背景、完整入鏡、產品攝影」。
2. 對 Agent 說「把這張圖做成 3D 模型」。工具會自動去背，用 TRELLIS.2 產生形狀與貼圖，減面到 5 萬面、展 UV、烘焙顏色與法線貼圖，存成 `assets/local3d/<圖名>_<時間>.glb`。
3. 要放進場景時說「匯入白模預演」：Agent 會呼叫白模預演節點的 `editorImportModel`。也可以自己在白模預演的素材庫按「匯入」選這個 GLB（上限 50 MB）。

背面是模型從單張圖推測的；透明、薄片、毛髮類效果較差；產生的模型沒有骨架，不能直接做動作。

### 顯存交接（4090 只有 24 GB）

`qwen3.8:27b` 約佔 18 GB，H3 的 diffusion 模型 21 GB，兩者不能同時在顯存裡。供應商會自動處理：

1. 送出影片前，呼叫 Ollama `/api/ps` 找出已載入的模型，用 `keep_alive: 0` 卸載。
2. 影片完成後，如果 ComfyUI 佇列已經清空，就呼叫 `/free` 卸載 H3（佇列還有其他影片時不卸載，避免每支都重載 20 GB）。
3. 下次 Agent 用 Ollama 時會自動重新載入（約 15–20 秒）。
4. 圖片、3D、音樂與配音也一樣：生成前先卸載 Ollama；ComfyUI 完成後釋放模型；配音服務的模型閒置 2 分鐘後自動卸載（`qwenTtsServer.py --idle` 可調）。

在 Toonflow 取消影片生成時，供應商只會取消自己的那個 ComfyUI 任務（依 `prompt_id`），不會中斷 ComfyUI 裡其他人的工作。

### H3 的對白寫法（字幕的前提）

H3 只認官方的英文提示詞結構，台詞要寫成 `<d>[Chinese] 台詞原文</d>`：

```text
integrated_multimodal_description: [Shot 1] Live-action, cinematic, ... A young woman with a soft, low voice (S1) says softly: <d>[Chinese] ……不署名，也懂得送花的人，很少。</d> ...

overall_soundscape: Steady rain patters against the shop window ...

non_diegetic_music: A gentle, sparse piano melody plays softly in the background.
```

實測同一句台詞：用中文敘述加「」時，H3 幾乎沒念出來；改成 `<d>` 格式就完整念出，也不會被畫成畫面字幕。英文雙引號 `"…"` 在 H3 裡代表畫面上看得到的字（招牌等），台詞不要放進去。`localSubtitles` 技能已經教 Agent 這樣寫，請 Agent「替鏡頭 N 寫本機 MiniMax-H3 提示詞」即可。

### 字幕：本機 Whisper + Agent 校正

全部在畫布上完成，不經過任何雲端服務：

1. 點選影片節點 → 工具列「擷取聲音」→ 得到音訊節點。
2. 點選音訊節點 → 工具列「更多」→「人聲與字幕」→「將語音轉為字幕」→「中文」→ 產生「對白字幕」節點（SRT，有時間碼）。
   - 不要用工具列上的「語音轉文字」：那是瀏覽器的語音辨識，可能送到雲端，也不產生時間碼。
3. 對 Agent 說「請依劇本校正畫布上的「對白字幕」」。Agent 會讀 `劇本.md`，只改同音錯字、轉繁體、補標點，刪掉雜訊段落，時間碼不動，直接寫回節點。
   - Agent 的推理檔位不要選「關閉」。實測不思考時，qwen3.8 會替沒有對白的片段硬塞一句劇本台詞；開啟思考後就會正確刪除。
4. 點選影片節點 → 工具列「更多」→「字幕」→「加入字幕」→「畫布素材」→ 選「對白字幕.srt」→「加入字幕」→ 產生燒好字幕的新影片節點。

為什麼不直接用更大的 Whisper？實測 `large-v3-turbo`（574 MB）在 H3 的對白和 Windows 合成語音上，錯字跟內建 base 一樣都是同音字，速度慢 9 倍，加了繁體提示也還是輸出簡體。錯字交給知道劇本的 qwen3.8 校正最準，所以沒有接入。下載的檔案在 `data/localStack/whisper/`，用不到可以整個資料夾刪掉。

### 配音與配樂

都在畫布上的「音訊生成」節點選模型，文字框與「模型設定」欄位的用法：

| 模型 | 文字框 | 模型設定 |
| --- | --- | --- |
| Qwen3-TTS 預設音色 | 要念的文字 | 音色（9 種，中文 5 種）、語氣指示（例如「用溫柔而遲疑的語氣說」） |
| Qwen3-TTS 聲音設計 | 要念的文字 | 聲音描述（例如「三十多歲的女性，聲音低沉沙啞，說話慢」） |
| Qwen3-TTS 複製聲音 | 要念的文字 | 先把一個 3–10 秒的人聲音訊節點連到生成節點；「參考音訊的逐字稿」填那段話 |
| ACE-Step 1.5 Turbo 音樂 | 英文曲風標籤，例如 `cinematic piano, soft strings, melancholic, slow tempo, instrumental` | 長度、歌詞（留空為純音樂）、BPM、調性、種子 |
| MiniMax Music3 音樂 | 英文三段描述：`Global Metadata:` → `Vocal Details:` → `Arrangement:` | 長度、歌詞、種子 |

- 配音輸出 WAV（24 kHz）或 MP3；音樂選 MP3 輸出 MP3，選 WAV 會輸出無損 FLAC（ComfyUI 沒有 WAV 存檔節點）。
- 文字框只放要念的字。「（輕聲）」這類括號也會被念出來，語氣請寫在「語氣指示」。
- 想讓配音和 H3 影片裡的角色同一個聲音：影片節點「擷取聲音」→ 用該音訊節點當「複製聲音」的參考，逐字稿填校正後的對白字幕。
- 合進影片：影片節點「更多」→「聲音」→「加入配音或配樂」。配樂選「與原聲混合」＋「正常音量」（H3 原聲約 −10 LUFS，生成的配樂常在 −20～−28 LUFS，「輕聲配樂」25% 會幾乎聽不到；仍太小聲就在「微調參數」調到 150–200%）；配音要取代 H3 原聲選「取代原聲」。多個鏡頭先「更多」→「剪輯」→「拼接影片」，最後再加配樂。字幕要在拼接前逐鏡頭加（字幕時間以單一鏡頭計算）。
- `localAudio` 技能已教 Agent 這些用法，可以直接說「幫鏡頭 2 配一段溫柔的鋼琴配樂」或「用 Serena 念這句旁白」。

## 四、版本控制：上傳到 GitHub 與合併上游更新

這個資料夾（`Toonflow-app`）就是 GitHub 上的 [weichenglin0215/FlowerVideoEditAI](https://github.com/weichenglin0215/FlowerVideoEditAI)，內容是「官方 Toonflow ＋ 本機改造」：

| 名稱 | 指向 | 用途 |
| --- | --- | --- |
| `main` 分支 | `origin/main` | 你的版本，平常就在這個分支工作 |
| `origin` | `github.com/weichenglin0215/FlowerVideoEditAI` | 你的 GitHub，用 `git push` 上傳 |
| `upstream` | `github.com/HBAI-Ltd/Toonflow-app` | 官方倉庫，只用來抓更新 |
| `master` 分支 | `upstream/master` | 官方版本的本機副本，不要在上面改東西 |

外層的 `FlowerVideoEditAI` 資料夾本身不是 git 倉庫：`workspace\`（你的 Toonflow 專案與生成的影片）和 `.claude\` 只留在本機。所有本機改動都只在 `localStack/`，與上游檔案不重疊，合併不會衝突。這個倉庫是公開的；commit 使用 GitHub 的 noreply 地址（`git config user.email` 只設在本倉庫），不會公開個人 email。

### 上傳自己的修改

```powershell
git add localStack
```

```powershell
git commit -m "說明這次改了什麼"
```

```powershell
git push
```

### 合併官方更新

開發模式啟動時會重新產生 `apps/server/src/router.ts` 和 `apps/web/src/types/components.d.ts`（通常只有換行差異）。合併前先關掉 Toonflow Server／Web 視窗，再把它們還原，否則 git 會拒絕合併：

```powershell
git checkout -- apps/server/src/router.ts apps/web/src/types/components.d.ts
```

```powershell
git fetch upstream
```

```powershell
git merge upstream/master
```

```powershell
bun install
```

```powershell
bun run dev:plugins
```

```powershell
git push
```

`data/`（設定、已安裝的供應商、技能、工作區清單、配音環境與模型）被 `.gitignore` 排除，合併與上傳都不會動到。

目前唯一動到上游程式碼的地方是 `apps/server/src/utils/media/provider.ts` 的 `workspaceName` 補丁（兩行：匯入 `basename`、在供應商物件加一個欄位）。合併時若這裡衝突，保留上游內容再補回這兩行即可；少了它只是輸出不分專案子資料夾，其他功能不受影響。若上游改了供應商介面（`packages/providers/types.d.ts`），再回頭調整 `localStack/providers/` 的兩個供應商。

## 五、驗證紀錄（2026-12-01～02，RTX 4090 24 GB、RAM 64 GB、Ollama 0.40.6、ComfyUI 0.46.4）

範例專案在 `E:\3D_prj\VS2022_prj\FlowerVideoEditAI\workspace\flowerShopDemo`。

| 測試 | 結果 |
| --- | --- |
| Toonflow Agent 用 `qwen3.8:27b` 寫劇本 | 成功，Agent 以 `write` 工具存成 `劇本.md`；生成速度約 43 token/秒 |
| 文生影片 480p、5 秒、Turbo、含音訊 | 成功，864×480、24 fps、124 幀、AAC 32 kHz 立體聲；從送出到存進工作區 48 秒（含首次載入模型） |
| 首幀圖生影片 480p、5 秒 | 成功，第 0 幀與參考圖一致；48 秒 |
| 文生影片 768p、5 秒 | 成功，1344×768；158 秒（取樣每步約 17.5 秒），沒有顯存不足 |
| 顯存交接 | Ollama 已載入 18 GB 時送出影片 → 自動卸載；影片完成後 ComfyUI 自動釋放，顯存回到約 1.9 GB |
| 中途取消 | ComfyUI 只中斷該 `prompt_id`，2 秒內釋放顯存 |

字幕（2026-12-01，同一台機器、Whisper base Q5_1、ffmpeg 8.1.1）：

| 測試 | 結果 |
| --- | --- |
| Agent 依技能寫鏡頭 3 的 H3 提示詞並生成 | 成功：英文結構、`(S1)`、`<d>[Chinese] ……不署名，也懂得送花的人，很少。</d>`；影片念出台詞，畫面沒有燒入字幕 |
| 畫布「將語音轉為字幕」 | 5 秒影片約 2 秒完成，得到「不属名也懂得送花的人很傻」（簡體、兩個同音錯字） |
| Agent 依劇本校正「對白字幕」節點 | 改成「……不署名，也懂得送花的人，很少。」，時間碼不變，直接寫回節點 |
| 校正規則的邊界案例（直接呼叫 qwen3.8 開思考） | 4 例全對：兩段式錯字逐段改正、不把別段搬過來；「(拍攝)」與念錯的雜訊整段刪除 |
| 「加入字幕」燒進畫面 | 成功，繁體中文正常顯示（沒有方框），輸出 864×480、保留音訊 |

配音與配樂（2026-12-01，同一台機器、Qwen3-TTS 1.7B、PyTorch 2.11 cu128）：

| 測試 | 結果 |
| --- | --- |
| MiniMax Music3，30 秒純音樂 | 24 秒完成（含載入 12 GB 模型）；44.1 kHz 立體聲 FLAC，−16 LUFS；實際長度 22 秒（長度是上限，模型會自己收尾）；Whisper 只判定為 `[MUSIC]`，沒有人聲 |
| ACE-Step 1.5 Turbo，30 秒純音樂 | 6 秒完成；48 kHz 立體聲 FLAC，剛好 30 秒，−21 LUFS；沒有人聲 |
| Agent 依 `localAudio` 技能生成配樂 | 自己建立音訊生成節點、選 ACE-Step、寫英文標籤描述、設 15 秒／68 BPM／F 大調，經確認卡後生成 MP3 |
| 「加入配音或配樂」混進已加字幕的影片 | 成功，對白與字幕保留；但「輕聲配樂」25% 幾乎聽不到（H3 原聲 −10 LUFS，這段配樂 −27.5 LUFS），建議用正常音量以上 |
| Qwen3-TTS 預設音色 | 第一次 24 秒（含載入），之後一句約 6 秒；24 kHz WAV 或 MP3；Whisper 聽寫與原文一致 |
| Qwen3-TTS 複製聲音（H3 女孩的 5 秒對白當參考） | 10 秒完成（含切換模型）；說話人特徵相似度 0.976，預設女聲 0.893、男聲 0.891 |
| Qwen3-TTS 聲音設計（「五十多歲男性，低沉溫厚，說話緩慢」） | 35 秒完成（第一次載入該模型）；語速確實放慢（同一句 8.5 秒，預設音色 4.6 秒）；Whisper 聽寫與原文一致 |
| 配音服務閒置卸載 | 2 分鐘沒用自動卸載，顯存從 5.9 GB 回到 1.9 GB |
| `tts/setup.ps1` 從零重建環境 | 成功：uv 管理的 Python 3.12、PyTorch 2.11 cu128、三個模型，最後的 GPU 檢查通過 |
| 改寫供應商後 H3 影片回歸測試 | 480p 4 秒有聲影片正常，39 秒 |

圖片與 3D（2026-12-02，同一台機器、Z-Image Turbo bf16、TRELLIS.2 bf16）：

| 測試 | 結果 |
| --- | --- |
| Z-Image 1K 16:9（花店門口的女生，招牌寫「小花日和」） | 10 秒完成（含載入模型），1360×768；人物、服裝、光線、景深都照提示詞。招牌字寫成「小花日加」，中文字偶爾會寫錯 |
| Z-Image 2K 1:1（琺瑯澆水壺產品照） | 14 秒完成，1536×1536，純白背景、物件完整 |
| Agent 依 `localImage3d` 技能產生鏡頭 1 首幀 | 自己建立圖片生成節點、選 Z-Image、寫提示詞，經確認卡後生成 1360×768 首幀 |
| `imageTo3d`：澆水壺圖片轉 3D | 119 秒完成；50000 面、2048 貼圖（顏色、金屬度／粗糙度、法線）、8.8 MB 的自包含 GLB；完成後 ComfyUI 釋放顯存（回到 2.5 GB） |
| Agent 一句話完成「做成 3D → 新增白模預演節點 → 匯入」 | 成功：Agent 呼叫 `imageTo3d`、`addNode`、白模預演的 `editorImportModel`，場景中的澆水壺形狀、顏色、陰影正常 |

參考圖編輯（2026-12-13，同一台機器，ComfyUI 0.46.4；前六項直接呼叫 provider 的 `generateImage`，後兩項在 Toonflow 畫布）：

| 測試 | 結果 |
| --- | --- |
| Z-Image 生頭部特寫與衣著平鋪圖（國漫、純白背景） | 各約 10 秒 |
| Qwen：「讓圖1的女生穿上圖2的整套服裝，全身站姿」，3:4 | 23 秒（含第一次載入）；臉、低馬尾、齊瀏海、墨綠交領短襖、腰帶與銅鑰匙都保留 |
| Qwen 多角度 LoRA：`back view eye-level shot wide shot`、`left side view …`，跟第一張圖同尺寸 | 16 秒、13 秒；背面與側面的髮型、服裝一致 |
| Qwen 三視圖，16:9 | 21 秒；正面、正側面、背面三個全身站姿並排，同一人同一套衣服 |
| FLUX 3 Klein 純文字生圖，16:9，擴寫開與關 | 約 12 秒；開擴寫時中文短提示也能畫出細節豐富的場景（當鋪、天平、銅鎖） |
| FLUX 3 Klein 拿全身定妝圖當參考，畫「站在當鋪櫃台後拿銅鎖」 | 約 12 秒；服裝顏色與款式保留，臉與髮型接近但不如 Qwen 一致 |
| Toonflow 畫布（flowerShopDemo）：請 Agent 放兩個圖片節點、連到 Qwen 節點並生成全身定妝 | 成功：Agent 依 `localImage3d` 技能選 `qwenImageEdit2511`、3:4、1K，提示詞用 `{{ref 1}}`、`{{ref 2}}`，結果與直接呼叫相同 |
| Toonflow 畫布：請 Agent 拿全身定妝的輸出連到 FLUX 節點畫當鋪鏡頭 | 成功：`{{ref 1}}` 換成 `image 1` 交給擴寫模型，人物、服裝、銅鑰匙都延續 |

尚未實測：在畫布手動切換模型設定的開關（多角度 LoRA、跟第一張圖同尺寸）、Qwen 關閉 Lightning 的 40 步、FLUX 超過 1 張參考圖；標準 20 步模型、只有尾幀／首尾幀模式、5 秒以上的時長、直式比例、Toonflow 重啟後的任務恢復（`resumeTask`）、多段台詞的長影片字幕、英文對白、有歌詞的歌曲、多鏡頭「拼接影片」後再加配樂；Z-Image 首幀直接接 H3 影片；人物全身圖轉 3D。

### 使用提示

- **台詞要用 `<d>` 格式**：見「H3 的對白寫法」。寫錯格式時，H3 可能不念台詞，或把台詞畫成畫面字幕。
- **字幕樣式**：「加入字幕」用預設字型與大小。想改字型、大小、位置，把 SRT 轉成 ASS 字幕檔再用「本機檔案」選入。
- **跨鏡頭角色一致**：純文字生成每個鏡頭的人物都會不同。要讓同一角色延續，用「首幀」模式，把角色圖或上一鏡的最後一幀當首幀；最穩的做法是先做角色全身定妝圖，每個鏡頭的首幀都用 Qwen-Image-Edit 或 FLUX 3 Klein 拿它當參考圖來畫；只用 Z-Image 時，每鏡貼同一段角色外觀描述並固定種子。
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
| 音訊節點找不到「將語音轉為字幕」，或提示要安裝 | 到設定 → 本地模型安裝「離線語音轉字幕」與「離線字幕運行庫」 |
| 字幕是簡體或有錯字 | 正常，Whisper base 的中文會這樣；請 Agent 依劇本校正（第三節） |
| Agent 校正時替沒對白的片段編了一句台詞 | 推理檔位改成「低」以上再請它重做 |
| Agent 寫 H3 提示詞沒用 `<d>` 格式 | 確認設定的技能清單裡「本機對白與字幕」有啟用；或在對話裡直接說「照 localSubtitles 技能寫」 |
| 影片裡沒聽到台詞 | 提示詞的台詞沒用 `<d>[Chinese] …</d>`，或台詞太長；5 秒影片以一到兩句短句為宜 |
| 配音失敗訊息含「無法連線到 Qwen3-TTS 服務」 | 配音服務沒開：重新執行 `start.ps1`；若從沒裝過，先執行 `localStack\tts\setup.ps1` |
| 配音服務視窗一閃就關，直接執行顯示 `No Python at …` | 虛擬環境指向的 Python 不存在。`setup.ps1` 現在把 Python 裝在 `data\localStack\qwenTts\python\`；舊環境可在 `Toonflow-app` 資料夾執行 `$env:UV_PYTHON_INSTALL_DIR="$PWD\data\localStack\qwenTts\python"; uv python install 3.12.11`，再把 `data\localStack\qwenTts\venv\pyvenv.cfg` 的 `home` 改成那個資料夾（不用重新下載套件與模型）。第二台電腦 2026-12-08 照此修好，預設音色實測正常 |
| 配音念出了括號裡的說明 | 文字框只放要念的字，語氣寫在「語氣指示」 |
| 「複製聲音」不像 | 參考音訊換成 3–10 秒、只有一個人說話的乾淨片段，並填入逐字稿 |
| 純音樂卻出現人聲 | 描述裡加上 `instrumental, no vocals`，歌詞欄保持空白 |
| 配樂混進影片後幾乎聽不到 | 「加入配音或配樂」改用「正常音量」，或在「微調參數」把音量調到 150–200%；H3 原聲很大聲 |
| 音樂選了 WAV 卻得到 FLAC | 正常：ComfyUI 沒有 WAV 存檔節點，FLAC 是無損格式，可直接用 |
| 圖片生成失敗：「不支援參考圖」或「不支援遮罩」 | Z-Image Turbo 只能文字生圖，要用參考圖請改選 Qwen-Image-Edit-2511 或 FLUX 3 Image Klein；本機三個圖片模型都不支援局部重繪的遮罩 |
| Qwen 生成失敗：「需要至少 1 張參考圖」 | Qwen-Image-Edit 是編輯模型，一定要連參考圖；純文字生圖用 Z-Image 或 FLUX 3 Klein |
| 多角度 LoRA 轉出來的視角不對 | 提示詞只寫視角那一串英文（見「參考圖編輯」），不要加其他描述 |
| 圖片裡的中文字寫錯 | Z-Image 偶爾會寫錯中文字；字少一點、換種子重生，或之後用剪輯工具加字 |
| Agent 說沒有 `imageTo3d` 工具 | 確認 `data\tools\local3d.tool.js` 存在，設定 → 工具裡「本機 3D（TRELLIS.2）」有啟用，再開一個新對話 |
| 3D 模型缺一塊或黏到背景 | 換一張背景單純、主體完整不被裁切的圖；人物用全身站姿 |
| 匯入白模預演時說超過 50 MB | `imageTo3d` 的 `faces` 調低或 `textureSize` 改 1024 |

## 七、後續可擴充（尚未實作）

- **3D 角色動作**：TRELLIS.2 產生的是靜態模型；要讓角色在白模預演裡做動作，需要另外綁骨架。

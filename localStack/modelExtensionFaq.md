# 本機模型擴充問答

整理日期：2026-12-02。內容依當時的 `localStack/providers/comfyuiLocal.ts` 與 ComfyUI 模型資料夾（`D:\ComfyUI_windows_portable_Video\ComfyUI\models`）。

**重點：** 目前 Toonflow 不能直接選 LoRA、不能用參考圖，也不能直接讀 ComfyUI 存的 JSON。這三件事都要改 `comfyuiLocal.ts` 才做得到。

---

## 1. 怎麼加新的圖片或影片模型？

分兩邊做。

### ComfyUI 這邊

1. 下載模型檔，放到 `ComfyUI\models` 下對應的資料夾：

   | 檔案 | 資料夾 |
   | --- | --- |
   | 主模型 | `diffusion_models` |
   | 文字編碼器 | `text_encoders` |
   | VAE | `vae` |
   | LoRA | `loras` |

2. 用 ComfyUI 的官方範本（工作流 → 瀏覽範本）先跑通。4090 只有 24 GB 顯存，優先選 fp8、int8 或 GGUF 版本。
3. 從選單「匯出 (API)」存成 JSON。

### Toonflow 這邊

改 `localStack/providers/comfyuiLocal.ts`：

1. 在 `models` 陣列加一筆：
   - 圖片要寫 `imageSizes`、`imageRatios`。
   - 影片要寫 `mode`、`durationResolutionMap`。
2. 在檔名表（`imageFiles`、`musicFiles` 那類）加上模型檔名。
3. 照 API JSON 寫一個工作流產生函式。圖片已經依模型分支（`buildImageGraph`、`buildQwenEditGraph`、`buildFluxKleinGraph`），新模型照這幾個函式再加一個，並在 `generateImage` 裡分派。ComfyUI 官方範本在 `python_embeded\Lib\site-packages\comfyui_workflow_templates_json\templates\`，可以直接讀節點與參數。
4. 同步到 Toonflow（或到「設定 → 媒體模型」貼上新程式碼）：

   ```powershell
   Copy-Item localStack\providers\comfyuiLocal.ts data\providers\comfyuiLocal.ts -Force
   ```

5. 更新 `localStack/skills/localModels/SKILL.md`，再複製到 `data/skills/localModels/`，讓 Agent 知道有新模型可選。

---

## 2. 怎麼加或挑 LoRA？

### 目前狀況

裝了三個 LoRA，都寫死在程式裡：H3 Turbo 的 8 步 LoRA、Qwen-Image-Edit 的 Lightning 4 步 LoRA，以及 Qwen 的多角度 LoRA（模型設定裡有開關）。介面上沒有地方選其他 LoRA。

### 怎麼挑

- **LoRA 一定要配對應的主模型。**
  - 圖片要找 Z-Image Turbo 的 LoRA（在 Civitai 篩選 Base Model）。SDXL 和 Flux 的 LoRA 都不能用。
  - H3 影片的 LoRA 目前很少。
- 看觸發詞、範例圖、授權和下載數。
- 想讓同一個角色長得一樣，最穩的做法是用 ai-toolkit 之類的工具自己訓練一個角色 LoRA。

### 怎麼用

1. 檔案放進 `ComfyUI\models\loras`。
2. 在 ComfyUI 先試出效果：
   - 在 `UNETLoader` 後面接 `LoraLoaderModelOnly`。
   - 強度大約 0.6–1.0。
   - 提示詞加上觸發詞。
3. 要在 Toonflow 用，要改 provider：
   - 加兩個設定欄位：「LoRA 檔名」和「強度」。
   - 在工作流裡插入同一個 `LoraLoaderModelOnly` 節點。

   這是一個小改動，目前還沒做。

---

## 3. 哪些模型能用頭部和衣著當參考？

### 已經裝好（2026-12-13）

- **Qwen-Image-Edit-2511**（1–3 張參考圖）和 **FLUX 3 Image Klein**（0–10 張）都已經接進 Toonflow，用法見 `readme.md` 第三節「參考圖編輯」。
- 實測：Z-Image 生的頭部特寫加衣著平鋪圖，Qwen 23 秒組合成全身圖，臉、髮型、服裝細節（銅鑰匙、腰帶）都保留；三視圖 21 秒；多角度 LoRA 轉背面、側面各約 15 秒。
- **Z-Image Turbo** 仍然只能文字生圖；**MiniMax-H3** 仍然只接受首幀和尾幀。

### 當初比較過的本機模型

### 可以考慮的本機模型

| 類型 | 模型 | 說明 |
| --- | --- | --- |
| 圖片 | **Qwen-Image-Edit-2511** | 一次可給 1–3 張參考圖。有人用「角色圖＋衣服圖」換裝，角色一致性高。ComfyUI 原生支援，有官方範本，4090 跑得動。**已安裝** |
| 圖片 | FLUX 3 Image Klein | 5.6B，最多 10 張參考圖，int8 版只要 5.8 GB。**已安裝** |
| 圖片 | FLUX.2 dev | 官方說最多可給 10 張參考圖。模型很大，4090 要把部分模型放到記憶體才跑得動，速度較慢 |
| 影片 | Phantom-Wan 14B | 最多 4 張參考圖。要先裝 Kijai 的 WanVideoWrapper 自訂節點。底層是 Wan 2.1，沒有聲音 |
| 影片 | Wan2.1 VACE（含 Phantom 混合版） | 社群提供的工作流，品質沒有正式文件可以確認 |

### 建議做法

1. 頭部圖＋衣著圖 → Qwen-Image-Edit-2511，合成一張角色全身圖。
2. 把全身圖當 H3 的首幀 → 產生影片。

這樣能沿用現在的 H3 影片和配音。Toonflow 的圖片節點本來就能接參考圖，所以只改了 provider。

---

## 4. 能不能用自己在 ComfyUI 編好的工作流？

可以，但不能把 JSON 直接丟進 Toonflow，一定要有一個 provider（`.ts`）幫它換參數。原因有三個：

- Toonflow 要知道提示詞、種子、尺寸、參考圖各在哪個節點。
- 輸出要改到專案子資料夾（`toonflow/<專案>/`）。
- provider 的執行環境不能讀本機檔案。

另外，一定要用「匯出 (API)」的格式。ComfyUI 平常存檔的格式（有 `nodes`、`links` 的那種）不能直接送去生成。API 格式以節點 id 為鍵，每個節點有 `class_type` 和 `inputs`；可參考 `localStack/workflows/` 裡的檔案。

### 三種做法

1. **交給 Claude 寫：** 把 API 格式的 JSON 給 Claude，把它加成 `comfyuiLocal.ts` 裡的一個新模型。
2. **用上游內建的接入提示詞：**
   - Toonflow 的媒體模型設定裡有一段給 AI 用的提示詞（程式在 `apps/web/src/components/settings/panels/mediaModel/providerPrompt.ts`）。
   - 把它和你的 JSON 一起交給 AI，它會產出 `.ts`。
   - 到「設定 → 媒體模型 → 新增供應商 → 自訂供應商」匯入。
3. **做一個通用的「自訂工作流」模型（推薦，尚未實作）：**
   - 在 ComfyUI 把關鍵節點改名，例如 `toonflow提示詞`、`toonflow種子`、`toonflow參考圖1`、`toonflow輸出`。
   - 匯出 API JSON，貼進 Toonflow 的設定欄位。
   - provider 會依節點名稱自動填入參數。
   - 以後換工作流只要重新貼 JSON，不用再改程式。
   - 限制：provider 不能讀檔，所以 JSON 要貼在設定裡。

---

## 參考資料

- [Qwen-Image-Edit-2511（Comfy 文件）](https://docs.comfy.org/tutorials/image/qwen/qwen-image-edit-2511)
- [用 Qwen Image Edit 2511 換裝（NextDiffusion）](https://www.nextdiffusion.ai/tutorials/consistent-outfit-changes-with-multi-qwen-image-edit-2511-in-comfyui)
- [Character consistency in ComfyUI（Earngenix）](https://www.earngenix.com/tutorials/character-consistency-comfyui)
- [三張參考圖的瑕疵討論（Hugging Face）](https://discuss.huggingface.co/t/multi-image-edit-3-refs-artifacts-at-true-cfg-fine-on-lightning-reference-content-dependent/175726)
- [FLUX.2 dev（Comfy 文件）](https://docs.comfy.org/tutorials/flux/flux-2-dev)
- [BFL 角色一致性指南](https://docs.bfl.ai/guides/usecases_editing_character_consistency)
- [wizdroid ComfyUI 工作流](https://huggingface.co/wizdroid/comfyui-workflows)
- [Phantom（GitHub）](https://github.com/ai-tools/Phantom)
- [Phantom 論文](https://arxiv.org/html/2502.11079v2)
- [Phantom（ComfyUI Wiki）](https://comfyui-wiki.com/en/models/wan/phantom)
- [Phantom VACE 工作流](https://huggingface.co/Inner-Reflections/Wan2.1_VACE_Phantom/blob/main/Workflows/Phantom_VACE_Basic_Workflow.json)

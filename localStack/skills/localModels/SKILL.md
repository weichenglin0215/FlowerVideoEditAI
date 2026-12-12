---
name: localModels
description: 本機環境可用的模型與預設選擇（Ollama 語言模型、Z-Image／Qwen-Image-Edit／FLUX 3 Klein 圖片、MiniMax-H3 影片、音樂、配音）。開新專案、向使用者確認模型與畫幅偏好、選圖片或影片模型與解析度、使用 askUser 提問時使用。
metadata:
  version: "1.1.0"
  displayName: 本機模型選擇
  author: localStack
---

# 本機模型選擇

這個環境**沒有 ToonFlow 雲端供應商**，也沒有「全能圖片」與 Seedance。其他技能或偏好文件寫的「ToonFlow 最新全能圖片、最新 Seedance」在這裡都不適用，不要把它們放進選項或寫進專案的 `AGENTS.md`。

## 可用模型

| 用途 | 供應商／模型 | 預設與取捨 |
| --- | --- | --- |
| 圖片 | `comfyuiLocal` / `zImageTurbo`（Z-Image Turbo） | 文字生圖的預設；尺寸 `1K` 當預設，要大圖或細節再用 `2K`；不能接參考圖 |
| 圖片（參考圖） | `comfyuiLocal` / `qwenImageEdit2511`（Qwen-Image-Edit-2511） | 有參考圖時的預設（1–3 張）：組合角色、換姿勢、三視圖、多角度；寫法見 localImage3d 技能 |
| 圖片（多參考圖） | `comfyuiLocal` / `flux3Klein`（FLUX 3 Image Klein） | 參考圖超過 3 張或要寫實照片風格時用（0–10 張） |
| 影片 | `comfyuiLocal` / `minimaxH3Turbo`（8 步，快） | 預設用它；解析度預設 `480p`，定稿再用 `768p`；時長 4–15 秒 |
| 影片（高品質） | `comfyuiLocal` / `minimaxH3`（20 步，約慢 2 倍以上） | 只有使用者明確要求更好的畫質時才用 |
| 音樂 | `comfyuiLocal` / `aceStep15Turbo`、`minimaxMusic3` | 見 localAudio 技能 |
| 配音 | `qwenTtsLocal` | 見 localAudio 技能 |
| 語言 | Ollama：顯存 24 GB 的電腦用 Qwen3.8 27B（`qwen3.8:27b`），顯存 16 GB 的電腦以 `gemma4:12b` 為主 | 用供應商清單裡排第一的那一個；使用者可在對話的模型選單改成其他本機模型 |

影片的解析度與時長在影片節點的「輸出設定」選單（摘要列顯示「比例 · 解析度 · 秒數」）；H3 解析度只有 `480p` 與 `768p`。

## 向使用者確認偏好時

- 模型選項只列上表有的，標明建議值；不要列雲端模型，也不要加「其他（請說明）」去引導使用者找不存在的模型。
- 呼叫 `askUser` 時，**頂層 `question` 一定要寫**（問題或整組問題的說明），即使已經有 `fields`；少了它整張表單會驗證失敗。
- 每次只做使用者這次要求的事。

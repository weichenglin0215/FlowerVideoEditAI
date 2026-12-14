---
name: localCanvas
description: 在畫布上建立節點、填內容、連線的逐步教學（本機模型版）。使用者要求建立工作流、建節點、串聯節點、在畫布上做劇本＋角色圖＋影片時，先讀本技能再呼叫任何畫布工具。
metadata:
  version: "1.0.0"
  displayName: 本機畫布快速上手
  author: localStack
---

# 本機畫布快速上手

照順序做。每呼叫一次工具就看回傳結果，再做下一步。

## 必守規則

1. **省略 `canvasId`**，工具就會操作目前開著的畫布。一定要指定時，原樣複製工具回傳的值：檔名是簡體 `画布1.json`，不可改寫成「畫布1.json」。
2. 節點 ID 一律用 `addNode` 回傳的值，不可自己編。
3. 參數只能用本文件列出的欄位，多一個欄位就會失敗。
4. 說「接下來我要做某事」就要在同一輪呼叫工具，不可只講不做。
5. 一次只呼叫一個工具。`setText` 的內容控制在 800 字以內，太長會讓參數 JSON 被截斷。
6. 劇本文字節點**不要連線**到圖片或影片節點，否則整份劇本會被塞進生成提示詞。
7. 涉及內衣、泳裝、身材或曖昧情節的人物，必須是成年人，提示詞寫明年齡（例如 a 22-year-old adult woman）。使用者寫「學生」時當作大學生。不可寫 teenage、schoolgirl 之類的字。

## 節點類型與端口

| type | 用途 | 輸入端口 | 輸出端口 |
| --- | --- | --- | --- |
| `remote-textNode` | 劇本、字幕 | `in` | `text` |
| `remote-imageGenerationNode` | 生成圖片 | `in` | `image` |
| `remote-videoGenerationNode` | 生成影片 | `in` | `video` |
| `remote-audioGenerationNode` | 配音、音樂 | 先用 getCanvasNodes 查 | 先用 getCanvasNodes 查 |

查端口：`getCanvasNodes` `{"nodeIds":["節點ID"],"fields":["ports"]}`（沒有 `ports: true` 這種寫法）。

## 標準流程：劇本 → 角色參考圖 → 影片

### 步驟 1：建三個節點

`addNode`，呼叫三次，記下每次回傳的 `node.id`：

```json
{"type":"remote-textNode","position":{"x":0,"y":0},"label":"劇本"}
{"type":"remote-imageGenerationNode","position":{"x":650,"y":0},"label":"角色參考圖"}
{"type":"remote-videoGenerationNode","position":{"x":1350,"y":0},"label":"影片"}
```

### 步驟 2：寫劇本

`nodeTools`：

```json
{"nodeId":"劇本節點ID","name":"node:setText","args":{"text":"劇本內容"}}
```

### 步驟 3：設定圖片節點（兩次 `nodeTools`）

```json
{"nodeId":"圖片節點ID","name":"node:setConfig","args":{"providerId":"comfyuiLocal","modelId":"zImageTurbo","size":"1K","ratio":"16:9"}}
{"nodeId":"圖片節點ID","name":"node:setPrompt","args":{"prompt":"英文畫面描述：人物年齡與外觀、服裝、場景、光線、鏡頭"}}
```

`setConfig` 不收 `prompt`，提示詞一定用 `setPrompt` 另外寫。直式影片把 `ratio` 改成 `"9:16"`，圖片和影片要一樣。

### 步驟 4：連線（要在設定影片節點之前）

`connectNodes`：

```json
{"connections":[{"source":"圖片節點ID","sourceHandle":"image","target":"影片節點ID","targetHandle":"in"}]}
```

### 步驟 5：設定影片節點（兩次 `nodeTools`）

```json
{"nodeId":"影片節點ID","name":"node:setConfig","args":{"providerId":"comfyuiLocal","modelId":"minimaxH3Turbo","duration":10,"resolution":"480p","ratio":"16:9","mode":"endFrameOptional","generateAudio":true}}
{"nodeId":"影片節點ID","name":"node:setPrompt","args":{"prompt":"見下面格式"}}
```

`mode: "endFrameOptional"` 表示把連進來的圖當首幀。`resolution` 可用 `480p` 或 `768p`。

使用者沒要求人物或台詞時，不要自己加；沒有台詞就整句 `(S1) says` 省略。影片提示詞固定用這個英文格式，只有台詞用繁體中文放在 `<d>[Chinese] …</d>` 裡：

```text
integrated_multimodal_description: [Shot 1] Live-action, cinematic, <運鏡>. <場景、人物、動作>. The woman with a soft voice (S1) says: <d>[Chinese] 台詞</d> <之後的動作、笑聲>.

overall_soundscape: <環境音、音效、笑聲>

non_diegetic_music: <配樂描述>
```

### 步驟 6：整理畫面，詢問是否生成

呼叫 `fitCanvas` `{}`，告訴使用者節點已建好，問要不要開始生成。**使用者同意前不可呼叫生成函數。**

### 步驟 7：生成（使用者同意後）

1. `nodeTools` `{"nodeId":"圖片節點ID","name":"node:generateImage","args":{}}`
2. `nodeTools` `{"nodeId":"圖片節點ID","name":"node:getGenerationStatus","args":{}}`，確認圖片完成。
3. 圖片完成後才呼叫影片節點的 `node:generateVideo`，`args` 同樣是 `{}`。影片要數分鐘，告訴使用者正在生成即可。

## 修改已有的節點

使用者要求「重寫提示詞」時，不要只貼在聊天裡：用 `findCanvasNodes` 找到節點，再呼叫 `node:setPrompt` 寫進去。

## 遇到錯誤

| 錯誤 | 原因與處理 |
| --- | --- |
| `Request failed with status code 404` | `canvasId` 寫錯。拿掉 `canvasId` 重試 |
| `must not have additional properties` | 多傳了欄位，對照本文件 |
| `unexpected end of JSON input` | 內容太長，縮短後重試 |
| 模式不受支持 | 先完成步驟 4 的連線，再設定 `mode` |

更完整的工具說明在 `canvas` 技能。

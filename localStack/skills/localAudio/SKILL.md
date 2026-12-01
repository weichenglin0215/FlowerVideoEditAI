---
name: localAudio
description: 本機配音與配樂流程（Qwen3-TTS 配音；ACE-Step 1.5、MiniMax Music3 音樂）。要用音訊生成節點產生旁白或角色配音、背景音樂或歌曲，撰寫音樂描述，或把配音、配樂合進影片時使用。
metadata:
  version: "1.0.0"
  displayName: 本機配音與配樂
  author: localStack
---

# 本機配音與配樂

所有模型都在使用者的電腦上執行，透過畫布上的「音訊生成」節點使用。操作節點時用 `node:getConfig` 查可用模型與欄位，`node:setConfig` 設定模型與 `other` 欄位，`node:setPrompt` 寫入文字框，`node:generateAudio` 生成，再用生成狀態確認結果。

## 一、選模型

| 用途 | 模型（providerId / modelId） | 文字框（prompt）放什麼 | `other` 欄位 |
| --- | --- | --- | --- |
| 旁白、角色台詞（現成音色） | `qwenTtsLocal` / `qwenTtsPreset` | 要念的文字 | `speaker`：音色；`instruct`：語氣指示，可留空 |
| 用文字描述創造新聲音 | `qwenTtsLocal` / `qwenTtsDesign` | 要念的文字 | `voiceDescription`：聲音描述（必填） |
| 跟影片裡的角色同一個聲音 | `qwenTtsLocal` / `qwenTtsClone` | 要念的文字 | `refText`：參考音訊的逐字稿；節點必須連接一個參考音訊 |
| 背景音樂（快） | `comfyuiLocal` / `aceStep15Turbo` | 音樂描述 | `duration` 秒數、`lyrics`（留空為純音樂）、`bpm`、`keyscale`、`seed` |
| 背景音樂或完整歌曲（較慢、較講究結構） | `comfyuiLocal` / `minimaxMusic3` | 音樂描述 | `duration`、`lyrics`、`seed` |

預設音色：`Serena` 溫柔年輕女聲、`Vivian` 明亮年輕女聲、`Uncle_Fu` 低沉成熟男聲、`Dylan` 北京青年男聲、`Eric` 成都男聲（中文）；`Ryan`、`Aiden`（英文）；`Ono_Anna`（日文）；`Sohee`（韓文）。

生成設定的語種選「中文」；格式只用 WAV 或 MP3（音樂選 WAV 時會輸出無損 FLAC）。

## 二、配音的寫法

- 文字框只放要念出來的字，照劇本台詞原文；不要放「（輕聲）」這類括號說明，括號內容也會被念出來。語氣、情緒寫在 `instruct`，例如「用溫柔而遲疑的語氣說」。
- 一個節點念一句或一小段；長篇旁白分成多個節點生成，再依序拼接。
- 複製聲音：參考音訊用 3–10 秒、只有一個人說話、背景乾淨的片段，例如 H3 影片「擷取聲音」得到的音訊節點。`refText` 填這段參考音訊實際說的話（可用校正後的對白字幕文字），留空時只模仿音色、相似度較低。

## 三、音樂描述的寫法

- **ACE-Step**：英文標籤，用逗號分隔：曲風、情緒、主要樂器、速度與質感。純音樂加上 `instrumental`。
  例：`cinematic piano, soft strings, melancholic, warm, gentle rain ambience, slow tempo, instrumental`
- **MiniMax Music3**：英文分三段：`Global Metadata:`（曲風、BPM、調性、整體情緒）→ `Vocal Details:`（純音樂寫 `Instrumental, no vocals.`）→ `Arrangement:`（樂器與段落的起伏變化）。
- 長度設成和畫面一樣長或稍長；合進影片時會自動循環並裁到影片長度。
- 要唱歌時才填 `lyrics`，用 `[verse]`、`[chorus]` 標段落；歌詞語言跟生成設定的語種一致。

## 四、合進影片（使用者在畫布上操作）

下列步驟由節點工具執行，Agent 不能代為按下，需要時把步驟告訴使用者：

1. 每個鏡頭先各自處理：要換成配音的鏡頭，點選影片節點 → 工具列「更多」→「聲音」→「加入配音或配樂」→ 選配音，選「取代原聲」（旁白要疊在原聲上則選「與原聲混合」）；要字幕的鏡頭照「本機對白與字幕」技能加字幕。字幕時間是以單一鏡頭計算，所以要在拼接前加。
2. 接成一支：點選第一個影片節點 →「更多」→「剪輯」→「拼接影片」，依播放順序加入其他鏡頭。
3. 最後加配樂：點選拼接好的影片節點 →「更多」→「聲音」→「加入配音或配樂」→「與原聲混合」→ 預設選「正常音量」，在「畫布素材」選配樂。H3 影片的原聲很大聲（約 −10 LUFS），生成的配樂常在 −20～−28 LUFS，「輕聲配樂」（25%）幾乎聽不到；正常音量仍太小時，到「微調參數」把音量調到 150–200%（工具內建防爆音限制器）。

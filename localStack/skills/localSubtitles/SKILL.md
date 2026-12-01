---
name: localSubtitles
description: 本機影片（ComfyUI MiniMax-H3）的對白與字幕流程。要替本機 H3 影片模型撰寫含台詞的提示詞、避免台詞被畫成畫面文字，或要依劇本校正「將語音轉為字幕」（本機 Whisper）產生的對白字幕時使用。
metadata:
  version: "1.0.0"
  displayName: 本機對白與字幕
  author: localStack
---

# 本機對白與字幕

本技能分成兩件獨立的事，只做使用者當下要求的那一件：

- 寫 H3 提示詞（第一節）：寫完後照使用者原本的要求繼續，例如要求生成就呼叫影片節點的生成函數，並用生成狀態查詢確認結果；不要自行跳到字幕步驟。
- 做字幕（第二、三節）：只有使用者要求字幕、或要求校正 SRT 時才進行。影片是否已生成，以節點的生成狀態或工作區實際檔案為準，不可推測。

## 一、撰寫 H3 影片提示詞

使用「本機 ComfyUI（MiniMax-H3）」的影片模型時，提示詞必須用下面的英文結構。用中文敘述、台詞放在「」裡時，H3 常常不念台詞，或把台詞畫成畫面上的字。

```text
integrated_multimodal_description: [Shot 1] Live-action, cinematic, <鏡頭景別與運鏡>. <場景、光線、人物外觀與動作>. The <說話者身分與聲音特徵> (S1) says calmly: <d>[Chinese] 台詞原文</d> <說完後的動作或表情>.

overall_soundscape: <1–4 句英文：環境音、動作聲，不寫對白>

non_diegetic_music: <英文描述配樂；不要配樂就寫 None>
```

規則：

- 欄位與描述一律英文；只有 `<d>[Chinese] …</d>` 裡面放劇本台詞原文（繁體中文），逐字照抄，不翻譯、不改寫。
- 說話者第一次出現時，在 `<d>` 前寫清楚身分與聲音（年齡、性別、音色、語速），並給固定代號 `(S1)`、`(S2)`；之後沿用同一代號。
- 旁白寫成 `The man (S1) says in an off-screen voiceover: <d>[Chinese] …</d> while his lips remain completely closed.`
- 英文雙引號 `"…"` 表示畫面上看得到的文字（招牌、標語）。台詞絕對不要放進雙引號，也不要寫 subtitle、caption。
- 5 秒影片最多一到兩句短台詞；台詞太長會念太快或被截斷。
- 首幀模式時，先描述首幀圖裡已有的人物、服裝與場景，再寫動作與台詞，保持人物外觀一致。

範例（劇本台詞：店主，平靜：「這是送給你的花……卡片上，沒寫名字。」）：

```text
integrated_multimodal_description: [Shot 1] Live-action, cinematic, a medium shot inside a small flower shop on a rainy evening. Warm amber lamps make the colorful petals glow. A middle-aged shop owner with a calm, low voice (S1) lifts a bouquet still beaded with water from the flower rack and gently hands it to a young woman standing at the counter. The shop owner (S1) says calmly: <d>[Chinese] 這是送給你的花……卡片上，沒寫名字。</d> The young woman looks down at the bouquet in quiet surprise.

overall_soundscape: Steady rain patters against the shop window, with soft rustling of wrapping paper as the bouquet changes hands.

non_diegetic_music: A gentle, sparse piano melody plays softly in the background.
```

## 二、字幕流程中使用者在畫布上的操作

完整流程：H3 生成有聲影片 → 使用者「將語音轉為字幕」（本機 Whisper）得到「對白字幕」文字節點 → Agent 依劇本校正錯字 → 使用者「加入字幕」燒進畫面。下列步驟由節點工具執行，Agent 不能代為按下，使用者要做字幕時再把步驟告訴使用者：

1. 點選影片節點，工具列按「擷取聲音」，得到新的音訊節點。
2. 點選音訊節點，工具列「更多」→「人聲與字幕」→「將語音轉為字幕」→「中文」，產生「對白字幕」文字節點（內容是 SRT）。不要用工具列上的「語音轉文字」，那是瀏覽器的語音辨識，不是本機 Whisper。
3. 請 Agent 依第三節校正「對白字幕」節點。
4. 點選影片節點，工具列「更多」→「字幕」→「加入字幕」→「畫布素材」，選「對白字幕.srt」，按「加入字幕」，會產生燒好字幕的新影片節點。

## 三、依劇本校正字幕

使用者要求校正字幕時：

1. 取得要校正的 SRT：
   - 畫布上的「對白字幕」文字節點：用 `findCanvasNodes` 找到節點，`getCanvasNodes` 讀取它的 `outputs`（文字輸出就是 SRT）。
   - 工作區裡的 `.srt` 檔：用檔案工具讀取。
2. 讀取劇本（通常是工作區根目錄的 `劇本.md`；使用者另外指定台詞時以指定的為準），找出這段影片對應的台詞。
3. 逐段校正，規則如下：
   - 每段只能把「讀音相同或相近」的錯字改成劇本用字。不可把別段的文字搬進來，不可補上這段沒念到的字句。
   - 一律輸出繁體中文；標點依劇本補上，但不可超出這段實際念到的範圍。
   - 讀音和劇本任何台詞都不像的段落（例如「(拍攝)」「謝謝觀看」「字幕由…提供」這類雜訊）整段刪除，並重新編號。
   - 時間碼一律不動。
4. 寫回結果：
   - 來源是「對白字幕」節點：用該節點的 `setText` 節點函數寫入校正後的完整 SRT，這樣「加入字幕」直接從「畫布素材」選這個節點即可。
   - 來源是 `.srt` 檔：寫成同一資料夾的新檔 `corrected.srt`，不要覆蓋原檔。
   - 所有段落都被刪除時不要寫入，直接告訴使用者這段影片沒有可用的對白。
5. 列出每段校正前後的文字給使用者確認。

範例：

```text
劇本台詞：「今天的雨，下得真久。」

辨識結果：
1
00:00:00,000 --> 00:00:01,500
今天的語

2
00:00:01,500 --> 00:00:03,000
下的真酒

3
00:00:03,000 --> 00:00:04,000
(音樂)

校正後：
1
00:00:00,000 --> 00:00:01,500
今天的雨，

2
00:00:01,500 --> 00:00:03,000
下得真久。
```

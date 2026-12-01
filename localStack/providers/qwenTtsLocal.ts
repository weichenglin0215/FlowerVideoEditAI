// 本機配音（Qwen3-TTS）媒體供應商：呼叫 localStack/tts/qwenTtsServer.py。
// 安裝方式見 localStack/readme.md；此檔案只在本專案（FlowerVideoEditAI）的 main 分支維護，不修改上游原始碼。
// 執行環境是 Toonflow 的供應商沙箱：不能 import，也沒有 FormData、crypto、process。

type MediaInput =
  | { type: "url"; url: string; mimeType?: string; name?: string }
  | { type: "base64"; data: string; mimeType: string; name?: string }
  | { type: "binary"; data: Uint8Array; mimeType: string; name?: string };

type AudioRequest = {
  model: string;
  text?: string;
  prompt?: string;
  audios?: (MediaInput & { text?: string })[];
  images?: MediaInput[];
  language?: string;
  format?: string;
  sampleRate?: number;
  other?: Record<string, unknown>;
};

type Config = { serverUrl: string; ollamaUrl: string };

type Context = {
  config: Config;
  signal?: AbortSignal;
  tool: {
    fetch: typeof fetch;
    audio: { convert(input: Uint8Array, options: { format: "wav" | "mp3"; sampleRate?: number }): Promise<{ data: Uint8Array; mimeType: string }> };
  };
};

type MediaAsset = { mediaType: "audio"; type: "binary"; data: Uint8Array; mimeType: string };

const modes: Record<string, "preset" | "design" | "clone"> = { qwenTtsPreset: "preset", qwenTtsDesign: "design", qwenTtsClone: "clone" };

function getBaseUrl(raw: unknown, label: string) {
  const text = String(raw ?? "").trim().replace(/\/+$/, "");
  if (!/^https?:\/\/[^\s/]+/i.test(text)) throw new Error(`${label}位址無效：${text || "（空白）"}`);
  return text;
}

async function readInput(ctx: Context, input: MediaInput, signal: AbortSignal) {
  if (input.type === "binary") return Buffer.from(input.data);
  if (input.type === "base64") return Buffer.from(input.data.replace(/^data:[^;,]+;base64,/, ""), "base64");
  const response = await ctx.tool.fetch(input.url, { signal });
  if (!response.ok) throw new Error(`讀取參考音訊失敗（HTTP ${response.status}）`);
  return Buffer.from(await response.arrayBuffer());
}

// 4090 只有 24 GB：Qwen3-TTS 約佔 5 GB，與已載入的 qwen3.8（約 18 GB）同時放不下，先請 Ollama 卸載。
async function releaseOllama(ctx: Context, signal: AbortSignal) {
  const raw = String(ctx.config.ollamaUrl ?? "").trim();
  if (!raw) return;
  const ollamaUrl = getBaseUrl(raw, "Ollama ");
  try {
    const ps = await ctx.tool.fetch(`${ollamaUrl}/api/ps`, { signal });
    if (!ps.ok) return;
    const { models } = await ps.json() as { models?: { name?: string; model?: string }[] };
    for (const item of models ?? []) {
      const model = item.model ?? item.name;
      if (model) await ctx.tool.fetch(`${ollamaUrl}/api/generate`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ model, keep_alive: 0 }), signal });
    }
  } catch (error) {
    if (signal.aborted) throw error;
  }
}

function wavSampleRate(data: Uint8Array) {
  return data.length > 28 ? Buffer.from(data).readUInt32LE(24) : 0;
}

export default {
  id: "qwenTtsLocal",
  label: "本機配音（Qwen3-TTS）",
  version: "1.0.0",
  readme: "透過本機的 Qwen3-TTS 服務（localStack/tts/qwenTtsServer.py）產生配音：預設音色、文字描述設計聲音、用一段參考音訊複製聲音。節點的文字框就是要念的內容。輸出 WAV（24 kHz）或 MP3。",
  rules: [
    { type: "input", field: "serverUrl", title: "Qwen3-TTS 服務位址", value: "http://127.0.0.1:8190" },
    { type: "input", field: "ollamaUrl", title: "Ollama 位址（生成前卸載語言模型；留空則不處理）", value: "http://127.0.0.1:11434" },
  ],
  models: [
    {
      id: "qwenTtsPreset",
      label: "Qwen3-TTS 預設音色（本機）",
      type: "audio",
      rules: [
        { type: "select", field: "speaker", title: "音色", value: "Serena", options: [
          { label: "Serena：溫柔的年輕女聲（中文）", value: "Serena" },
          { label: "Vivian：明亮、帶點個性的年輕女聲（中文）", value: "Vivian" },
          { label: "Uncle_Fu：低沉醇厚的成熟男聲（中文）", value: "Uncle_Fu" },
          { label: "Dylan：清朗的北京青年男聲（北京話）", value: "Dylan" },
          { label: "Eric：略帶沙啞的成都男聲（四川話）", value: "Eric" },
          { label: "Ryan：節奏感強的男聲（英文）", value: "Ryan" },
          { label: "Aiden：陽光的美式男聲（英文）", value: "Aiden" },
          { label: "Ono_Anna：俏皮的女聲（日文）", value: "Ono_Anna" },
          { label: "Sohee：溫暖的女聲（韓文）", value: "Sohee" },
        ] },
        { type: "input", field: "instruct", title: "語氣指示（可留空，例如：用溫柔而遲疑的語氣說）", value: "" },
      ],
    },
    {
      id: "qwenTtsDesign",
      label: "Qwen3-TTS 聲音設計（本機）",
      type: "audio",
      rules: [
        { type: "input", field: "voiceDescription", title: "聲音描述（例如：三十多歲的女性，聲音低沉沙啞，說話慢）", value: "", props: { type: "textarea", rows: 3 } },
      ],
    },
    {
      id: "qwenTtsClone",
      label: "Qwen3-TTS 複製聲音（本機，需連接一段參考音訊）",
      type: "audio",
      rules: [
        { type: "input", field: "refText", title: "參考音訊的逐字稿（建議填，留空時只模仿音色）", value: "", props: { type: "textarea", rows: 2 } },
      ],
    },
  ],
  async generateAudio(this: Context, request: AudioRequest): Promise<MediaAsset[]> {
    this.signal?.throwIfAborted();
    const mode = Object.hasOwn(modes, request.model) ? modes[request.model] : undefined;
    if (!mode) throw new Error(`未知的模型：${request.model}`);
    const text = String(request.text ?? request.prompt ?? "").trim();
    if (!text) throw new Error("請在節點輸入要念的文字");
    const format = request.format ?? "wav";
    if (format !== "wav" && format !== "mp3") throw new Error("本機配音只輸出 WAV 或 MP3，請在生成設定改選格式");
    if (request.images?.length) throw new Error("配音不使用參考圖片，請移除圖片連線");
    const reference = request.audios?.[0];
    if (mode === "clone" && !reference) throw new Error("「複製聲音」需要連接一個音訊節點當參考（3–10 秒的清楚人聲最好）");
    if (mode !== "clone" && reference) throw new Error("只有「複製聲音」模型使用參考音訊，請移除音訊連線或改用該模型");
    const serverUrl = getBaseUrl(this.config.serverUrl, "Qwen3-TTS 服務");
    const signal = AbortSignal.any([AbortSignal.timeout(10 * 60000), ...(this.signal ? [this.signal] : [])]);

    await releaseOllama(this, signal);
    const body = {
      mode, text, language: request.language ?? "zh-CN",
      speaker: request.other?.speaker,
      instruct: mode === "design" ? request.other?.voiceDescription : request.other?.instruct,
      refAudio: reference ? (await readInput(this, reference, signal)).toString("base64") : undefined,
      refText: reference?.text ?? request.other?.refText,
    };
    let response: Response;
    try {
      response = await this.tool.fetch(`${serverUrl}/tts`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal });
    } catch (error) {
      if (signal.aborted) throw error;
      throw new Error(`無法連線到 Qwen3-TTS 服務 ${serverUrl}，請確認已用 start.ps1 啟動`);
    }
    if (!response.ok) {
      const detail = await response.text();
      let message = detail;
      try { message = (JSON.parse(detail) as { error?: string }).error ?? detail; } catch { /* 保留原文 */ }
      throw new Error(`Qwen3-TTS 生成失敗（HTTP ${response.status}）：${message.slice(0, 500)}`);
    }
    const wav = new Uint8Array(await response.arrayBuffer());
    const sampleRate = request.sampleRate && request.sampleRate !== wavSampleRate(wav) ? request.sampleRate : undefined;
    if (format === "wav" && !sampleRate) return [{ mediaType: "audio", type: "binary", data: wav, mimeType: "audio/wav" }];
    const converted = await this.tool.audio.convert(wav, { format, ...(sampleRate ? { sampleRate } : {}) });
    return [{ mediaType: "audio", type: "binary", data: converted.data, mimeType: converted.mimeType }];
  },
};

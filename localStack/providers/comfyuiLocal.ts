// 本機 ComfyUI（MiniMax-H3）媒體供應商。
// 安裝方式見 localStack/readme.md；此檔案只在本專案的 local 分支維護，不修改上游原始碼。
// 執行環境是 Toonflow 的供應商沙箱：不能 import，也沒有 FormData、crypto、process。

type MediaInput =
  | { type: "url"; url: string; mimeType?: string; name?: string }
  | { type: "base64"; data: string; mimeType: string; name?: string }
  | { type: "binary"; data: Uint8Array; mimeType: string; name?: string };

type VideoRequest = {
  model: string;
  prompt: string;
  mode?: unknown;
  images?: MediaInput[];
  videos?: MediaInput[];
  audios?: MediaInput[];
  firstFrame?: MediaInput;
  lastFrame?: MediaInput;
  duration?: number;
  ratio?: string;
  resolution?: string;
  generateAudio?: boolean;
  watermark?: boolean;
  other?: Record<string, unknown>;
};

type Config = {
  comfyUrl: string;
  ollamaUrl: string;
  unetName: string;
  clipName: string;
  videoVae: string;
  audioVae: string;
  turboLora: string;
  freeAfter: boolean;
  timeoutMinutes: number;
};

type TaskData = { promptId: string; model: string; deadline: number };

type Context = {
  config: Config;
  signal?: AbortSignal;
  saveTaskData?: (data: TaskData) => Promise<void>;
  /** 宿主未公開型別的原始 fetch，不綁定生成請求的取消訊號；只用於取消後通知 ComfyUI。 */
  queryFetch?: typeof fetch;
  tool: { fetch: typeof fetch; hash: (data: Uint8Array | string) => number | bigint };
};

type MediaAsset = { mediaType: "video"; type: "binary"; data: Uint8Array; mimeType: string };

type GraphNode = { class_type: string; inputs: Record<string, unknown> };

const modelSteps: Record<string, { steps: number; turbo: boolean }> = {
  minimaxH3Turbo: { steps: 8, turbo: true },
  minimaxH3: { steps: 20, turbo: false },
};

// H3 原生畫布短邊 768、長邊上限 1344，邊長為 32 的倍數；480p 對應官方範本的 0.4MP 預設（16:9 = 864x480）。
const shortEdges: Record<string, number> = { "480p": 480, "768p": 768 };
const ratios = ["16:9", "9:16", "1:1", "4:3", "3:4"];

function getBaseUrl(raw: unknown, label: string) {
  const text = String(raw ?? "").trim().replace(/\/+$/, "");
  if (!/^https?:\/\/[^\s/]+/i.test(text)) throw new Error(`${label}位址無效：${text || "（空白）"}`);
  return text;
}

function getSize(resolution: string, ratio: string) {
  const shortEdge = shortEdges[resolution];
  if (!shortEdge) throw new Error(`不支援的解析度：${resolution}，可用 480p 或 768p`);
  if (!ratios.includes(ratio)) throw new Error(`不支援的比例：${ratio}`);
  const [w, h] = ratio.split(":").map(Number) as [number, number];
  // 768p 16:9 算出 1376，超過 H3 畫布上限，夾回官方的 1344x768；480p 16:9 為 864x480。
  const long = Math.min(1344, Math.round(shortEdge * Math.max(w, h) / Math.min(w, h) / 32) * 32);
  return w >= h ? { width: long, height: shortEdge } : { width: shortEdge, height: long };
}

// 與官方範本的 ComfyMathExpression 相同：24 fps，幀數落在 17k+5 的格點上（5 秒 = 124 幀）。
function getLength(seconds: number) {
  const frames = Math.max(5, Math.round(seconds * 24));
  return frames + (((5 - (frames % 17)) % 17) + 17) % 17;
}

function wait(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason ?? new Error("已取消"));
    const onAbort = () => { clearTimeout(timer); reject(signal!.reason ?? new Error("已取消")); };
    const timer = setTimeout(() => { signal?.removeEventListener("abort", onAbort); resolve(); }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function describeComfyError(data: unknown): string {
  if (!data || typeof data !== "object") return "";
  const value = data as { error?: { message?: string; details?: string }; node_errors?: Record<string, { class_type?: string; errors?: { message?: string; details?: string }[] }> };
  const lines: string[] = [];
  if (value.error?.message) lines.push(value.error.message + (value.error.details ? `：${value.error.details}` : ""));
  for (const [id, node] of Object.entries(value.node_errors ?? {})) {
    for (const item of node.errors ?? []) lines.push(`節點 ${id}（${node.class_type ?? "?"}）：${item.message ?? ""}${item.details ? ` ${item.details}` : ""}`);
  }
  return lines.join("\n");
}

async function requestJson(ctx: Context, url: string, init: RequestInit, action: string) {
  let response: Response;
  try { response = await ctx.tool.fetch(url, init); }
  catch (error) {
    if (ctx.signal?.aborted || (init.signal as AbortSignal | undefined)?.aborted) throw error;
    throw new Error(`${action}失敗：無法連線到 ${new URL(url).origin}，請確認服務已啟動`);
  }
  const text = await response.text();
  let data: unknown;
  try { data = text ? JSON.parse(text) : {}; } catch { data = undefined; }
  if (!response.ok) throw new Error(`${action}失敗（HTTP ${response.status}）${describeComfyError(data) ? "：\n" + describeComfyError(data) : text ? "：" + text.slice(0, 500) : ""}`);
  return data;
}

async function readInput(ctx: Context, input: MediaInput, signal: AbortSignal) {
  if (input.type === "binary") return { bytes: Buffer.from(input.data), mimeType: input.mimeType };
  if (input.type === "base64") {
    const match = /^data:([^;,]+);base64,/.exec(input.data);
    return { bytes: Buffer.from(match ? input.data.slice(match[0].length) : input.data, "base64"), mimeType: match?.[1] ?? input.mimeType };
  }
  const response = await ctx.tool.fetch(input.url, { signal });
  if (!response.ok) throw new Error(`讀取參考圖失敗（HTTP ${response.status}）`);
  return { bytes: Buffer.from(await response.arrayBuffer()), mimeType: input.mimeType ?? response.headers.get("content-type") ?? "image/png" };
}

// ComfyUI /upload/image 需要 multipart；沙箱沒有 FormData，手動組出請求本文。
async function uploadImage(ctx: Context, comfyUrl: string, input: MediaInput, signal: AbortSignal) {
  const { bytes, mimeType } = await readInput(ctx, input, signal);
  if (!mimeType.startsWith("image/")) throw new Error(`首尾幀必須是圖片，收到 ${mimeType}`);
  const extension = mimeType.includes("png") ? "png" : mimeType.includes("webp") ? "webp" : "jpg";
  // ACT: 以內容雜湊命名；ComfyUI 遇同名同內容會沿用、不同內容會自動改名，不會覆蓋使用者的檔案。
  const fileName = `toonflow_${String(ctx.tool.hash(bytes))}.${extension}`;
  const boundary = `----toonflowBoundary${String(ctx.tool.hash(fileName + Date.now()))}`;
  const field = (name: string, value: string) => `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`;
  const body = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="image"; filename="${fileName}"\r\nContent-Type: ${mimeType}\r\n\r\n`),
    bytes,
    Buffer.from(`\r\n${field("type", "input")}${field("subfolder", "toonflow")}--${boundary}--\r\n`),
  ]);
  const result = await requestJson(ctx, `${comfyUrl}/upload/image`, {
    method: "POST", headers: { "Content-Type": `multipart/form-data; boundary=${boundary}` }, body, signal,
  }, "上傳參考圖到 ComfyUI") as { name?: string; subfolder?: string };
  if (!result?.name) throw new Error("ComfyUI 上傳參考圖後沒有回傳檔名");
  return result.subfolder ? `${result.subfolder}/${result.name}` : result.name;
}

// 4090 只有 24 GB：先請 Ollama 卸載語言模型，讓出顯存給 H3。Ollama 沒開時直接略過。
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
      if (!model) continue;
      await ctx.tool.fetch(`${ollamaUrl}/api/generate`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model, keep_alive: 0 }), signal,
      });
    }
  } catch (error) {
    if (signal.aborted) throw error;
  }
}

function buildGraph(config: Config, request: VideoRequest, images: { first?: string; last?: string }) {
  const preset = modelSteps[request.model]!;
  const { width, height } = getSize(request.resolution ?? "480p", request.ratio ?? "16:9");
  const seedOption = Number(request.other?.seed ?? -1);
  const seed = Number.isSafeInteger(seedOption) && seedOption >= 0 ? seedOption : Math.floor(Math.random() * 2 ** 48);
  const withAudio = request.generateAudio !== false;
  const model: [string, number] = preset.turbo ? ["lora", 0] : ["unet", 0];
  const graph: Record<string, GraphNode> = {
    unet: { class_type: "UNETLoader", inputs: { unet_name: config.unetName, weight_dtype: "default" } },
    clip: { class_type: "CLIPLoader", inputs: { clip_name: config.clipName, type: "minimax", device: "default" } },
    videoVae: { class_type: "VAELoader", inputs: { vae_name: config.videoVae } },
    conditioning: { class_type: "MiniMaxH3ImageToVideo", inputs: {
      clip: ["clip", 0], vae: ["videoVae", 0], prompt: request.prompt, width, height, length: getLength(request.duration ?? 5),
    } },
    sampler: { class_type: "KSamplerSelect", inputs: { sampler_name: "res_multistep" } },
    sigmas: { class_type: "BasicScheduler", inputs: { model, scheduler: "simple", steps: preset.steps, denoise: 1 } },
    noise: { class_type: "RandomNoise", inputs: { noise_seed: seed } },
    guider: { class_type: "BasicGuider", inputs: { model, conditioning: ["conditioning", 0] } },
    sample: { class_type: "SamplerCustomAdvanced", inputs: {
      noise: ["noise", 0], guider: ["guider", 0], sampler: ["sampler", 0], sigmas: ["sigmas", 0], latent_image: ["conditioning", 1],
    } },
    decode: { class_type: "VAEDecode", inputs: { samples: ["sample", 0], vae: ["videoVae", 0] } },
    video: { class_type: "CreateVideo", inputs: { images: ["decode", 0], fps: 24 } },
    // SaveVideo 的 format 是巢狀下拉（DynamicCombo），子欄位在 API 格式中寫成「format.codec」。
    save: { class_type: "SaveVideo", inputs: { video: ["video", 0], filename_prefix: "toonflow/minimaxH3", format: "mp4", "format.codec": "auto" } },
  };
  if (preset.turbo) graph.lora = { class_type: "LoraLoaderModelOnly", inputs: { model: ["unet", 0], lora_name: config.turboLora, strength_model: 1 } };
  if (images.first) {
    graph.firstFrame = { class_type: "LoadImage", inputs: { image: images.first } };
    graph.conditioning!.inputs.first_frame = ["firstFrame", 0];
  }
  if (images.last) {
    graph.lastFrame = { class_type: "LoadImage", inputs: { image: images.last } };
    graph.conditioning!.inputs.last_frame = ["lastFrame", 0];
  }
  if (withAudio) {
    graph.audioVae = { class_type: "VAELoader", inputs: { vae_name: config.audioVae } };
    graph.decodeAudio = { class_type: "VAEDecodeAudio", inputs: { samples: ["sample", 0], vae: ["audioVae", 0] } };
    graph.video!.inputs.audio = ["decodeAudio", 0];
  }
  return graph;
}

async function cancelPrompt(ctx: Context, comfyUrl: string, promptId: string) {
  // 取消後 tool.fetch 會直接拋錯，只能用宿主的原始 fetch；沒有就說明遠端可能仍在執行。
  const rawFetch = ctx.queryFetch;
  if (!rawFetch) return;
  const init = (body: unknown): RequestInit => ({
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(5000),
  });
  // 只針對本次任務：排隊中就從佇列刪除，執行中就依 prompt_id 中斷。
  await rawFetch(`${comfyUrl}/queue`, init({ delete: [promptId] })).catch(() => undefined);
  await rawFetch(`${comfyUrl}/interrupt`, init({ prompt_id: promptId })).catch(() => undefined);
}

async function freeComfyIfIdle(ctx: Context, comfyUrl: string, promptId: string) {
  if (ctx.config.freeAfter === false) return;
  const rawFetch = ctx.queryFetch ?? ctx.tool.fetch;
  try {
    // 剛取消的任務要約 0.3 秒才會真正停下；佇列只剩它時稍等，最多 10 秒。
    for (let attempt = 0; attempt < 10; attempt++) {
      const queue = await (await rawFetch(`${comfyUrl}/queue`, { signal: AbortSignal.timeout(5000) })).json() as { queue_running?: unknown[][]; queue_pending?: unknown[][] };
      const busy = [...queue.queue_running ?? [], ...queue.queue_pending ?? []];
      if (!busy.length) {
        await rawFetch(`${comfyUrl}/free`, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ unload_models: true, free_memory: true }), signal: AbortSignal.timeout(5000),
        });
        return;
      }
      // ACT: 還有其他任務排隊時不卸載，避免每支影片都重新載入 20 GB 的模型。
      if (busy.some(item => item?.[1] !== promptId)) return;
      await wait(1000);
    }
  } catch { /* 釋放顯存失敗不影響已完成的影片 */ }
}

async function waitForVideo(ctx: Context, comfyUrl: string, task: TaskData): Promise<MediaAsset[]> {
  const signal = ctx.signal;
  let missingChecks = 0;
  try {
    while (true) {
      if (Date.now() > task.deadline) throw new Error(`等待 ComfyUI 超過 ${ctx.config.timeoutMinutes} 分鐘仍未完成；任務 ${task.promptId} 可能仍在 ComfyUI 中執行`);
      await wait(3000, signal);
      const history = await requestJson(ctx, `${comfyUrl}/history/${encodeURIComponent(task.promptId)}`, { signal }, "查詢 ComfyUI 任務") as Record<string, {
        status?: { status_str?: string; completed?: boolean; messages?: [string, Record<string, unknown>][] };
        outputs?: Record<string, Record<string, unknown>>;
      }>;
      const entry = history?.[task.promptId];
      if (!entry) {
        // 不在歷史中：每 10 次確認一次仍在佇列，避免 ComfyUI 重啟後無限等待。
        if (++missingChecks % 10) continue;
        const queue = await requestJson(ctx, `${comfyUrl}/queue`, { signal }, "查詢 ComfyUI 佇列") as { queue_running?: unknown[][]; queue_pending?: unknown[][] };
        const queued = [...queue.queue_running ?? [], ...queue.queue_pending ?? []].some(item => item?.[1] === task.promptId);
        if (!queued) throw Object.assign(new Error(`ComfyUI 找不到任務 ${task.promptId}（可能已重新啟動）`), { code: "MEDIA_TASK_FAILED" });
        continue;
      }
      if (entry.status?.status_str === "error") {
        const failure = entry.status.messages?.find(([event]) => event === "execution_error")?.[1];
        const reason = failure ? `節點 ${String(failure.node_id)}（${String(failure.node_type)}）：${String(failure.exception_message ?? "").trim()}` : "未知錯誤";
        throw Object.assign(new Error(`ComfyUI 生成失敗：${reason}`), { code: "MEDIA_TASK_FAILED" });
      }
      if (!entry.status?.completed) continue;
      const saved = Object.values(entry.outputs?.save ?? {}).flatMap(value => Array.isArray(value) ? value : [])
        .find((item): item is { filename: string; subfolder?: string; type?: string } => typeof item?.filename === "string" && /\.(mp4|webm|mov|mkv)$/i.test(item.filename));
      if (!saved) throw Object.assign(new Error("ComfyUI 已完成，但 SaveVideo 節點沒有輸出影片檔"), { code: "MEDIA_TASK_FAILED" });
      const query = new URLSearchParams({ filename: saved.filename, subfolder: saved.subfolder ?? "", type: saved.type ?? "output" });
      const response = await ctx.tool.fetch(`${comfyUrl}/view?${query}`, { signal });
      if (!response.ok) throw new Error(`下載 ComfyUI 影片失敗（HTTP ${response.status}）`);
      const extension = saved.filename.split(".").pop()!.toLowerCase();
      const mimeType = extension === "webm" ? "video/webm" : extension === "mov" ? "video/quicktime" : extension === "mkv" ? "video/x-matroska" : "video/mp4";
      return [{ mediaType: "video", type: "binary", data: Buffer.from(await response.arrayBuffer()), mimeType }];
    }
  } catch (error) {
    if (signal?.aborted) await cancelPrompt(ctx, comfyUrl, task.promptId);
    throw error;
  } finally {
    await freeComfyIfIdle(ctx, comfyUrl, task.promptId);
  }
}

export default {
  id: "comfyuiLocal",
  label: "本機 ComfyUI（MiniMax-H3）",
  version: "2.0.0",
  readme: "透過本機 ComfyUI 執行 MiniMax-H3 產生有聲影片。需要 ComfyUI 0.30.0 以上，以及 Comfy-Org/MiniMax-H3 的模型檔。生成前會請 Ollama 卸載語言模型以釋放顯存，完成後（佇列清空時）會請 ComfyUI 卸載模型。",
  rules: [
    { type: "input", field: "comfyUrl", title: "ComfyUI 位址", value: "http://127.0.0.1:8188" },
    { type: "input", field: "ollamaUrl", title: "Ollama 位址（生成前卸載語言模型；留空則不處理）", value: "http://127.0.0.1:11434" },
    { type: "input", field: "unetName", title: "Diffusion 模型檔", value: "minimax_h3_fl2va_pruned_int8_convrot.safetensors" },
    { type: "input", field: "clipName", title: "文字編碼器檔", value: "qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors" },
    { type: "input", field: "videoVae", title: "影片 VAE 檔", value: "minimax_h3_video_vae_int8_convrot.safetensors" },
    { type: "input", field: "audioVae", title: "音訊 VAE 檔", value: "minimax_h3_audio_vae_fp32.safetensors" },
    { type: "input", field: "turboLora", title: "Turbo 8 步 LoRA 檔", value: "minimax_h3_fl2v_turbo_8step_v1.0_comfyui_bf16.safetensors" },
    { type: "switch", field: "freeAfter", title: "完成後卸載 ComfyUI 模型（讓顯存還給 Ollama）", value: true },
    { type: "inputNumber", field: "timeoutMinutes", title: "單支影片最長等待（分鐘）", value: 60, props: { min: 5, max: 600 } },
  ],
  models: [
    {
      id: "minimaxH3Turbo",
      label: "MiniMax-H3 Turbo（8 步，本機）",
      type: "video",
      mode: ["text", "endFrameOptional", "startFrameOptional"],
      audio: "optional",
      durationResolutionMap: [{ duration: [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15], resolution: ["480p", "768p"], ratio: ["16:9", "9:16", "1:1", "4:3", "3:4"] }],
      rules: [{ type: "inputNumber", field: "seed", title: "種子（-1 為隨機）", value: -1 }],
    },
    {
      id: "minimaxH3",
      label: "MiniMax-H3 標準（20 步，本機）",
      type: "video",
      mode: ["text", "endFrameOptional", "startFrameOptional"],
      audio: "optional",
      durationResolutionMap: [{ duration: [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15], resolution: ["480p", "768p"], ratio: ["16:9", "9:16", "1:1", "4:3", "3:4"] }],
      rules: [{ type: "inputNumber", field: "seed", title: "種子（-1 為隨機）", value: -1 }],
    },
  ],
  async generateVideo(this: Context, request: VideoRequest): Promise<MediaAsset[]> {
    this.signal?.throwIfAborted();
    if (!modelSteps[request.model]) throw new Error(`未知的模型：${request.model}`);
    if (!request.prompt?.trim()) throw new Error("請輸入影片提示詞");
    if (request.videos?.length || request.audios?.length) throw new Error("MiniMax-H3 FL2VA 不支援參考影片或參考音訊，只能用文字與首尾幀");
    if (request.duration !== undefined && (!Number.isInteger(request.duration) || request.duration < 4 || request.duration > 15)) throw new Error("時長須為 4–15 秒的整數");
    // singleImage 模式的圖片放在 images；其餘模式由宿主拆成 firstFrame / lastFrame。
    const first = request.firstFrame ?? (request.mode === "singleImage" ? request.images?.[0] : undefined);
    const extraImages = request.mode === "singleImage" ? (request.images?.length ?? 0) - 1 : request.images?.length ?? 0;
    if (extraImages > 0) throw new Error("MiniMax-H3 FL2VA 只接受首幀與尾幀，不支援其他參考圖");
    const comfyUrl = getBaseUrl(this.config.comfyUrl, "ComfyUI ");
    const timeoutMinutes = Number(this.config.timeoutMinutes) > 0 ? Number(this.config.timeoutMinutes) : 60;
    const signal = AbortSignal.any([AbortSignal.timeout(5 * 60000), ...(this.signal ? [this.signal] : [])]);

    await releaseOllama(this, signal);
    const images = {
      first: first ? await uploadImage(this, comfyUrl, first, signal) : undefined,
      last: request.lastFrame ? await uploadImage(this, comfyUrl, request.lastFrame, signal) : undefined,
    };
    const graph = buildGraph(this.config, request, images);
    const submitted = await requestJson(this, `${comfyUrl}/prompt`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: graph, client_id: "toonflow" }), signal,
    }, "送出 ComfyUI 工作流") as { prompt_id?: string };
    if (!submitted?.prompt_id) throw new Error("ComfyUI 沒有回傳 prompt_id");
    const task: TaskData = { promptId: submitted.prompt_id, model: request.model, deadline: Date.now() + timeoutMinutes * 60000 };
    await this.saveTaskData?.(task);
    return waitForVideo(this, comfyUrl, task);
  },
  async resumeTask(this: Context, data: TaskData): Promise<MediaAsset[]> {
    if (typeof data?.promptId !== "string" || !data.promptId || typeof data.model !== "string") throw new Error("ComfyUI 任務資料無效，無法恢復");
    const timeoutMinutes = Number(this.config.timeoutMinutes) > 0 ? Number(this.config.timeoutMinutes) : 60;
    // 恢復時重新計算本次等待上限；本機等待逾時不代表 ComfyUI 端的任務失效。
    return waitForVideo(this, getBaseUrl(this.config.comfyUrl, "ComfyUI "), { ...data, deadline: Date.now() + timeoutMinutes * 60000 });
  },
};

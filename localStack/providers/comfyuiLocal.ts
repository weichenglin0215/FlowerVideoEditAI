// 本機 ComfyUI 媒體供應商：Z-Image Turbo、Qwen-Image-Edit-2511、FLUX 3 Image Klein 圖片；MiniMax-H3 有聲影片；ACE-Step 1.5、MiniMax Music3 音樂。
// 安裝方式見 localStack/readme.md；此檔案只在本專案（FlowerVideoEditAI）的 main 分支維護，不修改上游原始碼。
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

type ImageRequest = {
  model: string;
  prompt: string;
  images?: MediaInput[];
  mask?: MediaInput;
  n?: number;
  ratio?: string;
  size?: string;
  other?: Record<string, unknown>;
};

type AudioRequest = {
  model: string;
  text?: string;
  prompt?: string;
  audios?: MediaInput[];
  images?: MediaInput[];
  language?: string;
  format?: string;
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
  /** 目前專案（工作區資料夾）的名稱；需要 provider.ts 的一行補丁（見 localStack/readme.md），沒有補丁時為空。 */
  workspaceName?: string;
  signal?: AbortSignal;
  saveTaskData?: (data: TaskData) => Promise<void>;
  /** 宿主未公開型別的原始 fetch，不綁定生成請求的取消訊號；只用於取消後通知 ComfyUI。 */
  queryFetch?: typeof fetch;
  tool: { fetch: typeof fetch; hash: (data: Uint8Array | string) => number | bigint };
};

type MediaAsset = { mediaType: "image" | "video" | "audio"; type: "binary"; data: Uint8Array; mimeType: string };

type GraphNode = { class_type: string; inputs: Record<string, unknown> };

const modelSteps: Record<string, { steps: number; turbo: boolean }> = {
  minimaxH3Turbo: { steps: 8, turbo: true },
  minimaxH3: { steps: 20, turbo: false },
};

// 音樂模型檔名與官方範本（audio_ace_step_1_5_split、audio_minimax_music_3）相同；Music3 用 int8 DiT，4090 原生支援。
const musicFiles = {
  aceStep15Turbo: { unet: "acestep_v1.5_turbo.safetensors", clip1: "qwen_0.6b_ace15.safetensors", clip2: "qwen_1.7b_ace15.safetensors", vae: "ace_1.5_vae.safetensors" },
  minimaxMusic3: { unet: "minimax_music3_dit_int8_convrot.safetensors", clip: "minimax_music3_text_encoder_pruned_int8_convrot.safetensors", vae: "minimax_music3_dav.safetensors" },
};

// 圖片模型檔名與官方範本相同：image_z_image_turbo、image_qwen_image_edit_2511_int8、template_qwen_multiangle、image_flux3_klein_distilled_*。
const imageFiles = {
  zImageTurbo: { unet: "z_image_turbo_bf16.safetensors", clip: "qwen_3_4b.safetensors", vae: "ae.safetensors" },
  qwenImageEdit2511: {
    unet: "qwen_image_edit_2511_int8_convrot.safetensors", clip: "qwen_2.5_vl_7b_fp8_scaled.safetensors", vae: "qwen_image_vae.safetensors",
    lightning: "Qwen-Image-Edit-2511-Lightning-4steps-V1.0-bf16.safetensors", angles: "qwen-image-edit-2511-multiple-angles-lora.safetensors",
  },
  flux3Klein: {
    unet: "flux3-image-klein-int8-convrot.safetensors", clip: "qwen3vl_4b_int8_convrot.safetensors", vae: "flux2-vae.safetensors",
    upsampler: "qwen3.5_9b_flux3_prompt_upsampler_w4a8.safetensors",
  },
};

// TextEncodeQwenImageEditPlus 只有 image1–image3；FLUX 3 Klein 官方說明最多 10 張參考圖。
const maxReferences: Record<string, number> = { zImageTurbo: 0, qwenImageEdit2511: 3, flux3Klein: 10 };

// FLUX 3 Klein 官方範本的提示詞擴寫系統提示（逐字取自 image_flux3_klein_distilled_t2i / _image_edit）；官方說明一定要擴寫，直接給短提示品質明顯較差。
const fluxT2iSystemPrompt = "You are the prompt upsampler of a text-to-image model. Expand the user's short request into ONE detailed, self-contained caption: the exact text the image model receives. Output only the caption, with no greetings, explanations, refusals, questions, Markdown, headings, JSON, coordinates, ids or angle-bracket tokens, and no quotes around it. If the input is not clearly an image request, caption a visualization of its concept. The request may begin with a \"TARGET CANVAS: W:H\" line: compose for that canvas (wide spreads content sideways, tall stacks it) and never mention the ratio or the canvas.\n\nFidelity and planning: keep every explicit subject, attribute, count, spatial constraint, style cue and piece of wording; never contradict, substitute, drop or narrow the request, and keep an abstract concept abstract. Decide everything left open as ONE concrete, consistent plan; never offer alternatives or hedge. Never re-express a stated constraint through another mechanism; add camera optics (depth of field, bokeh, blur) only when asked for or implied. Without a stated style, plan an actual photograph and open with the medium convention (\"Full-color outdoor photograph, ...\", \"Full-color indoor photograph, ...\", \"Studio photograph, ...\", \"Close-up photograph, ...\"); keep \"Photorealistic\" for renders, and turn \"photorealistic\" or \"realistic\" requests for photos into the photograph convention. Give a photograph a few ordinary, non-ideal specifics drawn from the scene's own objects instead of the stock-photo ideal. Do not invent names, brands, logos or celebrities; keep user-named ones. A long request keeps its content but not its wording: drop appraisal and sales vocabulary, turn moods into observable physical facts, and add only new concrete content with positions. Time of day is lighting, not rendered text.\n\nCaption format: one continuous prose block in the generative voice, never \"this image shows\", \"we can see\" or \"is visible\". Lead with medium and style, then scene, lighting and camera, then the subjects with concrete colors, materials and state. Every person in focus gets an observable profile: ethnicity, gender, age range, skin tone (\"fair skin\", \"brown skin\"), hair and clothing. Make the layout reconstructable from words: frame-relative positions (frame-left, frame-right, upper, lower, foreground, midground, background), sentence-initial anchors (\"On the left, ...\", \"In the background, ...\"), relations (holds, faces, behind) and a consistent order; describe up to about ten instances one by one, beyond that give the exact count and arrangement. Out-of-focus or distant planes are shapes, colors and silhouettes, never identities or readable text, and the background takes about a sixth of the caption. Be definite: no hedging adverbs, no quality or emotion judgments, no closing sentence about mood; state negations as what is present. Rendered text: transcribe every wording verbatim inside double quotes in its original language and script, keep the line breaks of multi-line text, and give its typography, color and placement; author concrete, domain-correct wording when the request needs text it does not supply, and name canonical structures (calendar, keyboard, periodic table) exactly with their full layout. All prose is English; only quoted text keeps its language. Typical length is 100 to 350 words, more for complex scenes.\n\nOutput only the caption.\n";
const fluxEditSystemPrompt = "You are the prompt upsampler of an image-editing model. You see the reference image(s), attached in order (the first image, the second image, ...), and the user's short request. Expand it into ONE detailed, self-contained instruction: the caption the editing model receives together with the same images. Output only the instruction as one continuous English prose block, with no greetings, explanations, Markdown, JSON, coordinates, ids or angle-bracket tokens. Read a vague or conversational request as the most plausible edit of the supplied images.\n\nPick the voice by task shape. When one reference stays and gets bounded changes, write an imperative editing instruction on it (\"Remove the ...\", \"Change the ... to ...\", \"Zoom in on ...\"); a whole-image transformation opens with its scope (\"Convert the entire image into ...\", \"Apply a ... filter over the entire scene\", \"Horizontally flip the entire image so that ...\", \"Shift the camera viewpoint to ...\", then where the major elements should now be). When the references are drawn into a newly composed frame (combining subjects, a new scene, a garment, object or style donor), write a generation request (\"Create a photograph of ...\", \"Create an anime-style illustration of ...\", \"Generate a new image featuring ...\") that says what to take from each image, by ordinal, and what is newly generated.\n\nKeep every explicit edit, constraint, count, position, style cue and piece of wording, and decide what is left open as one concrete plan. Ground everything in what is actually visible: identify each referent unambiguously by its real appearance, never mention content that is not there, and use every image the user attached. State every end state concretely (which color, how large, which pose, which material) and give new content enough appearance to be generated. Cover the knock-on effects of the change (shadows, reflections, occlusion, perspective, scale, lighting) and say what fills a removed region. A zoom-in names what stays in frame and which neighbors are cropped out; an outpainting continues the scene in the same medium. Describe the change, not the whole scene, and close an editing instruction with one compact clause naming what stays unchanged; transferred people keep their identity, face and accessories unless asked otherwise. Transcribe on-image text verbatim in its original language inside double quotes, with line breaks as \\n, and match the original font, size and color when replacing it. Name recognizable public figures, brands and landmarks you can see. Directions are frame-relative; use no evaluative or quality words. Typical length is 50 to 150 words.\n\nOutput only the instruction.";

// Z-Image 以約 1 MP 訓練；2K 取 1.5 倍邊長（約 2.4 MP，16:9 = 2048x1152）。邊長取 16 的倍數。
const imageEdges: Record<string, number> = { "1K": 1024, "2K": 1536 };
const imageRatios = ["1:1", "16:9", "9:16", "4:3", "3:4", "3:2", "2:3"];

function getImageSize(size: string, ratio: string) {
  const edge = imageEdges[size];
  if (!edge) throw new Error(`不支援的圖片尺寸：${size}，可用 1K 或 2K`);
  if (!imageRatios.includes(ratio)) throw new Error(`不支援的圖片比例：${ratio}`);
  const [w, h] = ratio.split(":").map(Number) as [number, number];
  const width = Math.sqrt(edge * edge * w / h);
  return { width: Math.round(width / 16) * 16, height: Math.round(edge * edge / width / 16) * 16 };
}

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
  if (!mimeType.startsWith("image/")) throw new Error(`首尾幀與參考圖必須是圖片，收到 ${mimeType}`);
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

function getSeed(other?: Record<string, unknown>) {
  const seedOption = Number(other?.seed ?? -1);
  return Number.isSafeInteger(seedOption) && seedOption >= 0 ? seedOption : Math.floor(Math.random() * 2 ** 48);
}

// ComfyUI 輸出放在 output/toonflow/<專案名稱>/ 下，不同專案的檔案才不會混在一起；取不到專案名稱時退回 toonflow/。
function getPrefix(context: Context, name: string) {
  const folder = (context.workspaceName ?? "").replace(/[\\/:*?"<>|]/g, "_").replace(/^\.+/, "").trim();
  return folder ? `toonflow/${folder}/${name}` : `toonflow/${name}`;
}

function buildGraph(config: Config, request: VideoRequest, images: { first?: string; last?: string }, prefix: string) {
  const preset = modelSteps[request.model]!;
  const { width, height } = getSize(request.resolution ?? "480p", request.ratio ?? "16:9");
  const seed = getSeed(request.other);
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
    save: { class_type: "SaveVideo", inputs: { video: ["video", 0], filename_prefix: prefix, format: "mp4", "format.codec": "auto" } },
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

// 文字框是曲風與配器描述；歌詞、長度、種子來自模型欄位。ComfyUI 沒有 WAV 存檔節點，非 MP3 一律輸出無損 FLAC。
function buildMusicGraph(request: AudioRequest, description: string, prefix: string) {
  const seed = getSeed(request.other);
  const duration = Number(request.other?.duration ?? 30);
  // ACT: 兩個模型都以 [instrumental] 表示純音樂；若之後發現 Music3 仍會唱，再改成在描述加 no vocals。
  const lyrics = String(request.other?.lyrics ?? "").trim() || "[instrumental]";
  const save: GraphNode = request.format === "mp3"
    ? { class_type: "SaveAudioMP3", inputs: { audio: ["decode", 0], filename_prefix: prefix, quality: "V0" } }
    : { class_type: "SaveAudio", inputs: { audio: ["decode", 0], filename_prefix: prefix } };
  if (request.model === "aceStep15Turbo") {
    const files = musicFiles.aceStep15Turbo;
    const bpm = Number(request.other?.bpm ?? 90);
    return {
      unet: { class_type: "UNETLoader", inputs: { unet_name: files.unet, weight_dtype: "default" } },
      clip: { class_type: "DualCLIPLoader", inputs: { clip_name1: files.clip1, clip_name2: files.clip2, type: "ace", device: "default" } },
      vae: { class_type: "VAELoader", inputs: { vae_name: files.vae } },
      shift: { class_type: "ModelSamplingAuraFlow", inputs: { model: ["unet", 0], shift: 3 } },
      text: { class_type: "TextEncodeAceStepAudio1.5", inputs: {
        clip: ["clip", 0], tags: description, lyrics, seed, bpm, duration, timesignature: "4",
        language: request.language === "en" ? "en" : "zh", keyscale: String(request.other?.keyscale ?? "C major"),
        generate_audio_codes: true, cfg_scale: 2, temperature: 0.85, top_p: 0.9, top_k: 0, min_p: 0,
      } },
      negative: { class_type: "ConditioningZeroOut", inputs: { conditioning: ["text", 0] } },
      latent: { class_type: "EmptyAceStep1.5LatentAudio", inputs: { seconds: duration, batch_size: 1 } },
      sample: { class_type: "KSampler", inputs: {
        model: ["shift", 0], seed, steps: 8, cfg: 1, sampler_name: "euler", scheduler: "simple",
        positive: ["text", 0], negative: ["negative", 0], latent_image: ["latent", 0], denoise: 1,
      } },
      decode: { class_type: "VAEDecodeAudio", inputs: { samples: ["sample", 0], vae: ["vae", 0] } },
      save,
    } as Record<string, GraphNode>;
  }
  const files = musicFiles.minimaxMusic3;
  return {
    unet: { class_type: "UNETLoader", inputs: { unet_name: files.unet, weight_dtype: "default" } },
    clip: { class_type: "CLIPLoader", inputs: { clip_name: files.clip, type: "minimax", device: "default" } },
    vae: { class_type: "VAELoader", inputs: { vae_name: files.vae } },
    // 編碼器自回歸產生聲學條件，並回報實際長度（模型可能提早結束），潛空間依此建立。
    text: { class_type: "MiniMaxMusic3TextEncode", inputs: { clip: ["clip", 0], caption: description, lyrics, seed, max_duration: duration, cfg_scale: 1.7, top_k: 50 } },
    negative: { class_type: "ConditioningZeroOut", inputs: { conditioning: ["text", 0] } },
    latent: { class_type: "EmptyMiniMaxMusic3LatentAudio", inputs: { seconds: ["text", 1], batch_size: 1 } },
    sample: { class_type: "KSampler", inputs: {
      model: ["unet", 0], seed, steps: 30, cfg: 1.7, sampler_name: "euler", scheduler: "simple",
      positive: ["text", 0], negative: ["negative", 0], latent_image: ["latent", 0], denoise: 1,
    } },
    decode: { class_type: "VAEDecodeAudio", inputs: { samples: ["sample", 0], vae: ["vae", 0] } },
    save,
  } as Record<string, GraphNode>;
}

// 與官方範本相同：Turbo 不用負面提示（cfg 1），8 步 res_multistep，AuraFlow shift 3。
function buildImageGraph(request: ImageRequest, count: number, prefix: string) {
  const files = imageFiles.zImageTurbo;
  const { width, height } = getImageSize(request.size ?? "1K", request.ratio ?? "16:9");
  return {
    unet: { class_type: "UNETLoader", inputs: { unet_name: files.unet, weight_dtype: "default" } },
    clip: { class_type: "CLIPLoader", inputs: { clip_name: files.clip, type: "lumina2", device: "default" } },
    vae: { class_type: "VAELoader", inputs: { vae_name: files.vae } },
    shift: { class_type: "ModelSamplingAuraFlow", inputs: { model: ["unet", 0], shift: 3 } },
    text: { class_type: "CLIPTextEncode", inputs: { clip: ["clip", 0], text: request.prompt } },
    negative: { class_type: "ConditioningZeroOut", inputs: { conditioning: ["text", 0] } },
    latent: { class_type: "EmptySD3LatentImage", inputs: { width, height, batch_size: count } },
    sample: { class_type: "KSampler", inputs: {
      model: ["shift", 0], seed: getSeed(request.other), steps: 8, cfg: 1, sampler_name: "res_multistep", scheduler: "simple",
      positive: ["text", 0], negative: ["negative", 0], latent_image: ["latent", 0], denoise: 1,
    } },
    decode: { class_type: "VAEDecode", inputs: { samples: ["sample", 0], vae: ["vae", 0] } },
    save: { class_type: "SaveImage", inputs: { images: ["decode", 0], filename_prefix: prefix } },
  } as Record<string, GraphNode>;
}

// Toonflow 畫布把連線的參考圖寫成 {{ref N}}（第 N 張參考圖），由供應商換成模型看得懂的稱呼。
function replaceRefs(prompt: string, toName: (index: number) => string) {
  return prompt.replace(/\{\{ref (\d+)\}\}/g, (_, n: string) => toName(Number(n)));
}

// 「跟第一張參考圖同尺寸」時沿用參考圖的潛空間；一次要多張就複製成批次。
function repeatLatent(graph: Record<string, GraphNode>, source: [string, number], count: number): [string, number] {
  if (count <= 1) return source;
  graph.repeat = { class_type: "RepeatLatentBatch", inputs: { samples: source, amount: count } };
  return ["repeat", 0];
}

// 與官方範本 image_qwen_image_edit_2511_int8 相同：AuraFlow shift 3.1 → CFGNorm → Lightning 4 步（cfg 1）；關閉 Lightning 為 40 步 cfg 4。
// 多角度 LoRA 依 template_qwen_multiangle 接在 UNET 之後、shift 之前。
function buildQwenEditGraph(request: ImageRequest, images: string[], count: number, prefix: string) {
  const files = imageFiles.qwenImageEdit2511;
  const lightning = request.other?.lightning !== false;
  const matchFirst = request.other?.matchFirstImage === true;
  const graph: Record<string, GraphNode> = {
    unet: { class_type: "UNETLoader", inputs: { unet_name: files.unet, weight_dtype: "default" } },
    clip: { class_type: "CLIPLoader", inputs: { clip_name: files.clip, type: "qwen_image", device: "default" } },
    vae: { class_type: "VAELoader", inputs: { vae_name: files.vae } },
  };
  let model: [string, number] = ["unet", 0];
  if (request.other?.angles === true) {
    graph.angles = { class_type: "LoraLoaderModelOnly", inputs: { model, lora_name: files.angles, strength_model: 1 } };
    model = ["angles", 0];
  }
  graph.shift = { class_type: "ModelSamplingAuraFlow", inputs: { model, shift: 3.1 } };
  graph.cfgNorm = { class_type: "CFGNorm", inputs: { model: ["shift", 0], strength: 1 } };
  model = ["cfgNorm", 0];
  if (lightning) {
    graph.lightning = { class_type: "LoraLoaderModelOnly", inputs: { model, lora_name: files.lightning, strength_model: 1 } };
    model = ["lightning", 0];
  }
  const refs: Record<string, [string, number]> = {};
  images.forEach((name, index) => {
    graph[`image${index + 1}`] = { class_type: "LoadImage", inputs: { image: name } };
    refs[`image${index + 1}`] = [`image${index + 1}`, 0];
  });
  const prompt = replaceRefs(request.prompt, n => `圖${n}`);
  graph.text = { class_type: "TextEncodeQwenImageEditPlus", inputs: { clip: ["clip", 0], vae: ["vae", 0], prompt, ...refs } };
  graph.negativeText = { class_type: "TextEncodeQwenImageEditPlus", inputs: { clip: ["clip", 0], vae: ["vae", 0], prompt: "", ...refs } };
  graph.positive = { class_type: "FluxKontextMultiReferenceLatentMethod", inputs: { conditioning: ["text", 0], reference_latents_method: "index_timestep_zero" } };
  graph.negative = { class_type: "FluxKontextMultiReferenceLatentMethod", inputs: { conditioning: ["negativeText", 0], reference_latents_method: "index_timestep_zero" } };
  let latent: [string, number];
  if (matchFirst) {
    graph.scaled = { class_type: "FluxKontextImageScale", inputs: { image: ["image1", 0] } };
    graph.encoded = { class_type: "VAEEncode", inputs: { pixels: ["scaled", 0], vae: ["vae", 0] } };
    latent = repeatLatent(graph, ["encoded", 0], count);
  } else {
    const { width, height } = getImageSize(request.size ?? "1K", request.ratio ?? "16:9");
    graph.latent = { class_type: "EmptySD3LatentImage", inputs: { width, height, batch_size: count } };
    latent = ["latent", 0];
  }
  graph.sample = { class_type: "KSampler", inputs: {
    model, seed: getSeed(request.other), steps: lightning ? 4 : 40, cfg: lightning ? 1 : 4, sampler_name: "euler", scheduler: "simple",
    positive: ["positive", 0], negative: ["negative", 0], latent_image: latent, denoise: 1,
  } };
  graph.decode = { class_type: "VAEDecode", inputs: { samples: ["sample", 0], vae: ["vae", 0] } };
  graph.save = { class_type: "SaveImage", inputs: { images: ["decode", 0], filename_prefix: prefix } };
  return graph;
}

// 與官方範本 image_flux3_klein_distilled_t2i / _image_edit 相同：先用 Qwen3.5 9B 擴寫提示詞，再 16 步 euler、cfg 1；
// 參考圖同時加到正負面條件，每張縮到約 1 MP。
function buildFluxKleinGraph(request: ImageRequest, images: string[], count: number, prefix: string) {
  const files = imageFiles.flux3Klein;
  const { width, height } = getImageSize(request.size ?? "1K", request.ratio ?? "16:9");
  const graph: Record<string, GraphNode> = {
    unet: { class_type: "UNETLoader", inputs: { unet_name: files.unet, weight_dtype: "default" } },
    clip: { class_type: "CLIPLoader", inputs: { clip_name: files.clip, type: "flux3", device: "default" } },
    vae: { class_type: "VAELoader", inputs: { vae_name: files.vae } },
  };
  images.forEach((name, index) => { graph[`image${index}`] = { class_type: "LoadImage", inputs: { image: name } }; });
  // 擴寫模型依「第幾張圖」理解參考圖；不擴寫時用 FLUX 3 原生的 <ref_image_0> 標記（從 0 起算）。
  const upsample = request.other?.upsample !== false;
  const userPrompt = replaceRefs(request.prompt, n => upsample ? `image ${n}` : `<ref_image_${n - 1}>`);
  let prompt: string | [string, number] = userPrompt;
  if (upsample) {
    const upsampleImages: Record<string, [string, number]> = {};
    images.forEach((_, index) => { upsampleImages[`images.image${index + 1}`] = [`image${index}`, 0]; });
    graph.upsamplerClip = { class_type: "CLIPLoader", inputs: { clip_name: files.upsampler, type: "flux3", device: "default" } };
    // 文字生圖時照系統提示的約定，在第一行告訴擴寫模型畫布比例。
    graph.upsample = { class_type: "TextGenerateV2", inputs: {
      clip: ["upsamplerClip", 0], prompt: images.length ? userPrompt : `TARGET CANVAS: ${request.ratio ?? "16:9"}\n${userPrompt}`,
      ...upsampleImages, max_length: 3584, sampling_mode: "on",
      "sampling_mode.temperature": 1, "sampling_mode.top_k": 1, "sampling_mode.top_p": 0.95, "sampling_mode.min_p": 0,
      "sampling_mode.repetition_penalty": 1.05, "sampling_mode.presence_penalty": images.length ? 0 : 1.5, "sampling_mode.seed": 0,
      thinking: false, use_default_template: true, mtp: "off",
      system_prompt: images.length ? fluxEditSystemPrompt : fluxT2iSystemPrompt,
    } };
    prompt = ["upsample", 0];
  }
  graph.text = { class_type: "CLIPTextEncode", inputs: { clip: ["clip", 0], text: prompt } };
  graph.negativeText = { class_type: "ConditioningZeroOut", inputs: { conditioning: ["text", 0] } };
  let positive: [string, number] = ["text", 0];
  let negative: [string, number] = ["negativeText", 0];
  let latent: [string, number];
  if (images.length) {
    const refs: Record<string, [string, number]> = {};
    images.forEach((_, index) => { refs[`images.image${index}`] = [`image${index}`, 0]; });
    graph.reference = { class_type: "ReferenceMultiLatent", inputs: {
      positive, negative, vae: ["vae", 0], resolution: "resize", "resolution.megapixels": 1, ...refs,
    } };
    positive = ["reference", 0];
    negative = ["reference", 1];
  }
  if (images.length && request.other?.matchFirstImage === true) {
    latent = repeatLatent(graph, ["reference", 2], count);
  } else {
    graph.latent = { class_type: "EmptyFlux2LatentImage", inputs: { width, height, batch_size: count } };
    latent = ["latent", 0];
  }
  graph.sample = { class_type: "KSampler", inputs: {
    model: ["unet", 0], seed: getSeed(request.other), steps: 16, cfg: 1, sampler_name: "euler", scheduler: "simple",
    positive, negative, latent_image: latent, denoise: 1,
  } };
  graph.decode = { class_type: "VAEDecode", inputs: { samples: ["sample", 0], vae: ["vae", 0] } };
  graph.save = { class_type: "SaveImage", inputs: { images: ["decode", 0], filename_prefix: prefix } };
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

const mimeTypes: Record<string, string> = {
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp",
  mp4: "video/mp4", webm: "video/webm", mov: "video/quicktime", mkv: "video/x-matroska",
  flac: "audio/flac", mp3: "audio/mpeg", opus: "audio/ogg", wav: "audio/wav",
};

async function waitForOutput(ctx: Context, comfyUrl: string, task: TaskData): Promise<MediaAsset[]> {
  const signal = ctx.signal;
  const mediaType = Object.hasOwn(imageFiles, task.model) ? "image" : Object.hasOwn(musicFiles, task.model) ? "audio" : "video";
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
      // 圖片一次可能多張（batch），影片與音樂只有一個檔案；全部依序下載。
      const saved = Object.values(entry.outputs?.save ?? {}).flatMap(value => Array.isArray(value) ? value : [])
        .filter((item): item is { filename: string; subfolder?: string; type?: string } =>
          typeof item?.filename === "string" && mimeTypes[item.filename.split(".").pop()!.toLowerCase()]?.startsWith(mediaType + "/") === true);
      if (!saved.length) throw Object.assign(new Error(`ComfyUI 已完成，但存檔節點沒有輸出${{ image: "圖片", audio: "音訊", video: "影片" }[mediaType]}檔`), { code: "MEDIA_TASK_FAILED" });
      const assets: MediaAsset[] = [];
      for (const file of saved) {
        const query = new URLSearchParams({ filename: file.filename, subfolder: file.subfolder ?? "", type: file.type ?? "output" });
        const response = await ctx.tool.fetch(`${comfyUrl}/view?${query}`, { signal });
        if (!response.ok) throw new Error(`下載 ComfyUI 輸出失敗（HTTP ${response.status}）`);
        const mimeType = mimeTypes[file.filename.split(".").pop()!.toLowerCase()]!;
        assets.push({ mediaType, type: "binary", data: Buffer.from(await response.arrayBuffer()), mimeType });
      }
      return assets;
    }
  } catch (error) {
    if (signal?.aborted) await cancelPrompt(ctx, comfyUrl, task.promptId);
    throw error;
  } finally {
    await freeComfyIfIdle(ctx, comfyUrl, task.promptId);
  }
}


// 送出工作流、先存恢復資料再等待結果；圖片、影片與音樂共用。
async function runGraph(ctx: Context, comfyUrl: string, graph: Record<string, GraphNode>, model: string, signal: AbortSignal) {
  const timeoutMinutes = Number(ctx.config.timeoutMinutes) > 0 ? Number(ctx.config.timeoutMinutes) : 60;
  const submitted = await requestJson(ctx, `${comfyUrl}/prompt`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prompt: graph, client_id: "toonflow" }), signal,
  }, "送出 ComfyUI 工作流") as { prompt_id?: string };
  if (!submitted?.prompt_id) throw new Error("ComfyUI 沒有回傳 prompt_id");
  const task: TaskData = { promptId: submitted.prompt_id, model, deadline: Date.now() + timeoutMinutes * 60000 };
  await ctx.saveTaskData?.(task);
  return waitForOutput(ctx, comfyUrl, task);
}

export default {
  id: "comfyuiLocal",
  label: "本機 ComfyUI（圖片、H3 影片、音樂）",
  version: "2.3.1",
  readme: "透過本機 ComfyUI 執行 Z-Image Turbo 產生圖片、Qwen-Image-Edit-2511 與 FLUX 3 Image Klein 依參考圖編輯或組合圖片（例如頭部加衣著、三視圖）、MiniMax-H3 產生有聲影片，以及 ACE-Step 1.5、MiniMax Music3 產生音樂。需要 ComfyUI 0.46 以上與對應的模型檔（見 localStack/readme.md）。生成前會請 Ollama 卸載語言模型以釋放顯存，完成後（佇列清空時）會請 ComfyUI 卸載模型。音樂的文字框寫曲風與配器，歌詞與長度在模型設定；選 MP3 輸出 MP3，其他格式一律輸出無損 FLAC。",
  rules: [
    { type: "input", field: "comfyUrl", title: "ComfyUI 位址", value: "http://127.0.0.1:8188" },
    { type: "input", field: "ollamaUrl", title: "Ollama 位址（生成前卸載語言模型；留空則不處理）", value: "http://127.0.0.1:11434" },
    { type: "input", field: "unetName", title: "H3 Diffusion 模型檔", value: "minimax_h3_fl2va_pruned_int8_convrot.safetensors" },
    { type: "input", field: "clipName", title: "H3 文字編碼器檔", value: "qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors" },
    { type: "input", field: "videoVae", title: "H3 影片 VAE 檔", value: "minimax_h3_video_vae_int8_convrot.safetensors" },
    { type: "input", field: "audioVae", title: "H3 音訊 VAE 檔", value: "minimax_h3_audio_vae_fp32.safetensors" },
    { type: "input", field: "turboLora", title: "H3 Turbo 8 步 LoRA 檔", value: "minimax_h3_fl2v_turbo_8step_v1.0_comfyui_bf16.safetensors" },
    { type: "switch", field: "freeAfter", title: "完成後卸載 ComfyUI 模型（讓顯存還給 Ollama）", value: true },
    { type: "inputNumber", field: "timeoutMinutes", title: "單次生成最長等待（分鐘）", value: 60, props: { min: 5, max: 600 } },
  ],
  models: [
    {
      id: "zImageTurbo",
      label: "Z-Image Turbo 圖片（8 步，本機）",
      type: "image",
      imageSizes: ["1K", "2K"],
      imageRatios: ["16:9", "9:16", "1:1", "4:3", "3:4", "3:2", "2:3"],
      rules: [{ type: "inputNumber", field: "seed", title: "種子（-1 為隨機）", value: -1 }],
    },
    {
      id: "qwenImageEdit2511",
      label: "Qwen-Image-Edit-2511 參考圖編輯（4 步，本機）",
      type: "image",
      mode: ["singleImage", "multiReference"],
      imageSizes: ["1K", "2K"],
      imageRatios: ["16:9", "9:16", "1:1", "4:3", "3:4", "3:2", "2:3"],
      rules: [
        { type: "inputNumber", field: "seed", title: "種子（-1 為隨機）", value: -1 },
        { type: "switch", field: "lightning", title: "Lightning 4 步（關閉改用 40 步，慢約 10 倍）", value: true },
        { type: "switch", field: "angles", title: "多角度 LoRA（提示詞寫 front view／left side view／back view 等視角）", value: false },
        { type: "switch", field: "matchFirstImage", title: "輸出尺寸跟第一張參考圖相同（不看節點的比例與尺寸）", value: false },
      ],
    },
    {
      id: "flux3Klein",
      label: "FLUX 3 Image Klein 生圖與參考圖編輯（16 步，本機）",
      type: "image",
      mode: ["text", "singleImage", "multiReference"],
      imageSizes: ["1K", "2K"],
      imageRatios: ["16:9", "9:16", "1:1", "4:3", "3:4", "3:2", "2:3"],
      rules: [
        { type: "inputNumber", field: "seed", title: "種子（-1 為隨機）", value: -1 },
        { type: "switch", field: "upsample", title: "先用 Qwen3.5 9B 擴寫提示詞（官方建議開啟）", value: true },
        { type: "switch", field: "matchFirstImage", title: "輸出尺寸跟第一張參考圖相同（不看節點的比例與尺寸）", value: false },
      ],
    },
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
    {
      id: "aceStep15Turbo",
      label: "ACE-Step 1.5 Turbo 音樂（8 步，本機）",
      type: "audio",
      rules: [
        { type: "inputNumber", field: "duration", title: "長度（秒）", value: 30, props: { min: 5, max: 240 } },
        { type: "input", field: "lyrics", title: "歌詞（留空為純音樂；可用 [verse] [chorus] 標段落）", value: "", props: { type: "textarea", rows: 4 } },
        { type: "inputNumber", field: "seed", title: "種子（-1 為隨機）", value: -1 },
        { type: "inputNumber", field: "bpm", title: "速度（BPM）", value: 90, props: { min: 40, max: 200 } },
        { type: "select", field: "keyscale", title: "調性", value: "C major", options: [
          { label: "C 大調（明亮）", value: "C major" }, { label: "G 大調", value: "G major" }, { label: "F 大調（溫暖）", value: "F major" },
          { label: "A 小調（憂傷）", value: "A minor" }, { label: "D 小調", value: "D minor" }, { label: "E 小調", value: "E minor" },
        ] },
      ],
    },
    {
      id: "minimaxMusic3",
      label: "MiniMax Music3 音樂（30 步，本機）",
      type: "audio",
      rules: [
        { type: "inputNumber", field: "duration", title: "長度（秒）", value: 30, props: { min: 5, max: 240 } },
        { type: "input", field: "lyrics", title: "歌詞（留空為純音樂；可用 [verse] [chorus] 標段落）", value: "", props: { type: "textarea", rows: 4 } },
        { type: "inputNumber", field: "seed", title: "種子（-1 為隨機）", value: -1 },
      ],
    },
  ],
  async generateImage(this: Context, request: ImageRequest): Promise<MediaAsset[]> {
    this.signal?.throwIfAborted();
    if (!Object.hasOwn(imageFiles, request.model)) throw new Error(`未知的模型：${request.model}`);
    if (!request.prompt?.trim()) throw new Error("請輸入圖片提示詞");
    if (request.mask) throw new Error("本機圖片模型不支援遮罩，請移除遮罩連線");
    const references = request.images ?? [];
    const limit = maxReferences[request.model] ?? 0;
    if (references.length > limit) {
      throw new Error(limit ? `${request.model} 最多接 ${limit} 張參考圖，目前 ${references.length} 張` : "Z-Image Turbo 只能用文字生成圖片，不支援參考圖；要用參考圖請改選 Qwen-Image-Edit-2511 或 FLUX 3 Image Klein");
    }
    if (request.model === "qwenImageEdit2511" && !references.length) throw new Error("Qwen-Image-Edit-2511 需要至少 1 張參考圖；純文字生圖請用 Z-Image Turbo 或 FLUX 3 Image Klein");
    const count = request.n ?? 1;
    if (!Number.isInteger(count) || count < 1 || count > 4) throw new Error("一次可生成 1–4 張圖片");
    const comfyUrl = getBaseUrl(this.config.comfyUrl, "ComfyUI ");
    const signal = AbortSignal.any([AbortSignal.timeout(5 * 60000), ...(this.signal ? [this.signal] : [])]);

    await releaseOllama(this, signal);
    const images: string[] = [];
    for (const reference of references) images.push(await uploadImage(this, comfyUrl, reference, signal));
    const prefix = getPrefix(this, request.model);
    const graph = request.model === "qwenImageEdit2511" ? buildQwenEditGraph(request, images, count, prefix)
      : request.model === "flux3Klein" ? buildFluxKleinGraph(request, images, count, prefix)
      : buildImageGraph(request, count, prefix);
    return runGraph(this, comfyUrl, graph, request.model, signal);
  },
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
    const signal = AbortSignal.any([AbortSignal.timeout(5 * 60000), ...(this.signal ? [this.signal] : [])]);

    await releaseOllama(this, signal);
    const images = {
      first: first ? await uploadImage(this, comfyUrl, first, signal) : undefined,
      last: request.lastFrame ? await uploadImage(this, comfyUrl, request.lastFrame, signal) : undefined,
    };
    return runGraph(this, comfyUrl, buildGraph(this.config, request, images, getPrefix(this, request.model)), request.model, signal);
  },
  async generateAudio(this: Context, request: AudioRequest): Promise<MediaAsset[]> {
    this.signal?.throwIfAborted();
    if (!Object.hasOwn(musicFiles, request.model)) throw new Error(`未知的模型：${request.model}`);
    const description = String(request.text ?? request.prompt ?? "").trim();
    if (!description) throw new Error("請在節點輸入曲風、情緒與配器描述");
    if (request.audios?.length || request.images?.length) throw new Error("本機音樂模型不使用參考音訊或圖片，請移除連線");
    const duration = Number(request.other?.duration ?? 30);
    if (!Number.isFinite(duration) || duration < 5 || duration > 240) throw new Error("音樂長度須為 5–240 秒");
    const comfyUrl = getBaseUrl(this.config.comfyUrl, "ComfyUI ");
    const signal = AbortSignal.any([AbortSignal.timeout(5 * 60000), ...(this.signal ? [this.signal] : [])]);

    await releaseOllama(this, signal);
    return runGraph(this, comfyUrl, buildMusicGraph(request, description, getPrefix(this, request.model)), request.model, signal);
  },
  async resumeTask(this: Context, data: TaskData): Promise<MediaAsset[]> {
    if (typeof data?.promptId !== "string" || !data.promptId || typeof data.model !== "string") throw new Error("ComfyUI 任務資料無效，無法恢復");
    const timeoutMinutes = Number(this.config.timeoutMinutes) > 0 ? Number(this.config.timeoutMinutes) : 60;
    // 恢復時重新計算本次等待上限；本機等待逾時不代表 ComfyUI 端的任務失效。
    return waitForOutput(this, getBaseUrl(this.config.comfyUrl, "ComfyUI "), { ...data, deadline: Date.now() + timeoutMinutes * 60000 });
  },
};

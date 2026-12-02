/*! toonflowTool:{"name":"local3d","version":"1.0.0","displayName":"本機 3D（TRELLIS.2）","description":"用本機 ComfyUI 的 TRELLIS.2 把工作區裡的一張圖片轉成有貼圖的 GLB 3D 模型，存到 assets/local3d/，可再匯入白模預演。","prompt":"imageTo3d 把一張圖片（單一物件或角色、背景單純、主體完整入鏡）轉成有貼圖的 GLB，存進工作區 assets/local3d/。圖片路徑用工作區相對路徑，可從畫布圖片節點或 workspace 工具取得。轉好後若使用者要放進白模預演，呼叫白模預演節點的 editorImportModel，path 填 imageTo3d 回傳的 path。一次約 2–4 分鐘，期間會暫停 Ollama 與其他 ComfyUI 生成；不要對同一張圖重複呼叫，失敗時先把錯誤告訴使用者。","readme":"需要 ComfyUI 0.46 以上、TRELLIS.2 模型與 BiRefNet 去背模型，安裝方式見 localStack/readme.md。","components":[],"author":"FlowerVideoEditAI","github":"https://github.com/weichenglin0215/FlowerVideoEditAI","configRules":[{"type":"input","field":"comfyUrl","title":"ComfyUI 位址","value":"http://127.0.0.1:8188"},{"type":"input","field":"ollamaUrl","title":"Ollama 位址（生成前卸載語言模型；留空則不處理）","value":"http://127.0.0.1:11434"},{"type":"input","field":"unetName","title":"TRELLIS.2 模型檔","value":"trellis_2_bf16.safetensors"},{"type":"inputNumber","field":"timeoutMinutes","title":"單次最長等待（分鐘）","value":20,"props":{"min":5,"max":120}}]} */
// 本機 3D 工具：圖片 → ComfyUI TRELLIS.2 → GLB。此檔案只在本專案（FlowerVideoEditAI）的 main 分支維護，不修改上游原始碼。
// 工作流取自 ComfyUI 官方範本 3d_pixal3d_trellis2_image_to_model 的 TRELLIS.2 分支（去背 → 結構 → 形狀 → 放大 → 貼圖 → 減面、展 UV、烘焙）。
import { createHash } from "node:crypto";
import { z } from "toonflow:tool-zod";

const configSchema = z.object({
  comfyUrl: z.string().trim().default("http://127.0.0.1:8188"),
  ollamaUrl: z.string().trim().default("http://127.0.0.1:11434"),
  unetName: z.string().trim().min(1).default("trellis_2_bf16.safetensors"),
  timeoutMinutes: z.number().min(5).max(120).default(20),
});

const inputSchema = z.strictObject({
  image: z.string().trim().min(1).max(1024).describe("工作區內的圖片相對路徑（PNG、JPEG 或 WebP），例如 assets/xxx.png"),
  faces: z.number().int().min(5000).max(200000).optional().describe("目標面數，預設 50000；白模預演場景建議不超過 50000"),
  textureSize: z.union([z.literal(1024), z.literal(2048)]).optional().describe("貼圖邊長，預設 2048"),
  seed: z.number().int().min(0).max(2 ** 48).optional().describe("隨機種子；不填為隨機"),
});

const outputFolder = "assets/local3d";

function getBaseUrl(raw, label) {
  const text = String(raw ?? "").trim().replace(/\/+$/, "");
  if (!/^https?:\/\/[^\s/]+/i.test(text)) throw new Error(`${label}位址無效：${text || "（空白）"}`);
  return text;
}

function wait(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason ?? new Error("已取消"));
    const onAbort = () => { clearTimeout(timer); reject(signal.reason ?? new Error("已取消")); };
    const timer = setTimeout(() => { signal?.removeEventListener("abort", onAbort); resolve(); }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function describeComfyError(data) {
  if (!data || typeof data !== "object") return "";
  const lines = [];
  if (data.error?.message) lines.push(data.error.message + (data.error.details ? `：${data.error.details}` : ""));
  for (const [id, node] of Object.entries(data.node_errors ?? {})) {
    for (const item of node.errors ?? []) lines.push(`節點 ${id}（${node.class_type ?? "?"}）：${item.message ?? ""}${item.details ? ` ${item.details}` : ""}`);
  }
  return lines.join("\n");
}

async function requestJson(url, init, action) {
  let response;
  try { response = await fetch(url, init); }
  catch (error) {
    if (init.signal?.aborted) throw error;
    throw new Error(`${action}失敗：無法連線到 ${new URL(url).origin}，請確認服務已啟動`);
  }
  const text = await response.text();
  let data;
  try { data = text ? JSON.parse(text) : {}; } catch { data = undefined; }
  if (!response.ok) throw new Error(`${action}失敗（HTTP ${response.status}）${describeComfyError(data) ? "：\n" + describeComfyError(data) : text ? "：" + text.slice(0, 500) : ""}`);
  return data;
}

// 4090 只有 24 GB：TRELLIS.2 與 Ollama 的語言模型放不下，先請 Ollama 卸載；Ollama 沒開時略過。
async function releaseOllama(rawUrl, signal) {
  if (!rawUrl) return;
  const ollamaUrl = getBaseUrl(rawUrl, "Ollama ");
  try {
    const ps = await fetch(`${ollamaUrl}/api/ps`, { signal });
    if (!ps.ok) return;
    const { models } = await ps.json();
    for (const item of models ?? []) {
      const model = item.model ?? item.name;
      if (!model) continue;
      await fetch(`${ollamaUrl}/api/generate`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ model, keep_alive: 0 }), signal,
      });
    }
  } catch (error) {
    if (signal?.aborted) throw error;
  }
}

async function uploadImage(comfyUrl, bytes, mimeType, signal) {
  const extension = mimeType === "image/png" ? "png" : mimeType === "image/webp" ? "webp" : "jpg";
  // ACT: 以內容雜湊命名；ComfyUI 遇同名同內容會沿用，不會覆蓋使用者的其他檔案。
  const fileName = `toonflow3d_${createHash("sha256").update(bytes).digest("hex").slice(0, 16)}.${extension}`;
  const form = new FormData();
  form.append("image", new Blob([bytes], { type: mimeType }), fileName);
  form.append("type", "input");
  form.append("subfolder", "toonflow");
  const result = await requestJson(`${comfyUrl}/upload/image`, { method: "POST", body: form, signal }, "上傳圖片到 ComfyUI");
  if (!result?.name) throw new Error("ComfyUI 上傳圖片後沒有回傳檔名");
  return result.subfolder ? `${result.subfolder}/${result.name}` : result.name;
}

// ComfyUI 輸出放在 output/toonflow/<專案名稱>/ 下；專案名稱取工作區資料夾名，取不到時退回 toonflow/。
function getPrefix(cwd) {
  const folder = String(cwd ?? "").replace(/[\\/]+$/, "").split(/[\\/]/).pop().replace(/[\\/:*?"<>|]/g, "_").replace(/^\.+/, "").trim();
  return folder ? `toonflow/${folder}/trellis2` : "toonflow/trellis2";
}

function buildGraph(unetName, image, { faces, textureSize, seed }, prefix) {
  const sampler = (model, positive, negative, latent, steps, cfg, scheduler) => ({ class_type: "KSampler", inputs: {
    model, seed, steps, cfg, sampler_name: "euler", scheduler, positive, negative, latent_image: latent, denoise: 1,
  } });
  return {
    image: { class_type: "LoadImage", inputs: { image } },
    bgModel: { class_type: "LoadBackgroundRemovalModel", inputs: { bg_removal_name: "birefnet.safetensors" } },
    mask: { class_type: "RemoveBackground", inputs: { bg_removal_model: ["bgModel", 0], image: ["image", 0] } },
    // TRELLIS.2 的條件圖用 pad_factor 1.0（Pixal3D 才用 1.1），黑底置中裁成 1024 正方形。
    crop: { class_type: "ImageCropToMask", inputs: { images: ["image", 0], masks: ["mask", 0], width: 1024, height: 1024, pad_factor: 1, grow_mask: 0, background: "#000000" } },
    dino: { class_type: "CLIPVisionLoader", inputs: { clip_name: "dino_v3_vit_l.safetensors" } },
    cond: { class_type: "Trellis2Conditioning", inputs: { clip_vision_model: ["dino", 0], image: ["crop", 0] } },
    unet: { class_type: "UNETLoader", inputs: { unet_name: unetName, weight_dtype: "default" } },
    shapeVae: { class_type: "VAELoader", inputs: { vae_name: "trellis_2_shape_vae_bf16.safetensors" } },
    textureVae: { class_type: "VAELoader", inputs: { vae_name: "trellis_2_texture_vae_bf16.safetensors" } },
    // 結構與形狀階段的 CFG 只作用在後段、再做 RescaleCFG，數值與官方範本相同。
    structureCfg: { class_type: "CFGOverride", inputs: { model: ["unet", 0], cfg: 1, start_percent: 0.667, end_percent: 1 } },
    structureRescale: { class_type: "RescaleCFG", inputs: { model: ["structureCfg", 0], multiplier: 0.7 } },
    structureModel: { class_type: "ModelSamplingSD3", inputs: { model: ["structureRescale", 0], shift: 5 } },
    shapeCfg: { class_type: "CFGOverride", inputs: { model: ["unet", 0], cfg: 1, start_percent: 0.769, end_percent: 1 } },
    shapeModel: { class_type: "RescaleCFG", inputs: { model: ["shapeCfg", 0], multiplier: 0.5 } },
    structureLatent: { class_type: "EmptyTrellis2LatentStructure", inputs: { batch_size: 1 } },
    structureSample: sampler(["structureModel", 0], ["cond", 0], ["cond", 1], ["structureLatent", 0], 12, 7.5, "normal"),
    voxel: { class_type: "VaeDecodeStructureTrellis2", inputs: { samples: ["structureSample", 0], vae: ["shapeVae", 0], resolution: "32" } },
    shapeStage: { class_type: "Trellis2ShapeStage", inputs: { positive: ["cond", 0], negative: ["cond", 1], voxel: ["voxel", 0] } },
    shapeSample: sampler(["shapeModel", 0], ["shapeStage", 0], ["shapeStage", 1], ["shapeStage", 2], 20, 7.5, "normal"),
    upsample: { class_type: "Trellis2UpsampleStage", inputs: { positive: ["shapeStage", 0], negative: ["shapeStage", 1], shape_latent: ["shapeSample", 0], vae: ["shapeVae", 0], target_resolution: 1536 } },
    upsampleSample: sampler(["shapeModel", 0], ["upsample", 0], ["upsample", 1], ["upsample", 2], 12, 7.5, "simple"),
    shape: { class_type: "VaeDecodeShapeTrellis", inputs: { samples: ["upsampleSample", 0], vae: ["shapeVae", 0] } },
    textureStage: { class_type: "Trellis2TextureStage", inputs: { positive: ["upsample", 0], negative: ["upsample", 1], shape_latent: ["upsampleSample", 0] } },
    textureSample: sampler(["unet", 0], ["textureStage", 0], ["textureStage", 1], ["textureStage", 2], 12, 1, "normal"),
    colors: { class_type: "VaeDecodeTextureTrellis", inputs: { samples: ["textureSample", 0], vae: ["textureVae", 0], shape_subdivides: ["shape", 1] } },
    // 高模先重建成封閉網格，再減到目標面數、展 UV，最後從高模烘焙顏色、金屬度、粗糙度與法線貼圖。
    remesh: { class_type: "RemeshMesh", inputs: {
      mesh: ["shape", 0], resolution: 768, sign_mode: "solid", "sign_mode.fill": 20, "sign_mode.qef": false,
      band: 1, project_back: 0, fix_poles: false, smooth_iters: 20, drop_small_components: 0.01, precluster_max_verts: 20000000,
    } },
    decimate: { class_type: "DecimateMesh", inputs: { mesh: ["remesh", 0], target_face_count: faces, placement_mode: "midpoint" } },
    smooth: { class_type: "MeshSmoothNormals", inputs: { mesh: ["decimate", 0], crease_angle: 180 } },
    unwrap: { class_type: "UnwrapMesh", inputs: { mesh: ["smooth", 0], segmenter: "pec", resolution: textureSize, padding: 1, weld_distance: 0.0002 } },
    bake: { class_type: "BakeTextureFromVoxel", inputs: { mesh: ["unwrap", 0], voxel_colors: ["colors", 0], texture_size: textureSize, reference_mesh: ["shape", 0] } },
    normal: { class_type: "BakeNormalMapFromMesh", inputs: { low_poly: ["unwrap", 0], high_poly: ["remesh", 0], resolution: textureSize, cage_distance: 0.05, ignore_backfaces: true } },
    textured: { class_type: "ApplyTextureToMesh", inputs: { mesh: ["unwrap", 0], base_color: ["bake", 0], metallic: ["bake", 1], roughness: ["bake", 2], normal_map: ["normal", 0] } },
    final: { class_type: "MeshSmoothNormals", inputs: { mesh: ["textured", 0], crease_angle: 180 } },
    save: { class_type: "SaveGLB", inputs: { mesh: ["final", 0], filename_prefix: prefix } },
  };
}

async function stopPrompt(comfyUrl, promptId) {
  const init = body => ({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(5000) });
  await fetch(`${comfyUrl}/queue`, init({ delete: [promptId] })).catch(() => undefined);
  await fetch(`${comfyUrl}/interrupt`, init({ prompt_id: promptId })).catch(() => undefined);
}

async function freeComfyIfIdle(comfyUrl, promptId) {
  try {
    // 剛中斷的任務要一點時間才會停下；佇列只剩它時稍等，最多 10 秒。還有別的任務排隊就不卸載。
    for (let attempt = 0; attempt < 10; attempt++) {
      const queue = await (await fetch(`${comfyUrl}/queue`, { signal: AbortSignal.timeout(5000) })).json();
      const busy = [...queue.queue_running ?? [], ...queue.queue_pending ?? []];
      if (!busy.length) {
        await fetch(`${comfyUrl}/free`, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ unload_models: true, free_memory: true }), signal: AbortSignal.timeout(5000),
        });
        return;
      }
      if (busy.some(item => item?.[1] !== promptId)) return;
      await wait(1000);
    }
  } catch { /* 釋放顯存失敗不影響已完成的模型 */ }
}

async function waitForGlb(comfyUrl, promptId, deadline, timeoutMinutes, signal) {
  let missingChecks = 0;
  while (true) {
    if (Date.now() > deadline) throw new Error(`等待 ComfyUI 超過 ${timeoutMinutes} 分鐘仍未完成；任務 ${promptId} 可能仍在 ComfyUI 中執行`);
    await wait(3000, signal);
    const history = await requestJson(`${comfyUrl}/history/${encodeURIComponent(promptId)}`, { signal }, "查詢 ComfyUI 任務");
    const entry = history?.[promptId];
    if (!entry) {
      if (++missingChecks % 10) continue;
      const queue = await requestJson(`${comfyUrl}/queue`, { signal }, "查詢 ComfyUI 佇列");
      if (![...queue.queue_running ?? [], ...queue.queue_pending ?? []].some(item => item?.[1] === promptId)) throw new Error(`ComfyUI 找不到任務 ${promptId}（可能已重新啟動）`);
      continue;
    }
    if (entry.status?.status_str === "error") {
      const failure = entry.status.messages?.find(([event]) => event === "execution_error")?.[1];
      throw new Error(`ComfyUI 生成失敗：${failure ? `節點 ${failure.node_id}（${failure.node_type}）：${String(failure.exception_message ?? "").trim()}` : "未知錯誤"}`);
    }
    if (!entry.status?.completed) continue;
    const saved = Object.values(entry.outputs?.save ?? {}).flatMap(value => Array.isArray(value) ? value : [])
      .find(item => typeof item?.filename === "string" && item.filename.toLowerCase().endsWith(".glb"));
    if (!saved) throw new Error("ComfyUI 已完成，但存檔節點沒有輸出 GLB");
    const query = new URLSearchParams({ filename: saved.filename, subfolder: saved.subfolder ?? "", type: saved.type ?? "output" });
    const response = await fetch(`${comfyUrl}/view?${query}`, { signal });
    if (!response.ok) throw new Error(`下載 ComfyUI 輸出失敗（HTTP ${response.status}）`);
    return new Uint8Array(await response.arrayBuffer());
  }
}

function timestamp() {
  const now = new Date();
  const pad = value => String(value).padStart(2, "0");
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
}

export default {
  validateConfig(config) {
    const parsed = configSchema.parse(config);
    getBaseUrl(parsed.comfyUrl, "ComfyUI ");
    return parsed;
  },
  createTools(context) {
    const config = configSchema.parse(context.config);
    return [{
      name: "imageTo3d",
      label: "圖片轉 3D 模型（本機 TRELLIS.2）",
      description: "把工作區內的一張圖片轉成有貼圖的 GLB 3D 模型（本機 ComfyUI TRELLIS.2，自動去背），新檔存到 assets/local3d/，不覆蓋既有檔案。適合單一物件、道具、角色；圖片要主體完整、背景單純。回傳 path、bytes、faces；之後可用白模預演節點的 editorImportModel 匯入場景。約需 2–4 分鐘。",
      parameters: z.toJSONSchema(inputSchema),
      executionMode: "sequential",
      async execute(_id, raw, signal) {
        const input = inputSchema.parse(raw);
        signal?.throwIfAborted();
        const mimeType = await context.files.detectImageMimeType(input.image, true);
        if (!["image/png", "image/jpeg", "image/webp"].includes(mimeType ?? "")) throw new Error(`不是可用的圖片（PNG、JPEG、WebP）：${input.image}`);
        const bytes = await context.files.readFile(input.image, true, { signal, maxBytes: 30 * 1024 * 1024 });
        const comfyUrl = getBaseUrl(config.comfyUrl, "ComfyUI ");
        const started = Date.now();

        await releaseOllama(config.ollamaUrl, signal);
        const uploaded = await uploadImage(comfyUrl, bytes, mimeType, signal);
        const options = { faces: input.faces ?? 50000, textureSize: input.textureSize ?? 2048, seed: input.seed ?? Math.floor(Math.random() * 2 ** 48) };
        const submitted = await requestJson(`${comfyUrl}/prompt`, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ prompt: buildGraph(config.unetName, uploaded, options, getPrefix(context.cwd)), client_id: "toonflow" }), signal,
        }, "送出 ComfyUI 工作流");
        const promptId = submitted?.prompt_id;
        if (!promptId) throw new Error("ComfyUI 沒有回傳 prompt_id");
        let glb;
        try {
          glb = await waitForGlb(comfyUrl, promptId, started + config.timeoutMinutes * 60000, config.timeoutMinutes, signal);
        } catch (error) {
          if (signal?.aborted) await stopPrompt(comfyUrl, promptId);
          throw error;
        } finally {
          await freeComfyIfIdle(comfyUrl, promptId);
        }
        if (glb.byteLength > 50 * 1024 * 1024) throw new Error(`產生的 GLB 有 ${(glb.byteLength / 1048576).toFixed(1)} MB，超過白模預演 50 MB 上限；請降低 faces 或 textureSize 再試`);
        const stem = input.image.split("/").pop().replace(/\.[^.]+$/, "").replace(/[^\p{L}\p{N}_-]+/gu, "_").slice(0, 60) || "model";
        const path = `${outputFolder}/${stem}_${timestamp()}.glb`;
        await context.files.mkdir(outputFolder, true);
        await context.files.writeFile(path, glb, true);
        const result = { path, bytes: glb.byteLength, faces: options.faces, textureSize: options.textureSize, seed: options.seed, seconds: Math.round((Date.now() - started) / 1000), mimeType: "model/gltf-binary" };
        return { content: [{ type: "text", text: JSON.stringify(result) }], details: result };
      },
    }];
  },
};

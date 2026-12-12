// 依 Ollama 實際安裝的模型，重建 Toonflow 語言模型設定裡 `ollama` 供應商的模型清單。
// start.ps1 每次啟動都會在打開網頁前執行它；手動用法（Toonflow Server 要在執行中）：bun localStack\syncOllamaModels.ts
// 透過 Toonflow 的設定 API 寫入，不直接改 data/settings.json；寫完要重新整理所有開著的 Toonflow 頁面，
// 否則頁面會把它記憶體裡的舊設定整份存回去，清單又被蓋掉。

const toonflowUrl = "http://127.0.0.1:3000";
const ollamaUrl = "http://127.0.0.1:11434";
// 清單第一個是新對話的預設模型；各台電腦依顯存選的不同（24 GB 用 qwen3.8:27b，16 GB 用 gemma4:12b），
// 所以保留原本排第一的模型，只有它已被刪除或清單是空的時，才用這個備用值。
const fallbackDefault = "qwen3.8:27b";
// Ollama 0.40 在 4090 上給 27B 模型的預設上下文；Toonflow 設得比實際大，長對話會被 Ollama 默默截斷。
const maxContext = 65536;
const headers = { "Content-Type": "application/json", "x-toonflow-workspace": "1", Origin: toonflowUrl };

async function getJson(url: string, init?: RequestInit) {
  const response = await fetch(url, init).catch(() => { throw new Error(`連不上 ${url}，請確認服務已啟動`); });
  const body = await response.json() as any;
  if (!response.ok || (body?.code !== undefined && body.code !== 200)) throw new Error(`${url} 回應錯誤（HTTP ${response.status}）：${body?.message ?? ""}`);
  return { body, revision: response.headers.get("x-toonflow-settings-revision") };
}

const { body: { data: settings }, revision } = await getJson(`${toonflowUrl}/api/settings/get`, { headers });
settings.customProviders ??= [];
let provider = settings.customProviders.find((item: any) => item.id === "ollama");
if (!provider) {
  // 新電腦還沒建立供應商時，用 readme 第三節的值建立；金鑰不能留空。
  provider = { id: "ollama", label: "Ollama（本機）", apiUrl: `${ollamaUrl}/v1`, apiKey: "ollama", protocol: "openai-completions", models: [] };
  settings.customProviders.push(provider);
}

const { body: { models: tags } } = await getJson(`${ollamaUrl}/api/tags`) as { body: { models: { name: string }[] } };
const existing = new Map(provider.models.map((model: any) => [model.id, model]));
const models: any[] = [];
for (const { name } of tags.sort((a, b) => a.name.localeCompare(b.name))) {
  const { body: show } = await getJson(`${ollamaUrl}/api/show`, { method: "POST", body: JSON.stringify({ model: name }) });
  const capabilities: string[] = show.capabilities ?? [];
  // Agent 需要工具呼叫；嵌入模型等沒有 completion 的也略過。
  if (!capabilities.includes("completion") || !capabilities.includes("tools")) {
    console.log(`略過 ${name}（${capabilities.join(", ")}）`);
    continue;
  }
  const native = Number(Object.entries(show.model_info ?? {}).find(([key]) => key.endsWith(".context_length"))?.[1] ?? 32768);
  const contextWindow = Math.min(native, maxContext);
  // 已經存在的模型保留原本的設定（例如手動調過的上下文或名稱）。
  const model = existing.get(name) ?? { id: name, label: `${name}（本機）`, contextWindow, maxOutputTokens: Math.min(16384, Math.floor(contextWindow / 4)) };
  if (capabilities.includes("thinking")) model.reasoningEfforts ??= { off: "none", low: "low", medium: "medium", high: "high" };
  models.push(model);
}
const currentDefault = provider.models[0]?.id;
const defaultModel = models.some(model => model.id === currentDefault) ? currentDefault : fallbackDefault;
models.sort((a, b) => Number(b.id === defaultModel) - Number(a.id === defaultModel));
const removed = provider.models.filter((model: any) => !models.some(item => item.id === model.id)).map((model: any) => model.id);
provider.models = models;

await getJson(`${toonflowUrl}/api/settings/save`, {
  method: "PUT", headers,
  body: JSON.stringify({ settings, ...(revision === null ? {} : { expectedRevision: Number(revision) }) }),
});
console.log(`已寫入 ${models.length} 個模型：${models.map(model => model.id).join("、")}`);
if (removed.length) console.log(`已移除 Ollama 裡找不到的模型：${removed.join("、")}`);
console.log("若已有開著的 Toonflow 頁面，請立刻重新整理（F5），否則舊頁面會把清單蓋回去。");

const cost = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };

const number = (value, fallback) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

const rootUrl = (value) => value.replace(/\/+$/, "").replace(/\/v1$/, "");

const reasoningFrom = (id) => !/(?:^|[-_])no[-_]?thinking(?:[-_]|$)/i.test(id);

const inputFrom = (item, previous) => {
  const mods = item.architecture?.input_modalities;
  if (Array.isArray(mods) && mods.includes("image")) return ["text", "image"];
  return previous.input || ["text"];
};

const modelFrom = (item, defaults, previous = {}) => ({
  id: item.id,
  name: item.name || previous.name || item.id,
  reasoning: previous.reasoning ?? reasoningFrom(item.id),
  input: inputFrom(item, previous),
  contextWindow: previous.contextWindow || item.context_length || defaults.contextWindow,
  maxTokens: previous.maxTokens || defaults.maxTokens,
  cost,
});

export async function discover(url, defaults, previous = new Map(), signal) {
  const response = await fetch(`${url}/v1/models`, { signal });
  if (!response.ok) throw new Error(`llama-swap: ${response.status}`);
  const payload = await response.json();
  const exclude = defaults.exclude;
  return (payload.data || [])
    .filter((item) => item.id && !exclude.test(item.id))
    .map((item) => modelFrom(item, defaults, previous.get(item.id)));
}

export async function probe(url, id, signal) {
  const response = await fetch(`${url}/props?model=${encodeURIComponent(id)}`, { signal });
  if (!response.ok) throw new Error(`llama-swap props: ${response.status}`);
  const props = await response.json();
  const contextWindow = number(props?.default_generation_settings?.n_ctx, undefined);
  const input = props?.modalities?.vision ? ["text", "image"] : ["text"];
  return { contextWindow, input };
}

export default async function (pi) {
  const url = rootUrl(process.env.LLAMA_SWAP_URL || "http://localhost:8080");
  const provider = process.env.LLAMA_SWAP_PROVIDER || "llama-swap";
  const defaults = {
    contextWindow: number(process.env.LLAMA_SWAP_CONTEXT_WINDOW, 128000),
    maxTokens: number(process.env.LLAMA_SWAP_MAX_TOKENS, 32000),
    exclude: new RegExp(process.env.LLAMA_SWAP_EXCLUDE || "image|diffusion|sdxl|flux|krea|lowvram", "i"),
  };
  let models = await discover(url, defaults);

  const register = () => pi.registerProvider(provider, {
    name: "llama-swap",
    baseUrl: `${url}/v1`,
    apiKey: "none",
    api: "openai-completions",
    models,
    async refreshModels({ signal }) {
      models = await discover(url, defaults, new Map(models.map((model) => [model.id, model])), signal);
      return models;
    },
  });

  register();

  pi.on("before_agent_start", async (_event, ctx) => {
    if (ctx.model?.provider !== provider) return;
    const index = models.findIndex((model) => model.id === ctx.model.id);
    if (index < 0) return;
    try {
      const metadata = await probe(url, ctx.model.id);
      models[index] = { ...models[index], ...metadata };
      register();
    } catch {}
  });
}

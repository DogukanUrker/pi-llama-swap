import test from "node:test";
import assert from "node:assert/strict";
import { discover, probe } from "../extensions/llama-swap.js";

test("discovers chat models", async (t) => {
  t.mock.method(globalThis, "fetch", async () => new Response(JSON.stringify({
    data: [{ id: "model-a" }, { id: "bonsai-image-4b" }],
  })));
  const models = await discover("http://hub:11434", {
    contextWindow: 128000,
    maxTokens: 32000,
    exclude: /image/,
  });
  assert.deepEqual(models.map((model) => model.id), ["model-a"]);
  assert.equal(models[0].contextWindow, 128000);
  assert.equal(models[0].reasoning, true);
});

test("only disables thinking for explicit nothinking models", async (t) => {
  t.mock.method(globalThis, "fetch", async () => new Response(JSON.stringify({
    data: [{ id: "qwen-thinking" }, { id: "qwen-nothinking-q4" }],
  })));
  const models = await discover("http://hub:11434", {
    contextWindow: 128000,
    maxTokens: 32000,
    exclude: /image/,
  });
  assert.deepEqual(models.map((model) => model.reasoning), [true, false]);
});

test("probes runtime metadata", async (t) => {
  t.mock.method(globalThis, "fetch", async () => new Response(JSON.stringify({
    default_generation_settings: { n_ctx: 220160 },
    modalities: { vision: true },
  })));
  assert.deepEqual(await probe("http://hub:11434", "model-a"), {
    contextWindow: 220160,
    input: ["text", "image"],
  });
});

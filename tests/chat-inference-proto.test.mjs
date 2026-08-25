import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

import { build } from "esbuild";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

async function loadModule() {
  const temporary = await mkdtemp(path.join(os.tmpdir(), "grok-chat-inference-proto-"));
  const output = path.join(temporary, "converters.mjs");
  await build({
    entryPoints: [path.join(repoRoot, "source/packages/chat-inference-proto/converters.ts")],
    outfile: output,
    bundle: true,
    format: "esm",
    platform: "node",
    target: "node22",
  });
  const module = await import(`${pathToFileURL(output).href}?${Date.now()}`);
  return { module, dispose: () => rm(temporary, { recursive: true, force: true }) };
}

test("inference tools without a parameter schema encode an empty Struct", async () => {
  const loaded = await loadModule();
  try {
    const request = loaded.module.buildStreamRequest({
      messages: [],
      requestedModel: { modelId: "test-model", maxMode: false, parameters: [], builtInModel: false },
      tools: [{ name: "NoSchema", description: "A tool with no parameter schema." }],
    });

    assert.deepEqual(request.tools[0].parameters.toJson(), {});
  } finally {
    await loaded.dispose();
  }
});

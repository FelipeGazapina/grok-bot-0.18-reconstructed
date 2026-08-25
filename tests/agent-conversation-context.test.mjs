import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";

import { build } from "esbuild";

const repoRoot = path.resolve(import.meta.dirname, "..");

async function loadModule() {
  const temporary = await mkdtemp(path.join(os.tmpdir(), "grok-agent-conversation-context-"));
  const output = path.join(temporary, "conversation-context.mjs");
  await build({
    stdin: {
      contents: [
        'export { createContext } from "./source/packages/context/core.ts";',
        'export * from "./source/packages/agent/utils/conversation-context.ts";',
      ].join("\n"),
      resolveDir: repoRoot,
      sourcefile: "conversation-context-test-entry.ts",
    },
    outfile: output,
    bundle: true,
    format: "esm",
    platform: "node",
    target: "node22",
  });
  const module = await import(`${pathToFileURL(output).href}?${Date.now()}`);
  return { module, dispose: () => rm(temporary, { recursive: true, force: true }) };
}

test("agent run context stamps the conversation id for inference requests", async () => {
  const loaded = await loadModule();
  try {
    const context = loaded.module.withConversationIdContext(loaded.module.createContext(), "agent-123");
    assert.equal(context.get(loaded.module.agentConversationIdKey), "agent-123");
    assert.equal(context.get(loaded.module.inferenceConversationIdKey), "agent-123");
  } finally {
    await loaded.dispose();
  }
});

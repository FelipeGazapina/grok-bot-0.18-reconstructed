import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

import { build } from "esbuild";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

async function loadModule() {
  const temporary = await mkdtemp(path.join(os.tmpdir(), "grok-agent-run-error-"));
  const output = path.join(temporary, "agent-run-error.mjs");
  await build({
    entryPoints: [path.join(repoRoot, "source/host/extensions/transcript/agent-run-error.ts")],
    outfile: output,
    bundle: true,
    format: "esm",
    platform: "node",
    target: "node22",
  });
  const module = await import(`${pathToFileURL(output).href}?${Date.now()}`);
  return { module, dispose: () => rm(temporary, { recursive: true, force: true }) };
}

test("Connect errors are inspected with the generated ErrorDetails type", async () => {
  const loaded = await loadModule();
  try {
    const error = new Error("[invalid_argument] conversation_id is required");
    let inspectedType;
    error.findDetails = type => {
      if (type == null) throw new TypeError("detail type is required");
      inspectedType = type;
      return [];
    };

    assert.equal(loaded.module.findBackendConnectError(error, false), error);
    assert.equal(loaded.module.formatAgentRunError(error), error.message);
    assert.equal(inspectedType.typeName, "aiserver.v1.ErrorDetails");
  } finally {
    await loaded.dispose();
  }
});

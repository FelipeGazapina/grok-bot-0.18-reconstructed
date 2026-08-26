import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";

import { build } from "esbuild";

const repoRoot = path.resolve(import.meta.dirname, "..");

async function loadModule() {
  const temporary = await mkdtemp(path.join(os.tmpdir(), "grok-cloud-agent-tool-contract-"));
  const output = path.join(temporary, "cloud-agent-tool-contract.mjs");
  await build({
    stdin: {
      contents: [
        'export { createCloudAgentTool } from "./source/host/cloud-agents/cloud-agent-tool.ts";',
        'export { renderToolResultOrError } from "./source/packages/agent/tools/core.ts";',
        'export { buildSuccessResult } from "./source/host/runner/tools/communicate-tool.ts";',
      ].join("\n"),
      resolveDir: repoRoot,
      sourcefile: "cloud-agent-tool-contract-test-entry.ts",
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

function createDependencies() {
  return {
    api: {},
    launchedIds: new Set(),
    agentDir: "/tmp/agent",
    async writeBoxFile() {},
  };
}

test("CloudAgent results pass through the production tool renderer", async () => {
  const loaded = await loadModule();
  try {
    const tool = loaded.module.createCloudAgentTool(createDependencies());
    const rendered = await loaded.module.renderToolResultOrError(
      {},
      tool,
      { result: loaded.module.buildSuccessResult("Cloud agent launched.") },
      {},
    );

    assert.deepEqual(rendered.content, [{ type: "text", text: "Cloud agent launched." }]);
  } finally {
    await loaded.dispose();
  }
});

test("CloudAgent exposes the action schema required by inference", async () => {
  const loaded = await loadModule();
  try {
    const tool = loaded.module.createCloudAgentTool(createDependencies());
    const schema = tool.parameters.jsonSchema;

    assert.deepEqual(schema.required, ["action"]);
    assert.ok(schema.properties.action.enum.includes("launch"));
    assert.equal(typeof tool.serializeError, "function");
  } finally {
    await loaded.dispose();
  }
});

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

import { build } from "esbuild";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

async function loadModule() {
  const temporary = await mkdtemp(path.join(os.tmpdir(), "grok-docker-cli-runtime-"));
  const output = path.join(temporary, "docker-cli-runtime.mjs");
  await build({
    entryPoints: [path.join(repoRoot, "source/electron-main/box/docker-cli-runtime.ts")],
    outfile: output,
    bundle: true,
    format: "esm",
    platform: "node",
    target: "node22",
  });
  const module = await import(`${pathToFileURL(output).href}?${Date.now()}`);
  return { module, dispose: () => rm(temporary, { recursive: true, force: true }) };
}

test("macOS GUI runtime finds Homebrew Docker outside its restricted PATH", async () => {
  const loaded = await loadModule();
  try {
    const checked = [];
    const resolved = await loaded.module.resolveDockerExecutable({
      environment: { PATH: "/usr/bin:/bin:/usr/sbin:/sbin" },
      platform: "darwin",
      canExecute: async candidate => {
        checked.push(candidate);
        return candidate === "/opt/homebrew/bin/docker";
      },
    });
    assert.equal(resolved, "/opt/homebrew/bin/docker");
    assert.deepEqual(checked, [
      "/usr/bin/docker",
      "/bin/docker",
      "/usr/sbin/docker",
      "/sbin/docker",
      "/opt/homebrew/bin/docker",
    ]);
  } finally {
    await loaded.dispose();
  }
});

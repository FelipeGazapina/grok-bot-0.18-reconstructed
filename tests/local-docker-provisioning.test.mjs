import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

import { build } from "esbuild";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

async function loadModule() {
  const temporary = await mkdtemp(path.join(os.tmpdir(), "grok-local-docker-provisioning-"));
  const output = path.join(temporary, "local-docker-provisioning.mjs");
  await build({
    entryPoints: [path.join(repoRoot, "source/electron-main/box/local-docker-provisioning.ts")],
    outfile: output,
    bundle: true,
    format: "esm",
    platform: "node",
    target: "node22",
  });
  const module = await import(`${pathToFileURL(output).href}?${Date.now()}`);
  return { module, dispose: () => rm(temporary, { recursive: true, force: true }) };
}

test("local Docker provisioning serializes callers with different credentials", async () => {
  const loaded = await loadModule();
  try {
    let active = 0;
    let peakActive = 0;
    const releases = [];
    const provision = loaded.module.createLocalDockerProvisioner(async credential => {
      active += 1;
      peakActive = Math.max(peakActive, active);
      await new Promise(resolve => releases.push(resolve));
      active -= 1;
      return credential ?? "base";
    });

    const base = provision();
    const credentialed = provision("inference-token");
    await new Promise(resolve => setImmediate(resolve));

    assert.equal(peakActive, 1);
    assert.equal(releases.length, 1);

    releases.shift()();
    assert.equal(await base, "base");
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(releases.length, 1);
    assert.equal(peakActive, 1);

    releases.shift()();
    assert.equal(await credentialed, "inference-token");
    assert.equal(peakActive, 1);
  } finally {
    await loaded.dispose();
  }
});

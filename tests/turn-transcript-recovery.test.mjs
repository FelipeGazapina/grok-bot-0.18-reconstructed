import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";

import { build } from "esbuild";

const repoRoot = path.resolve(import.meta.dirname, "..");

async function loadModule() {
  const temporary = await mkdtemp(path.join(os.tmpdir(), "grok-turn-transcript-recovery-"));
  const output = path.join(temporary, "turn-run-shell.mjs");
  await build({
    entryPoints: [path.join(repoRoot, "source/host/runner/turn-run-shell.ts")],
    outfile: output,
    bundle: true,
    format: "esm",
    platform: "node",
    target: "node22",
  });
  const module = await import(`${pathToFileURL(output).href}?${Date.now()}`);
  return { module, dispose: () => rm(temporary, { recursive: true, force: true }) };
}

test("persistent turns recover the transcript journal before checkpoint preparation", async () => {
  const loaded = await loadModule();
  try {
    const calls = [];
    const checkpoint = { summaryArchives: [], turnTimings: [] };
    const blobStore = {};
    const host = {
      transcriptMirror: {
        async recover(context, transcriptId, durableCheckpoint, durableBlobStore) {
          calls.push([context, transcriptId, durableCheckpoint, durableBlobStore]);
        },
      },
      getTranscriptId: () => "conversation-123",
      getBlobStore: () => blobStore,
    };
    const context = { requestId: "request-123" };

    await loaded.module.recoverTurnTranscript(
      host,
      context,
      checkpoint,
      true,
    );

    assert.deepEqual(calls, [[context, "conversation-123", checkpoint, blobStore]]);
  } finally {
    await loaded.dispose();
  }
});

test("no-storage turns clear transcript journal state without recovering it", async () => {
  const loaded = await loadModule();
  try {
    const calls = [];
    const checkpoint = { summaryArchives: [], turnTimings: [] };
    const host = {
      transcriptMirror: {
        async skipCheckpoint(context, transcriptId, durableCheckpoint) {
          calls.push([context, transcriptId, durableCheckpoint]);
        },
      },
      getTranscriptId: () => "conversation-private",
      getBlobStore: () => ({}),
    };
    const context = { requestId: "request-private" };

    await loaded.module.recoverTurnTranscript(
      host,
      context,
      checkpoint,
      false,
    );

    assert.deepEqual(calls, [[context, "conversation-private", checkpoint]]);
  } finally {
    await loaded.dispose();
  }
});

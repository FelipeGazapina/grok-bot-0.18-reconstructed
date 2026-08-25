import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";

import {
  PRODUCTION_ENTRYPOINTS,
  REQUIRED_PACKAGED_ARTIFACTS,
  inspectPackagedArtifacts,
  verifyEntrypointGraph,
} from "../scripts/native-e2e-check.mjs";

const rendererProvenance = "dist/renderer-artifact-provenance.json";
const rendererManifest = {
  runtimeComposition: [{
    runtime: "renderer",
    path: "dist/renderer",
    mode: "checksum-pinned-artifact-runtime",
    provenance: rendererProvenance,
  }],
};

function fixtureRead(overrides = {}) {
  const files = new Map([
    ["package.json", Buffer.from(JSON.stringify({ main: PRODUCTION_ENTRYPOINTS.main, sandLab: false }))],
    ["dist/reconstruction-build.json", Buffer.from(JSON.stringify(rendererManifest))],
    [rendererProvenance, Buffer.from("{}")],
    ["dist/renderer/index.html", Buffer.from('<script type="module" src="./assets/index.js"></script>')],
    ["dist/renderer/assets/index.js", Buffer.from("renderer")],
    ...Object.entries(overrides),
  ]);
  return async relative => {
    if (!files.has(relative)) throw new Error(`missing fixture ${relative}`);
    return files.get(relative);
  };
}

test("packaged artifact inspection follows renderer provenance declared by the build", async () => {
  const listing = [...REQUIRED_PACKAGED_ARTIFACTS, rendererProvenance];
  const diagnostics = await inspectPackagedArtifacts({ list: async () => listing, read: fixtureRead() });
  assert.equal(diagnostics.find(item => item.check === `artifact:${rendererProvenance}`)?.status, "pass");
  assert.equal(diagnostics.some(item => item.check.includes("renderer-source-provenance")), false);
});

test("native entrypoint verification delegates checksum-pinned renderers to the full inventory verifier", async () => {
  let received = null;
  const diagnostics = await verifyEntrypointGraph({
    readArtifact: fixtureRead(),
    immutableRoot: "/tmp/immutable-app",
    sourceRoot: "/tmp/source",
    provenanceManifest: rendererManifest,
    archivePath: "/tmp/reconstructed.asar",
    verifyArtifactRenderer: async options => {
      received = options;
      return { fileCount: 131, extension: { chunks: [{}, {}] } };
    },
  });
  assert.deepEqual(received, {
    archivePath: "/tmp/reconstructed.asar",
    sourceRendererRoot: path.join("/tmp/immutable-app", "dist", "renderer"),
    provenancePath: rendererProvenance,
  });
  assert.match(diagnostics.find(item => item.check === "entrypoint:renderer")?.detail ?? "", /verified 131 files with 2 provenance-recorded/);
  assert.equal(diagnostics.find(item => item.check === "entrypoint:renderer")?.status, "pass");
});

test("native entrypoint verification fails closed when renderer inventory verification rejects", async () => {
  const diagnostics = await verifyEntrypointGraph({
    readArtifact: fixtureRead(),
    immutableRoot: "/tmp/immutable-app",
    sourceRoot: "/tmp/source",
    provenanceManifest: rendererManifest,
    archivePath: "/tmp/reconstructed.asar",
    verifyArtifactRenderer: async () => { throw new Error("renderer byte drift"); },
  });
  const renderer = diagnostics.find(item => item.check === "entrypoint:renderer");
  assert.equal(renderer?.status, "fail");
  assert.match(renderer?.detail ?? "", /renderer byte drift/);
});

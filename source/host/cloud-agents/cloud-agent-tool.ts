import { z } from "zod";

import { posixPathFromFileUrl } from "../../shared/node/paths.js";
import { sandQuietWorkOriginKey } from "../sand-quiet-work-origin.js";
import { defineCommunicateTool } from "../runner/tools/communicate-tool.js";
import { loadCloudAgentImages, type CloudAgentImage } from "./cloud-agent-images.js"; import { dumpCloudAgentTranscript } from "./cloud-agent-transcript-dump.js";
export class SandCloudAgentToolInputError extends Error { constructor(message: string) { super(message); this.name = "SandCloudAgentToolInputError"; } }
export const CANCELLED_BEFORE_CLOUD_AGENT_CALL = "The cloud agent action was cancelled."; export const DESTRUCTIVE_ACTIONS = new Set(["cancel", "archive", "unarchive", "delete"]); export const REVIEW_GATED_ACTIONS = new Set(["launch", "reply", "rename", "cancel", "archive", "unarchive", "delete"]); export { sandQuietWorkOriginKey };
export const cloudAgentEnvironment = z.discriminatedUnion("type", [
  z.object({ type: z.literal("cloud") }),
  z.object({
    type: z.literal("pool"),
    name: z.string().trim().min(1).optional(),
    team_id: z.number().int().positive().optional(),
  }),
  z.object({
    type: z.literal("machine"),
    name: z.string().trim().min(1),
    team_id: z.number().int().positive().optional(),
  }),
  z.object({
    type: z.literal("environment"),
    id: z.string().trim().min(1).optional(),
    name: z.string().trim().min(1).optional(),
  }),
]).describe(
  "Optional launch environment: cloud for a Cursor-managed VM, pool for a self-hosted worker pool, machine for one named private worker, or environment for a saved Cloud Agents environment.",
);

export const cloudAgentParameters = z.object({
  action: z.enum([
    "launch", "list", "models", "get", "dump", "watch", "reply",
    "rename", "cancel", "archive", "unarchive", "delete", "list_artifacts",
  ]).describe("Cloud-agent operation to perform."),
  prompt: z.string().trim().optional().describe("Instruction text. Required for launch and reply."),
  images: z.array(z.object({
    url: z.string().trim().min(1).describe("Absolute file:// URL of an image."),
  })).optional().describe("Optional images for launch or reply."),
  repo_url: z.string().trim().optional().describe("GitHub repository URL. Required for launch unless a saved environment supplies its repositories."),
  starting_ref: z.string().trim().optional().describe("Optional branch or commit for launch."),
  model: z.string().trim().optional().describe("Optional model override explicitly requested by the user."),
  model_params: z.record(z.string(), z.string()).optional().describe("Optional model parameter map; requires model."),
  title: z.string().trim().optional().describe("Optional launch title; required for rename."),
  environment: cloudAgentEnvironment.optional().describe("Optional launch environment."),
  interrupt: z.boolean().optional().describe("For reply, interrupt an active run instead of queueing the follow-up."),
  agent_id: z.string().trim().optional().describe("Cloud agent id (bc-...)."),
  scope: z.enum(["launched", "all"]).optional().describe("For list, choose agents launched in this session or all account agents."),
  include_archived: z.boolean().optional().describe("For list, include archived agents."),
  limit: z.number().int().positive().optional().describe("For list, maximum agents to return."),
  confirm: z.boolean().optional().describe("Must be true after user confirmation for destructive actions."),
}).superRefine((value, ctx) => {
  for (const [index, image] of (value.images ?? []).entries()) {
    if (posixPathFromFileUrl(image.url) == null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["images", index, "url"],
        message: "each images url must be an absolute file:// url (https:// is not supported here)",
      });
    }
  }
});

export type CloudAgentEnvironment = z.infer<typeof cloudAgentEnvironment>;
export type CloudAgentToolArgs = z.infer<typeof cloudAgentParameters>;
export interface CloudModelParam { id: string; values: readonly { value: string }[]; incompatibleWith?: Readonly<Record<string, readonly string[]>> }
export interface CloudModelCatalogEntry { id: string; displayName?: string; aliases: readonly string[]; params: readonly CloudModelParam[]; incompatibilities?: readonly string[] }
export interface CloudAgentSummary { bcId: string; name: string; status: string; isArchived: boolean; branchName: string; prUrl: string; url: string }
export interface CloudAgentDetail extends CloudAgentSummary { filesChanged: number; linesAdded: number; linesRemoved: number; error?: string }
export interface CloudAgentApi { launch(args: Record<string, unknown>): Promise<{ bcId: string; url: string }>; list(args: { limit?: number; includeArchived?: boolean }): Promise<CloudAgentSummary[]>; listModels(): Promise<CloudModelCatalogEntry[]>; get(id: string): Promise<CloudAgentDetail | null>; getTranscriptDump(args: { bcId: string }): Promise<{ status: string; lineCount: number; jsonl: string } | null>; reply(args: Record<string, unknown>): Promise<{ runId: string }>; rename(id: string, title: string): Promise<unknown>; cancel(id: string): Promise<unknown>; setArchived(id: string, archived: boolean): Promise<unknown>; delete(id: string): Promise<unknown>; listArtifacts(id: string): Promise<readonly { path: string; sizeBytes: number }[]> }
export interface CloudAgentToolContext { readonly signal: AbortSignal; get(key: typeof sandQuietWorkOriginKey): unknown }
export interface CloudAgentToolDeps { readonly api: CloudAgentApi; readonly launchedIds: Set<string>; readonly agentDir: string; readonly readBoxFile?: (ctx: CloudAgentToolContext, path: string) => Promise<Uint8Array>; readonly writeBoxFile: (ctx: CloudAgentToolContext, path: string, data: Uint8Array) => Promise<unknown>; readonly toolCallId?: string; readonly reviewAction?: (args: { args: CloudAgentToolArgs; toolCallId: string; images: readonly CloudAgentImage[]; signal?: AbortSignal }) => Promise<{ allowed: boolean; reason: string }>; readonly watch?: (id: string, options: { quietOrigin: unknown; afterFollowup?: boolean }) => void; readonly onLaunched?: (event: { bcId: string; model?: string }) => void; readonly onFollowupSent?: (event: { bcId: string; interrupt: boolean; model?: string }) => void }

export function cloudAgentRuntimeDescription(environment?: CloudAgentEnvironment): string { if (environment == null || environment.type === "cloud") return "a Cursor VM"; if (environment.type === "pool") return environment.name == null ? "an eligible self-hosted pool" : `the '${environment.name}' self-hosted pool`; if (environment.type === "machine") return `the '${environment.name}' private worker`; return `a Cursor VM in the '${environment.name ?? environment.id}' saved environment`; }
export function toCloudAgentEnvironment(environment?: CloudAgentEnvironment): unknown { if (environment == null) return undefined; if (environment.type === "cloud") return environment; if (environment.type === "pool" || environment.type === "machine") return { type: environment.type, name: environment.name, teamId: environment.team_id }; return { type: "environment", publicId: environment.id, name: environment.name }; }
export function requireCloudAgentField(value: string | undefined, name: string, action: string): string { const trimmed = value?.trim(); if (trimmed == null || trimmed.length === 0) throw new SandCloudAgentToolInputError(`'${name}' is required for the '${action}' action.`); return trimmed; }
function findCatalogEntry(catalog: readonly CloudModelCatalogEntry[], id: string): CloudModelCatalogEntry | undefined { const lower = id.toLowerCase(); return catalog.find((entry) => entry.id.toLowerCase() === lower || entry.aliases.some((alias) => alias.toLowerCase() === lower)); }
function validateModelParams(entry: CloudModelCatalogEntry, params: Readonly<Record<string, string>>): string[] { const errors: string[] = []; for (const [id, value] of Object.entries(params)) { const schema = entry.params.find((candidate) => candidate.id === id); if (schema == null) { errors.push(`Unknown parameter '${id}'.`); continue; } if (!schema.values.some((candidate) => candidate.value === value)) errors.push(`Invalid value '${value}' for '${id}' (allowed: ${schema.values.map((candidate) => candidate.value).join(", ")}).`); } return errors; }
export function modelCatalogLines(catalog: readonly CloudModelCatalogEntry[]): string[] { const lines: string[] = []; for (const entry of catalog) { lines.push(`- ${entry.id}${entry.displayName ? ` (${entry.displayName})` : ""}${entry.aliases.length > 0 ? ` [aliases: ${entry.aliases.join(", ")}]` : ""}`); for (const param of entry.params) lines.push(`    ${param.id}: ${param.values.map((value) => value.value).join(" | ")}`); for (const note of entry.incompatibilities ?? []) lines.push(`    (restriction) ${note}`); } return lines; }
export async function validateModelSelection(api: Pick<CloudAgentApi, "listModels">, modelId?: string, modelParams?: Record<string, string>): Promise<string | null> { const id = modelId?.trim() ?? ""; const params = modelParams != null && Object.keys(modelParams).length > 0 ? modelParams : undefined; if (id.length === 0) return params == null ? null : "'model' is required when 'model_params' are provided."; let catalog: CloudModelCatalogEntry[]; try { catalog = await api.listModels(); } catch { return null; } const entry = findCatalogEntry(catalog, id); if (entry == null) return `Unknown model '${modelId}'. Use the 'models' action to list valid models. Available: ${catalog.map((value) => value.id).join(", ")}.`; if (params != null) { const errors = validateModelParams(entry, params); if (errors.length > 0) return `Invalid model_params for ${entry.id}: ${errors.join(" ")}`; } return null; }
export function backendRejectionMessage(error: unknown): string | null { if (typeof error !== "object" || error == null) return null; const candidate = error as { detail?: unknown; details?: unknown; message?: unknown }; const direct = typeof candidate.detail === "string" ? candidate.detail.trim() : ""; if (direct.length > 0) return direct; if (Array.isArray(candidate.details)) { const detail = candidate.details.find((value) => typeof value === "object" && value != null && "detail" in value) as { detail?: unknown } | undefined; if (typeof detail?.detail === "string" && detail.detail.trim().length > 0) return detail.detail.trim(); } return null; }
export function summaryLine(summary: CloudAgentSummary): string { const bits = [summary.status]; if (summary.isArchived) bits.push("archived"); if (summary.branchName.length > 0) bits.push(summary.branchName); if (summary.prUrl.length > 0) bits.push(summary.prUrl); return `- ${summary.bcId} — ${summary.name.trim() || "(unnamed)"} [${bits.join(", ")}] ${summary.url}`; }

export async function runCloudAgentAction(ctx: CloudAgentToolContext, args: CloudAgentToolArgs, deps: CloudAgentToolDeps): Promise<string> {
  const { api, launchedIds } = deps; if (DESTRUCTIVE_ACTIONS.has(args.action) && args.confirm !== true) return `'${args.action}' is destructive. Confirm with the user first (e.g. a SendMessage widget), then call CloudAgent again with confirm: true.`;
  let attachedImages: Awaited<ReturnType<typeof loadCloudAgentImages>> | undefined; if (args.action === "launch" || args.action === "reply") { attachedImages = await loadCloudAgentImages({ ctx, urls: (args.images ?? []).map((image) => image.url), agentDir: deps.agentDir, ...(deps.readBoxFile === undefined ? {} : { readBoxFile: deps.readBoxFile }) }); if (!attachedImages.ok) return `${args.action === "launch" ? "Could not launch the cloud agent" : "Could not send the follow-up"}: ${attachedImages.message}`; }
  if (deps.reviewAction != null && REVIEW_GATED_ACTIONS.has(args.action)) { const review = await deps.reviewAction({ args, toolCallId: deps.toolCallId ?? "cloud-agent", images: attachedImages?.ok === true ? attachedImages.images : [], signal: ctx.signal }); if (!review.allowed) return review.reason; }
  switch (args.action) {
    case "launch": { const prompt = requireCloudAgentField(args.prompt, "prompt", "launch"); const environment = args.environment; if (environment?.type === "environment" && environment.id == null && environment.name == null) return "A saved-environment launch needs environment.name (the environment's display name) or environment.id (its public id)."; const repoUrl = environment?.type === "environment" ? args.repo_url?.trim() || undefined : requireCloudAgentField(args.repo_url, "repo_url", "launch"); const modelError = await validateModelSelection(api, args.model, args.model_params); if (modelError != null) return modelError; if (attachedImages?.ok !== true) return "Could not launch the cloud agent: its attached images failed to load."; if (ctx.signal.aborted) return CANCELLED_BEFORE_CLOUD_AGENT_CALL; let result; try { result = await api.launch({ prompt, repoUrl, startingRef: args.starting_ref, modelId: args.model, modelParams: args.model_params, images: attachedImages.images, title: args.title, environment: toCloudAgentEnvironment(environment) }); } catch (error) { const rejection = backendRejectionMessage(error); if (rejection != null) return `Could not launch the cloud agent: ${rejection}`; throw error; } launchedIds.add(result.bcId); deps.onLaunched?.({ bcId: result.bcId, ...(args.model ? { model: args.model } : {}) }); deps.watch?.(result.bcId, { quietOrigin: ctx.get(sandQuietWorkOriginKey) }); const followup = deps.watch ? `You're revived automatically when it finishes, so keep working and don't poll it — use "reply" to send a follow-up, or "get" if you need its status sooner.` : 'Use action "get" with this agent_id to check status, or "reply" to send a follow-up.'; const pr = environment?.type === "machine" ? " It opens a PR when done only if the worker can push to the repo." : " It will open a PR when done."; return `Launched cloud agent ${result.bcId}.\n${result.url}\nIt runs on ${cloudAgentRuntimeDescription(environment)}.${pr} ${followup}`; }
    case "list": { const scope = args.scope ?? "launched"; const all = await api.list({ ...(args.limit === undefined ? {} : { limit: args.limit }), ...(args.include_archived === undefined ? {} : { includeArchived: args.include_archived }) }); const filtered = scope === "launched" ? all.filter((summary) => launchedIds.has(summary.bcId)) : all; if (filtered.length === 0) return scope === "launched" ? 'No cloud agents launched via this tool yet. Use scope: "all" to list every cloud agent on the account.' : "No cloud agents found."; return [scope === "launched" ? `Cloud agents launched via this tool (${filtered.length}):` : `Cloud agents on the account (${filtered.length}):`, ...filtered.map(summaryLine)].join("\n"); }
    case "models": { const catalog = await api.listModels(); return catalog.length === 0 ? "No models available." : [`Available cloud-agent models (${catalog.length}). Pass 'model' (id) and optional 'model_params' (param id → value) to launch/reply:`, ...modelCatalogLines(catalog)].join("\n"); }
    case "get": { const id = requireCloudAgentField(args.agent_id, "agent_id", "get"); const detail = await api.get(id); if (detail == null) return `No cloud agent found for ${id}.`; const lines = [`Cloud agent ${detail.bcId} — ${detail.name || "(unnamed)"}`, `Status: ${detail.status}${detail.isArchived ? " (archived)" : ""}`, `URL: ${detail.url}`]; if (detail.branchName) lines.push(`Branch: ${detail.branchName}`); if (detail.prUrl) lines.push(`Pull request: ${detail.prUrl}`); if (detail.filesChanged > 0) lines.push(`Changes: +${detail.linesAdded}/-${detail.linesRemoved} across ${detail.filesChanged} file(s).`); if (detail.error != null) lines.push(detail.error); return lines.join("\n"); }
    case "dump": { const id = requireCloudAgentField(args.agent_id, "agent_id", "dump"); if (!launchedIds.has(id)) return `dump is limited to cloud agents you launched, watched, or replied to this session (not ${id}). Use action "watch" with ${id} first to manage it, or read its changes from its branch via \`gh pr diff\` / \`gh api\`.`; const outcome = await dumpCloudAgentTranscript({ api, writeBoxFile: (path, data) => deps.writeBoxFile(ctx, path, data), bcId: id }); if (outcome == null) return `No cloud agent found for ${id}.`; const progress = outcome.status === "running" || outcome.status === "creating" ? "The run is still in progress, so this is the transcript so far." : outcome.status === "finished" ? "The run has finished, so this is the complete transcript." : `The run has ended (${outcome.status}), so this is the transcript as left.`; if (outcome.file == null) return `Cloud agent ${id} hasn't produced any transcript output yet. ${progress}`; return [`Wrote ${id}'s full transcript to ${outcome.file.path} (${outcome.file.sizeBytes} bytes, ${outcome.lineCount} message lines).`, progress, "Format: JSONL, one JSON message per line — role, text, reasoning/thinking, tool calls with args, and tool results. Use Shell to grep it or Read to read it.", `For just the final report, read the last line: \`tail -n 1 ${outcome.file.path}\` (the final assistant message).`].join("\n"); }
    case "watch": { const id = requireCloudAgentField(args.agent_id, "agent_id", "watch"); if (deps.watch == null) return `Watching isn't available here. Use action "get" with ${id} to check its status.`; deps.watch(id, { quietOrigin: ctx.get(sandQuietWorkOriginKey) }); launchedIds.add(id); return `Watching ${id}. You'll be revived automatically when it finishes — keep working and don't poll it.`; }
    case "reply": { const id = requireCloudAgentField(args.agent_id, "agent_id", "reply"); const prompt = requireCloudAgentField(args.prompt, "prompt", "reply"); const modelError = await validateModelSelection(api, args.model, args.model_params); if (modelError != null) return modelError; if (attachedImages?.ok !== true) return "Could not send the follow-up: its attached images failed to load."; const interrupt = args.interrupt ?? false; let wasRunning = false; if (interrupt) try { const detail = await api.get(id); wasRunning = detail?.status === "running" || detail?.status === "creating"; } catch {} if (ctx.signal.aborted) return CANCELLED_BEFORE_CLOUD_AGENT_CALL; let result; try { result = await api.reply({ bcId: id, prompt, modelId: args.model, modelParams: args.model_params, images: attachedImages.images, interrupt }); } catch (error) { const rejection = backendRejectionMessage(error); if (rejection != null) return `Could not send the follow-up: ${rejection}`; throw error; } deps.onFollowupSent?.({ bcId: id, interrupt, ...(args.model ? { model: args.model } : {}) }); deps.watch?.(id, { afterFollowup: true, quietOrigin: ctx.get(sandQuietWorkOriginKey) }); launchedIds.add(id); const sent = !interrupt ? `Sent follow-up to ${id} (run ${result.runId})` : wasRunning ? `Interrupted ${id}'s active run and delivered the follow-up immediately (run ${result.runId}); it starts processing now` : `Sent follow-up to ${id} (run ${result.runId}); it wasn't running, so there was nothing to interrupt and it starts a fresh run`; return `${sent}. ${deps.watch ? "You're revived automatically when this follow-up finishes, so keep working and don't poll it." : 'Use "get" to check status.'}`; }
    case "rename": { const id = requireCloudAgentField(args.agent_id, "agent_id", "rename"); const title = requireCloudAgentField(args.title, "title", "rename"); try { await api.rename(id, title); } catch (error) { const rejection = backendRejectionMessage(error); if (rejection != null) return `Could not rename the cloud agent: ${rejection}`; throw error; } return `Renamed ${id} to "${title}". The new title shows everywhere the agent appears (cursor.com, the IDE sidebar, mobile).`; }
    case "cancel": { const id = requireCloudAgentField(args.agent_id, "agent_id", "cancel"); await api.cancel(id); return `Requested cancellation of the active run for ${id}.`; }
    case "archive": case "unarchive": { const id = requireCloudAgentField(args.agent_id, "agent_id", args.action); await api.setArchived(id, args.action === "archive"); return `${args.action === "archive" ? "Archived" : "Unarchived"} ${id}.`; }
    case "delete": { const id = requireCloudAgentField(args.agent_id, "agent_id", "delete"); await api.delete(id); launchedIds.delete(id); return `Permanently deleted ${id}.`; }
    case "list_artifacts": { const id = requireCloudAgentField(args.agent_id, "agent_id", "list_artifacts"); const artifacts = await api.listArtifacts(id); return artifacts.length === 0 ? `No artifacts for ${id}.` : [`Artifacts for ${id} (${artifacts.length}):`, ...artifacts.map((artifact) => `- ${artifact.path} (${artifact.sizeBytes} bytes)`) ].join("\n"); }
  }
}
export function repoShortName(repoUrl?: string): string | undefined { if (!repoUrl) return undefined; try { const last = new URL(repoUrl).pathname.split("/").filter(Boolean).at(-1); return last?.endsWith(".git") ? last.slice(0, -4) : last; } catch { return undefined; } }
const CLOUD_AGENT_TOOL_DESCRIPTION = [
  "Manage Cursor cloud agents that work on a GitHub repository in a remote VM or self-hosted worker and return their work as a branch or pull request.",
  "Actions: launch, list, models, get, dump, watch, reply, rename, cancel, archive, unarchive, delete, and list_artifacts.",
  "For launch, pass prompt and repo_url (unless a saved environment supplies its repositories). Launch returns immediately and automatically watches the run.",
  "For reply, pass agent_id and prompt. Use watch for an existing run instead of polling get.",
  "Only pass model or model_params when the user explicitly requests an override.",
  "Cancel, archive, unarchive, and delete require user confirmation followed by confirm: true; delete is permanent.",
].join("\n\n");

export function createCloudAgentTool(deps: CloudAgentToolDeps) {
  return defineCommunicateTool(deps, {
    id: "CLOUD_AGENT",
    name: "CloudAgent",
    description: CLOUD_AGENT_TOOL_DESCRIPTION,
    parameters: cloudAgentParameters,
    describeActivity: (args: CloudAgentToolArgs) => {
      const repo = repoShortName(args.repo_url);
      return repo == null ? undefined : { detail: repo };
    },
    execute: (ctx, args, toolDeps) => runCloudAgentAction(ctx, args, toolDeps),
  });
}

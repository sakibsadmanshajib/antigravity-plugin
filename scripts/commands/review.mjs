/**
 * /antigravity:review — read-only review of working tree or branch diff.
 *
 * Flags:
 *   --base <ref>                    base ref for branch diff
 *   --scope <auto|working-tree|branch>
 *   --background                    fire-and-forget worker, return immediately
 *   --wait                          block until completion (foreground default)
 *   --continue                      resume the last review conversation
 *   --conversation <id>             resume a specific conversation
 *   --model <id>                    agy model (default: gemini-4-carbon-medium)
 *   --effort <low|medium|high|xhigh|max>
 *   --add-dir <path>                additional workspace dir (repeatable)
 *   --print-timeout <duration>      agy print timeout (e.g. 10m, 300s)
 *   --output-format <text|json|stream-json>
 *   --json                          output JSON instead of markdown
 */

import { parseCommandInput } from "../lib/args.mjs";
import { collectReviewContext } from "../lib/git.mjs";
import {
  normalizeOutputFormat,
  normalizePrintTimeout,
  resolveModelSelection,
} from "../lib/models.mjs";
import { buildReviewPrompt } from "../lib/prompt-templates.mjs";
import { resolveWorkspaceRoot } from "../lib/workspace.mjs";
import { runForegroundJob, startBackgroundJob, waitForJob } from "../lib/job-helpers.mjs";
import { outputCommandResult } from "../lib/render.mjs";

export async function run(argv = [], ctx = {}) {
  const { options } = parseCommandInput(argv, {
    valueOptions: ["base", "scope", "conversation", "model", "effort", "print-timeout", "output-format", "cwd"],
    repeatableOptions: ["add-dir"],
    booleanOptions: ["background", "wait", "continue", "json"],
  });

  const cwd = options.cwd ? String(options.cwd) : ctx.cwd ?? process.cwd();
  const workspaceRoot = resolveWorkspaceRoot(cwd);
  const scope = options.scope ? String(options.scope) : "auto";
  const base = options.base ? String(options.base) : undefined;

  let resolvedModel;
  let outputFormat;
  let printTimeout;
  try {
    resolvedModel = resolveModelSelection({
      model: options.model !== undefined ? String(options.model) : undefined,
      effort: options.effort !== undefined ? String(options.effort) : undefined,
    });
    outputFormat = normalizeOutputFormat(options["output-format"]);
    printTimeout = normalizePrintTimeout(options["print-timeout"]);
  } catch (err) {
    process.stderr.write(`antigravity:review — ${err?.message ?? err}\n`);
    return 1;
  }

  const addDirs = Array.isArray(options["add-dir"])
    ? options["add-dir"].map(String).filter(Boolean)
    : options["add-dir"]
    ? [String(options["add-dir"])]
    : [];

  let envelope;
  try {
    envelope = collectReviewContext(workspaceRoot, { scope, base });
  } catch (err) {
    process.stderr.write(`antigravity:review — ${err?.message ?? err}\n`);
    return 1;
  }

  if (!envelope.context.diff || envelope.context.diff.trim() === "") {
    process.stdout.write("antigravity:review — no changes to review.\n");
    return 0;
  }

  const prompt = buildReviewPrompt(envelope);
  const mode = options.conversation
    ? "conversation"
    : options.continue
    ? "continue"
    : "print";
  const conversationId = options.conversation ? String(options.conversation) : undefined;
  const title = `review: ${envelope.scope}${base ? ` vs ${base}` : ""}`;
  const requestMeta = {
    scope: envelope.scope,
    base: base ?? null,
    mode,
    model: resolvedModel.model,
    ...(resolvedModel.effort ? { effort: resolvedModel.effort } : {}),
    ...(outputFormat ? { outputFormat } : {}),
    ...(printTimeout ? { printTimeout } : {}),
    addDirs,
  };

  if (options.background) {
    const { job } = await startBackgroundJob({
      workspaceRoot,
      kind: "review",
      title,
      prompt,
      mode,
      conversationId,
      model: resolvedModel.model,
      effort: resolvedModel.effort,
      outputFormat,
      printTimeout,
      addDirs,
      cwd: workspaceRoot,
      request: requestMeta,
    });

    if (options.wait && options.json) {
      const final = await waitForJob(workspaceRoot, job.id);
      const rawOutput = final?.result?.rawOutput ?? null;
      const parsed = outputFormat === "json" && rawOutput ? tryParseJson(rawOutput) : undefined;
      outputCommandResult(
        {
          jobId: job.id,
          status: final?.status ?? "failed",
          scope: envelope.scope,
          model: resolvedModel.model,
          ...(resolvedModel.effort ? { effort: resolvedModel.effort } : {}),
          logFile: job.logFile,
          review: rawOutput,
          ...(parsed !== undefined ? { agyOutput: parsed } : {}),
        },
        rawOutput ?? "",
        true,
      );
      return final?.status === "completed" ? 0 : final?.status === "cancelled" ? 2 : 1;
    }

    const payload = {
      jobId: job.id,
      status: "queued",
      model: resolvedModel.model,
      ...(resolvedModel.effort ? { effort: resolvedModel.effort } : {}),
      logFile: job.logFile,
      message: `Background review started. Run /antigravity:status ${job.id} to check progress.`,
    };
    outputCommandResult(
      payload,
      `Background review started: ${job.id}\nRun /antigravity:status ${job.id} to check progress.\n`,
      Boolean(options.json),
    );
    if (options.wait) {
      const final = await waitForJob(workspaceRoot, job.id);
      if (final?.status === "completed" && final.result?.rawOutput) {
        process.stdout.write(final.result.rawOutput);
      }
      return final?.status === "completed" ? 0 : final?.status === "cancelled" ? 2 : 1;
    }
    return 0;
  }

  const { result } = await runForegroundJob({
    workspaceRoot,
    kind: "review",
    title,
    prompt,
    mode,
    conversationId,
    model: resolvedModel.model,
    effort: resolvedModel.effort,
    outputFormat,
    printTimeout,
    addDirs,
    cwd: workspaceRoot,
    request: requestMeta,
    onStdout: (chunk) => process.stderr.write(chunk),
  });

  if (result.status === "auth_required") {
    process.stderr.write(
      `\nantigravity:review — Antigravity is not authenticated.\n` +
        `Run /antigravity:setup to complete the OAuth flow, then retry.\n`,
    );
    if (result.oauthUrl) process.stderr.write(`OAuth URL: ${result.oauthUrl}\n`);
    return 1;
  }
  if (result.status !== "completed") {
    process.stderr.write(`\nantigravity:review — failed (${result.status}).\n`);
    if (result.stderr) process.stderr.write(result.stderr);
    return result.status === "cancelled" ? 2 : 1;
  }

  const parsed = outputFormat === "json" ? tryParseJson(result.stdout) : undefined;
  const payload = {
    scope: envelope.scope,
    model: resolvedModel.model,
    ...(resolvedModel.effort ? { effort: resolvedModel.effort } : {}),
    review: result.stdout,
    ...(parsed !== undefined ? { agyOutput: parsed } : {}),
  };
  outputCommandResult(payload, result.stdout, Boolean(options.json));
  return 0;
}

function tryParseJson(raw) {
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

export default run;

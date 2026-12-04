/**
 * /antigravity:task — free-form prompt with state tracking.
 *
 * Defaults to BACKGROUND. Use --wait to block on completion or pass
 * --foreground to run inline. See /antigravity:rescue for the foreground-by-
 * default variant.
 *
 * Flags:
 *   --wait                          block until completion
 *   --foreground                    run inline instead of forking a worker
 *   --continue                      resume the most recent agy conversation
 *   --conversation <id>             resume a specific conversation
 *   --model <id>                    agy model (default: gemini-4-carbon-medium)
 *   --effort <low|medium|high|xhigh|max>
 *   --add-dir <path>                additional workspace dir (repeatable)
 *   --print-timeout <duration>      agy print timeout (e.g. 10m, 300s)
 *   --output-format <text|json|stream-json>
 *   --json                          emit structured plugin JSON envelope
 */

import { parseCommandInput } from "../lib/args.mjs";
import {
  normalizeOutputFormat,
  normalizePrintTimeout,
  resolveModelSelection,
} from "../lib/models.mjs";
import { resolveWorkspaceRoot } from "../lib/workspace.mjs";
import { buildTaskPrompt } from "../lib/prompt-templates.mjs";
import { runForegroundJob, startBackgroundJob, waitForJob } from "../lib/job-helpers.mjs";
import { outputCommandResult } from "../lib/render.mjs";

export async function run(argv = [], ctx = {}) {
  const { options, positionals } = parseCommandInput(argv, {
    valueOptions: ["conversation", "cwd", "model", "effort", "print-timeout", "output-format"],
    repeatableOptions: ["add-dir"],
    booleanOptions: ["wait", "foreground", "continue", "json"],
  });

  const cwd = options.cwd ? String(options.cwd) : ctx.cwd ?? process.cwd();
  const workspaceRoot = resolveWorkspaceRoot(cwd);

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
    process.stderr.write(`antigravity:task — ${err?.message ?? err}\n`);
    return 1;
  }

  const userPrompt = positionals.join(" ").trim();
  if (!userPrompt && !options.continue && !options.conversation) {
    process.stderr.write("antigravity:task — no task text provided. Pass a prompt or --conversation <id>.\n");
    return 1;
  }

  let mode = "print";
  let conversationId;
  if (options.conversation) {
    mode = "conversation";
    conversationId = String(options.conversation);
  } else if (options.continue) {
    mode = "continue";
  }

  const addDirs = Array.isArray(options["add-dir"])
    ? options["add-dir"].map(String).filter(Boolean)
    : options["add-dir"]
    ? [String(options["add-dir"])]
    : [];

  const prompt = buildTaskPrompt(userPrompt || "(continue)");
  const title = userPrompt ? truncate(userPrompt, 80) : `resume ${conversationId ?? "last"}`;
  const requestMeta = {
    mode,
    model: resolvedModel.model,
    ...(resolvedModel.effort ? { effort: resolvedModel.effort } : {}),
    ...(outputFormat ? { outputFormat } : {}),
    ...(printTimeout ? { printTimeout } : {}),
    addDirs,
  };

  if (options.foreground) {
    const { result } = await runForegroundJob({
      workspaceRoot,
      kind: "task",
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
        `\nantigravity:task — not authenticated. Run /antigravity:setup, then retry.\n`,
      );
      if (result.oauthUrl) process.stderr.write(`OAuth URL: ${result.oauthUrl}\n`);
      return 1;
    }
    if (result.status !== "completed") {
      process.stderr.write(`\nantigravity:task — failed (${result.status}).\n`);
      if (result.stderr) process.stderr.write(result.stderr);
      return result.status === "cancelled" ? 2 : 1;
    }
    const parsed = outputFormat === "json" ? tryParseJson(result.stdout) : undefined;
    outputCommandResult(
      {
        task: result.stdout,
        model: resolvedModel.model,
        ...(resolvedModel.effort ? { effort: resolvedModel.effort } : {}),
        ...(parsed !== undefined ? { agyOutput: parsed } : {}),
      },
      result.stdout,
      Boolean(options.json),
    );
    return 0;
  }

  // Background path (default).
  const { job } = await startBackgroundJob({
    workspaceRoot,
    kind: "task",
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
    if (!final) return 1;
    const rawOutput = final.result?.rawOutput ?? null;
    const parsed = outputFormat === "json" && rawOutput ? tryParseJson(rawOutput) : undefined;
    outputCommandResult(
      {
        jobId: job.id,
        status: final.status,
        model: resolvedModel.model,
        ...(resolvedModel.effort ? { effort: resolvedModel.effort } : {}),
        logFile: job.logFile,
        task: rawOutput,
        ...(parsed !== undefined ? { agyOutput: parsed } : {}),
      },
      rawOutput ?? "",
      true,
    );
    return final.status === "completed" ? 0 : final.status === "cancelled" ? 2 : 1;
  }

  const payload = {
    jobId: job.id,
    status: "queued",
    model: resolvedModel.model,
    ...(resolvedModel.effort ? { effort: resolvedModel.effort } : {}),
    logFile: job.logFile,
    message: `Background task started. Run /antigravity:status ${job.id} to check progress.`,
  };
  outputCommandResult(
    payload,
    `Background task started: ${job.id}\nRun /antigravity:status ${job.id} to check progress.\n`,
    Boolean(options.json),
  );

  if (options.wait) {
    const final = await waitForJob(workspaceRoot, job.id);
    if (!final) return 1;
    if (final.status === "completed" && final.result?.rawOutput) {
      process.stdout.write(final.result.rawOutput);
    }
    return final.status === "completed" ? 0 : final.status === "cancelled" ? 2 : 1;
  }
  return 0;
}

function tryParseJson(raw) {
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

function truncate(s, n) {
  return s.length > n ? `${s.slice(0, n - 3)}...` : s;
}

export default run;

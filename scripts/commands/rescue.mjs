/**
 * /antigravity:rescue — hand a free-form task off to Antigravity (agy).
 *
 * Positional: prompt text.
 * Flags:
 *   --background                    fork worker, return immediately
 *   --wait                          block until the job finishes
 *   --resume                        continue the most recent agy conversation
 *   --fresh                         start a new conversation (default if --resume not given)
 *   --continue                      alias of --resume (parity with agy)
 *   --conversation <id>             resume a specific conversation
 *   --model <id>                    agy model (default: gemini-4-carbon-medium)
 *   --effort <low|medium|high|xhigh|max>
 *   --add-dir <path>                additional workspace dir (repeatable)
 *   --print-timeout <duration>      agy print timeout (e.g. 10m, 300s)
 *   --output-format <text|json|stream-json>
 *   --json                          emit JSON instead of markdown
 */

import { parseCommandInput } from "../lib/args.mjs";
import {
  normalizeOutputFormat,
  normalizePrintTimeout,
  resolveModelSelection,
} from "../lib/models.mjs";
import { resolveWorkspaceRoot } from "../lib/workspace.mjs";
import { buildRescuePrompt } from "../lib/prompt-templates.mjs";
import { runForegroundJob, startBackgroundJob, waitForJob } from "../lib/job-helpers.mjs";
import { outputCommandResult } from "../lib/render.mjs";

export async function run(argv = [], ctx = {}) {
  const { options, positionals } = parseCommandInput(argv, {
    valueOptions: ["conversation", "model", "effort", "print-timeout", "output-format", "cwd"],
    repeatableOptions: ["add-dir"],
    booleanOptions: ["background", "wait", "resume", "continue", "fresh", "json"],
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
    process.stderr.write(`antigravity:rescue — ${err?.message ?? err}\n`);
    return 1;
  }

  const userPrompt = positionals.join(" ").trim();
  if (!userPrompt && !options.resume && !options.continue && !options.conversation) {
    process.stderr.write("antigravity:rescue — no task text provided. Pass a prompt or --conversation <id>.\n");
    return 1;
  }

  // Resolve conversation mode. --conversation wins; then --resume/--continue; then fresh.
  let mode = "print";
  let conversationId;
  if (options.conversation) {
    mode = "conversation";
    conversationId = String(options.conversation);
  } else if ((options.resume || options.continue) && !options.fresh) {
    mode = "continue";
  }

  const addDirs = Array.isArray(options["add-dir"])
    ? options["add-dir"].map(String).filter(Boolean)
    : options["add-dir"]
    ? [String(options["add-dir"])]
    : [];

  const prompt = buildRescuePrompt(userPrompt || "(continue)");
  const title = userPrompt ? truncate(userPrompt, 80) : `resume ${conversationId ?? "last"}`;
  const requestMeta = {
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
      kind: "rescue",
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
          model: resolvedModel.model,
          ...(resolvedModel.effort ? { effort: resolvedModel.effort } : {}),
          logFile: job.logFile,
          rescue: rawOutput,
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
      message: `Background rescue started. Run /antigravity:status ${job.id} to check progress.`,
    };
    outputCommandResult(
      payload,
      `Background rescue started: ${job.id}\nRun /antigravity:status ${job.id} to check progress.\n`,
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
    kind: "rescue",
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
      `\nantigravity:rescue — Antigravity is not authenticated. Run /antigravity:setup, then retry.\n`,
    );
    if (result.oauthUrl) process.stderr.write(`OAuth URL: ${result.oauthUrl}\n`);
    return 1;
  }
  if (result.status !== "completed") {
    process.stderr.write(`\nantigravity:rescue — failed (${result.status}).\n`);
    if (result.stderr) process.stderr.write(result.stderr);
    return result.status === "cancelled" ? 2 : 1;
  }

  const parsed = outputFormat === "json" ? tryParseJson(result.stdout) : undefined;
  outputCommandResult(
    {
      rescue: result.stdout,
      model: resolvedModel.model,
      ...(resolvedModel.effort ? { effort: resolvedModel.effort } : {}),
      ...(parsed !== undefined ? { agyOutput: parsed } : {}),
    },
    result.stdout,
    Boolean(options.json),
  );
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

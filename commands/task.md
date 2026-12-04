---
description: Free-form Antigravity task with state tracking (background by default)
argument-hint: '[--wait] [--foreground] [--continue] [--conversation <id>] [--model <id>] [--effort <low|medium|high|xhigh|max>] [--add-dir <path>] [--print-timeout <duration>] [--output-format <text|json|stream-json>] [--json] <prompt>'
disable-model-invocation: true
allowed-tools: Bash(node:*)
---

Run:

!`node "${CLAUDE_PLUGIN_ROOT}/scripts/commands/task.mjs" $ARGUMENTS`

Flags:
- Default execution is `--background` on model `gemini-4-carbon-medium` (Gemini 4 usage is subsidized more than Claude models in `agy`). A job id and log file path are tracked immediately.
- `--wait` block until the worker finishes and print its final output.
- `--foreground` run inline instead of forking a worker.
- `--continue` resume the most recent agy conversation.
- `--conversation <id>` resume a specific conversation.
- `--model <id>` choose an `agy models` ID (e.g. `gemini-4-carbon-medium`, `gemini-4-neon-high`, `gemini-4-hydrogen-medium`).
- `--effort <low|medium|high|xhigh|max>` set reasoning effort for the session.
- `--add-dir <path>` extra workspace directory (repeatable).
- `--print-timeout <duration>` time limit for print mode (Go duration, e.g. `10m`, `300s`; `0s` waits indefinitely).
- `--output-format <text|json|stream-json>` pass `--output-format` to `agy` (use `json` for machine-parsed responses).
- `--json` emit structured plugin JSON envelope (`jobId`, `status`, `model`, `logFile`, etc.).

Auth note:
- If output mentions an OAuth URL or "not authenticated", run `/antigravity:setup` to complete the OAuth flow, then retry.

Output rules:
- Present the command output verbatim — do not paraphrase or summarize.
- After a background dispatch, mention the returned job id so the user can poll with `/antigravity:status <id>`.

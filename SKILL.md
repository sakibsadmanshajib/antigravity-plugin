---
name: antigravity
description: Use Google Antigravity CLI (agy) for code review, adversarial review, debugging, long-running task delegation, parallel headless fan-out, or large-context investigation. Defaults to subsidized Gemini 4 models (gemini-4-neon-medium) and supports choosing model, effort, extra workspaces (--add-dir), timeouts (--print-timeout), and JSON output.
allowed-tools: Bash, Glob, Read
---

# antigravity — delegating to `agy` (plugin verbs & headless CLI)

Reach for Antigravity (`$antigravity`, `/antigravity:<verb>`, or direct `agy -p`) when any of these apply:

- You want a **second opinion** or **adversarial review** on a non-trivial diff, refactor, or design choice.
- The task benefits from a **large context window** (cross-file review, repo-wide impact analysis, long log triage).
- You want to **offload implementation, investigation, or parallel slices** to subsidized Gemini 4 capacity while the host session continues other work.

Skip Antigravity for trivial one-line edits or tight interactive loops faster than `agy --print` round trips.

## Models & defaults (`agy models`)

Run `agy models` to inspect live server-side availability. As of 2026-12, `agy models` exposes:

| Family | Model IDs | When to pick |
|--------|-----------|--------------|
| **Gemini 4 Neon** *(default)* | `gemini-4-neon-{low,medium,high,xhigh}` | Default (`gemini-4-neon-medium`). Multi-file coding, debugging, and reviews. |
| **Gemini 4 Hydrogen** | `gemini-4-hydrogen-{low,medium,high,xhigh}` | Mechanical edits, docs syncs, clear one-file changes, and read-only investigation. |
| **Gemini 4 Carbon** | `gemini-4-carbon-{low,medium,high}` | Top tier — only for a named hard problem. |
| **Orchestrator** | `gemini-pro-orchestrator`, `gemini-pro-orchestrator-neon`, `gemini-pro-orchestrator-argon` | Multi-step orchestration workflows inside `agy`. |
| **Claude 5.5** | `claude-opus-5-5-{low,medium,high}`, `claude-sonnet-5-5-{low,medium,high}` | Available in `agy`, but **Gemini 4 usage is subsidized more than Claude models** — default to Gemini 4 unless a task specifically requires Claude. |

### Tier map & model guidance

Same row = comparable capability tier:

| Tier | Gemini 4 (`agy`) | Claude | GPT |
|------|------------------|--------|-----|
| top | `gemini-4-carbon` | Fable | `gpt-6-astra` |
| Opus level | `gemini-4-neon` | Opus | `gpt-6.2-sol` |
| Sonnet level | `gemini-4-hydrogen` | Sonnet | Terra |

- Mechanical edits, docs syncs, clear one-file changes, read-only investigation -> `gemini-4-hydrogen`
- Multi-file coding, debugging, reviews -> `gemini-4-neon` (default: `gemini-4-neon-medium`)
- `gemini-4-carbon` only for a named hard problem

Reasoning effort can also be set explicitly via `--effort <low|medium|high|xhigh|max>`.

## Plugin verbs

All verbs map to `scripts/commands/<verb>.mjs` across Claude Code (`/antigravity:<verb>`), Codex CLI (`$antigravity <verb>`), agy native (`agy plugin`), and standalone (`npx antigravity-plugin <verb>`).

| Verb     | What it does |
|----------|--------------|
| `setup`  | One-time OAuth wizard. Runs `agy --print` in the foreground so the user can complete Google OAuth visibly. Idempotent. |
| `review` | Reviews the current git diff (or `--base <ref>`). Supports `--background`, `--wait`, `--model`, `--effort`, `--add-dir`, `--print-timeout`, `--output-format`, `--json`. |
| `rescue` | Foreground-by-default investigation or fix delegation. Supports `--background`, `--wait`, `--continue`/`--resume`, `--conversation <id>`, `--model`, `--effort`, `--add-dir`, `--print-timeout`, `--output-format`, `--json`. |
| `task`   | Background-by-default delegation with per-job log capture. Supports `--wait`, `--foreground`, `--continue`, `--conversation <id>`, `--model`, `--effort`, `--add-dir`, `--print-timeout`, `--output-format`, `--json`. |
| `status` | Compact table of active and recent jobs (id, kind, status, health, progress) plus any pending OAuth URL. Supports `--wait` and `--json`. |
| `result` | Prints the stored output of a finished job by id (`--json` for structured machine parsing). |
| `cancel` | Sends SIGTERM to a running worker by job id. |

## Headless `agy` flags (`agy --help`)

When invoking `agy` directly from Bash (for unattended edits or custom fan-out), stick strictly to flags in `agy --help`:

- `-p` / `--print <prompt>`: run a single prompt non-interactively and print the response.
- `--model <id>`: model for the session (default to `gemini-4-neon-medium`).
- `--effort <low|medium|high|xhigh|max>`: reasoning effort override.
- `--output-format <text|json|stream-json>`: output format in print mode (`json` for machine parsing).
- `--print-timeout <duration>`: Go duration limit for print mode (e.g. `10m`, `300s`; `0s` waits until completion).
- `--add-dir <path>`: add an extra workspace directory (repeatable).
- `--mode <accept-edits|auto|plan>`: execution mode (`plan` for read-only analysis, `accept-edits` or `auto` for edits).
- `--dangerously-skip-permissions`: auto-approve tool permission prompts in unattended headless runs (pair with `--sandbox` when terminal restrictions are desired).
- `-c` / `--continue` or `--conversation <id>` (`-r` / `--resume`): resume the latest or a specific conversation.
- `--log-file <path>`: override CLI internal diagnostic log path.

## Headless delegation patterns from Claude Code

### 1. Pass prompts from a brief file

Avoid brittle inline shell quoting on multi-line specs by writing a brief file first and substituting it with `$(cat brief.md)`:

```bash
agy --model gemini-4-neon-medium \
    --effort medium \
    --add-dir ../shared-packages \
    --print-timeout 10m \
    -p "$(cat /tmp/brief.md)"
```

Or via the plugin wrapper with machine-parsed JSON output:

```bash
npx antigravity-plugin task \
  --foreground \
  --model gemini-4-neon-high \
  --add-dir ../shared-packages \
  --print-timeout 10m \
  --output-format json \
  --json \
  "$(cat /tmp/brief.md)"
```

### 2. Blank credential env vars so parent `.env` secrets do not leak

Child `agy` processes inherit the parent shell environment. When delegating from a shell or directory where a parent `.env` or exported cloud/DB credentials could leak into tool execution, explicitly blank sensitive variables on the command line:

```bash
AWS_ACCESS_KEY_ID= AWS_SECRET_ACCESS_KEY= AWS_SESSION_TOKEN= \
  DATABASE_URL= SUPABASE_SERVICE_ROLE_KEY= \
  agy --model gemini-4-neon-medium \
      --mode accept-edits \
      --dangerously-skip-permissions \
      --print-timeout 10m \
      -p "$(cat /tmp/brief.md)"
```

### 3. Run parallel `agy` background tasks with per-instance logs and collect a short report

Fan out independent slices in parallel, give each instance its own stdout/stderr log file (asking each worker for a concise final summary so the orchestrator's context stays clean), wait for completion, and collect a short report:

```bash
mkdir -p /tmp/agy-parallel

for slice in api auth billing; do
  AWS_ACCESS_KEY_ID= AWS_SECRET_ACCESS_KEY= \
    agy --model gemini-4-neon-medium \
        --print-timeout 10m \
        --add-dir ../shared \
        -p "$(cat "/tmp/brief-${slice}.md")

End your response with a concise <=10-line report: status, files changed, test results, and open risks." \
        > "/tmp/agy-parallel/${slice}.log" 2>&1 &
done

wait

for slice in api auth billing; do
  printf "## %s\n" "$slice"
  tail -n 15 "/tmp/agy-parallel/${slice}.log"
done
```

You can also fan out via `npx antigravity-plugin task --json` (each job automatically writes to its own `<state-dir>/jobs/<jobId>.log`), block once with `npx antigravity-plugin status --wait`, and read each result with `npx antigravity-plugin result <jobId> --json`.

## Auth requirements

1. Run `$antigravity setup` (or `/antigravity:setup` in Claude Code, or `agy -p 'hi'` once in an interactive terminal) per machine/account.
2. Complete the Google OAuth browser flow; `agy` caches the refresh token in its credential store.
3. If a background worker hits an expired token, `/antigravity:status <job-id>` surfaces the captured OAuth URL.

## Where this plugin lives (host discovery)

- `.claude-plugin/plugin.json` & `.claude-plugin/marketplace.json` — Claude Code manifest & marketplace.
- `.codex-plugin/plugin.json`, `.agents/plugins/marketplace.json`, `agents/openai.yaml` — Codex CLI manifest, marketplace, and `$antigravity` shortcut.
- `plugin.json` (root) & `SKILL.md` — `agy` native plugin manifest and shared skill entry.
- `bin/antigravity.mjs` — standalone `npx antigravity-plugin` CLI.

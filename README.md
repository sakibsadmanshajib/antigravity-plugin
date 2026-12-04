# antigravity-plugin

Multi-host plugin for delegating tasks and code reviews to
[Google Antigravity CLI (`agy`)](https://antigravity.google).

Replaces [`gemini-plugin-cc`](https://github.com/sakibsadmanshajib/gemini-plugin-cc),
which is archived because Google [retires Gemini CLI on June 18, 2026](https://developers.googleblog.com/an-important-update-transitioning-gemini-cli-to-antigravity-cli/)
for free / personal users.

## Status

> **Pre-release (v0.1.0).** Active development. Expect breaking changes until
> v1.0.0. See [`CHANGELOG.md`](./CHANGELOG.md).

## What it does

Spawns `agy --print` (or `--continue` / `--conversation <id>`) from inside your
preferred AI host so you can:

- Get a code review of your uncommitted changes or a branch diff.
- Delegate a fix, investigation, or refactor without leaving your current host.
- Choose model (`--model`), reasoning effort (`--effort`), extra workspaces (`--add-dir`), timeouts (`--print-timeout`), and machine-parseable JSON (`--output-format json` / `--json`).
- Run multiple headless `agy` delegations in parallel as background tasks, each with its own log file, and collect a short summary report.

## Models & defaults (`agy models`)

Plugin commands default to **`gemini-4-neon-medium`**. Gemini 4 usage is subsidized
more heavily than Claude models in `agy`, so prefer Gemini 4 families unless a task
specifically needs Claude:

| Family | Model IDs (`agy models`) | Notes |
|--------|--------------------------|-------|
| Gemini 4 Neon | `gemini-4-neon-{low,medium,high,xhigh}` | **Default** (`gemini-4-neon-medium`) — multi-file coding, debugging, reviews |
| Gemini 4 Hydrogen | `gemini-4-hydrogen-{low,medium,high,xhigh}` | Mechanical edits, docs syncs, clear one-file changes, read-only investigation |
| Gemini 4 Carbon | `gemini-4-carbon-{low,medium,high}` | Top tier — only for a named hard problem |
| Orchestrator | `gemini-pro-orchestrator`, `gemini-pro-orchestrator-neon`, `gemini-pro-orchestrator-argon` | Multi-step orchestration |
| Claude 5.5 | `claude-opus-5-5-{low,medium,high}`, `claude-sonnet-5-5-{low,medium,high}` | Higher quota burn / less subsidized in `agy` |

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

Pass `--effort <low|medium|high|xhigh|max>` to override reasoning effort for the session.

## Where it runs

| Host             | Install command                                                    |
|------------------|--------------------------------------------------------------------|
| Claude Code      | `claude plugin install antigravity@sakibsadmanshajib`              |
| Codex CLI        | `codex plugin marketplace add <path-to-clone>` then `$antigravity setup` (see [docs/INSTALL.md](./docs/INSTALL.md)) |
| Antigravity (agy)| `agy plugin install antigravity@sakibsadmanshajib`                 |
| Standalone       | `npx antigravity-plugin <command>`                                 |

## Requirements

- Node.js ≥ 18.18.0
- `agy` v1.5+ on `PATH` ([install from antigravity.google](https://antigravity.google/download); check models with `agy models`)
- A Google account for `agy` OAuth (run `agy --print 'hi'` once or `/antigravity:setup`)

## Quick start (Claude Code)

```bash
# 1. add the marketplace
claude plugin marketplace add sakibsadmanshajib/antigravity-plugin

# 2. install
claude plugin install antigravity@sakibsadmanshajib

# 3. one-time auth
/antigravity:setup

# 4. delegate reviews & tasks
/antigravity:review --model gemini-4-neon-high --base main
/antigravity:rescue --effort high investigate why the tests started failing
/antigravity:task --add-dir ../shared --print-timeout 10m --json "audit API error codes"
```

## Headless delegation from Claude Code

When Claude Code delegates headless work to `agy` (via [`SKILL.md`](./SKILL.md) or `npx antigravity-plugin`):

### Brief files & blanking leaked credentials

Write multi-paragraph specs to a brief file (`agy -p "$(cat brief.md)"`), and blank any cloud/DB credentials from a parent shell or `.env` that the delegated task must not inherit:

```bash
AWS_ACCESS_KEY_ID= AWS_SECRET_ACCESS_KEY= AWS_SESSION_TOKEN= \
  DATABASE_URL= \
  agy --model gemini-4-neon-medium \
      --effort medium \
      --add-dir ../shared \
      --print-timeout 10m \
      --output-format json \
      -p "$(cat brief.md)"
```

 For unattended file edits in an isolated checkout or branch, `agy --help` also provides `--mode <accept-edits|auto|plan>`, `--dangerously-skip-permissions`, and `--sandbox`.

### Parallel background fan-out with per-task logs

Launch independent slices in the background with separate log files, wait for all workers to finish, and collect a short final report so the parent context stays compact:

```bash
mkdir -p /tmp/agy-logs
for slice in auth billing notifications; do
  AWS_ACCESS_KEY_ID= AWS_SECRET_ACCESS_KEY= \
    agy --model gemini-4-neon-medium \
        --print-timeout 10m \
        -p "$(cat "brief-${slice}.md") Reply with a <=10-line final report." \
        > "/tmp/agy-logs/${slice}.log" 2>&1 &
done
wait

for slice in auth billing notifications; do
  printf "=== %s ===\n" "$slice"
  tail -n 12 "/tmp/agy-logs/${slice}.log"
done
```

Via the plugin CLI, each background `task` automatically records its own log file (`logFile` in `--json` output):

```bash
j1=$(npx antigravity-plugin task --json --print-timeout 10m "$(cat brief-a.md)" | node -pe 'JSON.parse(fs.readFileSync(0,"utf8")).jobId')
j2=$(npx antigravity-plugin task --json --print-timeout 10m "$(cat brief-b.md)" | node -pe 'JSON.parse(fs.readFileSync(0,"utf8")).jobId')
npx antigravity-plugin status --wait
npx antigravity-plugin result "$j1"
npx antigravity-plugin result "$j2"
```

## Documentation

- [Skill & headless delegation guide](./SKILL.md) — models, flags, parallel fan-out, and env hygiene
- [Installation](./docs/INSTALL.md) — per-host setup recipes
- [Smoke checklist](./docs/SMOKE.md) — host verification steps
- [Spike findings](./docs/SPIKE-findings.md) — initial CLI architecture notes

## License

MIT — see [`LICENSE`](./LICENSE).

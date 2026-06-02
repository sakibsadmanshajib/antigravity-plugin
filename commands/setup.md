---
description: One-time interactive OAuth wizard for Google Antigravity (agy)
disable-model-invocation: true
allowed-tools: Bash(node:*)
---

Run:

!`node "${CLAUDE_PLUGIN_ROOT}/scripts/commands/setup.mjs" $ARGUMENTS`

What this does:
- Checks that the `agy` CLI is on `PATH`. If it is missing, it prints the install URL (https://antigravity.google/download) and stops.
- Otherwise triggers an authenticated `agy` probe so the OAuth flow runs. Complete the sign-in in your browser if prompted.
- Idempotent: if the token cache is already valid, it is a no-op.

Output rules:
- Present the command output to the user exactly as returned.
- If an `OAuth URL:` (or sign-in link) appears, surface it prominently so the user can complete authentication.
- Once it reports success, the user can run `/antigravity:review`, `/antigravity:rescue`, `/antigravity:task`, etc.

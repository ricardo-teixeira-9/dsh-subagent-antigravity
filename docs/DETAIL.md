# Antigravity subagent

Delegates a self-contained task to Google Antigravity by driving the official
`agy` CLI (headless one-shot or interactive ACP transport), and publishes the
result as a model-visible delegation tool named `subagent_agy`. A sidebar
panel manages per-use-case routing (model, effort, mode, sandbox).

## What it does

- Registers an `antigravity` provider on the host subagent registry. Headless
  delegations spawn `agy -p <prompt> --output-format json` and parse the JSON
  envelope; the interactive ACP transport (`agy acp --stdio`, bidirectional
  JSON-RPC) adds streaming updates, multi-turn sessions, and native permission
  prompts. Both return the final response as the child's output.
- **Quota gate** — before each delegation, probes the account quota through
  `agy usage --json` (cached, TTL-configurable). When any quota bucket's usage
  (`100% − remaining_fraction`) is at or above the configured threshold, a
  one-shot Allow/Reject permission ask is raised through DSH's approval seam;
  only Allow starts the delegation. Reject, cancel, and a missing approval
  channel fail closed with a model-facing diagnostic; a failed probe fails
  open so `agy`'s own error surfaces.
- The child never sees the parent conversation: it receives only the task
  prompt. Runs are one-shot (no follow-up messages), and the harness — not
  Antigravity — owns integration and verification of the produced artifact
  (git diff, tests, builds).
- Headless shell restrictions are detected: when `agy` auto-denies a tool it
  needed (the jetski soft-deny signature), the tool returns an actionable
  diagnostic telling you to add scoped allow-rules under
  `permissions.allow` in `~/.gemini/antigravity-cli/settings.json`.

## Use-case routing (sidebar panel)

Open the **Antigravity** sidebar entry to manage use cases. Each use case
pairs a natural-language task description with a pinned route:

| Field | Meaning |
| --- | --- |
| Name / description | What the use case covers; the description is matched against incoming task text |
| Keywords | Optional explicit words that strengthen matching |
| Model | A model family from the `agy models` catalog, or the account default |
| Effort | Filtered to the tiers the selected family supports; families without tiers reject `--effort` |
| Mode | `accept-edits`, `auto`, or `plan`; empty falls back to the plugin default |
| Sandbox | When enabled, passes `--sandbox` (terminal-restricted execution) |

Matching is deterministic and token-based: an explicit keyword appearing as a
whole token in the task scores +0.5 each; description-token overlap scores
+0.12 each (capped at 0.6); the best match above 0.34 wins. A matched use
case's route overrides the plugin defaults for that delegation; unmatched
tasks use the `cordis.patch.yml` defaults.

## Usage

Ask the agent to delegate a task to Antigravity, or call `subagent_agy`
directly with a `description` and `prompt`. Suitable cases: hard or long
implementation tasks, independent reviews, and parallel workstreams where a
stronger external worker helps.

## Configuration

The `subagent-antigravity` row in `cordis.patch.yml` accepts:

| Field | Default | Meaning |
| --- | --- | --- |
| `providerName` | `antigravity` | Registry name of the provider |
| `command` | `agy` | `agy` executable: absolute path or bare PATH name |
| `mode` | `accept-edits` | Execution mode: `accept-edits`, `auto`, or `plan` |
| `model` | account default | Model override passed to `--model` |
| `effort` | unset | Reasoning effort: `none`, `low`, `medium`, `high`, `xhigh`, `max` |
| `extraArgs` | `[]` | Extra argv appended verbatim to every invocation |
| `printTimeoutMs` | `3600000` | Hard wall-clock bound per delegation; `0` waits indefinitely |
| `maxOutputBytes` | `16777216` | stdout collection cap; overflow keeps the tail |
| `graceMs` | `5000` | Termination grace for the managed process |
| `quotaCheckEnabled` | `true` | Probe `agy usage` before each delegation and gate on quota |
| `quotaUsageThresholdPercent` | `80` | Ask for permission when any bucket's usage is at or above this percent |
| `quotaCacheTtlMs` | `60000` | Reuse a quota probe result for this long before re-probing |

## Limitations

- Requires the official `agy` CLI to be installed and authenticated
  (`agy login`); no credentials are read or forwarded by this plugin.
- Headless `agy` soft-denies shell commands by default; tasks needing shell
  access require explicit allow-rules in the user's Antigravity settings.
- Only the official `agy` binary is invoked. This plugin never extracts
  credentials or calls Google backend endpoints directly.
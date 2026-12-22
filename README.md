# dsh-subagent-antigravity

Delegate tasks to **Google Antigravity** from [DeepSeek Harness](https://github.com/deepseek-ai/dsh) (DSH) through the official [`agy`](https://antigravity.google) CLI — a stronger external worker (Gemini tiers, Claude, Orchestrator) for hard implementation, reviews, and parallel work. Antigravity produces the artifact in a workspace; DSH integrates, verifies, and reports its output.

This plugin is the one in its category that **thinks before it spends**: it probes your Antigravity quota before every delegation and asks for your permission when usage is high, and it routes each task to a model/effort/mode/sandbox you pinned for that kind of work. No other Antigravity subagent plugin gates on quota or routes per use case.

## Highlights

- **Pre-delegation quota gate** — before each delegation, probe `agy usage --json` and raise a one-shot Allow/Reject permission ask when any quota bucket's usage is at or above a configurable threshold. Rejection, cancellation, or a missing approval channel fail closed; a failed probe fails open. Live-editable from the sidebar quota box or the plugin card — no restart.
- **Per-use-case routing** — a sidebar panel where you define *use cases*: natural-language task descriptions pinned to a specific model, reasoning effort, execution mode, and sandbox. Delegated tasks are matched against your use cases and the matched route is applied automatically.
- **Headless delegation** — drives the official `agy` binary (argv only, never a shell) via DSH's `subprocess` seam; the child never sees the parent conversation and returns only its final answer.
- **Interactive ACP transport** (new in v0.6.0) — persistent `agy acp --stdio` with bidirectional JSON-RPC 2.0, enabling streaming updates, multi-turn sessions, and native permission prompts. Switch via `transport: "acp"` in the plugin config.
- **Session mirroring for transparency** (new in v0.6.0) — every ACP delegation is mirrored into a durable DSH child session (`origin: subagent`, `one-shot` descriptor) so you can inspect exactly what the subagent did: the prompt, tool calls with arguments, tool results, reasoning, and the final assistant message. The mirror is best-effort — a failure to create or append never fails the delegation itself.
- **Side-card delegation inspector** (new in v0.7.0) — DSH 0.3 moved the subagent catalog out of the session-header dropdown, so the plugin surfaces delegations as an expandable **Antigravity delegations** section in the right-hand session side card (alongside Environment / Context / Subagents). Each delegation is a row with a status icon, title, and relative time; clicking a row expands its full mirror transcript inline.
- **Live delegation streaming** (new in v0.7.0) — mirror events are pushed to the side card in real time over a plugin-owned Typert Remote stream (wake-up frames over the api gateway's WebSocket mux), with a coalesced refetch and a slow safety-net poll. Rows, steps, and status update as the delegation runs; cold mirror runs are memoized in a bounded LRU cache so live updates never re-scan disk or poison the cache.
- **Model catalog** — the panel reads `agy models` and groups models into families with their effort tiers; effort options are filtered per selected model.
- **Structured output & diagnostics** — parses the `agy` JSON envelope defensively and surfaces actionable diagnostics (including the headless auto-denial signature) back to the agent.
- **Durable storage** — use cases live in a DSH storage domain (`antigravity_use_cases`), validated by a zod schema at the boundary.
- **Safe by default** — only the official `agy` binary is invoked; no credentials are extracted, no Google endpoints are called directly, and `--dangerously-skip-permissions` is deliberately not exposed.

## Prerequisites

- DeepSeek Harness **0.3.0-rc.4 or newer** in the 0.3.x line (`engines.dsh ^0.3.0-rc.4`). DSH 0.2.x is **not** supported: the plugin requires the 0.3 session-data layer for ACP mirror sessions.
- Node **24.22.3+** (24.x line) or **26.13.1+** (DSH 0.3's requirement).
- The official **`agy` CLI** installed and signed in (`agy login`), available on `PATH` (or set `command` in the plugin config).
- Headless permission allow-rules in `~/.gemini/antigravity-cli/settings.json` so `agy -p` can read files and run commands without prompting:

  ```json
  {
    "permissions": {
      "allow": ["read_file(**)", "command(*)", "list_dir(**)", "search_files(**)"]
    }
  }
  ```

  Without these, headless runs are auto-denied by the `jetski` sandbox. Narrow the globs to your needs (e.g. `command(git)`) rather than using `--dangerously-skip-permissions`.

- **Per-use-case workspace permission presets (headless only)** — each use case in the sidebar panel can pin its own workspace permission preset (**Inherit**, **Off**, **Workspace read-only**, **Workspace + git**, **Full auto**). When a delegation matches a use case, that use case's preset is applied; when it's empty ("Inherit"), the plugin-level `permissionPreset` config default is used instead. Each delegation passes the preset's allow-rules to `agy -p` as session-only `--settings` JSON scoped to the delegation's workspace directory; nothing is written to disk. **These presets apply to headless delegations only**: the `agy acp` transport has no `--settings` flag, so ACP sessions answer permission prompts through the plugin's own `permissionMode` setting (auto-allow / auto-deny / ask) instead.

## Installation

1. Clone this repository and build:

   ```sh
   npm install        # installs esbuild + typescript (dev only)
   npm run build      # writes dist/host.js and dist/client.js
   ```

   The build symlinks the DSH peer packages into a local `node_modules/` so the bundle's bare specifiers resolve. If your DSH installation is not discoverable automatically, point the build at it:

   ```sh
   DSH_PLUGIN_DEV_ROOT=/path/to/.dsh/profiles/web npm run build
   ```

2. Install the bundle into your DSH profile (from the profile directory):

   ```sh
   dsh plugin install /path/to/dsh-subagent-antigravity
   ```

   Or link it for development:

   ```sh
   ln -s /path/to/dsh-subagent-antigravity <profile>/node_modules/dsh-subagent-antigravity
   ```

3. Enable the two plugin rows (`subagent-antigravity` and `tool-subagent-antigravity`) in the Plugin Manager, or let the bundle patch insert them automatically.

## Configuration

Plugin config (in the `subagent-antigravity` row of `cordis.patch.yml` or the Plugin Manager):

| Key | Default | Meaning |
|---|---|---|
| `providerName` | `antigravity` | Name registered on `ctx.subagents`. |
| `command` | `agy` | The `agy` executable (resolved via `PATH`). |
| `mode` | `accept-edits` | Default agent execution mode (`accept-edits`, `auto`, `plan`). |
| `model` | `''` | Default `agy --model` (empty = account default). |
| `effort` | `''` | Default reasoning effort (`none`…`max`; empty = model decides). |
| `extraArgs` | `[]` | Extra argv appended to every invocation. |
| `printTimeoutMs` | `3600000` | `agy --print-timeout` budget (0 = wait indefinitely). |
| `maxOutputBytes` | `16777216` | stdout collection cap. |
| `graceMs` | `5000` | Grace period before terminating a hung child. |
| `quotaCheckEnabled` | `true` | Probe `agy usage` before each delegation and gate on quota. |
| `quotaUsageThresholdPercent` | `80` | Ask for permission when any quota bucket's usage is at or above this percent (0–100, inclusive boundary). |
| `quotaCacheTtlMs` | `60000` | How long a quota probe result is reused before re-probing. |

The `tool-subagent-antigravity` row exposes the provider to the model as the `subagent_agy` tool.

## Use-case routing

Open the **Antigravity** panel in the sidebar to create use cases. Each use case has:

- **Name** and **description** — the description is matched against incoming task text.
- **Keywords** — optional explicit words that strengthen matching.
- **Model** — a model family from the `agy models` catalog (or the account default).
- **Effort** — filtered to the tiers the selected family supports; models without tiers (e.g. the Orchestrator) cannot take `--effort`.
- **Mode** — `accept-edits`, `auto`, or `plan` (empty = plugin default).
- **Sandbox** — when enabled, passes `--sandbox` (terminal-restricted execution).

Matching is token-based: explicit keyword hits score highest, then description-token overlap. A matched use case's route overrides the plugin defaults for that delegation.

## Quota gate

When `quotaCheckEnabled` is true, every delegation first probes the account quota through the official `agy usage --json` command (results cached for `quotaCacheTtlMs`). If any quota bucket's usage — `100% − remaining_fraction`, per group — is **at or above** `quotaUsageThresholdPercent`, the plugin raises a one-shot permission ask through DSH's approval seam: an Allow/Reject card appears in the conversation, and the delegation starts only on **Allow**. Rejecting, cancelling, or having no approval channel available all fail closed with a model-facing diagnostic (the delegation is not started and the model is told not to retry unless you ask). A failed probe (e.g. `agy` not installed or unauthenticated) fails **open** so the delegation surfaces `agy`'s own error.

The Antigravity sidebar panel shows the current quota per bucket and lets you **edit the threshold and the enable switch right in that box**: a "Quota check" checkbox and a "Threshold (% used)" field with a Save button sit above the per-bucket usage rows. Saving writes through the host settings service (the same volatile-config seam the Plugins page's Configure form uses), so the host-side quota gate picks up the change live without a restart. The threshold, the enable switch, and the probe cache lifetime can also be edited on the plugin's card in **Plugins → dsh-subagent-antigravity → subagent-antigravity**.

## Development

```sh
npm run typecheck   # tsc --noEmit (requires a resolvable DSH installation)
npm test            # node --test on the host unit tests (type stripping)
npm run build       # esbuild bundles for host (ESM, node22) + client (browser)
```

The host bundle MUST stay ESM: DSH core concurrently `import()`s the ESM DSH packages at boot, and a CJS `require()` of those modules mid-import crashes. The client bundle is wrapped in `window.__ModuleLoader__.load(...)` and externalizes react and the DSH client seeds; `@deepseek-ai/dsh-typert-protocol/remote-info` is inlined because the browser module loader has no registered module for that subpath.

## Limitations

- **Inactive subagents cannot be continued.** Once an Antigravity (external) subagent finishes it becomes inactive and cannot receive follow-up messages or be resumed; to iterate on its work, spawn a new delegation. Internal DSH subagents can be resumed.
- **External delegations are not natively inspectable.** DSH's Subagents tab does not list out-of-process (Antigravity) subagents as inspectable sessions; use the **Antigravity delegations** section in the right-hand side card (or the mirrored child session) to inspect what a delegation did.
- **Completion notices require an active spawner.** An external delegation's completion notice reaches the spawning session only while that session is active; if the spawner has ended, the notice may not surface. The mirrored session in the side card remains the durable, inspectable record regardless.

## Security notes

- Only the official `agy` binary is invoked; no credentials are extracted, no Google backend endpoints are called directly, and the runtime is never patched.
- The quota gate reads quota only through the official `agy usage --json` subcommand; the permission ask is a one-shot, audited decision through DSH's approval seam (Allow/Reject), and every non-grant outcome fails closed.
- The child process environment is explicitly constructed: DSH-internal variables and anything matching `/KEY|PASSWORD|SECRET|TOKEN/i` are dropped; `GEMINI_*` config variables are passed through.
- `--dangerously-skip-permissions` is deliberately **not** exposed.

## License

MIT — see [LICENSE](LICENSE).
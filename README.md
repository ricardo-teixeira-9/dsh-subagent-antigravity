# dsh-subagent-antigravity

A [DeepSeek Harness](https://github.com/deepseek-ai/dsh) (DSH) plugin that delegates tasks to **Google Antigravity** through the official [`agy`](https://antigravity.google) CLI in headless mode — a stronger external worker (Gemini tiers, Claude, Orchestrator) for hard tasks, implementation, reviews, and parallel work. Antigravity runs in a workspace; DSH integrates, verifies, and reports its output.

The plugin also ships a **sidebar panel** where you define *use cases*: natural-language task descriptions pinned to a specific model, reasoning effort, execution mode, and sandbox setting. When you delegate a task, the plugin matches it against your use cases and applies the matched route automatically.

## Features

- **Headless delegation** — drives the official `agy` binary (argv only, never a shell) via DSH's `subprocess` seam; the child never sees the parent conversation.
- **Per-use-case routing** — match a task description against stored use cases and pin `--model`, `--effort`, `--mode`, and `--sandbox` per match.
- **Model catalog** — the panel reads `agy models` and groups models into families with their effort tiers; effort options are filtered per selected model.
- **Structured output** — parses the `agy` JSON envelope defensively and surfaces diagnostics (including the headless auto-denial signature) back to the agent.
- **Durable storage** — use cases live in a DSH storage domain (`antigravity_use_cases`), validated by a zod schema at the boundary.

## Prerequisites

- DeepSeek Harness **0.2.2-rc.5 or newer** (peer range `>=0.2.2-rc.5 <0.3`).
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

## Development

```sh
npm run typecheck   # tsc --noEmit (requires a resolvable DSH installation)
npm run build       # esbuild bundles for host (ESM, node22) + client (browser)
```

The host bundle MUST stay ESM: DSH core concurrently `import()`s the ESM DSH packages at boot, and a CJS `require()` of those modules mid-import crashes. The client bundle is wrapped in `window.__ModuleLoader__.load(...)` and externalizes react and the DSH client seeds; `@deepseek-ai/dsh-typert-protocol/remote-info` is inlined because the browser module loader has no registered module for that subpath.

## Security notes

- Only the official `agy` binary is invoked; no credentials are extracted, no Google backend endpoints are called directly, and the runtime is never patched.
- The child process environment is explicitly constructed: DSH-internal variables and anything matching `/KEY|PASSWORD|SECRET|TOKEN/i` are dropped; `GEMINI_*` config variables are passed through.
- `--dangerously-skip-permissions` is deliberately **not** exposed.

## License

MIT — see [LICENSE](LICENSE).

The sidebar icon embeds Google's Gemini sparkle mark, which is a third-party trademark; it is included for identification purposes only and is not granted any rights under this license.

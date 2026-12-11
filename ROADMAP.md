# Roadmap

Development ideas for `dsh-subagent-antigravity`, ordered by expected impact. Each item is self-contained so it can be picked up in a separate session. Competitor references come from the ecosystem survey of 2026-12 (ckanner, PipeDream941, preference-cmd, umicorn variants of Antigravity subagent plugins for DSH).

## 1. Interactive ACP transport (biggest competitor gap)

ckanner's plugin defaults to `agy acp`: an interactive session where the user talks to Antigravity directly, with per-session Git worktrees, native permission prompts, and native streaming (text, thoughts, tools, plans).

- Add a `transport: "acp" | "headless"` config switch; keep headless as default.
- Spawn `agy acp`, speak the ACP protocol over stdio, and surface the session in a DSH conversation view or sidebar panel.
- Per-session Git worktree: create from committed HEAD, never copy uncommitted changes; branch kept after disconnect for review.
- Native login helper (`agy acp --login`) with the sign-in URL shown in the UI and the code fed only to the helper's stdin.
- Boundaries to respect: no replacement system prompt, no PTC tool bridge; the official runtime owns login, inference, tools, permissions.

## 2. Orchestrator / Subagents / Swarm modes

agy 1.5.12+ supports native collaboration. ckanner already exposes it.

- Expose `native.mode: "native" | "subagents" | "swarm"` plus `maxObservedAgents` (1–8, observation guard).
- Orchestrator models have a fixed effort (`gemini-pro-orchestrator*`): reject `--effort` for them (the panel already knows this from the catalog).
- Success contract: require a normal native terminal result without `finished_reason`; treat any nonempty `finished_reason` (including `print_timeout`) as failure even when exit is zero.
- Record whether child metadata was observed; never claim a swarm board or worker states the protocol did not report.

## 3. Durable lifecycle receipts

ckanner binds each invocation to session + workspace + invocation ID, persists receipts that survive a host restart, and keeps "unknown" as a real state (never auto-retries).

- Persist a receipt per delegation (invocation ID, cwd, model, effort, mode, exit state, cleanup evidence).
- After a host restart, the same owner can read receipts; a task without conclusive evidence stays `unknown`; a status read never starts a replacement run.
- Reuse the existing `antigravity_use_cases` storage-domain pattern for a new `antigravity_runs` domain.

## 4. Evidence-only read-only mode (toolPolicy)

ckanner's `toolPolicy: "evidence-only"` creates a managed custom agent with an empty tool allowlist and fails closed if any tool step is observed.

- Add a `toolPolicy: "default" | "evidence-only"` route field (per use case and per delegation).
- Implement via agy's custom-agent mechanism (`--agent` with a workspace agent file carrying `tools: []`, `subagent: false`); verify the real `init` identifies that agent and reports a native catalog before sending any prompt.
- Reject every observed tool/subagent step; clean up only the invocation-created agent file (check inode + content).
- Note: this is an allowlist restriction, not an OS sandbox — document that.

## 5. Billing-route / subscription controls

ckanner rejects API/ADC/GCP routing and checks `useG1Credits:false` so a delegation can never silently fall back to a paid API route when the subscription quota is exhausted.

- Before dispatch, verify the local Antigravity settings reject API provider / ADC / GCP / custom API-model routes and that `useG1Credits` is false.
- Record the check result in the run receipt (`verified-local-controls` or the specific violation).
- Never fall back to an API or credits route on auth/quota failure — report the failure instead.

## 6. Richer quota display

preference-cmd shows per-model-family quota windows (weekly + 5-hour, remaining % and reset time). Our gate shows per-bucket usage but not windows or reset times.

- Parse the full `agy usage --json` payload into per-family windows with reset timestamps.
- Show them in the sidebar quota box and in the Allow/Reject approval card (so the user decides with the actual numbers).
- Keep the existing cache/TTL behavior; the gate logic itself stays unchanged.

## 7. CLI provenance pinning (optional, for teams)

ckanner admits only exact executable digests of one pinned CLI version.

- Optional config `cliDigests: { "1.5.14": ["sha256:..."] }`; when set, verify the resolved `agy` binary's digest before first use.
- Set `AGY_CLI_DISABLE_AUTO_UPDATE=true` for owned processes when pinning.
- Keep it opt-in: pinning breaks on every CLI upgrade and is a support burden for casual users.

## 8. npm publishing + market listing

The npm name `dsh-subagent-antigravity` is taken (PipeDream941 published 0.1.0 under it). Options:

- Publish under a scoped name, e.g. `@ricardo-teixeira/dsh-subagent-antigravity` (needs an npm account + scope), or pick a distinct name like `dsh-subagent-agy-router`.
- Market listing path (awesome-dsh-plugin → dsh-market catalog + DSH Discover index): add one YAML file `data/plugins/ricardo-teixeira-9__dsh-subagent-antigravity.yml` via PR to https://github.com/awesome-dsh-plugin/awesome-dsh-plugin (READMEs are generated; never edit them by hand). Fields: `url`, `name: ricardo-teixeira-9/dsh-subagent-antigravity`, `category` (likely `tools` or `workflow`), `description.en` (single line, ends with a period; quote it if it contains `: `). Optional `icon` must be a GitHub-hosted raster PNG (vectors rejected).
- The catalog is also served as a format-1 index at `https://cdn.jsdelivr.net/npm/dsh-plugin-catalog/index.json`, which DSH's Discover tab consumes once the Custom plugin indexes experimental bundle is on.
- Requirements for listing: repo declares `dsh.bundle` in package.json (already true), installs with `dsh plugin add`, description matches reality, category fits, repo maintained.
- Alternative without npm: GitHub Release tarball + `tarball:` field in the catalog entry, or direct `dsh plugin install <repo-url>` instructions in the README.

## 9. Windows support

ckanner rejects Windows (POSIX process groups). If our plugin works on Windows, document it; if not, decide whether to add it (process-group supervision is the blocker).

## 10. UI design improvements

Polish pass for the plugin card, quota box, and delegation panel, seeded by the 2026-12-11 e2e review findings:

- Localize the hardcoded `'collapse'` / `'expand'` labels in `DelegationFooterButton` (`client/index.ts`) and reset panel state to `'loading'` when reopened under a different session (avoids a stale-session flash).
- Quota box save flow: clear the `selfSaveRef` latch on no-op saves so a later external change still refreshes the "Saved." flash; wrap `form.mutate` in `try/finally` so `busy` and the latch cannot stick when the host write rejects; show a real validation message (distinct from the revision-conflict error) when the threshold/TTL inputs are invalid.
- Lazy-load mirror steps: `listMirrorRuns` currently embeds full `answer` payloads (up to `MAX_MIRROR_CHARS`, 16 MiB per run) even when every card is collapsed. Switch the client to fetch steps through the existing `mirrorSteps` RPC on expand, or cap the list-view payload.
- Holistic design pass over the subagents tab: delegation cards, session mirror timeline, and quota box — consistent spacing, typography, breach highlighting, and dark/light theme alignment with the DSH web GUI.

## Done / not planned

- Pre-delegation quota gate — **done** (v0.4.0, the plugin's standout feature).
- Use-case routing panel — **done** (v0.4.0).
- Interactive ACP transport (Phase 1) — **done** (v0.6.0, branch `feat/interactive-acp-transport`).
  - ACP JSON-RPC 2.0 client over bidirectional stdio (`host/acp-client.ts`).
  - ACP provider implementing SubagentProvider (`host/acp-provider.ts`).
  - Transport switch in host config (`transport: "headless" | "acp"`).
  - Client panel shows ACP badge when active.
  - 91 tests covering protocol, mirror, presets, quota, and provider lifecycle.
  - Still TODO: per-session Git worktrees, native login helper, DSH conversation view integration.
- End-to-end verification of the headless delegation path — **done** (2026-12-11).
  - Full e2e run through the `subagent_agy` tool: use-case routing (gemini-4-neon), workspace-git
    permission preset, and the headless one-shot argv assembly all verified against the live server.
  - Independent Antigravity review of the branch returned verdict APPROVE (103/103 tests, clean
    typecheck, no critical findings).
  - Quota guardrail verified live: with usage above the 15% threshold the gate raised the approval
    ask (`approval/asked` + `approval/decided` audit pair in the durable session log), and a
    rejection fail-closed the delegation with no `agy` child spawned.
  - Known behavior: a failing quota probe fails open by design (`host/quota.ts`), so a transient
    `agy usage` failure lets the delegation through silently; see roadmap item 5 for the hardening
    direction (record the check result; never fall back silently).

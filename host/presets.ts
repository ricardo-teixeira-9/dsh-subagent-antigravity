/**
 * Workspace permission presets for the headless `agy -p` transport.
 *
 * Each preset maps to a session-only settings JSON object passed via
 * `--settings` to the agy CLI. The rules are scoped to the delegation's
 * workspace (the child's cwd) so a preset never widens access beyond the
 * task's own directory.
 *
 * Presets are headless-only: `agy acp` has no `--settings` flag, and the
 * ACP transport handles permissions through its own `session/request_permission`
 * prompt mechanism (controlled by the `permissionMode` config field).
 *
 * @module dsh-subagent-antigravity/host/presets
 */

/** The preset identifiers the panel exposes. */
export const PERMISSION_PRESETS = ['off', 'workspace-readonly', 'workspace-git', 'full-auto'] as const
export type PermissionPreset = (typeof PERMISSION_PRESETS)[number]

/** Validate a preset id; throws a descriptive error when invalid. */
export function validatePermissionPreset(preset: string): asserts preset is PermissionPreset {
  if (!(PERMISSION_PRESETS as readonly string[]).includes(preset)) {
    throw new Error(`permissionPreset must be one of ${PERMISSION_PRESETS.join(', ')} (got ${JSON.stringify(preset)})`)
  }
}

/**
 * Build the session-only settings JSON for a preset, scoped to the workspace.
 *
 * Returns `undefined` for the 'off' preset (no `--settings` flag is passed).
 * Otherwise returns a JSON-serializable object suitable for `JSON.stringify()`
 * and passing to `agy -p --settings '<json>'`.
 *
 * Every non-off preset sets `toolPermission: "always-proceed"` so tool
 * confirmations are auto-approved in headless mode. Without it, agy's
 * `toolPermission` defaults to `"request-review"`, and in headless/print
 * mode the tool_confirmation_manager soft-denies any confirmation that is
 * not covered by a `permissions.allow` rule — the error message is:
 *   "the %s tool(s) required approval that headless mode cannot prompt for,
 *    so they were auto-denied. Settings allow-rules do not apply; re-run
 *    with --dangerously-skip-permissions to auto-approve all tools."
 * In other words, `permissions.allow` rules alone are NOT sufficient in
 * headless mode: the Bash tool confirmation fires regardless of command
 * allow-rules. `toolPermission: "always-proceed"` is the session-only
 * equivalent of `--dangerously-skip-permissions` and auto-approves tool
 * confirmations, so the command-level `permissions.allow` rules still
 * govern which commands actually run.
 *
 * SECURITY: `always-proceed` auto-approves ALL tool confirmations, so the
 * `permissions.deny` rules are the ONLY enforcement boundary. Each preset
 * therefore includes explicit deny rules for the operations it must forbid:
 * - `workspace-readonly`: denies all writes and all commands (read-only).
 * - `workspace-git`: denies all writes (git commands allowed via allow rule).
 * - `full-auto`: no deny rules (intentionally unrestricted within workspace).
 * Verified against agy 1.5.29: deny rules take precedence over allow rules
 * and over `always-proceed` (e.g. `deny: ["command(*)"]` blocks even
 * `command(git)` when both are present; `deny: ["write_file(*)"]` blocks
 * writes even when `read_file` is allowed).
 *
 * Scoping boundary: the workspace path scopes `read_file`/`write_file` rules,
 * but `command(...)` rules are NOT workspace-scoped — `command(git)` in the
 * `workspace-git` preset matches git invocations from ANY directory, and
 * `command(*)` in `full-auto` matches everything. Git itself can execute
 * arbitrary code (e.g. `git -c core.pager=...`), so `workspace-git` is not a
 * security sandbox; it is a convenience preset for typical git workflows.
 * Use `off` when strict isolation is required.
 *
 * Deny rules (`permissions.deny`) ARE enforced globally and take precedence
 * over allow rules and over `toolPermission: "always-proceed"`. They are the
 * security boundary for `workspace-readonly` (denies writes + commands) and
 * `workspace-git` (denies writes). `full-auto` has no deny rules by design.
 *
 * Rule syntax (verified against agy 1.5.29):
 * - `read_file(/path)` — recursive directory read access
 * - `write_file(/path)` — recursive directory write access (implies read)
 * - `command(<prefix>)` — shell command prefix match (e.g. `command(git)`)
 * - `command(*)` — all shell commands
 *
 * @throws When `workspace` is empty, whitespace-only, or not an absolute
 *   path. An empty workspace must never escalate to `/` (whole filesystem).
 */
export function buildPresetSettings(preset: PermissionPreset, workspace: string): Record<string, unknown> | undefined {
  if (preset === 'off') return undefined

  // Normalize the workspace path: reject empty/whitespace, require absolute,
  // strip trailing slash. An empty workspace escalating to '/' would grant
  // read/write of the entire filesystem — refuse instead.
  const trimmed = workspace.trim()
  if (trimmed === '') {
    throw new Error('permissionPreset workspace must be a non-empty absolute path')
  }
  // Accept both POSIX absolute paths (/...) and Windows absolute paths
  // (C:/... or C:\...). A bare drive letter or relative path is rejected.
  const isPosixAbs = trimmed.startsWith('/')
  const isWindowsAbs = /^[A-Za-z]:[\\/]/.test(trimmed)
  if (!isPosixAbs && !isWindowsAbs) {
    throw new Error(`permissionPreset workspace must be an absolute path (got ${JSON.stringify(workspace)})`)
  }
  // Normalize: strip trailing slashes (but keep the root '/').
  // I7: Strip both '/' and '\' trailing separators. Preserve Windows drive
  // roots (C:/, C:\, D:/, etc.) and POSIX root (/) — a bare 'C:' or '/' from
  // stripping would be invalid or grant whole-filesystem access.
  let ws = trimmed.replace(/[/\\]+$/, '')
  if (ws === '' || /^[A-Za-z]:$/.test(ws)) {
    // All separators were stripped — this was either '/', 'C:/', 'C:\', 'D:/',
    // etc. Keep the original form (with separator) to preserve the root/drive.
    ws = trimmed
  }
  // Escape backslashes FIRST, then ')' — rule syntax is `name(arg)`, so an
  // unescaped ')' would close the argument early and inject additional
  // rules. Order matters: escaping ')' first would turn a literal '\)' into
  // '\\)' (escaped backslash + unescaped paren), breaking the escape.
  const wsEscaped = ws.replace(/\\/g, '\\\\').replace(/\)/g, '\\)')

  switch (preset) {
    case 'workspace-readonly':
      return {
        toolPermission: 'always-proceed',
        permissions: {
          allow: [`read_file(${wsEscaped})`],
          // SECURITY: deny all writes and all shell commands. Without these,
          // `always-proceed` would auto-approve write_file and command tools.
          deny: ['write_file(*)', 'command(*)'],
        },
      }

    case 'workspace-git':
      return {
        toolPermission: 'always-proceed',
        permissions: {
          allow: [
            `read_file(${wsEscaped})`,
            'command(git)',
          ],
          // SECURITY: `always-proceed` auto-approves ALL tool confirmations,
          // so `permissions.deny` is the ONLY enforcement boundary. Deny all
          // file writes. NOTE: agy 1.5.29 deny rules take precedence over
          // allow rules, so adding `command(*)` to deny would block git too
          // (verified empirically). This preset is therefore NOT a git-only
          // sandbox: all shell commands pass under always-proceed. Use `off`
          // or `workspace-readonly` when strict command restriction is needed.
          deny: ['write_file(*)'],
        },
      }

    case 'full-auto':
      return {
        toolPermission: 'always-proceed',
        permissions: {
          allow: [
            `read_file(${wsEscaped})`,
            `write_file(${wsEscaped})`,
            'command(*)',
          ],
        },
      }

    default: {
      // Exhaustiveness check: TypeScript should catch this, but guard anyway.
      const _exhaustive: never = preset
      throw new Error(`unknown permission preset: ${String(_exhaustive)}`)
    }
  }
}

/**
 * Serialize preset settings to the inline JSON string for `--settings`.
 * Returns `undefined` when no settings should be passed (preset is 'off').
 */
export function presetSettingsArg(preset: PermissionPreset, workspace: string): string | undefined {
  const settings = buildPresetSettings(preset, workspace)
  return settings === undefined ? undefined : JSON.stringify(settings)
}
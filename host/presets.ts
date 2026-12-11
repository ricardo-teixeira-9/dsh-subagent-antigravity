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
 * Rule syntax (verified against agy 1.5.29):
 * - `read_file(/path)` — recursive directory read access
 * - `write_file(/path)` — recursive directory write access (implies read)
 * - `command(<prefix>)` — shell command prefix match (e.g. `command(git)`)
 * - `command(*)` — all shell commands
 */
export function buildPresetSettings(preset: PermissionPreset, workspace: string): Record<string, unknown> | undefined {
  if (preset === 'off') return undefined

  // Normalize the workspace path: strip trailing slash, ensure absolute.
  const ws = workspace.replace(/\/+$/, '') || '/'

  switch (preset) {
    case 'workspace-readonly':
      return {
        toolPermission: 'always-proceed',
        permissions: {
          allow: [`read_file(${ws})`],
        },
      }

    case 'workspace-git':
      return {
        toolPermission: 'always-proceed',
        permissions: {
          allow: [
            `read_file(${ws})`,
            'command(git)',
          ],
        },
      }

    case 'full-auto':
      return {
        toolPermission: 'always-proceed',
        permissions: {
          allow: [
            `read_file(${ws})`,
            `write_file(${ws})`,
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
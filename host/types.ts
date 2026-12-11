/**
 * Shared vocabulary for the Antigravity use-case layer.
 *
 * The host half and the browser half each declare their own copy of these
 * types (a client bundle must not import host code), so this file is the
 * single source the build copies from. Keep it dependency-free.
 *
 * @module dsh-subagent-antigravity/host/types
 */

/** Reasoning effort levels the official `agy` CLI accepts (verified 1.5.27). */
export const EFFORT_LEVELS = ['none', 'low', 'medium', 'high', 'xhigh', 'max'] as const
export type EffortLevel = (typeof EFFORT_LEVELS)[number]

/** Agent execution modes the official `agy` CLI accepts (verified 1.5.27). */
export const AGY_MODES = ['accept-edits', 'auto', 'plan'] as const
export type AgyMode = (typeof AGY_MODES)[number]

/**
 * One reasoning-effort tier of a model family, exactly as `agy models`
 * reports it. The tier is encoded in the model id suffix
 * (`gemini-4-neon-high` → tier `high`); `agy` rejects a `--model`/`--effort`
 * pair whose tiers differ.
 */
export interface AgyModelTier {
  /** Exact full id passed to `agy --model` (e.g. `gemini-4-neon-high`). */
  readonly id: string
  /** Effort tier encoded in the id (`low`, `medium`, `high`, `xhigh`). */
  readonly tier: string
  /** Human label from `agy models` (e.g. `Gemini 4 Neon (High)`). */
  readonly label: string
}

/**
 * One model family as the panel presents it: the bare family id (usable with
 * an independent `--effort`) plus the effort tiers `agy models` lists for it.
 * Families without tiers (e.g. `gemini-pro-orchestrator-argon`) carry an
 * empty tier list; the CLI rejects `--effort` for them.
 */
export interface AgyModelFamily {
  /** Bare family id passed to `agy --model` together with `--effort` (e.g. `gemini-4-neon`). */
  readonly id: string
  /** Human family name for the dropdown (e.g. `Gemini 4 Neon`). */
  readonly name: string
  /** Effort tiers the CLI lists for this family, strongest first; empty when the family takes no effort. */
  readonly tiers: readonly AgyModelTier[]
}

/** A stored use-case record. */
export interface UseCase {
  /** Stable unique id (host-generated). */
  readonly id: string
  /** User-visible name for the panel. */
  readonly name: string
  /** Natural-language description of the kind of task this use case covers. */
  readonly description: string
  /** Optional explicit keywords that strengthen matching. */
  readonly keywords: readonly string[]
  /** Exact `agy --model` id (family or full tier id), or `''` for the account default model. */
  readonly model: string
  /** Reasoning effort (`none`…`max`), or `''` to let the model decide. */
  readonly effort: string
  /** Agent execution mode (`accept-edits`, `auto`, `plan`), or `''` for the plugin default. */
  readonly mode: string
  /** When true, pass `--sandbox` to the agy CLI for terminal-restricted execution. */
  readonly sandbox: boolean
  /**
   * Workspace permission preset for this use case's headless delegations:
   * `off`, `workspace-readonly`, `workspace-git`, or `full-auto`.
   * Empty string `''` means "inherit the plugin-level config default".
   */
  readonly permissionPreset: string
  /** Creation timestamp (ms UTC). */
  readonly createdAt: number
  /** Last-update timestamp (ms UTC). */
  readonly updatedAt: number
}

/** Input accepted by create. */
export interface UseCaseInput {
  readonly name: string
  readonly description: string
  readonly keywords?: readonly string[]
  readonly model: string
  readonly effort: string
  readonly mode: string
  readonly sandbox: boolean
  readonly permissionPreset?: string
}

/** Input accepted by update (partial; id identifies the record). */
export interface UseCaseUpdate {
  readonly id: string
  readonly name?: string
  readonly description?: string
  readonly keywords?: readonly string[]
  readonly model?: string
  readonly effort?: string
  readonly mode?: string
  readonly sandbox?: boolean
  readonly permissionPreset?: string
}

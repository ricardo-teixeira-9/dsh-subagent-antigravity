/**
 * `agy models` catalog reader.
 *
 * Runs the official CLI's `models` subcommand and parses its
 * `<id>\t<label>` lines into a model family catalog. Each `agy models` id
 * embeds a reasoning-effort tier (`gemini-4-neon-high`,
 * `claude-opus-5-5-low`, …); the CLI rejects `--model <full-id> --effort <x>`
 * when the tiers differ, so the panel groups tiers per family and the host
 * delegates with the bare family id plus an independent `--effort`.
 * Results are cached briefly so the panel's dropdown does not spawn a
 * process on every open.
 *
 * @module dsh-subagent-antigravity/host/models
 */

import type { AgyModelFamily, AgyModelTier } from './types.ts'

const CACHE_TTL_MS = 60_000

/** Effort suffixes `agy models` appends to a family id, most common first. */
const EFFORT_SUFFIXES = ['xhigh', 'medium', 'high', 'low'] as const

/** Ordinal used to sort tiers within a family (higher = stronger reasoning). */
const EFFORT_ORDER: Record<string, number> = { none: 0, low: 1, medium: 2, high: 3, xhigh: 4, max: 5 }

export class ModelCatalog {
  private cached: readonly AgyModelFamily[] | undefined
  private cachedAt = 0
  private inflight: Promise<readonly AgyModelFamily[]> | undefined

  constructor(
    private readonly resolveExecutable: (command: string) => Promise<string>,
    private readonly run: (argv: readonly string[]) => Promise<string>,
    private readonly command: string,
  ) {}

  /** List model families, reusing a fresh cache when available. */
  async list(): Promise<readonly AgyModelFamily[]> {
    const now = Date.now()
    if (this.cached !== undefined && now - this.cachedAt < CACHE_TTL_MS) return this.cached
    this.inflight ??= this.load().then(
      (models) => {
        this.cached = models
        this.cachedAt = Date.now()
        this.inflight = undefined
        return models
      },
      (error) => {
        this.inflight = undefined
        throw error
      },
    )
    return this.inflight
  }

  private async load(): Promise<readonly AgyModelFamily[]> {
    const executable = await this.resolveExecutable(this.command)
    const stdout = await this.run([executable, 'models'])
    return groupModels(parseModels(stdout))
  }
}

/** One raw `agy models` line: the exact id the CLI accepts plus its label. */
interface RawModel { readonly id: string; readonly label: string }

/** Parse `agy models` stdout (`<id>\t<label>` per line) into raw models. */
export function parseModels(stdout: string): readonly RawModel[] {
  const models: RawModel[] = []
  for (const line of stdout.split('\n')) {
    const trimmed = line.trim()
    if (trimmed === '') continue
    const tab = trimmed.indexOf('\t')
    if (tab < 0) continue
    const id = trimmed.slice(0, tab).trim()
    const label = trimmed.slice(tab + 1).trim()
    if (id === '') continue
    models.push({ id, label: label === '' ? id : label })
  }
  return models
}

/**
 * Split raw models into families. An id ending in a known effort suffix is a
 * tier of its bare family (`gemini-4-neon-high` → family `gemini-4-neon`,
 * tier `high`); every other id (`gemini-pro-orchestrator-argon`) stands as a
 * single-tier family on its own.
 */
export function groupModels(models: readonly RawModel[]): readonly AgyModelFamily[] {
  const families = new Map<string, AgyModelFamily>()
  const order: string[] = []
  for (const model of models) {
    const { familyId, tier } = splitTier(model.id)
    let family = families.get(familyId)
    if (family === undefined) {
      family = { id: familyId, name: familyDisplayName(familyId, model.label), tiers: [] }
      families.set(familyId, family)
      order.push(familyId)
    }
    if (tier !== undefined) (family.tiers as AgyModelTier[]).push({ id: model.id, tier, label: model.label })
  }
  return order.map(id => {
    const family = families.get(id) as AgyModelFamily
    return { ...family, tiers: [...family.tiers].sort((a, b) => (EFFORT_ORDER[b.tier] ?? 0) - (EFFORT_ORDER[a.tier] ?? 0)) }
  })
}

/** Split a raw model id into its bare family id and optional effort tier. */
export function splitTier(id: string): { familyId: string; tier?: string } {
  for (const suffix of EFFORT_SUFFIXES) {
    if (id.endsWith(`-${suffix}`)) return { familyId: id.slice(0, -(suffix.length + 1)), tier: suffix }
  }
  return { familyId: id }
}

/** Human family name: strip the tier's parenthetical from a tier label, else prettify the id. */
function familyDisplayName(familyId: string, label: string): string {
  const stripped = label.replace(/\s*\((?:None|Low|Medium|High|XHigh|Max)\)\s*$/i, '').trim()
  if (stripped !== '' && stripped !== label) return stripped
  return familyId
    .split('-')
    .map(part => (part.length <= 2 ? part.toUpperCase() : part.charAt(0).toUpperCase() + part.slice(1)))
    .join(' ')
}

/** Re-export the tier shape for callers that only need one tier. */
export type { AgyModelTier }

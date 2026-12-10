/**
 * Antigravity use-case host service.
 *
 * Owns the durable use-case catalog, exposes it to the browser over Typert
 * Remote, reads the `agy models` catalog for the model dropdown, and registers
 * the `antigravity` subagent provider that applies a matched use case's
 * model/effort to each delegation.
 *
 * @module dsh-subagent-antigravity/host
 */

import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { Context, Service } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { RemoteError, Remote, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import type { Domain } from '@deepseek-ai/dsh-storage-domain'
import { AntigravityProvider, type ProviderConfig } from './provider.ts'
import { ModelCatalog } from './models.ts'
import { useCaseDomain } from './domain.ts'
import { EFFORT_LEVELS, AGY_MODES, type AgyModelFamily, type UseCase, type UseCaseInput, type UseCaseUpdate } from './types.ts'

declare module '@deepseek-ai/dsh-typert-protocol' {
  interface RemoteErrorDetailsMap {
    /** The use-case request failed validation before it was stored. */
    'antigravity-use-cases/input-invalid': {}
    /** The referenced use case does not exist. */
    'antigravity-use-cases/not-found': {}
  }
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** The subprocess capability seam (dsh-subprocess). */
    subprocess: {
      resolveExecutable(command: string, env?: Readonly<Record<string, string>>, signal?: AbortSignal): Promise<string>
      spawn(spec: {
        argv: readonly string[]
        cwd: string
        stdio: { stdin: 'ignore'; stdout: { maxBytes: number }; stderr: { maxBytes: number } }
        graceMs: number
        signal?: AbortSignal
        env?: Record<string, string>
      }): {
        done: Promise<{ exitCode: number | null; signal: string | null }>
        terminate(): void
        waitForExit(signal?: AbortSignal): Promise<boolean>
        collected: {
          stdout?: { readFrom(offset: number): { text: string } }
          stderr?: { readFrom(offset: number): { text: string } }
        }
      }
    }
    /** The Antigravity use-case catalog service. */
    antigravityUseCases: AntigravityUseCasesService
  }
}

/** Plugin configuration (validated against the patch row). */
export interface Config {
  readonly providerName: string
  readonly command: string
  readonly mode: string
  readonly model: string
  readonly effort: string
  readonly extraArgs: string[]
  readonly printTimeoutMs: number
  readonly maxOutputBytes: number
  readonly graceMs: number
}

function invalid(message: string): RemoteError<'antigravity-use-cases/input-invalid'> {
  return new RemoteError('antigravity-use-cases/input-invalid', message, {})
}

function notFound(id: string): RemoteError<'antigravity-use-cases/not-found'> {
  return new RemoteError('antigravity-use-cases/not-found', `use case ${JSON.stringify(id)} was not found`, {})
}

function normalizeKeywords(keywords: readonly string[] | undefined): string[] {
  if (keywords === undefined) return []
  return [...new Set(keywords.map(word => word.trim()).filter(word => word !== ''))]
}

function validateEffort(effort: string): void {
  if (effort !== '' && !(EFFORT_LEVELS as readonly string[]).includes(effort)) {
    throw invalid(`effort must be one of ${EFFORT_LEVELS.join(', ')} or empty`)
  }
}

function validateMode(mode: string): void {
  if (mode !== '' && !(AGY_MODES as readonly string[]).includes(mode)) {
    throw invalid(`mode must be one of ${AGY_MODES.join(', ')} or empty`)
  }
}

/**
 * Host service for the Antigravity use-case catalog and delegation provider.
 */
export class AntigravityUseCasesService extends TypertRemoteService {
  static inject = ['subagents', 'subprocess', 'storageDomain']

  static Config: z<{ providerName?: string; command?: string; mode?: string; model?: string; effort?: string; extraArgs?: string[]; printTimeoutMs?: number; maxOutputBytes?: number; graceMs?: number }, Config> = z.object({
    providerName: z.string().default('antigravity'),
    command: z.string().default('agy'),
    mode: z.string().default('accept-edits'),
    model: z.string().default(''),
    effort: z.string().default(''),
    extraArgs: z.array(z.string()).default([]),
    printTimeoutMs: z.number().default(3_600_000),
    maxOutputBytes: z.number().default(16 * 1024 * 1024),
    graceMs: z.number().default(5_000),
  })

  private readonly ready: Promise<Domain<typeof useCaseDomain>>
  private readonly catalog: ModelCatalog
  private readonly providerConfig: ProviderConfig
  private providerDisposal: (() => void) | undefined
  /** True when this fiber opened the domain (so it owns the close); false when reusing a facility-held one. */
  private openedDomain = false

  constructor(ctx: Context, config: Config) {
    super(ctx, 'antigravityUseCases')
    this.providerConfig = {
      providerName: config.providerName,
      command: config.command,
      mode: config.mode,
      model: config.model,
      effort: config.effort,
      extraArgs: config.extraArgs,
      printTimeoutMs: config.printTimeoutMs,
      maxOutputBytes: config.maxOutputBytes,
      graceMs: config.graceMs,
    }
    this.catalog = new ModelCatalog(
      (command: string) => ctx.subprocess.resolveExecutable(command, undefined, undefined),
      async (argv) => {
        const handle = ctx.subprocess.spawn({
          argv,
          cwd: homedir(),
          stdio: { stdin: 'ignore', stdout: { maxBytes: 1024 * 1024 }, stderr: { maxBytes: 64 * 1024 } },
          graceMs: 5_000,
        })
        const outcome = await handle.done
        if (outcome.exitCode !== 0) {
          const stderr = handle.collected.stderr?.readFrom(0).text ?? ''
          throw new Error(`agy models failed (exit ${String(outcome.exitCode)}): ${stderr.slice(0, 500)}`)
        }
        return handle.collected.stdout?.readFrom(0).text ?? ''
      },
      config.command,
    )
    this.ready = this.openDomain(ctx)
    ctx.effect(() => {
      let disposed = false
      this.ready.then((domain) => {
        // Guard against the fiber being disposed before the domain resolves:
        // registering the provider after disposal would leak it.
        if (disposed) return
        this.providerDisposal = ctx.subagents.registerProvider(new AntigravityProvider(
          {
            subprocess: ctx.subprocess,
            useCases: () => [...domain.table('use_cases').entries()].map(([, value]) => value),
          },
          this.providerConfig,
        ))
      }).catch(() => { /* domain open failure surfaces via Service.init */ })
      return () => { disposed = true; this.providerDisposal?.() }
    }, 'antigravity-use-cases: provider registration')
    ctx.effect(() => async () => {
      // Only close the domain when this fiber opened it; a reused
      // facility-held domain is closed by its original owner.
      if (this.openedDomain) {
        try { await (await this.ready).close() } catch { /* already closed */ }
      }
    }, 'antigravity-use-cases: domain close')
  }

  /**
   * Open the use-case domain, reusing an already-open one when the facility
   * still holds it (e.g. after a fiber restart within the same process, where
   * the domain name remains reserved). Returns the domain and sets
   * {@link openedDomain} when this call created it.
   */
  private async openDomain(ctx: Context): Promise<Domain<typeof useCaseDomain>> {
    const existing = ctx.storageDomain.get('antigravity_use_cases')
    if (existing !== undefined) {
      this.openedDomain = false
      return existing as unknown as Domain<typeof useCaseDomain>
    }
    this.openedDomain = true
    return ctx.storageDomain.open(useCaseDomain)
  }

  async [Service.init](): Promise<void> {
    await this.ready
  }

  /** List all use cases. */
  @Remote('list')
  async list(): Promise<readonly UseCase[]> {
    const domain = await this.ready
    return [...domain.table('use_cases').entries()].map(([, value]) => value)
  }

  /** List the `agy` model family catalog (with per-family effort tiers) for the panel's pickers. */
  @Remote('models')
  async models(): Promise<readonly AgyModelFamily[]> {
    return this.catalog.list()
  }

  /** Create one use case. */
  @Remote('create')
  async create(input: UseCaseInput): Promise<UseCase> {
    const name = typeof input.name === 'string' ? input.name.trim() : ''
    const description = typeof input.description === 'string' ? input.description.trim() : ''
    if (name === '') throw invalid('name must be a non-empty string')
    if (description === '') throw invalid('description must be a non-empty string')
    const model = typeof input.model === 'string' ? input.model.trim() : ''
    const effort = typeof input.effort === 'string' ? input.effort.trim() : ''
    validateEffort(effort)
    const mode = typeof input.mode === 'string' ? input.mode.trim() : ''
    validateMode(mode)
    const sandbox = input.sandbox === true
    const keywords = normalizeKeywords(input.keywords)
    const now = Date.now()
    const record: UseCase = {
      id: randomUUID(),
      name,
      description,
      keywords,
      model,
      effort,
      mode,
      sandbox,
      createdAt: now,
      updatedAt: now,
    }
    const domain = await this.ready
    await domain.table('use_cases').put(record.id, record)
    return record
  }

  /** Update one use case (partial fields). */
  @Remote('update')
  async update(update: UseCaseUpdate): Promise<UseCase> {
    const domain = await this.ready
    const table = domain.table('use_cases')
    const current = table.get(update.id)
    if (current === undefined) throw notFound(update.id)
    const next: UseCase = {
      ...current,
      name: update.name !== undefined ? update.name.trim() : current.name,
      description: update.description !== undefined ? update.description.trim() : current.description,
      keywords: update.keywords !== undefined ? normalizeKeywords(update.keywords) : current.keywords,
      model: update.model !== undefined ? update.model.trim() : current.model,
      effort: update.effort !== undefined ? update.effort.trim() : current.effort,
      mode: update.mode !== undefined ? update.mode.trim() : current.mode,
      sandbox: update.sandbox !== undefined ? update.sandbox === true : current.sandbox,
      updatedAt: Date.now(),
    }
    if (next.name === '') throw invalid('name must be a non-empty string')
    if (next.description === '') throw invalid('description must be a non-empty string')
    validateEffort(next.effort)
    validateMode(next.mode)
    await table.put(next.id, next)
    return next
  }

  /** Delete one use case. Exported as `delete`: `remove` collides with the namespace service's own prototype method. */
  @Remote('delete')
  async delete(id: string): Promise<boolean> {
    const domain = await this.ready
    return domain.table('use_cases').delete(id)
  }
}

export default AntigravityUseCasesService
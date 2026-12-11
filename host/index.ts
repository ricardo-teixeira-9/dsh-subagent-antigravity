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
import { spawn } from 'node:child_process'
import { homedir } from 'node:os'
import { Context, Service, type Volatile } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { RemoteError, Remote, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import type { Domain } from '@deepseek-ai/dsh-storage-domain'
import type { SessionStore } from '@deepseek-ai/dsh-session'
import type { SessionPersistence } from '@deepseek-ai/dsh-session-persistence'
import type { SessionQueryEngine } from '@deepseek-ai/dsh-session-query'
import { AntigravityProvider, type ProviderConfig, type ProviderDeps } from './provider.ts'
import { AcpAntigravityProvider, type AcpProviderConfig, type AcpProviderDeps } from './acp-provider.ts'
import { AcpClient } from './acp-client.ts'
import { ModelCatalog } from './models.ts'
import { QuotaGate, type QuotaGateConfig, type QuotaStatus } from './quota.ts'
import { useCaseDomain } from './domain.ts'
import { listMirrorRuns, readMirrorRun, type MirrorRun, type MirrorStep } from './mirror-reader.ts'
import { EFFORT_LEVELS, AGY_MODES, type AgyModelFamily, type UseCase, type UseCaseInput, type UseCaseUpdate } from './types.ts'
import { PERMISSION_PRESETS, validatePermissionPreset, type PermissionPreset } from './presets.ts'
import type { SubagentProvider, SubagentRun, ResolvedSubagentStartRequest } from '@deepseek-ai/dsh-subagent'
import { NO_START_CAPABILITIES } from '@deepseek-ai/dsh-subagent'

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
    /** The durable session store (dsh-session), used to mirror ACP runs. */
    sessions: SessionStore
    /** The durable session persistence service (dsh-session-persistence), used to persist mirror sessions. */
    sessionPersistence: SessionPersistence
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
  /** Transport mode: 'headless' (one-shot agy -p) or 'acp' (persistent agy acp --stdio). */
  readonly transport: Volatile<string>
  /** How the ACP transport answers the agent's session/request_permission prompts. */
  readonly permissionMode: Volatile<string>
  /** Workspace permission preset for headless delegations (session-only --settings rules). */
  readonly permissionPreset: Volatile<string>
  /** Live-editable from the Plugins page; the runtime reads them through `.get()`. */
  readonly quotaCheckEnabled: Volatile<boolean>
  readonly quotaUsageThresholdPercent: Volatile<number>
  readonly quotaCacheTtlMs: Volatile<number>
}

function invalid(message: string): RemoteError<'antigravity-use-cases/input-invalid'> {
  return new RemoteError('antigravity-use-cases/input-invalid', message, {})
}

/**
 * Loader entry id of the host row that owns the quota-gate config. The settings
 * service keys every namespace by this id, so the panel's quota box persists
 * threshold edits through `settings.update(SETTINGS_ENTRY_ID, …)`.
 */
const SETTINGS_ENTRY_ID = 'subagent-antigravity'

function notFound(id: string): RemoteError<'antigravity-use-cases/not-found'> {
  return new RemoteError('antigravity-use-cases/not-found', `${JSON.stringify(id)} was not found`, {})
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
 * A delegating subagent provider that reads the transport config at each
 * delegation and dispatches to the headless or ACP provider accordingly.
 *
 * This fixes the stale-snapshot bug: the old code registered ONE provider at
 * startup (based on the config value at that instant), so toggling the
 * transport via the panel or settings service updated the volatile config but
 * left the registered provider unchanged until a full reload. The badge then
 * lied (it reported the config, not the registered provider).
 *
 * The delegating wrapper is registered once; every `start()` reads
 * `config.transport.get()` live, so a toggle takes effect on the very next
 * delegation without a reload. The same pattern applies to `permissionMode`
 * and `approval` (passed as live getters).
 */
class DelegatingProvider implements SubagentProvider {
  readonly name: string
  readonly capabilities = NO_START_CAPABILITIES
  readonly inheritsParentContext = false

  private headless: AntigravityProvider
  private acp: AcpAntigravityProvider
  private transport: () => string

  constructor(headless: AntigravityProvider, acp: AcpAntigravityProvider, transport: () => string, providerName: string) {
    this.headless = headless
    this.acp = acp
    this.transport = transport
    // The registry keys providers by this name and the `dsh-tool-subagent`
    // row looks the provider up by its configured `provider` value, so the
    // wrapper must register under the configured providerName (default
    // 'antigravity'), not under the plugin's settings-entry id.
    this.name = providerName
  }

  async start(request: ResolvedSubagentStartRequest): Promise<SubagentRun> {
    const mode = this.transport()
    if (mode === 'acp') return this.acp.start(request)
    return this.headless.start(request)
  }
}

/**
 * Host service for the Antigravity use-case catalog and delegation provider.
 */
export class AntigravityUseCasesService extends TypertRemoteService {
  static inject = ['subagents', 'subprocess', 'storageDomain', 'sessions', 'sessionPersistence', 'sessionQuery']

  static Config: z<{
    providerName?: string; command?: string; mode?: string; model?: string; effort?: string
    extraArgs?: string[]; printTimeoutMs?: number; maxOutputBytes?: number; graceMs?: number
    transport?: 'headless' | 'acp'
    permissionMode?: 'auto-allow' | 'auto-deny' | 'ask'
    permissionPreset?: 'off' | 'workspace-readonly' | 'workspace-git' | 'full-auto'
    quotaCheckEnabled?: boolean; quotaUsageThresholdPercent?: number; quotaCacheTtlMs?: number
  }, Config> = z.object({
    providerName: z.string().default('antigravity'),
    command: z.string().default('agy'),
    mode: z.string().default('accept-edits'),
    model: z.string().default(''),
    effort: z.string().default(''),
    extraArgs: z.array(z.string()).default([]),
    printTimeoutMs: z.number().default(3_600_000),
    maxOutputBytes: z.number().default(16 * 1024 * 1024),
    graceMs: z.number().default(5_000),
    transport: z.string().pattern(/^(headless|acp)$/).default('headless').volatile(),
    // How the ACP transport answers the agent's session/request_permission
    // prompts: auto-allow (default), auto-deny, or ask (raises a DSH approval
    // card per prompt; fails closed when no approval channel is available).
    permissionMode: z.string().pattern(/^(auto-allow|auto-deny|ask)$/).default('auto-allow').volatile(),
    // Workspace permission preset for headless delegations: off (default, no
    // extra rules), workspace-readonly (read_file of the child cwd),
    // workspace-git (read_file + command(git)), or full-auto (read/write +
    // all commands). Applied per delegation via `agy -p --settings <json>`,
    // scoped to the delegation's workspace. Headless-only: `agy acp` has no
    // --settings flag; ACP permissions go through permissionMode instead.
    permissionPreset: z.string().pattern(/^(off|workspace-readonly|workspace-git|full-auto)$/).default('off').volatile(),
    // Pre-delegation quota gate: before each delegation, probe `agy usage`
    // and ask the user for one-shot permission (through ctx.approval) when
    // any quota bucket's usage is at or above the threshold percent.
    // The fields are volatile so the Plugins page's generated configuration
    // form renders them (dsh-settings only projects volatile fields).
    quotaCheckEnabled: z.boolean().default(false).volatile(),
    quotaUsageThresholdPercent: z.number().min(0).max(100).default(80).volatile(),
    quotaCacheTtlMs: z.number().min(1_000).default(60_000).volatile(),
  })

  private readonly ready: Promise<Domain<typeof useCaseDomain>>
  private readonly catalog: ModelCatalog
  private readonly quotaGate: QuotaGate
  private readonly providerConfig: ProviderConfig
  private readonly transportMode: () => string
  private readonly readPermissionPreset: () => string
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
    this.transportMode = () => config.transport.get()
    this.readPermissionPreset = () => config.permissionPreset.get()
    this.catalog = new ModelCatalog(
      (command: string) => ctx.subprocess.resolveExecutable(command, undefined, undefined),
      async (argv) => {
        const handle = ctx.subprocess.spawn({
          argv,
          cwd: homedir(),
          stdio: { stdin: 'ignore', stdout: { maxBytes: 1024 * 1024 }, stderr: { maxBytes: 64 * 1024 } },
          graceMs: 5_000,
          signal: AbortSignal.timeout(15_000),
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
    // Live accessors over the volatile Config references: the loader commits
    // card edits into these references in place, so each gate check reads the
    // current values without a restart.
    const quotaGateConfig: QuotaGateConfig = {
      enabled: () => config.quotaCheckEnabled.get(),
      thresholdPercent: () => config.quotaUsageThresholdPercent.get(),
      cacheTtlMs: () => config.quotaCacheTtlMs.get(),
      toolName: `subagent:${config.providerName}`,
    }
    this.quotaGate = new QuotaGate(
      {
        resolveExecutable: (command: string) => ctx.subprocess.resolveExecutable(command, undefined, undefined),
        run: async (argv) => {
          const handle = ctx.subprocess.spawn({
            argv,
            cwd: homedir(),
            stdio: { stdin: 'ignore', stdout: { maxBytes: 1024 * 1024 }, stderr: { maxBytes: 64 * 1024 } },
            graceMs: 5_000,
            signal: AbortSignal.timeout(15_000),
          })
          const outcome = await handle.done
          if (outcome.exitCode !== 0) {
            const stderr = handle.collected.stderr?.readFrom(0).text ?? ''
            throw new Error(`agy usage failed (exit ${String(outcome.exitCode)}): ${stderr.slice(0, 500)}`)
          }
          return handle.collected.stdout?.readFrom(0).text ?? ''
        },
        command: config.command,
      },
      quotaGateConfig,
      // The approval seam is composed by the base bundle; consume it
      // opportunistically so a deployment without it degrades to the gate's
      // documented fail-closed behaviour instead of failing plugin load.
      () => ctx.get('approval'),
    )
    this.ready = this.openDomain(ctx)
    ctx.effect(() => {
      let disposed = false
      this.ready.then((domain) => {
        // Guard against the fiber being disposed before the domain resolves:
        // registering the provider after disposal would leak it.
        if (disposed) return

        const useCases = () => [...domain.table('use_cases').entries()].map(([, value]) => value)

        // Build both providers once; the delegating wrapper reads the live
        // transport config at each delegation, so toggling the mode via the
        // panel or settings takes effect on the very next call without a reload.
        const acpConfig: AcpProviderConfig = {
          providerName: config.providerName,
          command: config.command,
          mode: config.mode,
          model: config.model,
          effort: config.effort,
          extraArgs: config.extraArgs,
          printTimeoutMs: config.printTimeoutMs,
          maxOutputBytes: config.maxOutputBytes,
          graceMs: config.graceMs,
          permissionMode: () => config.permissionMode.get() as unknown as ReturnType<NonNullable<AcpProviderConfig['permissionMode']>>,
        }
        const headlessProvider = new AntigravityProvider(
          { subprocess: ctx.subprocess, useCases, quotaGate: this.quotaGate },
          this.providerConfig,
          this.readPermissionPreset,
        )
        const acpProvider = new AcpAntigravityProvider(
          {
            resolveExecutable: (command, env, signal) => ctx.subprocess.resolveExecutable(command, env, signal),
            useCases,
            quotaGate: this.quotaGate,
            approval: () => ctx.get('approval') as NonNullable<AcpProviderDeps['approval']> extends () => infer T ? T : never,
            sessions: ctx.sessions,
            sessionPersistence: ctx.get('sessionPersistence') as SessionPersistence | undefined,
            logger: ctx.logger('subagent-antigravity-acp'),
            spawnAcpProcess: (opts) => {
              const child = spawn(opts.executable, opts.args, {
                cwd: opts.cwd,
                stdio: ['pipe', 'pipe', 'pipe'],
                env: opts.env,
                signal: opts.signal,
              })
              const client = new AcpClient({
                stdin: child.stdin!,
                stdout: child.stdout!,
                stderr: child.stderr!,
                requestTimeoutMs: acpConfig.printTimeoutMs || 30_000,
                graceMs: acpConfig.graceMs,
              })
              child.on('exit', () => { /* client handles cleanup */ })
              return { process: child, client }
            },
          },
          acpConfig,
        )
        const delegating = new DelegatingProvider(
          headlessProvider,
          acpProvider,
          () => config.transport.get(),
          config.providerName,
        )
        this.providerDisposal = ctx.subagents.registerProvider(delegating)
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

  /** Current Antigravity account quota status for the panel (probes when stale). */
  @Remote('quota')
  async quota(): Promise<QuotaStatus> {
    return this.quotaGate.current()
  }

  /** Current transport mode for the panel's transport indicator. */
  @Remote('transport')
  async transport(): Promise<{ mode: string }> {
    return { mode: this.transportMode() }
  }

  /** Current permission preset for the panel's preset selector. */
  @Remote('permissionPreset')
  async permissionPreset(): Promise<{ preset: string }> {
    return { preset: this.readPermissionPreset() }
  }

  /** Switch the workspace permission preset (headless delegations only). */
  @Remote('setPermissionPreset')
  async setPermissionPreset(input: { preset: string; expectedRevision?: number }): Promise<{ ok: true; revision: number } | { ok: false; error: string }> {
    if (!(PERMISSION_PRESETS as readonly string[]).includes(input.preset)) {
      return { ok: false, error: `preset must be one of ${PERMISSION_PRESETS.join(', ')}` }
    }
    const settings = this.ctx.get('settings') as
      | { update(ns: string, patch: Record<string, unknown>, expected?: number): Promise<unknown>; describe(): { ns: string; revision: number }[] }
      | undefined
    if (settings === undefined) {
      return { ok: false, error: 'the settings service is not composed; the permission preset cannot be saved' }
    }
    try {
      await settings.update(SETTINGS_ENTRY_ID, { permissionPreset: input.preset }, input.expectedRevision)
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
    const row = settings.describe().find(candidate => candidate.ns === SETTINGS_ENTRY_ID)
    return { ok: true, revision: row?.revision ?? 0 }
  }

  /** Switch the transport mode (headless or acp). */
  @Remote('setTransport')
  async setTransport(input: { mode: 'headless' | 'acp'; expectedRevision?: number }): Promise<{ ok: true; revision: number } | { ok: false; error: string }> {
    if (input.mode !== 'headless' && input.mode !== 'acp') {
      return { ok: false, error: 'transport mode must be "headless" or "acp"' }
    }
    const settings = this.ctx.get('settings') as
      | { update(ns: string, patch: Record<string, unknown>, expected?: number): Promise<unknown>; describe(): { ns: string; revision: number }[] }
      | undefined
    if (settings === undefined) {
      return { ok: false, error: 'the settings service is not composed; the transport mode cannot be saved' }
    }
    try {
      await settings.update(SETTINGS_ENTRY_ID, { transport: input.mode }, input.expectedRevision)
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
    const row = settings.describe().find(candidate => candidate.ns === SETTINGS_ENTRY_ID)
    return { ok: true, revision: row?.revision ?? 0 }
  }

  /** List the ACP mirror runs (delegation transcripts) for the panel. */
  @Remote('mirrors')
  async mirrors(): Promise<readonly MirrorRun[]> {
    return listMirrorRuns(this.ctx.sessions, this.ctx.get('sessionQuery') as SessionQueryEngine | undefined, this.ctx.get('sessionPersistence') as SessionPersistence | undefined, this.ctx.logger?.('subagent-antigravity-acp'))
  }

  /**
   * Diagnostic: report exactly what the cold-read path sees, so an empty
   * delegation panel can be told apart from a broken reader. Returns the
   * resolved-service flags, the corpus listing size, and how many entries
   * match the subagent/parent filter — never throws.
   *
   * TEMP: also traces the fold for each matching session (descriptor event
   * presence, event counts, fold outcome) and writes the whole payload to
   * /tmp/antigravity-mirror-diag.json so it can be read without a screenshot.
   */
  @Remote('mirrorDiagnostics')
  async mirrorDiagnostics(parentSessionId?: string): Promise<Record<string, unknown>> {
    const query = this.ctx.get('sessionQuery') as SessionQueryEngine | undefined
    const persistence = this.ctx.get('sessionPersistence') as SessionPersistence | undefined
    const out: Record<string, unknown> = {
      hasSessionQuery: query !== undefined,
      hasSessionPersistence: persistence !== undefined,
      liveSessions: this.ctx.sessions.list().length,
    }
    if (query !== undefined) {
      try {
        const records = await query.listSessions()
        out.corpusCount = records.length
        const subagents = records.filter(r => r.header.origin === 'subagent')
        out.subagentCount = subagents.length
        if (parentSessionId !== undefined) {
          const matching = subagents.filter(r => r.header.parentSession === parentSessionId)
          out.matchingParentCount = matching.length
          // TEMP: trace the fold for each matching session.
          const traces: Array<Record<string, unknown>> = []
          for (const record of matching) {
            const trace: Record<string, unknown> = {
              id: String(record.header.id),
              live: record.live,
            }
            try {
              const events = record.live
                ? undefined
                : (await query.readSession(record.header.id as never)).events
              trace.eventsFromQuery = events === undefined ? 'skipped-live' : events.length
              if (events !== undefined) {
                const descriptor = events.find(e => e.type === 'subagent/descriptor')
                trace.hasDescriptor = descriptor !== undefined
                const data = (descriptor?.data ?? {}) as { provider?: unknown }
                trace.descriptorProvider = typeof data.provider === 'string' ? data.provider : String(data.provider)
                trace.eventTypes = [...new Set(events.map(e => String(e.type)))].slice(0, 12)
              }
              // Also check the live in-memory store for this id.
              const liveSession = this.ctx.sessions.get(record.header.id as never)
              trace.inLiveStore = liveSession !== undefined
              if (liveSession !== undefined) {
                const liveEvents = liveSession.snapshotEvents()
                const desc = liveEvents.find(e => e.type === 'subagent/descriptor')
                trace.liveEventCount = liveEvents.length
                trace.liveHasDescriptor = desc !== undefined
                trace.liveDescriptorProvider = desc !== undefined
                  ? String(((desc.data ?? {}) as { provider?: unknown }).provider)
                  : null
              }
            } catch (error) {
              trace.traceError = error instanceof Error ? error.message : String(error)
            }
            traces.push(trace)
          }
          out.foldTraces = traces
        }
        out.sampleHeaders = records.slice(0, 5).map(r => ({
          id: r.header.id, origin: r.header.origin ?? null,
          parentSession: r.header.parentSession ?? null, live: r.live,
        }))
      } catch (error) {
        out.corpusError = error instanceof Error ? error.message : String(error)
      }
    }
    if (persistence !== undefined) {
      try {
        const snapshots = await persistence.list()
        out.persistenceCount = snapshots.length
        const subagents = snapshots.filter(s => (s.header as { origin?: string }).origin === 'subagent')
        out.persistenceSubagentCount = subagents.length
      } catch (error) {
        out.persistenceError = error instanceof Error ? error.message : String(error)
      }
    }
    // TEMP: write the payload to disk so it can be read without a screenshot.
    try {
      const { writeFile } = await import('node:fs/promises')
      await writeFile('/tmp/antigravity-mirror-diag.json', JSON.stringify(out, null, 2), 'utf8')
      out.diagFileWritten = true
    } catch {
      out.diagFileWritten = false
    }
    return out
  }

  /** List ACP mirror runs delegated from one parent session (footer window). */
  @Remote('mirrorsForSession')
  async mirrorsForSession(parentSessionId: string): Promise<readonly MirrorRun[]> {
    return listMirrorRuns(this.ctx.sessions, this.ctx.get('sessionQuery') as SessionQueryEngine | undefined, this.ctx.get('sessionPersistence') as SessionPersistence | undefined, this.ctx.logger?.('subagent-antigravity-acp'), parentSessionId)
  }

  /** Read one ACP mirror run's folded steps by session id. */
  @Remote('mirrorSteps')
  async mirrorSteps(sessionId: string): Promise<readonly MirrorStep[]> {
    const run = await readMirrorRun(this.ctx.sessions, this.ctx.get('sessionQuery') as SessionQueryEngine | undefined, this.ctx.get('sessionPersistence') as SessionPersistence | undefined, sessionId, this.ctx.logger?.('subagent-antigravity-acp'))
    if (run === undefined) throw notFound(sessionId)
    return run.steps
  }

  /**
   * Persist the quota-gate settings from the sidebar panel's quota box.
   *
   * Writes through the host settings service (`ctx.get('settings')`), the same
   * volatile-config seam the Plugins page's Configure form uses: the loader
   * commits the change into the running fiber's volatile references, so the
   * next gate check reads the new values without a restart. `expectedRevision`
   * guards against a concurrent edit; pass `undefined` to write unconditionally.
   */
  @Remote('setQuotaConfig')
  async setQuotaConfig(input: {
    enabled?: boolean
    thresholdPercent?: number
    cacheTtlMs?: number
    expectedRevision?: number
  }): Promise<{ ok: true; revision: number } | { ok: false; error: string }> {
    const settings = this.ctx.get('settings') as
      | { update(ns: string, patch: Record<string, unknown>, expected?: number): Promise<unknown>; describe(): { ns: string; revision: number }[] }
      | undefined
    if (settings === undefined) {
      return { ok: false, error: 'the settings service is not composed; the quota threshold cannot be saved' }
    }
    const patch: Record<string, unknown> = {}
    if (typeof input.enabled === 'boolean') patch.quotaCheckEnabled = input.enabled
    if (typeof input.thresholdPercent === 'number' && Number.isFinite(input.thresholdPercent)
      && input.thresholdPercent >= 0 && input.thresholdPercent <= 100) {
      patch.quotaUsageThresholdPercent = input.thresholdPercent
    }
    if (typeof input.cacheTtlMs === 'number' && Number.isFinite(input.cacheTtlMs) && input.cacheTtlMs >= 1000) {
      patch.quotaCacheTtlMs = input.cacheTtlMs
    }
    if (Object.keys(patch).length === 0) {
      return { ok: false, error: 'no valid quota setting was supplied' }
    }
    try {
      await settings.update(SETTINGS_ENTRY_ID, patch, input.expectedRevision)
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
    const row = settings.describe().find(candidate => candidate.ns === SETTINGS_ENTRY_ID)
    return { ok: true, revision: row?.revision ?? 0 }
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
    const permissionPreset = typeof input.permissionPreset === 'string' ? input.permissionPreset.trim() : ''
    if (permissionPreset !== '') validatePermissionPreset(permissionPreset)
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
      permissionPreset,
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
      permissionPreset: update.permissionPreset !== undefined ? update.permissionPreset.trim() : current.permissionPreset,
      updatedAt: Date.now(),
    }
    if (next.name === '') throw invalid('name must be a non-empty string')
    if (next.description === '') throw invalid('description must be a non-empty string')
    validateEffort(next.effort)
    validateMode(next.mode)
    if (next.permissionPreset !== '') validatePermissionPreset(next.permissionPreset)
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
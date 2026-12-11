/**
 * Antigravity account quota probe, evaluation, and pre-delegation gate.
 *
 * Reads the official `agy usage --json` report — quota groups with
 * per-bucket `remaining_fraction` values — caches it briefly, and, when any
 * bucket's usage is at or above the configured threshold, asks the human for
 * one-shot permission through DSH's approval seam before the delegation may
 * start. Rejection, cancellation, and a missing approval channel all fail
 * closed; a failed quota probe itself fails open (the delegation then
 * surfaces any real quota error from `agy` itself).
 *
 * ToS boundary: quota data comes only from the official CLI's own `usage`
 * subcommand. No credentials are read and no Google backend endpoint is
 * called directly.
 *
 * Dependency-free on purpose: the parsing/evaluation half is pure, and the
 * module stays within Node's erasable-TypeScript syntax so unit tests can
 * run it directly under type stripping.
 *
 * @module dsh-subagent-antigravity/host/quota
 */

/** One quota bucket exactly as `agy usage --json` reports it. */
export interface QuotaBucket {
  /** Stable bucket id (e.g. `gemini-weekly`). */
  readonly id: string
  /** Human bucket name (e.g. `Weekly Limit Remaining`). */
  readonly name: string
  /** Bucket window (`weekly`, `5h`, …); empty when the CLI omitted it. */
  readonly window: string
  /** Remaining fraction in [0, 1]; `null` when the CLI omitted or sent an invalid value. */
  readonly remainingFraction: number | null
  /** ISO reset time, or `null` when absent. */
  readonly resetTime: string | null
}

/** One quota group (e.g. `Gemini Models`) with its buckets. */
export interface QuotaGroup {
  readonly name: string
  readonly buckets: readonly QuotaBucket[]
}

/** One bucket's usage as evaluated for the account. */
export interface QuotaUsage {
  readonly group: string
  readonly bucket: string
  readonly bucketId: string
  readonly window: string
  /** (1 − remaining fraction) × 100, full precision. */
  readonly usedPercent: number
  readonly resetTime: string | null
}

/** Narrow an unknown value to a plain JSON object. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Parse the `agy usage --json` envelope into quota groups. Accepts the
 * documented shape (`envelope.command.data.groups`) with defensive fallbacks
 * (`envelope.data.groups`, `envelope.groups`); throws when no group array can
 * be located, so the gate records the failure instead of guessing.
 */
export function parseQuotaReport(stdout: string): readonly QuotaGroup[] {
  const text = String(stdout ?? '').trim()
  if (text === '') throw new Error('agy usage produced no output')
  // Only accept a JSON object envelope: searching for `[` would match
  // bracketed log prefixes (e.g. "[warn] ... { ... }") and fail the parse.
  const start = text.indexOf('{')
  if (start < 0) throw new Error('agy usage produced no JSON envelope')
  let envelope: unknown
  try {
    envelope = JSON.parse(text.slice(start))
  } catch {
    throw new Error('agy usage output is not valid JSON')
  }
  let groupsValue: unknown
  if (isRecord(envelope) && isRecord(envelope.command) && isRecord(envelope.command.data)) {
    groupsValue = envelope.command.data.groups
  } else if (isRecord(envelope)) {
    groupsValue = envelope.groups ?? (isRecord(envelope.data) ? envelope.data.groups : undefined)
  }
  if (!Array.isArray(groupsValue)) throw new Error('agy usage envelope carries no quota groups')
  const groups: QuotaGroup[] = []
  for (const entry of groupsValue) {
    if (!isRecord(entry)) continue
    const rawName = typeof entry.name === 'string' ? entry.name.trim() : ''
    const bucketsValue = Array.isArray(entry.buckets) ? entry.buckets : []
    const buckets: QuotaBucket[] = []
    for (const bucket of bucketsValue) {
      if (!isRecord(bucket)) continue
      const id = typeof bucket.id === 'string' ? bucket.id : ''
      const rawName2 = typeof bucket.name === 'string' ? bucket.name.trim() : ''
      const rawWindow = typeof bucket.window === 'string' ? bucket.window.trim() : ''
      let remainingFraction: number | null = null
      if (typeof bucket.remaining_fraction === 'number' && Number.isFinite(bucket.remaining_fraction)
        && bucket.remaining_fraction >= 0 && bucket.remaining_fraction <= 1) {
        remainingFraction = bucket.remaining_fraction
      }
      const resetTime = typeof bucket.reset_time === 'string' ? bucket.reset_time : null
      buckets.push({
        id,
        name: rawName2 === '' ? (id === '' ? 'unnamed' : id) : rawName2,
        window: rawWindow,
        remainingFraction,
        resetTime,
      })
    }
    groups.push({ name: rawName === '' ? 'quota' : rawName, buckets })
  }
  return groups
}

/** Flatten every bucket with a usable remaining fraction into a usage list. */
export function quotaUsages(groups: readonly QuotaGroup[]): readonly QuotaUsage[] {
  const usages: QuotaUsage[] = []
  for (const group of groups) {
    for (const bucket of group.buckets) {
      if (bucket.remainingFraction === null) continue
      usages.push({
        group: group.name,
        bucket: bucket.name,
        bucketId: bucket.id,
        window: bucket.window,
        // Normalize to 4 decimal places to absorb IEEE-754 representation
        // error: (1 - 0.8) * 100 yields 19.999999999999996 in binary64,
        // which would miss an inclusive 20% threshold. Rounding to 1e-4
        // precision keeps the comparison exact for all two-decimal inputs.
        usedPercent: Math.round((1 - bucket.remainingFraction) * 1e6) / 1e4,
        resetTime: bucket.resetTime,
      })
    }
  }
  return usages
}

/**
 * The highest-usage bucket at or above the threshold, or `undefined` when no
 * bucket crosses it. The boundary is inclusive: usage exactly at the
 * threshold counts as a breach.
 */
export function quotaBreach(usages: readonly QuotaUsage[], thresholdPercent: number): QuotaUsage | undefined {
  let worst: QuotaUsage | undefined
  for (const usage of usages) {
    if (usage.usedPercent < thresholdPercent) continue
    if (worst === undefined || usage.usedPercent > worst.usedPercent) worst = usage
  }
  return worst
}

/** Format a percentage for human-facing texts, one decimal, no trailing zero noise. */
export function formatPercent(value: number): string {
  return `${Math.round(value * 10) / 10}%`
}

/** Human description of one usage: `Group · Bucket (X% used)`. */
export function describeUsage(usage: QuotaUsage): string {
  return `${usage.group} · ${usage.bucket} (${formatPercent(usage.usedPercent)} used)`
}

/** Collapse all whitespace runs into single spaces (audit-reason hygiene). */
export function collapseWhitespace(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

/** The approval seam's closed outcome vocabulary (structural mirror). */
export type QuotaApprovalOutcome = 'allowed-once' | 'rejected' | 'cancelled' | 'unavailable'

/** The one-shot permission ask the gate raises through `ctx.approval`. */
export interface QuotaApprovalAsk {
  /** The live spawning agent the decision routes to (structurally typed). */
  readonly agent: object
  /** The tool identity recorded on the approval audit pair. */
  readonly toolName: string
  /** Verbatim audit reason (session log). */
  readonly reason: string
  /** Localized card title; the approval UI resolves the user's locale. */
  readonly displayReason: Readonly<Record<string, string>>
  /** Withdrawing the signal withdraws the question. */
  readonly signal: AbortSignal
}

/** Minimal structural shape of the approval service the gate consumes. */
export interface QuotaApprovalRequester {
  request(ask: QuotaApprovalAsk): Promise<QuotaApprovalOutcome>
}

/** How the gate reaches the `agy` CLI (same seams as the model catalog). */
export interface QuotaGateDeps {
  readonly resolveExecutable: (command: string) => Promise<string>
  readonly run: (argv: readonly string[]) => Promise<string>
  readonly command: string
}

/** Gate configuration. The three numeric/boolean knobs are live accessors:
 * the plugin card edits them as volatile Config fields, and the runtime
 * re-reads them through `.get()` on every check, so a card edit applies to
 * the next delegation without a restart. */
export interface QuotaGateConfig {
  /** Live read: when false, {@link QuotaGate.ensure} is a no-op (the feature is off). */
  readonly enabled: () => boolean
  /** Live read: usage percentage at (or above) which the gate asks for permission. */
  readonly thresholdPercent: () => number
  /** Live read: how long a probe result is reused before the next delegation re-probes. */
  readonly cacheTtlMs: () => number
  /** Tool identity recorded on the approval ask (e.g. `subagent:antigravity`). */
  readonly toolName: string
}

/** A gate refusal: the delegation was not started. */
export class QuotaGateError extends Error {
  /** Why the gate refused, for model-facing diagnostics. */
  readonly code: 'rejected' | 'cancelled' | 'unavailable'

  constructor(message: string, code: 'rejected' | 'cancelled' | 'unavailable') {
    super(message)
    this.name = 'QuotaGateError'
    this.code = code
  }
}

/** Panel-facing snapshot of the gate's last known state. */
export interface QuotaStatus {
  readonly enabled: boolean
  readonly thresholdPercent: number
  /** When the last probe ran (success or failure); `null` when never. */
  readonly checkedAt: number | null
  /** The last successfully probed groups; empty after a failed probe. */
  readonly groups: readonly QuotaGroup[]
  /** The last probe failure, when one occurred. */
  readonly error: string | null
}

/** The delegation one gate check guards. */
export interface QuotaGateRequest {
  /** The live spawning agent (routes the approval ask to its UI). */
  readonly agent: object
  /** The delegation's cancellation signal; it withdraws the approval ask. */
  readonly signal: AbortSignal
  /** The delegation label, when the caller supplied one. */
  readonly label?: string
  /** The delegation prompt text. */
  readonly prompt: string
}

/**
 * The pre-delegation quota gate. `ensure()` runs before every delegation:
 * it probes `agy usage --json` (cached), and when the account's worst bucket
 * usage is at or above the threshold it raises a one-shot approval ask.
 * Only `allowed-once` lets the delegation start; rejection, cancellation,
 * and a missing/failing approval channel throw {@link QuotaGateError}
 * (fail closed). A failing probe fails open.
 */
export class QuotaGate {
  private readonly deps: QuotaGateDeps
  private readonly config: QuotaGateConfig
  private readonly getApproval: () => QuotaApprovalRequester | undefined
  private cached: { readonly at: number; readonly groups: readonly QuotaGroup[] } | undefined
  private lastError: string | undefined
  private inflight: Promise<readonly QuotaGroup[]> | undefined

  constructor(
    deps: QuotaGateDeps,
    config: QuotaGateConfig,
    getApproval: () => QuotaApprovalRequester | undefined,
  ) {
    this.deps = deps
    this.config = config
    this.getApproval = getApproval
  }

  /** Probe `agy usage --json`, reusing a fresh cache; concurrent probes share one run. */
  private probe(): Promise<readonly QuotaGroup[]> {
    const now = Date.now()
    if (this.cached !== undefined && now - this.cached.at < this.config.cacheTtlMs()) {
      return Promise.resolve(this.cached.groups)
    }
    this.inflight ??= (async () => {
      try {
        const executable = await this.deps.resolveExecutable(this.deps.command)
        const stdout = await this.deps.run([executable, 'usage', '--json'])
        const groups = parseQuotaReport(stdout)
        this.cached = { at: Date.now(), groups }
        this.lastError = undefined
        return groups
      } catch (error) {
        // Negative-cache the failure so repeated delegations do not stall on
        // a failing CLI within the TTL; the panel surfaces the error text.
        this.lastError = error instanceof Error ? error.message : String(error)
        this.cached = { at: Date.now(), groups: [] }
        throw error
      } finally {
        this.inflight = undefined
      }
    })()
    return this.inflight
  }

  /**
   * Gate one delegation. Fails open when the check is disabled, the probe
   * fails, or no bucket crosses the threshold; otherwise raises the
   * one-shot permission ask and fails closed on every non-grant outcome.
   */
  async ensure(request: QuotaGateRequest): Promise<void> {
    if (!this.config.enabled()) return
    // Check cancellation before any work: an already-aborted delegation must
    // not spawn a probe process.
    request.signal.throwIfAborted()
    let groups: readonly QuotaGroup[]
    try {
      // Race the probe against the delegation signal so a cancelled start
      // unblocks immediately without aborting the shared probe for callers
      // still waiting on the same in-flight run. The abort listener is
      // removed when the probe settles normally so it does not leak.
      let onAbort: (() => void) | undefined
      const abortPromise = new Promise<never>((_, reject) => {
        if (request.signal.aborted) { reject(request.signal.reason); return }
        onAbort = () => reject(request.signal.reason)
        request.signal.addEventListener('abort', onAbort, { once: true })
      })
      try {
        groups = await Promise.race([this.probe(), abortPromise])
      } finally {
        if (onAbort !== undefined) request.signal.removeEventListener('abort', onAbort)
      }
    } catch (error) {
      // The probe itself failed: let the delegation start; `agy` reports
      // any real quota or authentication problem through its own envelope.
      // But an aborted signal must surface as a cancellation, not a fail-open.
      request.signal.throwIfAborted()
      void error
      return
    }
    request.signal.throwIfAborted()
    // Read the threshold once: an intervening settings edit must not make the
    // evaluated threshold and the displayed threshold diverge (TOCTOU).
    const thresholdPercent = this.config.thresholdPercent()
    const breach = quotaBreach(quotaUsages(groups), thresholdPercent)
    if (breach === undefined) return
    const approval = this.getApproval()
    if (approval === undefined) {
      throw new QuotaGateError(
        `Antigravity quota gate: ${describeUsage(breach)} is at or above the ${String(thresholdPercent)}% threshold, `
        + 'but no approval service is composed to ask the user; the delegation was not started (fail-closed).',
        'unavailable',
      )
    }
    const taskLabel = collapseWhitespace(request.label ?? request.prompt.slice(0, 80))
    const threshold = String(thresholdPercent)
    let outcome: QuotaApprovalOutcome
    try {
      outcome = await approval.request({
        agent: request.agent,
        toolName: this.config.toolName,
        reason: `Antigravity quota gate: ${describeUsage(breach)} is at or above the ${threshold}% threshold (task: ${taskLabel}).`,
        displayReason: {
          en: `Antigravity quota check: "${breach.group} — ${breach.window === '' ? breach.bucket : breach.window}" is `
            + `${formatPercent(breach.usedPercent)} used, at or above your ${threshold}% threshold. `
            + 'Allow delegating this task to Antigravity anyway?',
          pt: `Verificação de cota do Antigravity: "${breach.group} — ${breach.window === '' ? breach.bucket : breach.window}" está `
            + `${formatPercent(breach.usedPercent)} usada, no mínimo do seu limite de ${threshold}%. `
            + 'Permitir delegar esta tarefa ao Antigravity mesmo assim?',
        },
        signal: request.signal,
      })
    } catch (error) {
      // The ask itself failed (e.g. the approval service rejected outside a
      // turn): contain it as an unavailable channel rather than crash start.
      request.signal.throwIfAborted()
      throw new QuotaGateError(
        `Antigravity quota gate: the permission ask failed (${error instanceof Error ? error.message : String(error)}); `
        + `the delegation was not started (fail-closed). Breach: ${describeUsage(breach)}.`,
        'unavailable',
      )
    }
    switch (outcome) {
      case 'allowed-once':
        return
      case 'rejected':
        throw new QuotaGateError(
          `The user declined this Antigravity delegation: ${describeUsage(breach)} is at or above the ${threshold}% threshold. `
          + 'Do not retry the delegation unless the user asks for it.',
          'rejected',
        )
      case 'cancelled':
        // A withdrawal while the delegation itself is still live is its own
        // refusal; an aborted delegation surfaces its own cancellation.
        request.signal.throwIfAborted()
        throw new QuotaGateError(
          `The Antigravity quota approval was withdrawn before a decision (${describeUsage(breach)}). The delegation was not started.`,
          'cancelled',
        )
      default:
        throw new QuotaGateError(
          `Antigravity quota gate: ${describeUsage(breach)} is at or above the ${threshold}% threshold, `
          + 'but no approval channel is available; the delegation was not started (fail-closed).',
          'unavailable',
        )
    }
  }

  /** Synchronous read of the last known status; never probes. */
  status(): QuotaStatus {
    return {
      enabled: this.config.enabled(),
      thresholdPercent: this.config.thresholdPercent(),
      checkedAt: this.cached?.at ?? null,
      groups: this.cached?.groups ?? [],
      error: this.lastError ?? null,
    }
  }

  /** Status read that probes when the cache is missing or stale (panel use). */
  async current(): Promise<QuotaStatus> {
    try {
      await this.probe()
    } catch { /* the failure is recorded in the status */ }
    return this.status()
  }
}
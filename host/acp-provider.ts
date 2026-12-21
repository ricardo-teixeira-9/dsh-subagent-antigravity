/**
 * ACP transport provider for Google Antigravity.
 *
 * Drives the official `agy acp --stdio` process through a persistent
 * bidirectional JSON-RPC connection. Each delegation spawns its own ACP
 * process, performs the protocol handshake, creates a session, sends the
 * prompt, streams the response, and tears down.
 *
 * ToS boundary: only the official `agy` binary is invoked. Never extract
 * credentials, call Google backend endpoints directly, or patch the runtime.
 *
 * @module dsh-subagent-antigravity/host/acp-provider
 */

import { randomUUID } from 'node:crypto'
import type { SessionId, SessionStore } from '@deepseek-ai/dsh-session'
import type { SessionDataService } from '@deepseek-ai/dsh-session-data'
import type { Logger } from '@deepseek-ai/cordis'
import {
  NO_START_CAPABILITIES,
  assertPositiveFinite,
  assertUsableCwd,
  settleRunResult,
  subprocessRunHandle,
  type ResolvedSubagentStartRequest,
  type SubagentProvider,
  type SubagentRun,
} from '@deepseek-ai/dsh-subagent'
import { matchUseCase } from './matching.ts'
import { AcpClient, type AcpSessionUpdate, type AcpUsageUpdate } from './acp-client.ts'
import { SessionMirror, type MirrorEffect, type MirrorOutcome } from './mirror.ts'
import type { QuotaGate } from './quota.ts'
import type { UseCase } from './types.ts'

const DIAGNOSTIC_LIMIT = 4_096

function clip(text: string): string {
  const bytes = Buffer.byteLength(text, 'utf8')
  if (bytes <= DIAGNOSTIC_LIMIT) return text
  // I3: Byte-safe truncation. Walk the buffer backward past UTF-8 continuation
  // bytes so we never split mid-codepoint (which would emit U+FFFD).
  const buf = Buffer.from(text, 'utf8')
  let end = DIAGNOSTIC_LIMIT
  // UTF-8 continuation bytes have the form 10xxxxxx (0x80..0xBF). Walk back
  // while the byte at `end` is a continuation byte (we're inside a codepoint).
  while (end > 0 && (buf[end] & 0xc0) === 0x80) end--
  return buf.subarray(0, end).toString('utf8') + '\n[truncated]'
}

// ─── Dependency / config shapes ──────────────────────────────────────────────

export interface AcpProviderDeps {
  /**
   * Resolve the agy executable path. Uses DSH's subprocess seam for
   * execution-world lookup (PATH resolution, platform checks).
   */
  resolveExecutable(command: string, env?: Readonly<Record<string, string>>, signal?: AbortSignal): Promise<string>
  /** Current stored use cases (read synchronously from the opened domain). */
  useCases(): readonly UseCase[]
  /**
   * Optional pre-delegation quota gate. When present, every start runs
   * through it before the `agy` child spawns.
   */
  quotaGate?: QuotaGate
  /**
   * Optional DSH approval seam (`ctx.get('approval')`). Used when
   * `permissionMode: 'ask'` to raise a per-tool permission card. The shape
   * mirrors the quota gate's {@link import('./quota.ts').QuotaApprovalRequester}:
   * `request({agent, toolName, reason, displayReason, signal})` resolves to a
   * closed outcome vocabulary. When the channel is missing or the ask fails,
   * `'ask'` degrades to fail-closed (deny), matching the quota gate.
   * Read live at delegation time so a settings edit takes effect immediately.
   */
  readonly approval?: () => {
    request(ask: {
      agent: object
      toolName: string
      reason: string
      displayReason: Readonly<Record<string, string>>
      signal: AbortSignal
    }): Promise<'allowed-once' | 'rejected' | 'cancelled' | 'unavailable'>
  }
  /**
   * Spawn the `agy acp --stdio` process with bidirectional pipe stdio.
   * Returns the child process and its stdin/stdout streams.
   */
  spawnAcpProcess(options: {
    executable: string
    cwd: string
    args: readonly string[]
    env: Record<string, string>
  }): {
    process: import('node:child_process').ChildProcess
    client: AcpClient
  }
  /**
   * The durable session store (dsh-session), used to mirror each ACP run into
   * an inspectable child session. Optional: when absent the run still works,
   * it is simply not mirrored (no transparency log).
   * Read live via getter so a late-loading or restarting service is picked up.
   */
  sessions?: SessionStore | (() => SessionStore | undefined)
  /**
   * The durable session data service (dsh-session-data), used to construct
   * each mirror session through the DSH 0.3 data layer (sessionData.create +
   * sessions.prepare + the enter/announce lifecycle); the mounted persistence
   * backend stores the events. Optional: when absent the run still works, it
   * is simply not mirrored (no transparency log).
   * Read live via getter so a late-loading or restarting service is picked up.
   */
  sessionData?: SessionDataService | (() => SessionDataService | undefined)
  /**
   * cordis effect-registration seam (wired to `ctx.effect` by the host
   * service). The mirror registers its enter/announce publication as a
   * fiber-owned effect; without it the mirror cannot publish safely and is
   * skipped.
   */
  effect?: MirrorEffect
  /**
   * Live-change notification seam: called with the parent session id whenever
   * a mirror run under it observably changes (new run, appended step, run
   * close). The host service wires it to the mirror-events bus behind the
   * `mirrorEvents` Remote stream so the client side card updates live
   * instead of polling. Optional: without it the mirror still works, it is
   * simply not push-notified.
   */
  onChange?: (parentSessionId: string) => void
  /** Logger for best-effort mirror diagnostics; never fails the run. */
  logger: Logger
}

export interface AcpProviderConfig {
  readonly providerName: string
  readonly command: string
  readonly mode: string
  readonly model: string
  readonly effort: string
  readonly extraArgs: readonly string[]
  /** Timeout for the ACP prompt RPC in ms. */
  readonly printTimeoutMs: number
  /** Max accumulated output bytes per turn. */
  readonly maxOutputBytes: number
  /** Grace period for process termination in ms. */
  readonly graceMs: number
  /**
   * How to answer the agent's `session/request_permission` prompts.
   * - `'auto-allow'`: approve every tool permission automatically (default).
   * - `'auto-deny'`: reject every tool permission automatically.
   * - `'ask'`: raise a DSH approval card for each prompt (fail-closed when
   *   no approval channel is available, matching the quota gate).
   * Read live at delegation time so a settings edit takes effect immediately.
   */
  readonly permissionMode: () => 'auto-allow' | 'auto-deny' | 'ask'
}

// ─── Provider ────────────────────────────────────────────────────────────────

/**
 * One delegation to Google Antigravity through the official `agy acp` CLI
 * using the Agent Client Protocol (ACP) over bidirectional stdio.
 *
 * Unlike the headless provider (one-shot `-p` with collected stdout), this
 * provider maintains a persistent JSON-RPC connection for the duration of
 * the delegation, enabling streaming updates and multi-turn capability.
 */
export class AcpAntigravityProvider implements SubagentProvider {
  readonly name: string
  readonly capabilities = NO_START_CAPABILITIES
  readonly inheritsParentContext = false

  private readonly deps: AcpProviderDeps
  private readonly config: AcpProviderConfig

  constructor(deps: AcpProviderDeps, config: AcpProviderConfig) {
    this.deps = deps
    this.config = config
    this.name = config.providerName
  }

  private promptText(blocks: readonly unknown[]): string {
    const parts: string[] = []
    for (const block of blocks ?? []) {
      if (block === null || typeof block !== 'object') continue
      const record = block as { type?: unknown; text?: unknown }
      if (record.type === 'text' && typeof record.text === 'string') parts.push(record.text)
      else if (typeof record.type === 'string') parts.push(`[non-text content: ${record.type}]`)
    }
    return parts.join('\n').trim()
  }

  /**
   * Explicit environment for the official binary, merged over the seam's
   * scrubbed base. Same policy as the headless provider.
   */
  private agyEnv(): Record<string, string> {
    const keys = [
      'SystemRoot', 'SystemDrive', 'windir', 'COMSPEC', 'ComSpec', 'PATHEXT', 'PATH',
      'USERPROFILE', 'HOME', 'HOMEDRIVE', 'HOMEPATH', 'USERNAME', 'USER',
      'LOCALAPPDATA', 'APPDATA', 'TEMP', 'TMP', 'TMPDIR',
      'HTTP_PROXY', 'HTTPS_PROXY', 'http_proxy', 'https_proxy', 'ALL_PROXY', 'all_proxy',
      'NO_PROXY', 'no_proxy',
    ]
    const env: Record<string, string> = {}
    const source = process.env
    for (const key of keys) {
      const value = source[key]
      if (value !== undefined && value !== '') env[key] = value
    }
    for (const [key, value] of Object.entries(source)) {
      if (key.startsWith('GEMINI_') && value !== undefined && value !== '' && !/KEY|PASSWORD|SECRET|TOKEN/i.test(key)) env[key] = value
    }
    return env
  }

  /** Resolve the model/effort/mode/sandbox route for one delegation. */
  private route(request: ResolvedSubagentStartRequest): { model: string; effort: string; mode: string; sandbox: boolean } {
    const taskText = [request.label ?? '', this.promptText(request.prompt)].filter(part => part !== '').join('\n')
    const match = matchUseCase(this.deps.useCases(), taskText)
    if (match !== undefined) {
      return {
        model: match.useCase.model,
        effort: match.useCase.effort,
        mode: match.useCase.mode || this.config.mode,
        sandbox: match.useCase.sandbox,
      }
    }
    return { model: this.config.model, effort: this.config.effort, mode: this.config.mode, sandbox: false }
  }

  /** Build the `agy acp` argv for this delegation. Model/effort are NOT
   *  accepted as CLI flags by `agy acp` — they are passed as `session/new`
   *  params instead (see attempt()). */
  private buildArgs(sandbox: boolean): string[] {
    const args: string[] = ['acp', '--stdio']
    if (sandbox) args.push('--sandbox')
    args.push(...this.config.extraArgs)
    return args
  }

  async start(request: ResolvedSubagentStartRequest): Promise<SubagentRun> {
    const cwd = assertUsableCwd('subagent-antigravity-acp', 'child working directory', request.cwd)
    assertPositiveFinite('subagent-antigravity-acp', 'graceMs', this.config.graceMs)
    if (this.config.printTimeoutMs < 0) {
      throw new Error('subagent-antigravity-acp: printTimeoutMs must be >= 0 (0 waits indefinitely)')
    }

    const prompt = this.promptText(request.prompt)
    if (prompt === '') {
      throw new Error('subagent-antigravity-acp: the delegation prompt is empty')
    }

    // Pre-delegation quota gate (same as headless provider)
    if (this.deps.quotaGate !== undefined) {
      await this.deps.quotaGate.ensure({
        agent: request.parent,
        signal: request.signal,
        ...(request.label === undefined ? {} : { label: request.label }),
        prompt,
      })
    }

    // Resolve the executable
    const executable = await this.deps.resolveExecutable(this.config.command, undefined, request.signal)
    const { model, effort, sandbox } = this.route(request)
    const args = this.buildArgs(sandbox)

    // Permission handler policy: auto-allow picks the first allow option,
    // auto-deny cancels, ask raises a DSH approval card (fail-closed when
    // the approval channel is unavailable).
    const resolvePermission = async (req: {
      toolCall: { name?: string; title?: string; kind?: string; args?: unknown }
      options?: Array<{ optionId: string; name: string; kind?: string }>
    }): Promise<{ optionId: string } | null> => {
      // Guard against a malformed request with no options: fail closed.
      const options = req.options ?? []
      if (options.length === 0) return null

      // In 'ask' mode, only allow the single-use 'allow' option (not
      // 'allow_always'), because the user is approving this one call — not
      // granting a permanent rule. In 'auto-allow' mode, pick the first
      // allow option (prefer 'allow' over 'allow_always' for least privilege).
      const allowOnce = options.find(o => o.optionId === 'allow' || o.kind === 'allow_once')
      const allowAlways = options.find(o => o.optionId === 'allow_always' || o.kind === 'allow_always')
      const allowAny = allowOnce ?? allowAlways ?? options.find(o => o.kind?.startsWith('allow') || o.optionId === 'allow')
      const mode = this.config.permissionMode()
      if (mode === 'auto-deny') return null
      // Fail closed on any unexpected permissionMode value: only the three
      // documented modes are handled explicitly; anything else (e.g. a
      // future mode added without updating this handler, or a corrupted
      // config value) defaults to deny rather than silently auto-allowing.
      if (mode !== 'auto-allow' && mode !== 'ask') return null
      if (mode === 'ask') {
        // Fail closed when no single-use allow option is available: never
        // escalate to allow_always in ask mode, and never prompt the user
        // when we cannot honour their approval.
        if (allowOnce === undefined) return null
        const approval = this.deps.approval?.()
        if (approval === undefined) return null // fail closed: no channel
        const toolLabel = req.toolCall?.name ?? req.toolCall?.title ?? 'unknown tool'
        let outcome: 'allowed-once' | 'rejected' | 'cancelled' | 'unavailable'
        try {
          outcome = await approval.request({
            agent: request.parent as object,
            toolName: `${this.config.providerName}:acp-tool`,
            reason: `Antigravity ACP subagent requests tool permission: ${toolLabel} (task: ${request.label ?? prompt.slice(0, 80)}).`,
            displayReason: {
              en: `The Antigravity subagent wants to run "${toolLabel}". Allow this tool call?`,
              pt: `O subagente Antigravity quer executar "${toolLabel}". Permitir esta chamada de ferramenta?`,
            },
            signal: request.signal,
          })
        } catch {
          outcome = 'unavailable'
        }
        // In 'ask' mode, only use the single-use allow option. Never
        // escalate to 'allow_always' even if that's all the agent offers,
        // because the user is approving this one call, not a permanent rule.
        return outcome === 'allowed-once' && allowOnce !== undefined ? { optionId: allowOnce.optionId } : null
      }
      // auto-allow: prefer least-privilege option
      return allowAny ? { optionId: allowAny.optionId } : null
    }

    // I1: Bail out BEFORE spawning if the signal is already aborted.
    // Spawning agy for a pre-aborted delegation wastes resources, creates
    // an orphaned mirror session on disk, and sends RPCs until graceMs.
    // Return a run handle that immediately settles as aborted.
    if (request.signal.aborted) {
      const abortResult = settleRunResult({
        attempt: async () => ({ output: [] as { type: 'text'; text: string }[], stopReason: 'aborted' as const }),
        collectOutput: () => [],
        collectDiagnostic: () => undefined,
        cancelled: () => true,
        signal: request.signal,
        onAbort: () => {},
      })
      return subprocessRunHandle({
        id: randomUUID() as unknown as SessionId,
        result: abortResult,
        signal: request.signal,
        onAbort: () => {},
        requestCancel: () => {},
        teardown: async () => {},
      })
    }

    // Spawn the ACP process
    const { process: child, client } = this.deps.spawnAcpProcess({
      executable,
      cwd,
      args,
      env: this.agyEnv(),
    })

    // Mirror session: project the streamed turn into a durable, inspectable
    // child session. Best-effort — a mirror failure never fails the run. The
    // run id is minted here so the mirror session and the runtime catalog row
    // share one identity; the session itself is created on a later macrotask
    // (see below) so the runtime's post-`start()` duplicate-id check passes.
    const runId = randomUUID() as unknown as SessionId
    // I6: Resolve sessions/sessionData live via getters so a
    // late-loading or restarting service is picked up on the next delegation.
    const sessionsStore = typeof this.deps.sessions === 'function'
      ? (this.deps.sessions as () => SessionStore | undefined)()
      : this.deps.sessions
    const sessionDataSvc = typeof this.deps.sessionData === 'function'
      ? (this.deps.sessionData as () => SessionDataService | undefined)()
      : this.deps.sessionData
    const effectFn = this.deps.effect
    // The mirror needs all three seams: the store (live listing), the data
    // service (construction), and an effect registrar (safe enter/announce
    // publication). Any missing → the run simply is not mirrored.
    const mirror = sessionsStore !== undefined && sessionDataSvc !== undefined && effectFn !== undefined
      ? new SessionMirror(sessionsStore, this.deps.logger, sessionDataSvc, effectFn, this.deps.onChange)
      : undefined

    // Wire the permission policy now that the client exists.
    client.setPermissionHandler(async req => resolvePermission(req as never))

    let cancelled = false
    let abortTimer: ReturnType<typeof setTimeout> | null = null
    const onAbort = () => {
      cancelled = true
      // Try graceful ACP cancel first, then kill after grace period.
      client.cancel().catch(() => {})
      // I5: Guard against double-abort leaking a dangling SIGTERM timer.
      if (abortTimer === null) {
        abortTimer = setTimeout(() => {
          try { child.kill('SIGTERM') } catch { /* already dead */ }
        }, this.config.graceMs)
      }
    }
    // I1: Wire abort handling. The pre-aborted check above ensures we only
    // reach here with a live signal, so addEventListener always works.
    request.signal.addEventListener('abort', onAbort)

    // Accumulated output and tool call log for this turn
    const outputChunks: string[] = []
    const toolCalls: string[] = []
    /** toolCallId → { label, status }, keyed so tool_call_update updates in place.
     *  The label is preserved when a tool_call_update omits name/title/kind
     *  (ACP notifications typically carry only toolCallId + status + content). */
    const toolCallsById = new Map<string, { label: string; status: string }>()

    let lastUsage: AcpUsageUpdate | null = null
    let byteCount = 0

    // I2: Anonymous tool-call IDs. Using `toolCallsById.size` was broken:
    // after an anonymous tool_call inserts `anon-0`, size becomes 1, so a
    // subsequent tool_call_update computes `anon-1` and misses `anon-0`,
    // creating a duplicate. A monotonic counter + last-anonymous lookup is
    // stable across call/update pairs (matches mirror.ts anonToolCounter).
    let anonCounter = 0
    let lastAnonId: string | null = null

    const formatToolLine = (call: { toolCallId?: string; name?: string; title?: string; kind?: string; status?: string }): { label: string; status: string } => {
      const label = call.name ?? call.title ?? call.kind ?? 'unknown'
      const status = call.status ?? 'pending'
      return { label, status }
    }

    // Register streaming handler
    client.onSessionUpdate((update: AcpSessionUpdate) => {
      // Mirror every update into the durable session (best-effort, independent
      // of the output-byte cap that governs the run's returned text).
      mirror?.update(runId, update)

      switch (update.sessionUpdate) {
        case 'agent_message_chunk': {
          // I3: The byte-cap guard belongs HERE (inside the text case), not
          // before the switch. Once the cap is hit, tool_call, plan, and
          // usage_update notifications must still be processed — only text
          // accumulation stops.
          if (byteCount >= this.config.maxOutputBytes) break
          const content = update.content as { type?: string; text?: string } | undefined
          if (content?.text) {
            const remaining = this.config.maxOutputBytes - byteCount
            // Byte-aware slice: remaining is in UTF-8 bytes, but String.slice()
            // counts UTF-16 code units. For multi-byte text (CJK, emoji), a
            // char-count slice can overshoot the byte budget by up to 3×.
            // Encode to a Buffer, slice by bytes, then decode back.
            const buf = Buffer.from(content.text, 'utf8')
            // I3: Walk back past UTF-8 continuation bytes so we never split
            // mid-codepoint (which would emit U+FFFD replacement characters).
            let sliceEnd = Math.min(remaining, buf.length)
            while (sliceEnd > 0 && (buf[sliceEnd] & 0xc0) === 0x80) sliceEnd--
            const sliced = buf.subarray(0, sliceEnd)
            const text = sliced.toString('utf8')
            outputChunks.push(text)
            byteCount += sliced.length
          }
          break
        }
        case 'agent_thought_chunk': {
          // Thoughts are mirrored via mirror?.update() above but NOT counted
          // against the output byte budget: they are not part of the run's
          // returned text, and charging them would silently halve the
          // effective cap for agent_message_chunk. The mirror already
          // receives every update independently of this cap.
          break
        }
        case 'tool_call':
        case 'tool_call_update': {
          const call = update as { toolCallId?: string; name?: string; title?: string; kind?: string; status?: string }
          // I2: Resolve the tool-call ID. For anonymous calls (no toolCallId),
          // use a monotonic counter + last-anonymous lookup so a tool_call
          // and its matching tool_call_update share the same key.
          let id: string
          if (call.toolCallId !== undefined) {
            id = call.toolCallId
            lastAnonId = null // reset: next anonymous call gets a new counter
          } else if (update.sessionUpdate === 'tool_call') {
            id = `anon-${anonCounter++}`
            lastAnonId = id
          } else {
            // tool_call_update without toolCallId: reuse the last anonymous id
            id = lastAnonId ?? `anon-${anonCounter++}`
            lastAnonId = id
          }
          const { label, status } = formatToolLine(call)
          // Preserve the existing label when the update omits name/title/kind
          // (ACP tool_call_update typically carries only toolCallId + status).
          const existing = toolCallsById.get(id)
          const finalLabel = (label === 'unknown' && existing !== undefined) ? existing.label : label
          toolCallsById.set(id, { label: finalLabel, status })
          break
        }
        case 'plan': {
          const entries = update.entries as Array<{ content?: string; status?: string }> | undefined
          if (entries) {
            for (const entry of entries) {
              toolCalls.push(`[plan] ${entry.content ?? 'step'} (${entry.status ?? 'pending'})`)
            }
          }
          break
        }
        case 'usage_update': {
          lastUsage = update as unknown as AcpUsageUpdate
          break
        }
      }
    })

    const attempt = async (): Promise<{ output: readonly { type: 'text'; text: string }[]; stopReason: 'completed' | 'error' | 'aborted'; diagnostic?: string }> => {
      // I1: Check cancelled/aborted before each major phase so a mid-flight
      // abort doesn't continue spawning work (mirror.open, initialize,
      // createSession, prompt).
      if (cancelled || request.signal.aborted) {
        await mirror?.close(runId, { kind: 'aborted' })
        return { output: [], stopReason: 'aborted' }
      }
      // Open the mirror session on a later macrotask, AFTER the runtime has
      // published the external catalog row for this run id. `start()`'s return
      // is awaited synchronously by the runtime, which then checks
      // `assertChildIdAvailable(run.id)` and appends the catalog row before
      // yielding to the event loop; this callback runs once that completes, so
      // creating a session under the same id no longer collides.
      if (mirror !== undefined) {
        await new Promise<void>(resolve => setTimeout(resolve, 0))
        // I1: Re-check after the macrotask yield — abort may have fired during
        // the setTimeout(0) wait.
        if (cancelled || request.signal.aborted) {
          await mirror.close(runId, { kind: 'aborted' })
          return { output: [], stopReason: 'aborted' }
        }
        await mirror.open(runId, {
          parentSessionId: request.parent.id,
          cwd,
          ...(request.label === undefined ? {} : { label: request.label }),
          model,
          prompt,
        })
      }
      try {
        // I1: Check cancelled/aborted before each RPC phase.
        if (cancelled || request.signal.aborted) {
          await mirror?.close(runId, { kind: 'aborted' })
          return { output: [], stopReason: 'aborted' }
        }
        // 1. Initialize — short timeout: a hung handshake must not block for
        // the full printTimeoutMs (which may be 1 hour or indefinite).
        await client.initialize(undefined, { timeoutMs: 10_000 })

        if (cancelled || request.signal.aborted) {
          await mirror?.close(runId, { kind: 'aborted' })
          return { output: [], stopReason: 'aborted' }
        }
        // 2. Create session — model/effort are session/new params, not CLI flags.
        // Short timeout for the same reason as initialize.
        // NOTE: the per-use-case `mode` (accept-edits etc.) is a headless-CLI
        // concept; `agy acp` has no mode flag and ACP permissions flow through
        // the permissionMode config instead. The resolved `mode` is recorded on
        // the mirror header for visibility but does not alter ACP behaviour.
        const session = await client.createSession(cwd, [], {
          ...(model === '' ? {} : { model }),
          ...(effort === '' ? {} : { effort }),
        }, { timeoutMs: 30_000 })

        if (cancelled || request.signal.aborted) {
          await mirror?.close(runId, { kind: 'aborted' })
          return { output: [], stopReason: 'aborted' }
        }
        // 3. Send prompt and wait for the turn-complete response.
        // printTimeoutMs === 0 means "wait indefinitely": pass 0 through so
        // AcpClient.request() skips the timer entirely (the constructor's
        // requestTimeoutMs also accepts 0 for the same semantics).
        const turn = await client.prompt(prompt, {
          sessionId: session.sessionId,
          timeoutMs: this.config.printTimeoutMs,
          onUpdate: update => { /* already handled via onSessionUpdate above */ void update },
        })

        // 4. Close session — short timeout so a hung session/close can't
        // block shutdown for the full printTimeoutMs (which may be 1 hour or
        // indefinite). The client.close() below also sends session/close with
        // a 2 s timeout, but doing it here first keeps the happy path fast.
        await client.closeSession(session.sessionId, { timeoutMs: 2_000 }).catch(() => {})

        if (cancelled || request.signal.aborted) {
          await mirror?.close(runId, { kind: 'aborted' })
          return { output: [], stopReason: 'aborted' }
        }

        // Build output blocks — use the capped outputChunks, not the raw
        // turn.text which bypasses maxOutputBytes (the client accumulates
        // its own uncapped copy in prompt()).
        const cappedText = outputChunks.join('')

        // Abnormal stop reasons → error, not silent empty success
        const stopReason = turn.stopReason ?? 'end_turn'
        if (stopReason !== 'end_turn') {
          await mirror?.close(runId, { kind: 'error', message: `ACP turn ended with stopReason=${stopReason}`, code: stopReason })
          return {
            output: [],
            stopReason: 'error',
            diagnostic: `ACP turn ended with stopReason=${stopReason}${cappedText === '' ? '' : `: ${clip(cappedText)}`}`,
          }
        }
        const blocks: { type: 'text'; text: string }[] = []
        if (cappedText !== '') {
          blocks.push({ type: 'text', text: cappedText })
        }

        // Append tool activity summary (deduped by toolCallId)
        const activityLines = [...[...toolCallsById.values()].map(t => `[tool ${t.status}] ${t.label}`), ...toolCalls]
        if (activityLines.length > 0) {
          blocks.push({ type: 'text', text: '\n--- Tool Activity ---\n' + activityLines.join('\n') })
        }

        // Clear the abort timer on normal exit to avoid leaking it.
        if (abortTimer !== null) { clearTimeout(abortTimer); abortTimer = null }
        request.signal.removeEventListener('abort', onAbort)
        await mirror?.close(runId, { kind: 'completed' })
        return { output: blocks, stopReason: 'completed' }
      } catch (err) {
        if (cancelled || request.signal.aborted) {
          await mirror?.close(runId, { kind: 'aborted' })
          return { output: [], stopReason: 'aborted' }
        }

        // Clean up on error: clear abort timer, close client.
        if (abortTimer !== null) { clearTimeout(abortTimer); abortTimer = null }
        request.signal.removeEventListener('abort', onAbort)
        await client.close().catch(() => {})

        const message = err instanceof Error ? err.message : String(err)
        await mirror?.close(runId, { kind: 'error', message, code: 'acp-delegation-failed' })
        return {
          output: [],
          stopReason: 'error',
          diagnostic: `ACP delegation failed: ${clip(message)}`,
        }
      }
    }

    const result = settleRunResult({
      attempt,
      collectOutput: () => {
        const blocks: { type: 'text'; text: string }[] = []
        if (outputChunks.length > 0) {
          blocks.push({ type: 'text', text: outputChunks.join('') })
        }
        return blocks
      },
      collectDiagnostic: () => {
        const activityLines = [...[...toolCallsById.values()].map(t => `[tool ${t.status}] ${t.label}`), ...toolCalls]
        if (activityLines.length > 0) return activityLines.join('\n')
        if (lastUsage) return `quota: ${lastUsage.used}/${lastUsage.size ?? '?'}`
        return undefined
      },
      cancelled: () => cancelled,
      signal: request.signal,
      onAbort,
    })

    return subprocessRunHandle({
      id: runId,
      result,
      signal: request.signal,
      onAbort,
      requestCancel: () => {
        cancelled = true
        client.cancel().catch(() => {})
      },
      teardown: async () => {
        // Clear any pending abort timer to avoid a double-kill.
        if (abortTimer !== null) { clearTimeout(abortTimer); abortTimer = null }
        request.signal.removeEventListener('abort', onAbort)
        // Close the mirror if the run ended without attempt() reaching a close
        // path (e.g. abort before the turn settled). Idempotent.
        await mirror?.close(runId, { kind: 'aborted' })
        await client.close().catch(() => {})
        // I8: If the child never got a PID (spawn failed: ENOENT, EACCES),
        // 'exit' will never fire — don't wait the full graceMs.
        if (child.pid === undefined) return
        // Already exited normally — nothing to kill or wait for.
        if (child.exitCode !== null || child.signalCode !== null) return
        // Ensure process is dead (guard against ESRCH on an already-reaped child).
        if (!child.killed) {
          try { child.kill('SIGTERM') } catch { /* already dead */ }
        }
        // Wait for process exit with grace. Use once() so a late exit event
        // from a prior kill doesn't leave a dangling listener.
        await new Promise<void>(resolve => {
          const timer = setTimeout(() => {
            try { child.kill('SIGKILL') } catch { /* already dead */ }
            resolve()
          }, this.config.graceMs)
          child.once('exit', () => {
            clearTimeout(timer)
            resolve()
          })
        })
      },
    })
  }
}

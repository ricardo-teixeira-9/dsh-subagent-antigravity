/**
 * Session mirroring for the ACP (agy) subagent provider.
 *
 * The host `dsh-subagent` runtime treats an external (ACP) activation as a
 * catalog-only leaf: the streamed turn lives in the spawned `agy` process and
 * never becomes a durable, inspectable session. That is correct for execution
 * (the run is genuinely external) but leaves the caller with no way to review
 * what the subagent actually did — the transparency gap this module closes.
 *
 * Strategy: project the ACP `session/update` stream into a DSH child session
 * owned by the delegating parent. The mirror is a `origin: 'subagent'` session
 * carrying a `one-shot` `subagent/descriptor`, so the session controller's
 * subagent address authorization (origin === 'subagent' + parentSession match +
 * a present descriptor whose mode matches the address) resolves it to an
 * openable log. It is read-only evidence, never a continuable conversation:
 * `one-shot` is the honest mode for a run whose state lives in the external
 * process, and it keeps the mirror out of the resumable-children path.
 *
 * Since DSH 0.3 the mirror session is constructed through the session-data
 * layer (`ctx.sessionData.create` + `ctx.sessions.prepare` + the
 * enter/announce lifecycle): the mounted persistence backend owns the write
 * handle and stores every event the published session appends, so the mirror
 * no longer manages persistence handles itself.
 *
 * The mirror is best-effort. A failure to create or append is logged and never
 * fails the delegation — the run's real result is carried by the runtime's own
 * settlement, independent of this log.
 */
import { createUserMessage, createAssistantMessage, createToolResultMessage, type ToolCallId } from '@deepseek-ai/dsh-llm'
import type { AssistantStreamRecord, TokenUsage } from '@deepseek-ai/dsh-llm'
import type { Session, SessionId, SessionStore } from '@deepseek-ai/dsh-session'
import type { TurnEndReason } from '@deepseek-ai/dsh-session/types'
// Session-data layer (DSH 0.3): the mirror constructs sessions through
// ctx.sessionData + ctx.sessions.prepare. Importing the types also loads the
// augmentation that types SessionStore's data-construction members.
import type { SessionData, SessionDataService } from '@deepseek-ai/dsh-session-data'
import { SUBAGENT_DESCRIPTOR_VERSION } from '@deepseek-ai/dsh-subagent'
import type { Logger } from '@deepseek-ai/cordis'
import type { AcpSessionUpdate } from './acp-client.ts'

/**
 * cordis effect-registration seam (wired to `ctx.effect` by the host service).
 * The mirror registers its enter/announce publication as a fiber-owned effect;
 * without such a seam the mirror cannot publish safely and is skipped. The
 * effect body must return its cleanup (cordis effects take no bare-void body).
 */
export type MirrorEffect = (execute: () => (() => void), label: string) => void

/** Max accumulated chars (text + reasoning) per mirror turn. Bounds memory on
 *  verbose turns; truncation is silent but the mirror still records the turn. */
const MAX_MIRROR_CHARS = 16 * 1024 * 1024

/** One ACP turn projected into the mirror, keyed by the runtime run id. */
interface MirrorTurn {
  readonly session: Session
  /** The writable session data. It owns the persistence write handle (the
   *  session-data layer's backend stores every event the published session
   *  appends, live); closed at run end — the handle's close drains the routed
   *  live buffer — and closed again, idempotently, by the publication
   *  effect's disposer at fiber teardown. */
  readonly data: SessionData
  /** Parent session id this run was delegated from (string form), used to
   *  wake the mirror-change subscribers for the right side card. */
  readonly parentSessionId: string
  /** Contiguous logical turn counter (ACP emits one turn per delegation). */
  turn: number
  /** Current step within the turn; ACP emits a single step per turn. */
  step: number
  /** toolCallId → seq of the `tool/call` event, for pairing tool results. */
  readonly openToolCalls: Map<string, { callId: ToolCallId; seq: number }>
  /** Monotonic counter for anonymous tool calls (no toolCallId). Using
   *  openToolCalls.size was broken: after inserting tool-0, size becomes 1,
   *  so a subsequent tool_call_update would compute tool-1 and never match
   *  tool-0. A dedicated counter is stable across call/update pairs. */
  anonToolCounter: number
  /** Whether the turn was opened but not yet closed. */
  opened: boolean
  closed: boolean
  /** Accumulated assistant text across message chunks (final message body).
   *  Capped at maxMirrorChars to bound memory on verbose turns. */
  text: string[]
  /** Accumulated reasoning across thought chunks. Capped at maxMirrorChars. */
  reasoning: string[]
  /** Running char count across text + reasoning (shared cap budget). */
  mirrorCharCount: number
  /** Last token-usage report from the agent, if any. */
  usage?: TokenUsage
  /** Provider/model id recorded on the assistant message source. */
  model?: string
}

/**
 * Incrementally projects ACP `session/update` notifications into a durable
 * mirror session. One projector per delegation; `open` mints the session and
 * opens the turn, the update handler folds streamed chunks, and `close`
 * finalizes the assistant message and closes the turn.
 */
export class SessionMirror {
  private readonly turns = new Map<string, MirrorTurn>()
  private readonly sessions: SessionStore
  private readonly logger: Logger
  private readonly sessionData: SessionDataService
  private readonly effect: MirrorEffect
  /** Optional live-change seam: called with the parent session id whenever a
   *  mirror run observably changes (open success, an appended step, run
   *  close). Wired by the host service to the mirror-events bus behind the
   *  `mirrorEvents` Remote stream, so client side cards update live. Never
   *  fails the delegation: a throwing listener is contained here. */
  private readonly onChange?: (parentSessionId: string) => void

  constructor(
    sessions: SessionStore,
    logger: Logger,
    sessionData: SessionDataService,
    effect: MirrorEffect,
    onChange?: (parentSessionId: string) => void,
  ) {
    this.sessions = sessions
    this.logger = logger
    this.sessionData = sessionData
    this.effect = effect
    this.onChange = onChange
  }

  /** Wake the change subscribers; best-effort, never throws. */
  private notifyChange(parentSessionId: string): void {
    if (this.onChange === undefined) return
    try {
      this.onChange(parentSessionId)
    } catch {
      // Contained: a broken notification path must never fail the delegation.
    }
  }

  /**
   * Create the mirror child session and open its first turn. Must be called
   * after the runtime has published the external catalog row (so the run id is
   * already taken and a same-id session would collide); the caller schedules
   * this on a later macrotask for that reason.
   *
   * The session is constructed through the DSH 0.3 data layer:
   * `sessionData.create` builds the header and the writable data (the mounted
   * persistence backend owns the write handle and stores the events),
   * `sessions.prepare` builds the unentered Session, `data.flush()` stores the
   * pre-publication prefix, and the enter/announce lifecycle runs as a
   * fiber-owned effect whose disposer detaches the session and closes the data
   * at fiber teardown.
   *
   * @param runId - the runtime run id; doubles as the mirror session id.
   * @param opts - parent linkage, working directory, display label, model.
   * @returns true when a mirror was created and is ready to receive updates.
   */
  async open(
    runId: string,
    opts: {
      parentSessionId: SessionId
      cwd: string
      label?: string
      model: string
      prompt: string
    },
  ): Promise<boolean> {
    let data: SessionData | undefined
    let session: Session
    try {
      data = await this.sessionData.create(runId as unknown as SessionId, {
        cwd: opts.cwd,
        parentSession: opts.parentSessionId,
        // origin:'subagent' makes the subagents tab list the mirror as a
        // child of the delegating session. The catalog rows for children
        // with a non-continuable mode are read-only ('external'), which is
        // the desired behavior: inspect via the plugin's delegation window.
        origin: 'subagent' as const,
      })
      session = this.sessions.prepare(data, { mode: 'create' })
    } catch (err) {
      // A collision (id already exists) or data/store rejection must not fail
      // the delegation; skip mirroring for this run and say so once.
      if (data !== undefined) {
        try { await data.close() } catch { /* best-effort cleanup */ }
      }
      this.logger.warn(
        `subagent-antigravity-acp: mirror session create failed for run ${runId}: ${err instanceof Error ? err.message : String(err)}`,
      )
      return false
    }

    try {
      // Store the pre-publication prefix (header/seed buffer) before handing
      // the data to the store; once the session is published, the persistence
      // backend's session/event listener writes live events itself.
      await data.flush()
      // Publish under a fiber-owned effect: enter installs the store's
      // publication hooks, announce enables appends (a throwing
      // session/created listener rolls the attach back instead of leaking
      // it). The disposer detaches the session and closes the data at fiber
      // teardown; both are idempotent with the run-end cleanup in close().
      this.effect(() => {
        const detach = this.sessions.enter(session)
        try {
          this.sessions.announce(session)
        } catch (err) {
          detach()
          throw err
        }
        return () => {
          detach()
          data.close().catch((err: unknown) => {
            this.logger.warn(
              `subagent-antigravity-acp: mirror teardown close failed for run ${runId}: ${err instanceof Error ? err.message : String(err)}`,
            )
          })
        }
      }, `subagent-antigravity-acp: mirror ${runId}`)
    } catch (err) {
      // Publication failed (duplicate store id, failed announcement, …): the
      // session is unusable; release the write handle and skip mirroring.
      try { await data.close() } catch { /* best-effort cleanup */ }
      this.logger.warn(
        `subagent-antigravity-acp: mirror publish failed for run ${runId}: ${err instanceof Error ? err.message : String(err)}`,
      )
      return false
    }

    const turn: MirrorTurn = {
      session,
      data,
      parentSessionId: String(opts.parentSessionId),
      turn: 1,
      step: 1,
      openToolCalls: new Map(), anonToolCounter: 0,
      opened: false,
      closed: false,
      text: [],
      reasoning: [],
      mirrorCharCount: 0,
      ...(opts.model === '' ? {} : { model: opts.model }),
    }

    try {
      // Identity descriptor first: the subagent address authorization reads
      // the `subagent` projection from this event, so it must be present.
      session.append('subagent/descriptor', {
        version: SUBAGENT_DESCRIPTOR_VERSION,
        mode: 'one-shot',
        provider: 'subagent-antigravity-acp',
        ...(opts.label === undefined ? {} : { label: opts.label }),
      })
      session.append('turn/start', { turn: 1 })
      session.append('step/start', { turn: 1, step: 1 })
      // The delegation prompt, as the turn's user message.
      session.append(
        'user/message',
        createUserMessage({
          content: [{ type: 'text', text: opts.prompt }],
          source: { kind: 'user' },
        }),
        { surfaceOp: 'append' },
      )
      turn.opened = true
    } catch (err) {
      // I7: session.append() failed — the session is unusable. Release the
      // write handle, and do NOT insert into this.turns so the caller knows
      // the mirror is broken and subsequent update()/close() calls are no-ops.
      try { await data.close() } catch { /* best-effort cleanup */ }
      this.logger.warn(
        `subagent-antigravity-acp: mirror open append failed for run ${runId}: ${err instanceof Error ? err.message : String(err)}`,
      )
      return false
    }

    this.turns.set(runId, turn)
    // The run is live and listed: wake the side-card subscribers so a new
    // delegation row appears without waiting for the next poll.
    this.notifyChange(turn.parentSessionId)
    return true
  }

  /** Fold one ACP `session/update` notification into the open mirror turn. */
  update(runId: string, update: AcpSessionUpdate): void {
    const turn = this.turns.get(runId)
    if (turn === undefined || turn.closed) return
    try {
      // Only updates that APPEND an event change the folded view (tool
      // calls, tool results); streamed text/reasoning chunks accumulate in
      // memory and land as one assistant message at close, so they stay
      // silent here instead of waking a refetch per token chunk.
      const appended = this.foldUpdate(turn, update)
      if (appended) this.notifyChange(turn.parentSessionId)
    } catch (err) {
      // A single malformed update must not abort the stream; log and continue.
      // Persistence is the session-data backend's job: once the mirror
      // session is published, its session/event listener writes every
      // appended event into the persistence handle, so folding needs no
      // manual persist step.
      this.logger.warn(
        `subagent-antigravity-acp: mirror update failed (${update.sessionUpdate}) for run ${runId}: ${err instanceof Error ? err.message : String(err)}`,
      )
    }
  }

  /**
   * Finalize the assistant message and close the turn. Safe to call once; a
   * second call is a no-op.
   *
   * Releases the write handle so the mirror survives restarts: the handle's
   * close() drains the routed live buffer (the persistence backend writes
   * every appended event live) before releasing the lease. The store entry
   * stays for the process lifetime (the delegation panel lists live mirrors);
   * the publication effect's disposer detaches the session and closes the
   * data again at fiber teardown — idempotent.
   *
   * @param outcome - terminal disposition to record on `turn/end`.
   */
  async close(runId: string, outcome: MirrorOutcome): Promise<void> {
    const turn = this.turns.get(runId)
    if (turn === undefined || turn.closed) return
    turn.closed = true
    const { session, data } = turn
    try {
      // Close any tool calls the agent left open (no result streamed).
      for (const [, open] of turn.openToolCalls) {
        session.append('tool/result', serializable({
          turn: turn.turn,
          step: turn.step,
          message: createToolResultMessage({
            callId: open.callId,
            content: [{ type: 'text', text: '(no result streamed)' }],
            isError: true,
          }),
          error: { name: 'AcpNoResult', code: 'no-result', reason: 'tool call closed without a streamed result' },
        }), { surfaceOp: 'append' })
      }
      turn.openToolCalls.clear()

      // The assistant message: reasoning (if any) then text.
      const content: Array<{ type: 'text'; text: string } | { type: 'reasoning'; text: string }> = []
      const reasoning = turn.reasoning.join('').trim()
      if (reasoning !== '') content.push({ type: 'reasoning', text: reasoning })
      const text = turn.text.join('')
      if (text !== '') content.push({ type: 'text', text })
      if (content.length > 0) {
        session.append('assistant/message', serializable({
          turn: turn.turn,
          step: turn.step,
          message: createAssistantMessage({
            content,
            source: { provider: 'antigravity-agy', model: turn.model ?? 'agy' },
          }),
          stream: buildStreamRecord(text, reasoning),
          ...(turn.usage === undefined ? {} : { usage: turn.usage }),
        }), { surfaceOp: 'append' })
      }

      session.append('step/end', { turn: turn.turn, step: turn.step })
      session.append('turn/end', { turn: turn.turn, reason: toTurnEndReason(outcome) })
    } catch (err) {
      this.logger.warn(
        `subagent-antigravity-acp: mirror close failed for run ${runId}: ${err instanceof Error ? err.message : String(err)}`,
      )
    } finally {
      // I4: Release the write handle in the OUTER finally so an append() throw
      // cannot leak it. The handle's close() drains the routed live buffer
      // (durability) before releasing the lease. Do NOT call data.flush()
      // here: the session is in the store and its events are already routed
      // live to the handle — a post-entry flush re-appends from the
      // provider's storedCount against the handle's advanced live cursor and
      // trips `assertContiguous` (the SessionData.flush contract is
      // pre-publication only; agent-loop's appendUnstoredSuffix never runs
      // post-entry). The effect disposer closes the data again at fiber
      // teardown (idempotent).
      try {
        await turn.data.close()
      } catch (err) {
        this.logger.warn(
          `subagent-antigravity-acp: mirror data release failed for run ${runId}: ${err instanceof Error ? err.message : String(err)}`,
        )
      }
      this.turns.delete(runId)
      // The run reached its terminal state: wake the side-card subscribers
      // (status icon flips, final answer step appears). Runs in the finally
      // so even a partially failed close reports the state change.
      this.notifyChange(turn.parentSessionId)
    }
  }

  /**
   * Fold one update into the turn.
   * @returns true when the fold appended at least one session event (the
   *   folded view changed and subscribers should wake); false for the
   *   silent chunk/telemetry folds.
   */
  private foldUpdate(turn: MirrorTurn, update: AcpSessionUpdate): boolean {
    const { session } = turn
    switch (update.sessionUpdate) {
      case 'agent_message_chunk': {
        const content = update.content as { type?: string; text?: string } | undefined
        if (content?.text) {
          // Cap accumulated text so a verbose turn cannot grow the buffer
          // without bound (OOM risk). The cap is generous (16 MiB chars);
          // truncation is logged implicitly via the foldMirror status.
          const remaining = MAX_MIRROR_CHARS - turn.mirrorCharCount
          if (remaining > 0) {
            const text = content.text.slice(0, remaining)
            turn.text.push(text)
            turn.mirrorCharCount += text.length
          }
        }
        return false
      }
      case 'agent_thought_chunk': {
        const content = update.content as { type?: string; text?: string } | undefined
        if (content?.text) {
          const remaining = MAX_MIRROR_CHARS - turn.mirrorCharCount
          if (remaining > 0) {
            const text = content.text.slice(0, remaining)
            turn.reasoning.push(text)
            turn.mirrorCharCount += text.length
          }
        }
        return false
      }
      case 'tool_call': {
        const call = update as { toolCallId?: string; name?: string; title?: string; kind?: string; rawInput?: unknown; args?: unknown }
        // Fallback id must be stable between tool_call and tool_call_update:
        // use the open-count BEFORE insertion, not after (size increments on
        // insert, so a later update would compute a different id and fail to
        // match). A real toolCallId always wins.
        const rawId = call.toolCallId ?? `tool-anon-${turn.anonToolCounter++}`
        const callId = rawId as unknown as ToolCallId
        const name = call.name ?? call.title ?? call.kind ?? 'tool'
        const event = session.append('tool/call', {
          turn: turn.turn,
          step: turn.step,
          callId,
          name,
          arguments: safeJson(call.rawInput ?? call.args ?? {}),
        })
        turn.openToolCalls.set(rawId, { callId, seq: event.seq })
        return true
      }
      case 'tool_call_update': {
        const call = update as { toolCallId?: string; name?: string; title?: string; kind?: string; status?: string; rawInput?: unknown; args?: unknown; content?: unknown; rawOutput?: unknown }
        // For anonymous updates, match the most recently assigned anonymous
        // tool call. ACP tool_call_update without toolCallId is inherently
        // ambiguous when multiple anonymous calls are open, but the common
        // case is sequential (one call → one update → close).
        let rawId: string
        if (call.toolCallId !== undefined) {
          rawId = call.toolCallId
        } else {
          // Find the most recent anon tool call still open.
          let lastAnon: string | undefined
          for (const key of turn.openToolCalls.keys()) {
            if (key.startsWith('tool-anon-')) lastAnon = key
          }
          if (lastAnon === undefined) return false // no open anonymous call to update
          rawId = lastAnon
        }
        const open = turn.openToolCalls.get(rawId)
        if (open === undefined) return false
        // A status-less update is NOT terminal: treat it as an intermediate
        // progress note and keep the call open so the final result is captured.
        // Only explicit terminal statuses close the call.
        const status = call.status
        if (status === undefined) return false
        const isTerminal = status === 'completed' || status === 'failed' || status === 'error' || status === 'cancelled' || status === 'canceled'
        if (!isTerminal) {
          // Record the intermediate update as a progress note (optional)
          // but do NOT close the tool call.
          return false
        }
        const isError = status === 'failed' || status === 'error' || status === 'cancelled' || status === 'canceled'
        session.append('tool/result', serializable({
          turn: turn.turn,
          step: turn.step,
          message: createToolResultMessage({
            callId: open.callId,
            content: [{ type: 'text', text: toolResultText(call) }],
            isError,
          }),
          ...(isError ? { error: { name: 'AcpToolError', code: 'tool-failed', reason: `tool status=${status}` } } : {}),
        }), { surfaceOp: 'append' })
        turn.openToolCalls.delete(rawId)
        return true
      }
      case 'usage_update': {
        // ACP `usage_update` is quota telemetry, not token usage; ignore for
        // the token-usage field (the mirror records no token accounting it
        // does not actually have).
        return false
      }
      default:
        return false
    }
  }
}

/**
 * JSON round-trip an event payload before appending.
 *
 * `Session.append` validates that the event data is JSON-serializable (via a
 * snapshot check). The `create*Message` factories return objects with
 * branded/branded-like properties; whether they pass that check depends on
 * the dsh-llm version (the 0.3 factories have plain prototypes and pass raw;
 * older ones carried undefined prototype-chain fields or symbol-keyed
 * metadata that failed it). A plain `JSON.parse(JSON.stringify(...))`
 * produces a clean, serializable plain object that always passes —
 * defense-in-depth against payload-shape drift.
 */
function serializable<T>(payload: T): T {
  return JSON.parse(JSON.stringify(payload)) as T
}

/** Terminal disposition recorded on the mirror's closing `turn/end`. */
export type MirrorOutcome =
  | { kind: 'completed' }
  | { kind: 'aborted' }
  | { kind: 'error'; message: string; code?: string }

/** Map a mirror outcome to the durable `turn/end` reason vocabulary. */
function toTurnEndReason(outcome: MirrorOutcome): TurnEndReason {
  switch (outcome.kind) {
    case 'completed':
      return { kind: 'completed' }
    case 'aborted':
      return { kind: 'aborted', reason: { kind: 'user' } }
    case 'error':
      return { kind: 'error', error: { message: outcome.message, code: outcome.code ?? 'acp-error' } }
  }
}

/** Build a compact assistant stream record from the accumulated text/reasoning. */
function buildStreamRecord(text: string, reasoning: string): AssistantStreamRecord[] {
  const records: AssistantStreamRecord[] = []
  const now = Date.now()
  if (reasoning !== '') {
    records.push({ type: 'reasoning-chunks', time0: now, index: 0, dt: [0], texts: [reasoning] })
  }
  if (text !== '') {
    records.push({ type: 'text-chunks', time0: now, index: reasoning === '' ? 0 : 1, dt: [0], texts: [text] })
  }
  return records
}

/** Best-effort JSON serialization for tool-call arguments (never throws). */
function safeJson(value: unknown): string {
  try {
    return JSON.stringify(value ?? {})
  } catch {
    return '{}'
  }
}

/** Human-readable text for a tool result, from whatever the agent streamed.
 *
 *  Handles the ACP content shapes: a plain string, an array of blocks where
 *  each block is either a string, a flat `{type:'text', text}`, or the nested
 *  `{type:'content', content:{type:'text', text}}` form; plus a `rawOutput`
 *  string fallback when no content blocks carry text.
 */
function toolResultText(call: { content?: unknown; rawOutput?: unknown; rawInput?: unknown; args?: unknown; status?: string }): string {
  const content = call.content
  if (typeof content === 'string') return content
  if (Array.isArray(content)) {
    const parts: string[] = []
    for (const block of content) {
      if (typeof block === 'string') { parts.push(block); continue }
      if (block === null || typeof block !== 'object') continue
      const b = block as Record<string, unknown>
      // Flat text block: {type:'text', text:'...'}
      if (typeof b.text === 'string') { parts.push(b.text); continue }
      // Nested content block: {type:'content', content:{type:'text', text:'...'}}
      const inner = b.content
      if (inner !== null && typeof inner === 'object' && typeof (inner as { text?: unknown }).text === 'string') {
        parts.push((inner as { text: string }).text)
      }
    }
    if (parts.length > 0) return parts.join('\n')
  }
  // rawOutput fallback (string form).
  if (typeof call.rawOutput === 'string' && call.rawOutput !== '') return call.rawOutput
  return `(${call.status ?? 'completed'})`
}

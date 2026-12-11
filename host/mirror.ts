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
 * The mirror is best-effort. A failure to create or append is logged and never
 * fails the delegation — the run's real result is carried by the runtime's own
 * settlement, independent of this log.
 */
import { ToolCallId } from '@deepseek-ai/dsh-llm/brand'
import { createUserMessage, createAssistantMessage, createToolResultMessage } from '@deepseek-ai/dsh-llm'
import type { AssistantStreamRecord, TokenUsage } from '@deepseek-ai/dsh-llm'
import { SessionLogOffset } from '@deepseek-ai/dsh-session'
import type { Session, SessionId, SessionStore } from '@deepseek-ai/dsh-session'
import type { TurnEndReason } from '@deepseek-ai/dsh-session/types'
import type { SessionHandle, SessionPersistence } from '@deepseek-ai/dsh-session-persistence'
import { SUBAGENT_DESCRIPTOR_VERSION } from '@deepseek-ai/dsh-subagent'
import type { Logger } from '@deepseek-ai/cordis'
import type { AcpSessionUpdate } from './acp-client.ts'

/** Max accumulated chars (text + reasoning) per mirror turn. Bounds memory on
 *  verbose turns; truncation is silent but the mirror still records the turn. */
const MAX_MIRROR_CHARS = 16 * 1024 * 1024

/** One ACP turn projected into the mirror, keyed by the runtime run id. */
interface MirrorTurn {
  readonly session: Session
  /** Durable persistence handle; undefined when persistence is unavailable. */
  handle?: SessionHandle
  /** Number of events already persisted to the handle. */
  storedCount: number
  /** Per-turn persistence serialization chain: every persistSuffix call is
   *  chained onto the previous one so snapshot + append + storedCount advance
   *  run strictly serially (fixes the overlapping-append race that dropped
   *  events and leaked the write handle on close). */
  persistChain: Promise<void>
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
  private readonly persistence?: SessionPersistence

  constructor(sessions: SessionStore, logger: Logger, persistence?: SessionPersistence) {
    this.sessions = sessions
    this.logger = logger
    this.persistence = persistence
  }

  /**
   * Create the mirror child session and open its first turn. Must be called
   * after the runtime has published the external catalog row (so the run id is
   * already taken and a same-id session would collide); the caller schedules
   * this on a later macrotask for that reason.
   *
   * When a `SessionPersistence` is available, the session's event log is also
   * written to durable storage (a `.jsonl.zstd` artifact) so the mirror
   * survives restarts. Persistence failures degrade to in-memory-only.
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
    let session: Session
    try {
      session = this.sessions.create(runId as unknown as SessionId, {
        meta: {
          cwd: opts.cwd,
          parentSession: opts.parentSessionId,
          // origin:'subagent' makes the subagents tab list the mirror as a
          // child of the delegating session. The catalog rows for children
          // with a non-continuable mode are read-only ('external'), which is
          // the desired behavior: inspect via the plugin's delegation window.
          origin: 'subagent' as const,
        },
      })
    } catch (err) {
      // A collision (id already exists) or store rejection must not fail the
      // delegation; skip mirroring for this run and say so once.
      this.logger.warn(
        `subagent-antigravity-acp: mirror session create failed for run ${runId}: ${err instanceof Error ? err.message : String(err)}`,
      )
      return false
    }

    // Open a durable persistence handle so the mirror survives restarts.
    // Best-effort: a persistence failure degrades to in-memory-only.
    let handle: SessionHandle | undefined
    if (this.persistence !== undefined) {
      try {
        handle = await this.persistence.create(session.header)
      } catch (err) {
        this.logger.warn(
          `subagent-antigravity-acp: mirror persistence create failed for run ${runId}: ${err instanceof Error ? err.message : String(err)}`,
        )
      }
    }

    const turn: MirrorTurn = {
      session,
      ...(handle === undefined ? {} : { handle }),
      storedCount: 0,
      persistChain: Promise.resolve(),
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
      // I7: session.append() failed — the in-memory session is unusable.
      // Return false and do NOT insert into this.turns so the caller knows
      // the mirror is broken and subsequent update()/close() calls are no-ops.
      // Close the handle to avoid leaking the write lock.
      if (handle !== undefined) {
        try { await handle.close() } catch { /* best-effort cleanup */ }
      }
      this.logger.warn(
        `subagent-antigravity-acp: mirror open append failed for run ${runId}: ${err instanceof Error ? err.message : String(err)}`,
      )
      return false
    }

    try {
      // Persist the initial events.
      await this.persistSuffix(turn)
    } catch (err) {
      // Initial persistSuffix failed. Degrade to in-memory-only (like
      // persistence.create() failure does) rather than returning false and
      // leaving an orphaned "running" session in the SessionStore. Close
      // the handle to avoid leaking the write lock, then clear it from the
      // turn so subsequent updates skip persistence.
      if (handle !== undefined) {
        try { await handle.close() } catch { /* best-effort cleanup */ }
        turn.handle = undefined
      }
      this.logger.warn(
        `subagent-antigravity-acp: mirror open persist failed for run ${runId}, degrading to in-memory: ${err instanceof Error ? err.message : String(err)}`,
      )
      // Fall through to add the turn to this.turns as in-memory-only.
    }

    this.turns.set(runId, turn)
    return true
  }

  /** Fold one ACP `session/update` notification into the open mirror turn. */
  update(runId: string, update: AcpSessionUpdate): void {
    const turn = this.turns.get(runId)
    if (turn === undefined || turn.closed) return
    try {
      const before = turn.session.snapshotEvents(SessionLogOffset(turn.storedCount)).length
      this.foldUpdate(turn, update)
      const after = turn.session.snapshotEvents(SessionLogOffset(turn.storedCount)).length
      // Only persist when the fold actually appended events. Chaining a
      // no-op persist on every streamed chunk wastes a microtask + snapshot.
      if (after > before) {
        void this.persistSuffix(turn).catch((err: unknown) => {
          this.logger.warn(
            `subagent-antigravity-acp: mirror persist failed for run ${runId}: ${err instanceof Error ? err.message : String(err)}`,
          )
        })
      }
    } catch (err) {
      // A single malformed update must not abort the stream; log and continue.
      this.logger.warn(
        `subagent-antigravity-acp: mirror update failed (${update.sessionUpdate}) for run ${runId}: ${err instanceof Error ? err.message : String(err)}`,
      )
    }
  }

  /**
   * Finalize the assistant message and close the turn. Safe to call once;
   * a second call is a no-op.
   *
   * Persists the final suffix and closes the durable handle (flush + close)
   * so the mirror session survives restarts.
   *
   * @param outcome - terminal disposition to record on `turn/end`.
   */
  async close(runId: string, outcome: MirrorOutcome): Promise<void> {
    const turn = this.turns.get(runId)
    if (turn === undefined || turn.closed) return
    turn.closed = true
    const { session } = turn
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

      // Persist the final suffix and close the durable handle. The handle
      // close runs in a finally so a persist failure cannot leak the write
      // lock (the previous catch-skip path left the handle open forever).
      try {
        await this.persistSuffix(turn)
      } finally {
        if (turn.handle !== undefined) {
          await turn.handle.close()
        }
      }
    } catch (err) {
      this.logger.warn(
        `subagent-antigravity-acp: mirror close failed for run ${runId}: ${err instanceof Error ? err.message : String(err)}`,
      )
    } finally {
      // I4: Close the persistence handle in the OUTER finally so an append()
      // or persistSuffix() throw cannot leak the write lock. The inner
      // try/finally around persistSuffix is now redundant but kept for
      // clarity (double-close is safe — handle.close() is idempotent).
      if (turn.handle !== undefined) {
        try { await turn.handle.close() } catch { /* best-effort cleanup */ }
        turn.handle = undefined
      }
      this.turns.delete(runId)
    }
  }

  /**
   * Append the unsaved event suffix to the durable persistence handle.
   * Mirrors the agent-loop's `appendUnstoredSuffix` pattern.
   *
   * Serialized through a per-turn promise chain: concurrent callers (an
   * update overlapping another update, or close overlapping an update) chain
   * onto the previous append so snapshot + append + storedCount advance run
   * strictly in order. Without this, two overlapping calls snapshot the same
   * seq range, the second append trips `assertContiguous` ("append seq
   * mismatch"), events are dropped, and a close-raced failure skips the
   * handle close and leaks the write lock.
   */
  private persistSuffix(turn: MirrorTurn): Promise<void> {
    const next = turn.persistChain.then(async () => {
      if (turn.handle === undefined) return
      const suffix = turn.session.snapshotEvents(SessionLogOffset(turn.storedCount))
      if (suffix.length > 0) {
        await turn.handle.append(suffix)
        turn.storedCount += suffix.length
      }
    })
    // Keep the chain alive even on failure so later calls still run; the
    // caller's own catch logs the error.
    turn.persistChain = next.catch(() => { /* error surfaced by caller */ })
    return next
  }

  private foldUpdate(turn: MirrorTurn, update: AcpSessionUpdate): void {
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
        break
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
        break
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
        break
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
          if (lastAnon === undefined) break // no open anonymous call to update
          rawId = lastAnon
        }
        const open = turn.openToolCalls.get(rawId)
        if (open === undefined) break
        // A status-less update is NOT terminal: treat it as an intermediate
        // progress note and keep the call open so the final result is captured.
        // Only explicit terminal statuses close the call.
        const status = call.status
        if (status === undefined) break
        const isTerminal = status === 'completed' || status === 'failed' || status === 'error' || status === 'cancelled' || status === 'canceled'
        if (!isTerminal) {
          // Record the intermediate update as a progress note (optional)
          // but do NOT close the tool call.
          break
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
        break
      }
      case 'usage_update': {
        // ACP `usage_update` is quota telemetry, not token usage; ignore for
        // the token-usage field (the mirror records no token accounting it
        // does not actually have).
        break
      }
      default:
        break
    }
  }
}

/**
 * JSON round-trip an event payload before appending.
 *
 * `Session.append` validates that the event data is JSON-serializable
 * (via `JSON.stringify` → `JSON.parse`). The `create*Message` factories
 * return objects with branded/branded-like properties that survive
 * `JSON.stringify` but fail the internal snapshot check because they carry
 * `undefined` prototype-chain fields or symbol-keyed metadata. A plain
 * `JSON.parse(JSON.stringify(...))` produces a clean, serializable plain
 * object that always passes.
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
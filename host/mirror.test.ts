/**
 * Unit tests for the ACP session mirror.
 *
 * Verifies that a mirrored run produces a durable, inspectable child session:
 * correct header (origin: subagent + parentSession), a one-shot descriptor,
 * the projected prompt/assistant/tool events, and a well-formed turn bracket.
 *
 * Since DSH 0.3 the mirror is constructed through the session-data layer
 * (`sessionData.create` + `sessions.prepare` + the enter/announce publication
 * lifecycle), so the fakes below mirror that contract — closely enough to
 * catch the bugs this module has actually had:
 *
 * - `FakeSessionData` models the persistence handle's cursor contention: the
 *   live session/event listener writes every appended event to the handle
 *   (`liveCursor`), while `flush()` appends from the provider's own
 *   `storedCount`. A post-publication flush therefore trips `assertContiguous`
 *   ("append seq mismatch") exactly like the real jsonl handle — which is why
 *   `mirror.close()` must NOT flush (see the regression test below).
 *   `close()` drains the routed live buffer before releasing, like the real
 *   handle.
 * - `FakeSession.append` enforces the real JSON-serializability contract with
 *   a lossless round-trip check — the guard `serializable()` exists for.
 * - The store models real `enter` semantics: enter ADDS to the store and the
 *   detach disposer removes it (rollback on a failed announcement).
 *
 * Run with: `node --test --experimental-strip-types host/mirror.test.ts`
 *
 * @module dsh-subagent-antigravity/host/mirror.test
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { isDeepStrictEqual } from 'node:util'
import type { SessionEvent, SessionId, SessionStore } from '@deepseek-ai/dsh-session'
import type { SessionDataService } from '@deepseek-ai/dsh-session-data'
import { SessionMirror, type MirrorEffect } from './mirror.ts'

// ---------------------------------------------------------------------------
// Fakes for the DSH 0.3 session-data construction contract.
// ---------------------------------------------------------------------------

/** Shared operation log used for publication-ordering assertions. */
type Ops = string[]

/** Writable session data stand-in modelling the real handle lifecycle. */
class FakeSessionData {
  readonly header: { id: string; version: number; createdAt: number; [key: string]: unknown }
  /** Committed events (the real data's event log). */
  private readonly log: Array<{ type: string; data: unknown }> = []
  /** Events the live session/event listener has written to the handle. */
  private liveCursor = 0
  /** Events this provider's flush() has written to the handle. */
  private storedCount = 0
  /** flush() invocation count (a call may write nothing on an empty log). */
  flushCalls = 0
  /** Events actually written by flush() calls. */
  flushWrites = 0
  closed = false
  failFlush = false
  private readonly ops: Ops

  constructor(id: string, meta: Record<string, unknown>, ops: Ops) {
    this.ops = ops
    this.header = { id, version: 4, createdAt: Date.now(), ...meta }
  }

  /** The real Session.append delegates committed events to the data, and the
   *  persistence backend's session/event listener routes them live to the
   *  handle (advancing the handle cursor) once the session is published. */
  appendCommit(event: { type: string; data: unknown }): void {
    this.log.push(event)
    this.liveCursor++
  }

  async flush(): Promise<void> {
    this.flushCalls++
    this.ops.push('data.flush')
    if (this.failFlush) throw new Error('flush down')
    const suffix = this.log.length - this.storedCount
    if (suffix <= 0) return
    if (this.storedCount !== this.liveCursor) {
      // Models the real jsonl handle's assertContiguous: the live listener
      // already advanced the handle cursor past the provider's storedCount,
      // so a post-publication flush re-appends from the wrong seq.
      throw new Error(
        `append seq mismatch: flush batch starts at seq ${String(this.storedCount)}, handle cursor at ${String(this.liveCursor)}`,
      )
    }
    this.storedCount += suffix
    this.flushWrites += suffix
  }

  async close(): Promise<void> {
    // The real handle close drains the routed live buffer (durability), then
    // releases the lease. Idempotent.
    this.storedCount = this.liveCursor = this.log.length
    this.closed = true
    this.ops.push('data.close')
  }
}

/** Detached session stand-in: records appended events like the real log and
 *  enforces the real JSON-serializability contract on every append. */
class FakeSession {
  private readonly events: SessionEvent[] = []
  private seq = 0
  readonly header: FakeSessionData['header']
  private readonly boundData: FakeSessionData | undefined

  constructor(header: FakeSessionData['header'], boundData?: FakeSessionData) {
    this.header = header
    this.boundData = boundData
  }

  append(type: string, data: unknown, opts?: unknown): SessionEvent {
    // The real Session.append validates the payload is JSON-serializable —
    // the contract serializable() exists for. A lossless round-trip check
    // rejects payloads carrying undefined/symbol/function members.
    const roundTripped = JSON.parse(JSON.stringify(data ?? null))
    if (!isDeepStrictEqual(roundTripped, data ?? null)) {
      throw new Error(`session append rejected: payload for '${type}' is not losslessly JSON-serializable`)
    }
    const event = {
      type,
      data,
      seq: ++this.seq,
      time: Date.now(),
      ...(opts === undefined ? {} : { surfaceOp: (opts as { surfaceOp?: unknown }).surfaceOp }),
    } as unknown as SessionEvent
    this.events.push(event)
    this.boundData?.appendCommit({ type, data })
    return event
  }

  snapshotEvents(): readonly SessionEvent[] {
    return [...this.events]
  }
}

/** SessionStore stand-in with real enter/attach semantics: enter ADDS to the
 *  store; the detach disposer removes it (rollback on failed announcement). */
class FakeSessionStore {
  readonly sessions = new Map<string, FakeSession>()
  readonly entered: FakeSession[] = []
  readonly announced: FakeSession[] = []
  readonly ops: Ops
  failPrepare = false
  failAnnounce = false

  constructor(ops: Ops = []) {
    this.ops = ops
  }

  prepare(data: FakeSessionData, options: { mode: string }): FakeSession {
    this.ops.push('prepare')
    if (this.failPrepare) throw new Error('prepare down')
    assert.equal(options.mode, 'create', 'mirror must prepare fresh data in create mode')
    const id = String(data.header.id)
    if (this.sessions.has(id)) throw new Error(`duplicate id ${id}`)
    // The real prepare builds an unentered, detached Session; publication is
    // enter's job.
    return new FakeSession(data.header, data)
  }

  enter(session: FakeSession): () => void {
    this.ops.push('enter')
    const id = String(session.header.id)
    if (this.sessions.has(id)) throw new Error(`duplicate id ${id}`)
    this.sessions.set(id, session)
    this.entered.push(session)
    let detached = false
    return () => {
      if (detached) return
      detached = true
      this.sessions.delete(id)
      this.ops.push('detach')
    }
  }

  announce(session: FakeSession): void {
    this.ops.push('announce')
    if (this.failAnnounce) throw new Error('announce down')
    this.announced.push(session)
  }

  get(id: SessionId): FakeSession | undefined {
    return this.sessions.get(String(id))
  }

  list(): FakeSession[] {
    return [...this.sessions.values()]
  }

  /** Test-setup helper (NOT part of the SessionStore contract): seed a
   *  detached session directly, for plain/foreign logs the reader must skip. */
  seed(id: string, meta: Record<string, unknown>): FakeSession {
    const session = new FakeSession({ id, version: 4, createdAt: Date.now(), ...meta })
    this.sessions.set(id, session)
    return session
  }
}

/** SessionDataService stand-in: records create(id, meta) calls. */
class FakeSessionDataService {
  readonly created: Array<{ id: string; meta: Record<string, unknown>; data: FakeSessionData }> = []
  failCreate = false
  private readonly ops: Ops

  constructor(ops: Ops = []) {
    this.ops = ops
  }

  async create(id: SessionId, meta?: Record<string, unknown>): Promise<FakeSessionData> {
    this.ops.push('create')
    if (this.failCreate) throw new Error('sessionData down')
    const data = new FakeSessionData(String(id), meta ?? {}, this.ops)
    this.created.push({ id: String(id), meta: meta ?? {}, data })
    return data
  }
}

/** cordis effect stand-in: runs the effect body at registration (cordis
 *  semantics) and records the returned cleanup for teardown assertions. */
function makeEffect(ops: Ops): { effect: MirrorEffect; cleanups: Array<() => void> } {
  const cleanups: Array<() => void> = []
  const effect: MirrorEffect = (execute, label) => {
    ops.push(`effect:${label}`)
    cleanups.push(execute())
  }
  return { effect, cleanups }
}

const fakeLogger = {
  warn: () => {},
  error: () => {},
  info: () => {},
  debug: () => {},
} as never

const PARENT = 'parent-session' as unknown as SessionId

interface Harness {
  store: FakeSessionStore
  service: FakeSessionDataService
  ops: Ops
  cleanups: Array<() => void>
  mirror: SessionMirror
}

function makeHarness(): Harness {
  const ops: Ops = []
  const store = new FakeSessionStore(ops)
  const service = new FakeSessionDataService(ops)
  const { effect, cleanups } = makeEffect(ops)
  const mirror = new SessionMirror(
    store as unknown as SessionStore,
    fakeLogger,
    service as unknown as SessionDataService,
    effect,
  )
  return { store, service, ops, cleanups, mirror }
}

function eventTypes(store: FakeSessionStore, runId: string): string[] {
  const session = store.get(runId as unknown as SessionId)
  assert.ok(session, 'mirror session must exist')
  return (session.snapshotEvents() as readonly SessionEvent[]).map((event) => event.type)
}

function findEvent(session: FakeSession, type: string): SessionEvent | undefined {
  return (session.snapshotEvents() as readonly SessionEvent[]).find((e) => e.type === type)
}

describe('SessionMirror', () => {
  it('creates a session linked to its parent with origin subagent', async () => {
    const h = makeHarness()
    const ok = await h.mirror.open('run-1', {
      parentSessionId: PARENT,
      cwd: '/tmp/child',
      label: 'review-task',
      model: 'gemini-3-pro',
      prompt: 'do the thing',
    })
    assert.equal(ok, true)
    // The data service received the run id plus the storage metadata.
    assert.equal(h.service.created.length, 1)
    assert.equal(h.service.created[0]!.id, 'run-1')
    assert.deepEqual(h.service.created[0]!.meta, {
      cwd: '/tmp/child',
      parentSession: PARENT,
      origin: 'subagent',
    })
    // origin:'subagent' makes the subagents tab list the mirror as a child.
    const header = h.store.get('run-1' as unknown as SessionId)?.header
    assert.equal(header?.origin, 'subagent')
    assert.equal(header?.parentSession, PARENT)
    assert.equal(header?.cwd, '/tmp/child')
    // Publication order: create → prepare → flush → enter → announce. The
    // pre-publication flush writes nothing on the empty log (the live path
    // owns writes after publication).
    const publication = h.ops.filter((op) =>
      ['create', 'prepare', 'data.flush', 'enter', 'announce'].includes(op))
    assert.deepEqual(publication, ['create', 'prepare', 'data.flush', 'enter', 'announce'])
    const mirrorData = h.service.created[0]!.data
    assert.equal(mirrorData.flushCalls, 1, 'exactly one (pre-publication) flush')
    assert.equal(mirrorData.flushWrites, 0, 'the pre-publication flush writes nothing')
    assert.equal(mirrorData.closed, false, 'write handle still open')
  })

  it('projects prompt, tool activity, assistant text, and closes the turn', async () => {
    const h = makeHarness()
    await h.mirror.open('run-2', {
      parentSessionId: PARENT,
      cwd: '/tmp/child',
      model: 'gemini-3-pro',
      prompt: 'inspect the repo',
    })
    h.mirror.update('run-2', { sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'thinking... ' } })
    h.mirror.update('run-2', { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'hello ' } })
    h.mirror.update('run-2', { sessionUpdate: 'tool_call', toolCallId: 'tc-1', name: 'read_file', rawInput: { path: 'x' } })
    h.mirror.update('run-2', { sessionUpdate: 'tool_call_update', toolCallId: 'tc-1', status: 'completed', content: [{ type: 'text', text: 'file body' }] })
    h.mirror.update('run-2', { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'world' } })
    await h.mirror.close('run-2', { kind: 'completed' })

    const types = eventTypes(h.store, 'run-2')
    // Descriptor first, then the turn bracket with projected content. DSH 0.3
    // no longer appends `session/end-seed` for unseeded creation.
    assert.deepEqual(types, [
      'subagent/descriptor',
      'turn/start',
      'step/start',
      'user/message',
      'tool/call',
      'tool/result',
      'assistant/message',
      'step/end',
      'turn/end',
    ])

    const session = h.store.get('run-2' as unknown as SessionId)!
    const assistant = findEvent(session, 'assistant/message')
    assert.ok(assistant)
    const data = (assistant as unknown as { data: { message: { content: Array<{ type: string; text: string }> } } }).data
    const text = data.message.content.find((b) => b.type === 'text')?.text
    assert.equal(text, 'hello world')
    const reasoning = data.message.content.find((b) => b.type === 'reasoning')?.text
    assert.equal(reasoning, 'thinking...')

    const toolCall = findEvent(session, 'tool/call')
    assert.ok(toolCall)
    const callData = (toolCall as unknown as { data: { name: string; arguments: string } }).data
    assert.equal(callData.name, 'read_file')
    assert.equal(callData.arguments, JSON.stringify({ path: 'x' }))

    const turnEnd = findEvent(session, 'turn/end')
    assert.ok(turnEnd)
    assert.equal((turnEnd as unknown as { data: { reason: { kind: string } } }).data.reason.kind, 'completed')

    // The write handle was released at run end (the handle's close drains the
    // routed live buffer); the mirror never flushes post-publication.
    const mirrorData = h.service.created[0]!.data
    assert.equal(mirrorData.flushCalls, 1, 'no post-publication flush')
    assert.equal(mirrorData.flushWrites, 0, 'the live listener owns the writes')
    assert.equal(mirrorData.closed, true, 'write handle released at run end')
  })

  it('closes a left-open tool call as an error on close', async () => {
    const h = makeHarness()
    await h.mirror.open('run-3', { parentSessionId: PARENT, cwd: '/tmp/child', model: '', prompt: 'p' })
    h.mirror.update('run-3', { sessionUpdate: 'tool_call', toolCallId: 'tc-x', name: 'shell' })
    // No tool_call_update arrives — close must synthesize an error result.
    await h.mirror.close('run-3', { kind: 'error', message: 'boom', code: 'x' })

    const session = h.store.get('run-3' as unknown as SessionId)!
    const toolResult = findEvent(session, 'tool/result')
    assert.ok(toolResult)
    const rd = (toolResult as unknown as { data: { message: { isError?: boolean }; error?: { code: string } } }).data
    assert.equal(rd.message.isError, true)
    assert.equal(rd.error?.code, 'no-result')
    const turnEnd = findEvent(session, 'turn/end')
    assert.equal((turnEnd as unknown as { data: { reason: { kind: string } } }).data.reason.kind, 'error')
  })

  it('is best-effort: a data-service create failure returns false and never throws', async () => {
    const h = makeHarness()
    h.service.failCreate = true
    const ok = await h.mirror.open('run-4', { parentSessionId: PARENT, cwd: '/tmp/child', model: '', prompt: 'p' })
    assert.equal(ok, false)
    assert.equal(h.store.sessions.size, 0, 'no session may be prepared')
    // Updates and close on a non-opened run are silent no-ops.
    h.mirror.update('run-4', { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'x' } })
    await h.mirror.close('run-4', { kind: 'completed' })
  })

  it('is best-effort: a prepare failure closes the data and returns false', async () => {
    const h = makeHarness()
    h.store.failPrepare = true
    const ok = await h.mirror.open('run-4b', { parentSessionId: PARENT, cwd: '/tmp/child', model: '', prompt: 'p' })
    assert.equal(ok, false)
    assert.equal(h.service.created[0]!.data.closed, true, 'created data must be released')
  })

  it('is best-effort: a publication flush failure closes the data and returns false', async () => {
    const h = makeHarness()
    // failFlush must be set on the data BEFORE open's pre-publication flush —
    // wrap the service's create (the original create records the entry).
    const originalCreate = h.service.create.bind(h.service)
    h.service.create = async (id, meta) => {
      const data = await originalCreate(id, meta)
      data.failFlush = true
      return data
    }
    const ok = await h.mirror.open('run-4d', { parentSessionId: PARENT, cwd: '/tmp/child', model: '', prompt: 'p' })
    assert.equal(ok, false)
    assert.equal(h.store.sessions.size, 0, 'nothing entered the store')
    assert.equal(h.service.created[0]!.data.closed, true, 'the created data was released')
  })

  it('is best-effort: a failed announcement detaches and closes before returning false', async () => {
    const h = makeHarness()
    h.store.failAnnounce = true
    const ok = await h.mirror.open('run-4c', { parentSessionId: PARENT, cwd: '/tmp/child', model: '', prompt: 'p' })
    assert.equal(ok, false)
    assert.ok(h.ops.includes('detach'), 'the failed attach must roll back')
    assert.equal(h.service.created[0]!.data.closed, true, 'data must be released')
    // Real store semantics: the rollback removes the entered session again.
    assert.equal(h.store.sessions.size, 0, 'the rolled-back session must be removed')
  })

  it('ignores updates after close (idempotent close)', async () => {
    const h = makeHarness()
    await h.mirror.open('run-5', { parentSessionId: PARENT, cwd: '/tmp/child', model: '', prompt: 'p' })
    await h.mirror.close('run-5', { kind: 'completed' })
    const session = h.store.get('run-5' as unknown as SessionId)!
    const before = (session.snapshotEvents() as readonly SessionEvent[]).length
    h.mirror.update('run-5', { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'late' } })
    await h.mirror.close('run-5', { kind: 'completed' })
    assert.equal((h.store.get('run-5' as unknown as SessionId)!.snapshotEvents() as readonly SessionEvent[]).length, before)
  })

  it('releases the write handle at run end; the handle close drains durability', async () => {
    const h = makeHarness()
    await h.mirror.open('run-6', { parentSessionId: PARENT, cwd: '/tmp/child', model: '', prompt: 'persist me' })
    const mirrorData = h.service.created[0]!.data
    assert.equal(mirrorData.closed, false, 'handle open while the run is live')

    h.mirror.update('run-6', { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'hi' } })
    await h.mirror.close('run-6', { kind: 'completed' })

    // Persistence is the session-data backend's job: its live session/event
    // listener routes every appended event to the handle, and the handle's
    // close() drains the routed buffer before releasing the lease. The mirror
    // must NOT flush post-publication (that collides with the live cursor).
    assert.equal(mirrorData.flushCalls, 1, 'only the pre-publication flush')
    assert.equal(mirrorData.flushWrites, 0, 'the live listener owns the writes')
    assert.equal(mirrorData.closed, true, 'handle released after close()')
  })

  it('REGRESSION: a post-publication flush collides with the live handle cursor', async () => {
    // Phase-3 review finding: mirror.close() once flushed the data after
    // publication. The live listener had already advanced the handle cursor,
    // so the flush re-appended from seq 0, tripped assertContiguous, threw —
    // and (sharing one try block with close()) SKIPPED the handle release,
    // leaking a write lease per delegation. The fake models that collision;
    // this test pins the contract the mirror must respect.
    const h = makeHarness()
    await h.mirror.open('run-8', { parentSessionId: PARENT, cwd: '/tmp/child', model: '', prompt: 'p' })
    h.mirror.update('run-8', { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'x' } })
    const mirrorData = h.service.created[0]!.data
    await assert.rejects(() => mirrorData.flush(), /append seq mismatch/,
      'a post-publication flush must collide with the live cursor')
    // The mirror's own close path still releases cleanly afterwards.
    await h.mirror.close('run-8', { kind: 'completed' })
    assert.equal(mirrorData.closed, true, 'close() releases the handle despite the collision')
  })

  it('effect disposer detaches and closes at fiber teardown', async () => {
    const h = makeHarness()
    await h.mirror.open('run-7', { parentSessionId: PARENT, cwd: '/tmp/child', model: '', prompt: 'p' })
    assert.equal(h.cleanups.length, 1, 'exactly one publication effect')
    // Fiber teardown runs the effect disposer: detach + (idempotent) close.
    for (const cleanup of h.cleanups) cleanup()
    assert.ok(h.ops.includes('detach'), 'teardown must detach the session')
    assert.equal(h.store.sessions.size, 0, 'teardown detaches the session from the store')
    assert.equal(h.service.created[0]!.data.closed, true, 'teardown must close the data')
    // A second dispose is a no-op (cordis disposers are idempotent).
    for (const cleanup of h.cleanups) cleanup()
    assert.equal(h.ops.filter((op) => op === 'detach').length, 1, 'detach must not repeat')
  })
})

// ---------------------------------------------------------------------------
// Regression tests for the round-2 review fixes (I2, I8).
// ---------------------------------------------------------------------------

describe('SessionMirror tool_call_update semantics (I2 regression)', () => {
  it('keeps the tool call open on a status-less update (not terminal)', async () => {
    const h = makeHarness()
    await h.mirror.open('run-r1', { parentSessionId: PARENT, cwd: '/tmp/child', model: '', prompt: 'p' })
    h.mirror.update('run-r1', { sessionUpdate: 'tool_call', toolCallId: 'tc-1', name: 'read_file' })
    // Status-less update: intermediate progress, must NOT close the call.
    h.mirror.update('run-r1', { sessionUpdate: 'tool_call_update', toolCallId: 'tc-1', content: [{ type: 'text', text: 'partial' }] })
    // Now the terminal update closes it.
    h.mirror.update('run-r1', { sessionUpdate: 'tool_call_update', toolCallId: 'tc-1', status: 'completed', content: [{ type: 'text', text: 'done' }] })
    await h.mirror.close('run-r1', { kind: 'completed' })

    const session = h.store.get('run-r1' as unknown as SessionId)!
    const results = (session.snapshotEvents() as readonly SessionEvent[]).filter((e) => e.type === 'tool/result')
    // Exactly ONE tool/result: the status-less update did not close it.
    assert.equal(results.length, 1)
  })

  it('treats cancelled/canceled as terminal error results', async () => {
    const h = makeHarness()
    await h.mirror.open('run-r2', { parentSessionId: PARENT, cwd: '/tmp/child', model: '', prompt: 'p' })
    h.mirror.update('run-r2', { sessionUpdate: 'tool_call', toolCallId: 'tc-2', name: 'shell' })
    h.mirror.update('run-r2', { sessionUpdate: 'tool_call_update', toolCallId: 'tc-2', status: 'cancelled' })
    await h.mirror.close('run-r2', { kind: 'completed' })

    const session = h.store.get('run-r2' as unknown as SessionId)!
    const toolResult = findEvent(session, 'tool/result')
    assert.ok(toolResult)
    const rd = (toolResult as unknown as { data: { message: { isError?: boolean } } }).data
    assert.equal(rd.message.isError, true)
  })

  it('extracts nested content blocks and rawOutput in toolResultText', async () => {
    const h = makeHarness()
    await h.mirror.open('run-r3', { parentSessionId: PARENT, cwd: '/tmp/child', model: '', prompt: 'p' })
    h.mirror.update('run-r3', { sessionUpdate: 'tool_call', toolCallId: 'tc-3', name: 'x' })
    // Nested ACP content form: {type:'content', content:{type:'text', text:'...'}}
    h.mirror.update('run-r3', {
      sessionUpdate: 'tool_call_update', toolCallId: 'tc-3', status: 'completed',
      content: [{ type: 'content', content: { type: 'text', text: 'nested result' } }],
    })
    await h.mirror.close('run-r3', { kind: 'completed' })

    const session = h.store.get('run-r3' as unknown as SessionId)!
    const toolResult = findEvent(session, 'tool/result')
    const rd = (toolResult as unknown as { data: { message: { content: Array<{ type: string; text: string }> } } }).data
    const text = rd.message.content.find((b) => b.type === 'text')?.text
    assert.equal(text, 'nested result')
  })

  it('caps accumulated mirror text at MAX_MIRROR_CHARS', async () => {
    const h = makeHarness()
    await h.mirror.open('run-r4', { parentSessionId: PARENT, cwd: '/tmp/child', model: '', prompt: 'p' })
    // Feed more than the 16 MiB cap in chunks.
    const chunk = 'x'.repeat(1024 * 1024) // 1 MiB
    for (let i = 0; i < 20; i++) {
      h.mirror.update('run-r4', { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: chunk } })
    }
    await h.mirror.close('run-r4', { kind: 'completed' })

    const session = h.store.get('run-r4' as unknown as SessionId)!
    const assistant = findEvent(session, 'assistant/message')
    assert.ok(assistant)
    const data = (assistant as unknown as { data: { message: { content: Array<{ type: string; text: string }> } } }).data
    const text = data.message.content.find((b) => b.type === 'text')?.text ?? ''
    // The accumulated text must be capped near 16 MiB, not 20 MiB.
    assert.ok(text.length <= 16 * 1024 * 1024, `text length ${text.length} exceeds cap`)
    assert.ok(text.length > 15 * 1024 * 1024, `text length ${text.length} suspiciously small`)
  })
})

// ---------------------------------------------------------------------------
// Live-change notifications (the mirrorEvents push channel's host side).
// ---------------------------------------------------------------------------

/** Harness whose SessionMirror records every onChange(parentSessionId) wake. */
function makeChangeHarness(): Harness & { changes: string[] } {
  const ops: Ops = []
  const store = new FakeSessionStore(ops)
  const service = new FakeSessionDataService(ops)
  const { effect, cleanups } = makeEffect(ops)
  const changes: string[] = []
  const mirror = new SessionMirror(
    store as unknown as SessionStore,
    fakeLogger,
    service as unknown as SessionDataService,
    effect,
    (parentSessionId: string) => { changes.push(parentSessionId) },
  )
  return { store, service, ops, cleanups, mirror, changes }
}

describe('SessionMirror change notifications', () => {
  it('notifies the parent session once when a run opens', async () => {
    const h = makeChangeHarness()
    const ok = await h.mirror.open('run-n1', { parentSessionId: PARENT, cwd: '/tmp/child', model: 'm', prompt: 'p' })
    assert.equal(ok, true)
    assert.deepEqual(h.changes, [String(PARENT)])
  })

  it('notifies on appended steps (tool call, terminal result) but stays silent on streamed chunks', async () => {
    const h = makeChangeHarness()
    await h.mirror.open('run-n2', { parentSessionId: PARENT, cwd: '/tmp/child', model: 'm', prompt: 'p' })
    assert.equal(h.changes.length, 1, 'the open wake is the only one so far')
    // Streamed text/reasoning chunks accumulate in memory; the folded view
    // does not change until close, so they must NOT wake subscribers.
    h.mirror.update('run-n2', { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'hello' } })
    h.mirror.update('run-n2', { sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'hmm' } })
    h.mirror.update('run-n2', { sessionUpdate: 'usage_update' })
    assert.equal(h.changes.length, 1, 'silent folds must not notify')
    // A tool call appends an event: one wake.
    h.mirror.update('run-n2', { sessionUpdate: 'tool_call', toolCallId: 'tc-n', name: 'read_file' })
    assert.equal(h.changes.length, 2)
    // A status-less update keeps the call open (no append): still silent.
    h.mirror.update('run-n2', { sessionUpdate: 'tool_call_update', toolCallId: 'tc-n', content: [{ type: 'text', text: 'partial' }] })
    assert.equal(h.changes.length, 2, 'a non-terminal update appends nothing')
    // The terminal update appends the tool result: one wake.
    h.mirror.update('run-n2', { sessionUpdate: 'tool_call_update', toolCallId: 'tc-n', status: 'completed', content: [{ type: 'text', text: 'done' }] })
    assert.equal(h.changes.length, 3)
    // Close appends the assistant message + turn bracket: one final wake.
    await h.mirror.close('run-n2', { kind: 'completed' })
    assert.equal(h.changes.length, 4)
    assert.ok(h.changes.every((parent) => parent === String(PARENT)), 'every wake names the parent session')
  })

  it('notifies once on close even when the run had no other activity', async () => {
    const h = makeChangeHarness()
    await h.mirror.open('run-n3', { parentSessionId: PARENT, cwd: '/tmp/child', model: '', prompt: 'p' })
    await h.mirror.close('run-n3', { kind: 'aborted' })
    assert.deepEqual(h.changes, [String(PARENT), String(PARENT)])
  })

  it('contains a throwing onChange: the delegation path never sees it', async () => {
    const ops: Ops = []
    const store = new FakeSessionStore(ops)
    const service = new FakeSessionDataService(ops)
    const { effect } = makeEffect(ops)
    const mirror = new SessionMirror(
      store as unknown as SessionStore,
      fakeLogger,
      service as unknown as SessionDataService,
      effect,
      () => { throw new Error('broken notifier') },
    )
    // open() must still succeed and return true despite the throwing seam.
    const ok = await mirror.open('run-n4', { parentSessionId: PARENT, cwd: '/tmp/child', model: '', prompt: 'p' })
    assert.equal(ok, true)
    mirror.update('run-n4', { sessionUpdate: 'tool_call', toolCallId: 'tc-x', name: 'x' })
    await mirror.close('run-n4', { kind: 'completed' })
  })
})

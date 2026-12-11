/**
 * Unit tests for the ACP session mirror.
 *
 * Verifies that a mirrored run produces a durable, inspectable child session:
 * correct header (origin: subagent + parentSession), a one-shot descriptor,
 * the projected prompt/assistant/tool events, and a well-formed turn bracket.
 *
 * Run with: `node --test --experimental-strip-types host/mirror.test.ts`
 *
 * @module dsh-subagent-antigravity/host/mirror.test
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { Session } from '@deepseek-ai/dsh-session'
import type { SessionEvent, SessionId, SessionStore } from '@deepseek-ai/dsh-session'
import { SessionMirror } from './mirror.ts'

// ---------------------------------------------------------------------------
// A minimal in-memory SessionStore fake backed by detached Sessions. The real
// store requires a full cordis Context; the mirror only uses `create(id, opts)`
// and the returned Session's `append`/`snapshotEvents`/`header`, so a detached
// Session is a faithful stand-in for asserting the projected log.
// ---------------------------------------------------------------------------

class FakeSessionStore {
  readonly sessions = new Map<SessionId, Session>()

  create(id?: SessionId, options?: { meta?: { cwd?: string; parentSession?: SessionId; origin?: 'subagent' } }): Session {
    const sessionId = (id ?? `session-${this.sessions.size + 1}`) as SessionId
    const session = Session.create(sessionId, [], {
      version: 4 as never,
      id: sessionId,
      createdAt: Date.now(),
      isSeeded: false,
      ...(options?.meta?.cwd === undefined ? {} : { cwd: options.meta.cwd }),
      ...(options?.meta?.parentSession === undefined ? {} : { parentSession: options.meta.parentSession }),
      ...(options?.meta?.origin === undefined ? {} : { origin: options.meta.origin }),
    })
    this.sessions.set(sessionId, session)
    return session
  }

  get(id: SessionId): Session | undefined {
    return this.sessions.get(id)
  }
}

/** Minimal SessionHandle fake that records appended events. */
class FakeSessionHandle {
  readonly appended: SessionEvent[][] = []
  closed = false

  async append(events: readonly SessionEvent[]): Promise<void> {
    this.appended.push([...events])
  }

  async close(): Promise<void> {
    this.closed = true
  }
}

/** Minimal SessionPersistence fake that creates FakeSessionHandles. */
class FakePersistence {
  readonly handles: FakeSessionHandle[] = []
  failCreate = false

  async create(): Promise<FakeSessionHandle> {
    if (this.failCreate) throw new Error('persistence down')
    const handle = new FakeSessionHandle()
    this.handles.push(handle)
    return handle as never
  }
}

const fakeLogger = {
  warn: () => {},
  error: () => {},
  info: () => {},
  debug: () => {},
} as never

const PARENT = 'parent-session' as unknown as SessionId

function eventTypes(store: FakeSessionStore, runId: string): string[] {
  const session = store.get(runId as unknown as SessionId)
  assert.ok(session, 'mirror session must exist')
  // snapshotEvents() is the public read API; `log` is the internal array.
  return (session.snapshotEvents() as readonly SessionEvent[]).map((event) => event.type)
}

function findEvent(session: Session, type: string): SessionEvent | undefined {
  return (session.snapshotEvents() as readonly SessionEvent[]).find((e) => e.type === type)
}

describe('SessionMirror', () => {
  it('creates a session linked to its parent with origin subagent', async () => {
    const store = new FakeSessionStore()
    const mirror = new SessionMirror(store as unknown as SessionStore, fakeLogger)
    const ok = await mirror.open('run-1', {
      parentSessionId: PARENT,
      cwd: '/tmp/child',
      label: 'review-task',
      model: 'gemini-3-pro',
      prompt: 'do the thing',
    })
    assert.equal(ok, true)
    const header = store.get('run-1' as unknown as SessionId)?.header
    // origin:'subagent' makes the subagents tab list the mirror as a child.
    assert.equal(header?.origin, 'subagent')
    assert.equal(header?.parentSession, PARENT)
    assert.equal(header?.cwd, '/tmp/child')
  })

  it('projects prompt, tool activity, assistant text, and closes the turn', async () => {
    const store = new FakeSessionStore()
    const mirror = new SessionMirror(store as unknown as SessionStore, fakeLogger)
    await mirror.open('run-2', {
      parentSessionId: PARENT,
      cwd: '/tmp/child',
      model: 'gemini-3-pro',
      prompt: 'inspect the repo',
    })
    mirror.update('run-2', { sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'thinking... ' } })
    mirror.update('run-2', { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'hello ' } })
    mirror.update('run-2', { sessionUpdate: 'tool_call', toolCallId: 'tc-1', name: 'read_file', rawInput: { path: 'x' } })
    mirror.update('run-2', { sessionUpdate: 'tool_call_update', toolCallId: 'tc-1', status: 'completed', content: [{ type: 'text', text: 'file body' }] })
    mirror.update('run-2', { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'world' } })
    await mirror.close('run-2', { kind: 'completed' })

    const types = eventTypes(store, 'run-2')
    // Descriptor first, then the turn bracket with projected content.
    assert.deepEqual(types, [
      'session/end-seed',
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

    const session = store.get('run-2' as unknown as SessionId)!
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
  })

  it('closes a left-open tool call as an error on close', async () => {
    const store = new FakeSessionStore()
    const mirror = new SessionMirror(store as unknown as SessionStore, fakeLogger)
    await mirror.open('run-3', { parentSessionId: PARENT, cwd: '/tmp/child', model: '', prompt: 'p' })
    mirror.update('run-3', { sessionUpdate: 'tool_call', toolCallId: 'tc-x', name: 'shell' })
    // No tool_call_update arrives — close must synthesize an error result.
    await mirror.close('run-3', { kind: 'error', message: 'boom', code: 'x' })

    const session = store.get('run-3' as unknown as SessionId)!
    const toolResult = findEvent(session, 'tool/result')
    assert.ok(toolResult)
    const rd = (toolResult as unknown as { data: { message: { isError?: boolean }; error?: { code: string } } }).data
    assert.equal(rd.message.isError, true)
    assert.equal(rd.error?.code, 'no-result')
    const turnEnd = findEvent(session, 'turn/end')
    assert.equal((turnEnd as unknown as { data: { reason: { kind: string } } }).data.reason.kind, 'error')
  })

  it('is best-effort: a create failure returns false and never throws', async () => {
    const brokenStore = {
      create: () => {
        throw new Error('store down')
      },
    } as unknown as SessionStore
    const mirror = new SessionMirror(brokenStore, fakeLogger)
    const ok = await mirror.open('run-4', { parentSessionId: PARENT, cwd: '/tmp/child', model: '', prompt: 'p' })
    assert.equal(ok, false)
    // Updates and close on a non-opened run are silent no-ops.
    mirror.update('run-4', { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'x' } })
    await mirror.close('run-4', { kind: 'completed' })
  })

  it('ignores updates after close (idempotent close)', async () => {
    const store = new FakeSessionStore()
    const mirror = new SessionMirror(store as unknown as SessionStore, fakeLogger)
    await mirror.open('run-5', { parentSessionId: PARENT, cwd: '/tmp/child', model: '', prompt: 'p' })
    await mirror.close('run-5', { kind: 'completed' })
    const session = store.get('run-5' as unknown as SessionId)!
    const before = (session.snapshotEvents() as readonly SessionEvent[]).length
    mirror.update('run-5', { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'late' } })
    await mirror.close('run-5', { kind: 'completed' })
    assert.equal((store.get('run-5' as unknown as SessionId)!.snapshotEvents() as readonly SessionEvent[]).length, before)
  })

  it('persists events to the durable handle when persistence is available', async () => {
    const store = new FakeSessionStore()
    const persistence = new FakePersistence()
    const mirror = new SessionMirror(store as unknown as SessionStore, fakeLogger, persistence as never)
    await mirror.open('run-6', { parentSessionId: PARENT, cwd: '/tmp/child', model: '', prompt: 'persist me' })
    assert.equal(persistence.handles.length, 1, 'persistence handle must be created')
    assert.equal(persistence.handles[0]!.closed, false, 'handle must still be open')

    mirror.update('run-6', { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'hi' } })
    await mirror.close('run-6', { kind: 'completed' })

    // The handle should have been closed (flush + release ownership).
    assert.equal(persistence.handles[0]!.closed, true, 'handle must be closed after close()')
    // Events were appended in batches: initial suffix + update suffix + close suffix.
    const totalAppended = persistence.handles[0]!.appended.flat()
    assert.ok(totalAppended.length > 0, 'events must have been persisted')
    const types = totalAppended.map(e => e.type)
    assert.ok(types.includes('subagent/descriptor'), 'descriptor must be persisted')
    assert.ok(types.includes('turn/end'), 'turn/end must be persisted')
  })

  it('degrades gracefully when persistence.create fails', async () => {
    const store = new FakeSessionStore()
    const persistence = new FakePersistence()
    persistence.failCreate = true
    const mirror = new SessionMirror(store as unknown as SessionStore, fakeLogger, persistence as never)
    const ok = await mirror.open('run-7', { parentSessionId: PARENT, cwd: '/tmp/child', model: '', prompt: 'no persist' })
    // Mirror still works in-memory even though persistence failed.
    assert.equal(ok, true)
    mirror.update('run-7', { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'still works' } })
    await mirror.close('run-7', { kind: 'completed' })
    // The session log is intact.
    const types = eventTypes(store, 'run-7')
    assert.ok(types.includes('turn/end'))
  })
})

// ---------------------------------------------------------------------------
// Regression tests for the round-2 review fixes (I2, I8).
// ---------------------------------------------------------------------------

describe('SessionMirror tool_call_update semantics (I2 regression)', () => {
  it('keeps the tool call open on a status-less update (not terminal)', async () => {
    const store = new FakeSessionStore()
    const mirror = new SessionMirror(store as unknown as SessionStore, fakeLogger)
    await mirror.open('run-r1', { parentSessionId: PARENT, cwd: '/tmp/child', model: '', prompt: 'p' })
    mirror.update('run-r1', { sessionUpdate: 'tool_call', toolCallId: 'tc-1', name: 'read_file' })
    // Status-less update: intermediate progress, must NOT close the call.
    mirror.update('run-r1', { sessionUpdate: 'tool_call_update', toolCallId: 'tc-1', content: [{ type: 'text', text: 'partial' }] })
    // Now the terminal update closes it.
    mirror.update('run-r1', { sessionUpdate: 'tool_call_update', toolCallId: 'tc-1', status: 'completed', content: [{ type: 'text', text: 'done' }] })
    await mirror.close('run-r1', { kind: 'completed' })

    const session = store.get('run-r1' as unknown as SessionId)!
    const results = (session.snapshotEvents() as readonly SessionEvent[]).filter((e) => e.type === 'tool/result')
    // Exactly ONE tool/result: the status-less update did not close it.
    assert.equal(results.length, 1)
  })

  it('treats cancelled/canceled as terminal error results', async () => {
    const store = new FakeSessionStore()
    const mirror = new SessionMirror(store as unknown as SessionStore, fakeLogger)
    await mirror.open('run-r2', { parentSessionId: PARENT, cwd: '/tmp/child', model: '', prompt: 'p' })
    mirror.update('run-r2', { sessionUpdate: 'tool_call', toolCallId: 'tc-2', name: 'shell' })
    mirror.update('run-r2', { sessionUpdate: 'tool_call_update', toolCallId: 'tc-2', status: 'cancelled' })
    await mirror.close('run-r2', { kind: 'completed' })

    const session = store.get('run-r2' as unknown as SessionId)!
    const toolResult = findEvent(session, 'tool/result')
    assert.ok(toolResult)
    const rd = (toolResult as unknown as { data: { message: { isError?: boolean } } }).data
    assert.equal(rd.message.isError, true)
  })

  it('extracts nested content blocks and rawOutput in toolResultText', async () => {
    const store = new FakeSessionStore()
    const mirror = new SessionMirror(store as unknown as SessionStore, fakeLogger)
    await mirror.open('run-r3', { parentSessionId: PARENT, cwd: '/tmp/child', model: '', prompt: 'p' })
    mirror.update('run-r3', { sessionUpdate: 'tool_call', toolCallId: 'tc-3', name: 'x' })
    // Nested ACP content form: {type:'content', content:{type:'text', text:'...'}}
    mirror.update('run-r3', {
      sessionUpdate: 'tool_call_update', toolCallId: 'tc-3', status: 'completed',
      content: [{ type: 'content', content: { type: 'text', text: 'nested result' } }],
    })
    await mirror.close('run-r3', { kind: 'completed' })

    const session = store.get('run-r3' as unknown as SessionId)!
    const toolResult = findEvent(session, 'tool/result')
    const rd = (toolResult as unknown as { data: { message: { content: Array<{ type: string; text: string }> } } }).data
    const text = rd.message.content.find((b) => b.type === 'text')?.text
    assert.equal(text, 'nested result')
  })

  it('caps accumulated mirror text at MAX_MIRROR_CHARS', async () => {
    const store = new FakeSessionStore()
    const mirror = new SessionMirror(store as unknown as SessionStore, fakeLogger)
    await mirror.open('run-r4', { parentSessionId: PARENT, cwd: '/tmp/child', model: '', prompt: 'p' })
    // Feed more than the 16 MiB cap in chunks.
    const chunk = 'x'.repeat(1024 * 1024) // 1 MiB
    for (let i = 0; i < 20; i++) {
      mirror.update('run-r4', { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: chunk } })
    }
    await mirror.close('run-r4', { kind: 'completed' })

    const session = store.get('run-r4' as unknown as SessionId)!
    const assistant = findEvent(session, 'assistant/message')
    assert.ok(assistant)
    const data = (assistant as unknown as { data: { message: { content: Array<{ type: string; text: string }> } } }).data
    const text = data.message.content.find((b) => b.type === 'text')?.text ?? ''
    // The accumulated text must be capped near 16 MiB, not 20 MiB.
    assert.ok(text.length <= 16 * 1024 * 1024, `text length ${text.length} exceeds cap`)
    assert.ok(text.length > 15 * 1024 * 1024, `text length ${text.length} suspiciously small`)
  })
})

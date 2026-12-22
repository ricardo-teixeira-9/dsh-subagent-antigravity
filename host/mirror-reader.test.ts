/**
 * Unit tests for the ACP mirror reader (host/mirror-reader.ts).
 *
 * Verifies that `listMirrorRuns` and `readMirrorRun` fold a mirrored run into
 * the compact step list the panel renders: prompt, tool calls, results,
 * answer, outcome; that non-mirror sessions are skipped; and that the
 * descriptor provider marker is the honest filter.
 *
 * Since DSH 0.3 the mirror is constructed through the session-data layer, so
 * the live-run builder below wires the same fakes as mirror.test.ts (the
 * session-data construction contract); the cold-path tests are unaffected and
 * still drive the on-disk artifact pipeline directly.
 *
 * Run with: `node --test --experimental-strip-types host/mirror-reader.test.ts`
 *
 * @module dsh-subagent-antigravity/host/mirror-reader.test
 */

import { beforeEach, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { isDeepStrictEqual } from 'node:util'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { zstdCompress, zstdCompressSync } from 'node:zlib'
import type { SessionEvent, SessionId, SessionStore } from '@deepseek-ai/dsh-session'
import type { SessionDataService } from '@deepseek-ai/dsh-session-data'
import type { SessionQueryEngine } from '@deepseek-ai/dsh-session-query'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import { SessionMirror, type MirrorEffect } from './mirror.ts'
import { clearMirrorRunCache, listMirrorRuns, readMirrorRun, MIRROR_PROVIDER } from './mirror-reader.ts'

// The cold-run cache is module state; every test starts from an empty cache
// so no case can observe another case's memoized folds.
beforeEach(() => { clearMirrorRunCache() })

// ---------------------------------------------------------------------------
// Fakes for the DSH 0.3 session-data construction contract (same shapes as
// mirror.test.ts). The reader only uses `list`/`get` plus each session's
// `header`/`snapshotEvents`, so these stand-ins are faithful; the data fake
// additionally models the handle cursor contention (live listener vs. flush)
// so the mirror's lifecycle is exercised under the real contract.
// ---------------------------------------------------------------------------

type Ops = string[]

class FakeSessionData {
  readonly header: { id: string; version: number; createdAt: number; [key: string]: unknown }
  private readonly log: Array<{ type: string; data: unknown }> = []
  private liveCursor = 0
  private storedCount = 0
  flushCalls = 0
  flushWrites = 0
  closed = false
  failFlush = false
  private readonly ops: Ops

  constructor(id: string, meta: Record<string, unknown>, ops: Ops) {
    this.ops = ops
    this.header = { id, version: 4, createdAt: Date.now(), ...meta }
  }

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
      throw new Error(
        `append seq mismatch: flush batch starts at seq ${String(this.storedCount)}, handle cursor at ${String(this.liveCursor)}`,
      )
    }
    this.storedCount += suffix
    this.flushWrites += suffix
  }

  async close(): Promise<void> {
    this.storedCount = this.liveCursor = this.log.length
    this.closed = true
    this.ops.push('data.close')
  }
}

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
    // The real Session.append validates JSON-serializability (the contract
    // serializable() exists for): a lossless round-trip check.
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

class FakeSessionStore {
  readonly sessions = new Map<string, FakeSession>()
  readonly ops: Ops
  failPrepare = false
  failAnnounce = false

  constructor(ops: Ops = []) {
    this.ops = ops
  }

  prepare(data: FakeSessionData, options: { mode: string }): FakeSession {
    this.ops.push('prepare')
    if (this.failPrepare) throw new Error('prepare down')
    assert.equal(options.mode, 'create')
    const id = String(data.header.id)
    if (this.sessions.has(id)) throw new Error(`duplicate id ${id}`)
    return new FakeSession(data.header, data)
  }

  enter(session: FakeSession): () => void {
    this.ops.push('enter')
    const id = String(session.header.id)
    if (this.sessions.has(id)) throw new Error(`duplicate id ${id}`)
    this.sessions.set(id, session)
    let detached = false
    return () => {
      if (detached) return
      detached = true
      this.sessions.delete(id)
      this.ops.push('detach')
    }
  }

  announce(): void {
    this.ops.push('announce')
    if (this.failAnnounce) throw new Error('announce down')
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

function makeEffect(ops: Ops): MirrorEffect {
  return (execute) => {
    ops.push('effect')
    execute()
  }
}

const fakeLogger = {
  warn: () => {},
  error: () => {},
  info: () => {},
  debug: () => {},
} as never

const PARENT = 'parent-session' as unknown as SessionId

/** Build a mirrored run through the real SessionMirror + the fakes above,
 *  returning the store the reader then folds. */
async function buildRun(
  runId: string,
  opts: { label?: string; model?: string; prompt: string },
  store: FakeSessionStore = new FakeSessionStore(),
): Promise<FakeSessionStore> {
  const ops: Ops = []
  const service = new FakeSessionDataService(ops)
  const mirror = new SessionMirror(
    store as unknown as SessionStore,
    fakeLogger,
    service as unknown as SessionDataService,
    makeEffect(ops),
  )
  await mirror.open(runId, {
    parentSessionId: PARENT,
    cwd: '/tmp/child',
    ...(opts.label === undefined ? {} : { label: opts.label }),
    model: opts.model ?? 'gemini-3-pro',
    prompt: opts.prompt,
  })
  mirror.update(runId, { sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'thinking... ' } })
  mirror.update(runId, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'hello ' } })
  mirror.update(runId, { sessionUpdate: 'tool_call', toolCallId: 'tc-1', name: 'read_file', rawInput: { path: 'x' } })
  mirror.update(runId, { sessionUpdate: 'tool_call_update', toolCallId: 'tc-1', status: 'completed', content: [{ type: 'text', text: 'file body' }] })
  mirror.update(runId, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'world' } })
  await mirror.close(runId, { kind: 'completed' })
  return store
}

/** Build a minimal ACP mirror event log as JSONL lines. */
function mirrorLogLines(opts: { runId: string; parent: string; prompt: string; label?: string }): string[] {
  const lines: string[] = [
    JSON.stringify({ type: 'session', id: opts.runId, createdAt: Date.now(), origin: 'subagent', parentSession: opts.parent }),
    JSON.stringify({ type: 'subagent/descriptor', data: { version: 3, mode: 'one-shot', provider: MIRROR_PROVIDER, ...(opts.label === undefined ? {} : { label: opts.label }) } }),
    JSON.stringify({ type: 'turn/start', data: { turn: 0 } }),
    JSON.stringify({ type: 'user/message', data: { content: [{ type: 'text', text: opts.prompt }], source: { kind: 'user' } } }),
    JSON.stringify({ type: 'assistant/message', data: { message: { content: [{ type: 'text', text: 'cold answer' }], source: { provider: 'antigravity-agy', model: 'gemini-3.5-flash' } } } }),
    JSON.stringify({ type: 'turn/end', data: { turn: 0, reason: { kind: 'completed' } } }),
  ]
  return lines
}

/** A fake SessionPersistence returning snapshots backed by temp-dir artifacts. */
function fakePersistence(snapshots: Array<{ header: Record<string, unknown>; location: { kind: string; path: string } }>) {
  return {
    list: async () => snapshots,
    stat: async () => undefined,
  } as never
}


describe('mirror-reader', () => {
  it('folds a completed mirror run into prompt/tool/result/answer/outcome steps', async () => {
    const store = await buildRun('run-1', { label: 'review-task', prompt: 'inspect the repo' })

    const runs = await listMirrorRuns(store as unknown as SessionStore, undefined, undefined, fakeLogger)
    assert.equal(runs.length, 1)
    const run = runs[0]
    assert.equal(run.sessionId, 'run-1')
    assert.equal(run.parentSessionId, PARENT)
    assert.equal(run.label, 'review-task')
    assert.equal(run.model, 'gemini-3-pro')
    assert.equal(run.status, 'completed')

    const kinds = run.steps.map(step => step.kind)
    assert.deepEqual(kinds, ['prompt', 'tool', 'result', 'answer', 'outcome'])

    const prompt = run.steps.find(step => step.kind === 'prompt')
    assert.equal(prompt?.text, 'inspect the repo')
    const tool = run.steps.find(step => step.kind === 'tool')
    assert.equal(tool?.name, 'read_file')
    const result = run.steps.find(step => step.kind === 'result')
    assert.equal(result?.text, 'file body')
    assert.equal(result?.isError, false)
    const answer = run.steps.find(step => step.kind === 'answer')
    assert.equal(answer?.text, 'hello world')
    const outcome = run.steps.find(step => step.kind === 'outcome')
    assert.equal(outcome?.text, 'completed')
  })

  it('marks failed tool results as errors', async () => {
    const store = new FakeSessionStore()
    const ops: Ops = []
    const service = new FakeSessionDataService(ops)
    const mirror = new SessionMirror(
      store as unknown as SessionStore,
      fakeLogger,
      service as unknown as SessionDataService,
      makeEffect(ops),
    )
    await mirror.open('run-2', { parentSessionId: PARENT, cwd: '/tmp/child', model: 'm', prompt: 'p' })
    mirror.update('run-2', { sessionUpdate: 'tool_call', toolCallId: 'tc-1', name: 'shell', rawInput: {} })
    mirror.update('run-2', { sessionUpdate: 'tool_call_update', toolCallId: 'tc-1', status: 'failed', content: [{ type: 'text', text: 'boom' }] })
    await mirror.close('run-2', { kind: 'error', message: 'tool failed' })

    const runs = await listMirrorRuns(store as unknown as SessionStore, undefined, undefined, fakeLogger)
    assert.equal(runs.length, 1)
    const result = runs[0].steps.find(step => step.kind === 'result')
    assert.equal(result?.isError, true)
    assert.equal(runs[0].status, 'error')
  })

  it('skips sessions without the ACP mirror descriptor', async () => {
    const store = new FakeSessionStore()
    // A plain session with no descriptor at all.
    store.seed('plain' as unknown as SessionId, { cwd: '/tmp/x' })
    // A session with a foreign descriptor.
    const foreign = store.seed('foreign' as unknown as SessionId, { cwd: '/tmp/y' })
    foreign.append('subagent/descriptor', { version: 3, mode: 'continuable', provider: 'spawn', label: 'other' })

    const runs = await listMirrorRuns(store as unknown as SessionStore, undefined, undefined, fakeLogger)
    assert.equal(runs.length, 0)
  })

  it('readMirrorRun returns the run by id and undefined for unknown ids', async () => {
    const store = await buildRun('run-3', { label: 'solo', prompt: 'go' })

    const run = await readMirrorRun(store as unknown as SessionStore, undefined, undefined, 'run-3', fakeLogger)
    assert.ok(run)
    assert.equal(run.sessionId, 'run-3')
    assert.equal(run.label, 'solo')

    assert.equal(await readMirrorRun(store as unknown as SessionStore, undefined, undefined, 'nope', fakeLogger), undefined)
  })

  it('lists runs newest first', async () => {
    const store = new FakeSessionStore()
    // Create the older session with an explicit old createdAt via meta.
    const oldSession = store.seed('old' as unknown as SessionId, { cwd: '/tmp/old', parentSession: PARENT })
    // Backdate it by replacing the frozen header with one carrying an old createdAt.
    const oldHeader = { ...oldSession.header, createdAt: 1000 }
    Object.defineProperty(oldSession, 'header', { value: oldHeader, writable: true, configurable: true })
    // Append the descriptor directly (the mirror path would mint a fresh
    // session; we just need the marker events on the old session).
    oldSession.append('subagent/descriptor', {
      version: 3, mode: 'continuable', provider: 'subagent-antigravity-acp',
      label: 'old-run',
    })
    oldSession.append('turn/start', { turn: 0 })
    oldSession.append('user/message',
      createUserMessage({ content: [{ type: 'text', text: 'old prompt' }], source: { kind: 'user' } }),
      { surfaceOp: 'append' },
    )
    oldSession.append('turn/end', { turn: 0, reason: { kind: 'completed' } })
    // Now create the newer one via the normal mirror path.
    await buildRun('new', { prompt: 'new' }, store)

    const runs = await listMirrorRuns(store as unknown as SessionStore, undefined, undefined, fakeLogger)
    assert.equal(runs.length, 2)
    assert.equal(runs[0].sessionId, 'new')
    assert.equal(runs[1].sessionId, 'old')
  })

  it('exposes the provider marker constant', () => {
    assert.equal(MIRROR_PROVIDER, 'subagent-antigravity-acp')
  })

  // -------------------------------------------------------------------------
  // Cold-path tests: on-disk artifacts via a fake SessionPersistence.
  // The previous suite passed `persistence = undefined` everywhere, so the
  // cold-read path (zstd + plaintext JSONL + torn lines + dedupe) had zero
  // coverage. These tests write real artifacts to a temp dir and exercise
  // the full disk-read pipeline.
  // -------------------------------------------------------------------------

  it('reads a cold zstd-compressed mirror artifact', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'mirror-cold-'))
    const path = join(dir, 'run-cold.jsonl.zstd')
    const text = mirrorLogLines({ runId: 'run-cold', parent: 'parent-1', prompt: 'cold prompt', label: 'cold-label' }).join('\n') + '\n'
    await writeFile(path, await new Promise<Buffer>((resolve, reject) => {
      zstdCompress(Buffer.from(text, 'utf8'), (err, buf) => err !== null ? reject(err) : resolve(buf))
    }))

    const store = new FakeSessionStore()
    const persistence = fakePersistence([{
      header: { id: 'run-cold', origin: 'subagent', parentSession: 'parent-1', createdAt: 2000 },
      location: { kind: 'jsonl', path },
    }])

    const runs = await listMirrorRuns(store as unknown as SessionStore, undefined, persistence, fakeLogger)
    assert.equal(runs.length, 1)
    assert.equal(runs[0].sessionId, 'run-cold')
    assert.equal(runs[0].label, 'cold-label')
    assert.equal(runs[0].model, 'gemini-3.5-flash')
    assert.equal(runs[0].status, 'completed')
    const prompt = runs[0].steps.find(step => step.kind === 'prompt')
    assert.equal(prompt?.text, 'cold prompt')
  })

  it('reads a cold plaintext JSONL artifact', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'mirror-cold-'))
    const path = join(dir, 'run-plain.jsonl')
    const text = mirrorLogLines({ runId: 'run-plain', parent: 'parent-1', prompt: 'plain prompt' }).join('\n') + '\n'
    await writeFile(path, text)

    const store = new FakeSessionStore()
    const persistence = fakePersistence([{
      header: { id: 'run-plain', origin: 'subagent', parentSession: 'parent-1', createdAt: 3000 },
      location: { kind: 'jsonl', path },
    }])

    const runs = await listMirrorRuns(store as unknown as SessionStore, undefined, persistence, fakeLogger)
    assert.equal(runs.length, 1)
    assert.equal(runs[0].sessionId, 'run-plain')
    const prompt = runs[0].steps.find(step => step.kind === 'prompt')
    assert.equal(prompt?.text, 'plain prompt')
  })

  it('skips torn trailing lines and tolerates corrupt JSON', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'mirror-cold-'))
    const path = join(dir, 'run-torn.jsonl')
    const lines = mirrorLogLines({ runId: 'run-torn', parent: 'parent-1', prompt: 'torn prompt' })
    // Append a corrupt line and a torn (truncated) line.
    lines.push('{"type": "assistant/mess')  // torn write
    await writeFile(path, lines.join('\n') + '\n')

    const store = new FakeSessionStore()
    const persistence = fakePersistence([{
      header: { id: 'run-torn', origin: 'subagent', parentSession: 'parent-1', createdAt: 4000 },
      location: { kind: 'jsonl', path },
    }])

    const runs = await listMirrorRuns(store as unknown as SessionStore, undefined, persistence, fakeLogger)
    assert.equal(runs.length, 1)
    // The torn line is skipped; the valid events still fold.
    const prompt = runs[0].steps.find(step => step.kind === 'prompt')
    assert.equal(prompt?.text, 'torn prompt')
  })

  it('filters cold runs by parentSessionId before reading disk', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'mirror-cold-'))
    const pathA = join(dir, 'run-a.jsonl')
    const pathB = join(dir, 'run-b.jsonl')
    await writeFile(pathA, mirrorLogLines({ runId: 'run-a', parent: 'parent-A', prompt: 'a' }).join('\n') + '\n')
    await writeFile(pathB, mirrorLogLines({ runId: 'run-b', parent: 'parent-B', prompt: 'b' }).join('\n') + '\n')

    const store = new FakeSessionStore()
    const persistence = fakePersistence([
      { header: { id: 'run-a', origin: 'subagent', parentSession: 'parent-A', createdAt: 5000 }, location: { kind: 'jsonl', path: pathA } },
      { header: { id: 'run-b', origin: 'subagent', parentSession: 'parent-B', createdAt: 6000 }, location: { kind: 'jsonl', path: pathB } },
    ])

    const all = await listMirrorRuns(store as unknown as SessionStore, undefined, persistence, fakeLogger)
    assert.equal(all.length, 2)

    const filtered = await listMirrorRuns(store as unknown as SessionStore, undefined, persistence, fakeLogger, 'parent-A')
    assert.equal(filtered.length, 1)
    assert.equal(filtered[0].sessionId, 'run-a')
  })

  it('deduplicates a live session against its cold artifact', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'mirror-cold-'))
    const path = join(dir, 'run-dup.jsonl')
    await writeFile(path, mirrorLogLines({ runId: 'run-dup', parent: 'parent-1', prompt: 'dup' }).join('\n') + '\n')

    // The same run exists live AND on disk.
    const store = await buildRun('run-dup', { prompt: 'dup' })
    const persistence = fakePersistence([{
      header: { id: 'run-dup', origin: 'subagent', parentSession: 'parent-1', createdAt: 1000 },
      location: { kind: 'jsonl', path },
    }])

    const runs = await listMirrorRuns(store as unknown as SessionStore, undefined, persistence, fakeLogger)
    assert.equal(runs.length, 1)
    assert.equal(runs[0].sessionId, 'run-dup')
  })

  it('readMirrorRun reads a cold artifact by id', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'mirror-cold-'))
    const path = join(dir, 'run-solo.jsonl')
    await writeFile(path, mirrorLogLines({ runId: 'run-solo', parent: 'parent-1', prompt: 'solo cold', label: 'solo-label' }).join('\n') + '\n')

    const store = new FakeSessionStore()
    const persistence = fakePersistence([{
      header: { id: 'run-solo', origin: 'subagent', parentSession: 'parent-1', createdAt: 7000 },
      location: { kind: 'jsonl', path },
    }])

    const run = await readMirrorRun(store as unknown as SessionStore, undefined, persistence, 'run-solo', fakeLogger)
    assert.ok(run)
    assert.equal(run.sessionId, 'run-solo')
    assert.equal(run.label, 'solo-label')
    const prompt = run.steps.find(step => step.kind === 'prompt')
    assert.equal(prompt?.text, 'solo cold')

    assert.equal(await readMirrorRun(store as unknown as SessionStore, undefined, persistence, 'missing', fakeLogger), undefined)
  })
})

// ---------------------------------------------------------------------------
// Regression tests for the round-2 review fixes (C5 zstd multi-frame scanner,
// I4 sessionQuery fallback ungating) and the Node 24 scanner rework.
// ---------------------------------------------------------------------------

describe('mirror-reader regression (C5 zstd, I4 fallback)', () => {
  it('decodes a multi-frame container with a magic-prefixed garbage chunk between frames', async () => {
    // Build a container with two concatenated zstd frames and an 8-byte
    // garbage chunk (magic + zeros) BETWEEN them, so the magic appears at a
    // non-boundary offset in the container's byte stream. The walk tries the
    // garbage offset as a candidate end for frame 1 (exact frame — succeeds),
    // then fails every slice starting at the garbage offset, then decodes
    // frame 2 exactly. The old to-end approach failed here under Node 24's
    // strict decoder (the full container trips corruption detection, and a
    // garbage-started slice is rejected), recovering only frame 2 — no
    // descriptor, so the run vanished (0 !== 1).
    const frame1Lines = [
      JSON.stringify({ type: 'session', id: 'run-frames', createdAt: Date.now(), origin: 'subagent', parentSession: 'parent-1' }),
      JSON.stringify({ type: 'subagent/descriptor', data: { version: 3, mode: 'one-shot', provider: MIRROR_PROVIDER } }),
      JSON.stringify({ type: 'turn/start', data: { turn: 0 } }),
      JSON.stringify({ type: 'user/message', data: { content: [{ type: 'text', text: 'multi-frame test' }], source: { kind: 'user' } } }),
    ]
    const frame2Lines = [
      JSON.stringify({ type: 'assistant/message', data: { message: { content: [{ type: 'text', text: 'frame2 answer' }], source: { provider: 'antigravity-agy', model: 'gemini-3.5-flash' } } } }),
      JSON.stringify({ type: 'turn/end', data: { turn: 0, reason: { kind: 'completed' } } }),
    ]
    const f1 = zstdCompressSync(Buffer.from(frame1Lines.join('\n') + '\n', 'utf8'))
    const f2 = zstdCompressSync(Buffer.from(frame2Lines.join('\n') + '\n', 'utf8'))
    // False-positive magic bytes inside a garbage chunk (not a real frame).
    const falsePositive = Buffer.from([0x28, 0xb5, 0x2f, 0xfd, 0x00, 0x00, 0x00, 0x00])
    const container = Buffer.concat([f1, falsePositive, f2])
    assert.ok(container.length > 8)

    const dir = await mkdtemp(join(tmpdir(), 'mirror-zstd-'))
    const path = join(dir, 'run-frames.jsonl.zstd')
    await writeFile(path, container)

    const store = new FakeSessionStore()
    const persistence = fakePersistence([{
      header: { id: 'run-frames', origin: 'subagent', parentSession: 'parent-1', createdAt: 8000 },
      location: { kind: 'jsonl', path },
    }])

    const runs = await listMirrorRuns(store as unknown as SessionStore, undefined, persistence, fakeLogger)
    // The scanner must decode BOTH frames without truncation or duplication.
    assert.equal(runs.length, 1, 'multi-frame container should yield exactly one run')
    assert.equal(runs[0].sessionId, 'run-frames')
    // Verify the payload was actually decompressed and folded (not empty).
    assert.ok(runs[0].steps.length > 0, 'expected decoded steps from multi-frame container')
    assert.equal(runs[0].steps[0].kind, 'prompt', 'expected prompt step from frame 1')
    // Verify frame 2 content was decoded.
    const answer = runs[0].steps.find(step => step.kind === 'answer')
    assert.ok(answer !== undefined, 'expected answer step from frame 2')
    assert.ok(answer.text?.includes('frame2 answer'), 'frame 2 text should be decoded')
    // Verify no duplication: exactly one prompt and one answer step.
    const promptSteps = runs[0].steps.filter(step => step.kind === 'prompt')
    const answerSteps = runs[0].steps.filter(step => step.kind === 'answer')
    assert.equal(promptSteps.length, 1, 'exactly one prompt step (no duplication)')
    assert.equal(answerSteps.length, 1, 'exactly one answer step (no duplication)')
  })

  it('decodes frames when a false-positive magic lies inside a frame payload', async (t) => {
    // The walk's headline claim: a false-positive magic inside a frame's
    // compressed payload only adds a failed candidate end — the frame's true
    // end is a later candidate. Construct that case deterministically: embed
    // the 4-byte magic as raw literals in frame A's payload (zstd stores the
    // high-entropy sequence near-verbatim inside the compressed frame — the
    // reviewer's probe confirmed it at a natural offset). The magic-embedded
    // line is not valid JSON, so the tolerant line parser skips it; the
    // foldable log lines stay clean. The old to-end scanner duplicated frame
    // B here (Node 24 decodes the whole valid stream per offset); the walk
    // recovers both frames exactly.
    const MAGIC = Buffer.from([0x28, 0xb5, 0x2f, 0xfd])
    // Frame A mirrors the reviewer's probe5 construction: a short payload
    // whose literal magic zstd keeps near-verbatim inside the compressed
    // frame (verified empirically on this platform). The magic line is not
    // valid JSON, so the tolerant line parser skips it; frame A carries no
    // foldable content of its own.
    const frameA = zstdCompressSync(Buffer.concat([
      Buffer.from('{"type":"session","id":"run-internal-fp"}\n', 'utf8'),
      Buffer.from('line with magic '), MAGIC, Buffer.from(' embedded in literals\n'),
    ]))
    // Precondition: frame A really carries an internal false-positive magic.
    if (frameA.indexOf(MAGIC, 4) <= 4) {
      t.skip('zstd did not keep the literal magic verbatim in the compressed frame on this platform')
      return
    }
    // Frame B carries the whole foldable mirror log, so the combined text
    // (frame A junk + frame B log) folds into exactly one run.
    const frameBLines = [
      JSON.stringify({ type: 'subagent/descriptor', data: { version: 3, mode: 'one-shot', provider: MIRROR_PROVIDER, label: 'ifp' } }),
      JSON.stringify({ type: 'turn/start', data: { turn: 0 } }),
      JSON.stringify({ type: 'user/message', data: { content: [{ type: 'text', text: 'internal fp prompt' }], source: { kind: 'user' } } }),
      JSON.stringify({ type: 'assistant/message', data: { message: { content: [{ type: 'text', text: 'internal-fp answer' }], source: { provider: 'antigravity-agy', model: 'gemini-3.5-flash' } } } }),
      JSON.stringify({ type: 'turn/end', data: { turn: 0, reason: { kind: 'completed' } } }),
    ]
    const frameB = zstdCompressSync(Buffer.from(frameBLines.join('\n') + '\n', 'utf8'))
    const container = Buffer.concat([frameA, frameB])
    // The internal false positive's container offset (frame A starts at 0).
    const internalOffset = frameA.indexOf(MAGIC, 4)

    const dir = await mkdtemp(join(tmpdir(), 'mirror-zstd-ifp-'))
    const path = join(dir, 'run-internal-fp.jsonl.zstd')
    await writeFile(path, container)

    const store = new FakeSessionStore()
    const persistence = fakePersistence([{
      header: { id: 'run-internal-fp', origin: 'subagent', parentSession: 'parent-1', createdAt: 9000 },
      location: { kind: 'jsonl', path },
    }])

    // Record warnings: the scanner warns once per magic-started region no
    // candidate end decoded. Frame A CANNOT carry foldable content — adding
    // any event line to it stops zstd from keeping the literal magic
    // verbatim, and the false-positive candidate requires it — so frame A's
    // recovery is proven through the warn set instead: exactly one warn
    // (the internal false positive at `internalOffset`), and none for offset
    // 0. A regression that dropped frame A (gave up after its first
    // candidate failure) would warn at offset 0 and fail this test.
    const warns: string[] = []
    const recordingLogger = {
      warn: (message: string) => { warns.push(message) },
      error: () => {},
      info: () => {},
      debug: () => {},
    } as never

    const runs = await listMirrorRuns(store as unknown as SessionStore, undefined, persistence, recordingLogger)
    assert.equal(runs.length, 1, 'container should yield exactly one run')
    assert.equal(runs[0].sessionId, 'run-internal-fp')
    const prompt = runs[0].steps.find(step => step.kind === 'prompt')
    assert.equal(prompt?.text, 'internal fp prompt', 'frame B log lines decoded')
    const answer = runs[0].steps.find(step => step.kind === 'answer')
    assert.ok(answer?.text?.includes('internal-fp answer'), 'frame B answer decoded')
    // No duplication: the old to-end scanner pushed frame B twice here.
    const answerSteps = runs[0].steps.filter(step => step.kind === 'answer')
    assert.equal(answerSteps.length, 1, 'exactly one answer step (no duplication)')
    // Frame A recovered cleanly (no warn at its offset); only the internal
    // false-positive candidate was skipped.
    assert.equal(warns.length, 1, `exactly one skipped region (frame A must decode cleanly), got ${JSON.stringify(warns)}`)
    assert.ok(warns[0]?.includes(String(internalOffset)), `the skip must name the internal false-positive offset ${String(internalOffset)}`)
  })

  it('decodes a single-frame zstd container (baseline)', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'mirror-zstd1-'))
    const path = join(dir, 'run-single.jsonl.zstd')
    const text = mirrorLogLines({ runId: 'run-single', parent: 'parent-1', prompt: 'single frame' }).join('\n') + '\n'
    await writeFile(path, zstdCompressSync(Buffer.from(text, 'utf8')))

    const store = new FakeSessionStore()
    const persistence = fakePersistence([{
      header: { id: 'run-single', origin: 'subagent', parentSession: 'parent-1', createdAt: 9500 },
      location: { kind: 'jsonl', path },
    }])

    const runs = await listMirrorRuns(store as unknown as SessionStore, undefined, persistence, fakeLogger)
    assert.equal(runs.length, 1)
    assert.equal(runs[0].sessionId, 'run-single')
  })
})

// ---------------------------------------------------------------------------
// Cold-run cache + Pass-3 skip (MEDIUM 3): the side-card wake-up refetches
// call listMirrorRuns several times per second during a live delegation;
// cold (immutable) runs must be folded once, and a cleanly completed query
// corpus pass must not trigger the raw persistence scan.
// ---------------------------------------------------------------------------

/** Minimal completed mirror event log for fake query-engine records. */
function coldMirrorEvents(runId: string, prompt: string): SessionEvent[] {
  return [
    { type: 'subagent/descriptor', data: { version: 3, mode: 'one-shot', provider: MIRROR_PROVIDER, label: `${runId}-label` } },
    { type: 'turn/start', data: { turn: 0 } },
    { type: 'user/message', data: { content: [{ type: 'text', text: prompt }], source: { kind: 'user' } } },
    { type: 'turn/end', data: { turn: 0, reason: { kind: 'completed' } } },
  ] as unknown as SessionEvent[]
}

/** Fake SessionQueryEngine over in-memory records; counts reads. */
function fakeQueryEngine(records: Array<{ id: string; header: Record<string, unknown>; events: SessionEvent[]; live?: boolean }>, opts: { rejectRead?: boolean } = {}) {
  const state = { listSessionsCalls: 0, readSessionCalls: 0 }
  const engine = {
    listSessions: async () => {
      state.listSessionsCalls += 1
      return records.map(record => ({ header: record.header, live: record.live === true, persisted: true }))
    },
    readSession: async (id: SessionId) => {
      state.readSessionCalls += 1
      if (opts.rejectRead === true) throw new Error('engine rejects this session')
      const record = records.find(candidate => candidate.id === String(id))
      if (record === undefined) throw new Error(`unknown session ${String(id)}`)
      return { session: record.header, events: record.events }
    },
  }
  return { engine: engine as unknown as SessionQueryEngine, state }
}

describe('mirror-reader cold cache (MEDIUM 3)', () => {
  it('memoizes a cold run: the artifact is not re-read after the first fold', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'mirror-cache-'))
    const path = join(dir, 'run-cache.jsonl')
    await writeFile(path, mirrorLogLines({ runId: 'run-cache', parent: 'parent-1', prompt: 'cached prompt' }).join('\n') + '\n')

    const store = new FakeSessionStore()
    const persistence = fakePersistence([{
      header: { id: 'run-cache', origin: 'subagent', parentSession: 'parent-1', createdAt: 11000 },
      location: { kind: 'jsonl', path },
    }])

    const first = await listMirrorRuns(store as unknown as SessionStore, undefined, persistence, fakeLogger)
    assert.equal(first.length, 1)
    assert.equal(first[0].steps.find(step => step.kind === 'prompt')?.text, 'cached prompt')

    // Destroy the artifact: a re-read could no longer produce the run. A
    // still-identical result proves the fold came from the cache.
    await rm(path)
    const second = await listMirrorRuns(store as unknown as SessionStore, undefined, persistence, fakeLogger)
    assert.equal(second.length, 1, 'the cached cold run must survive artifact deletion')
    assert.equal(second[0].sessionId, 'run-cache')
    assert.equal(second[0].steps.find(step => step.kind === 'prompt')?.text, 'cached prompt')
  })

  it('readMirrorRun serves a cold run from the cache after the artifact is gone', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'mirror-cache-read-'))
    const path = join(dir, 'run-cache-read.jsonl')
    await writeFile(path, mirrorLogLines({ runId: 'run-cache-read', parent: 'parent-1', prompt: 'read cache' }).join('\n') + '\n')

    const store = new FakeSessionStore()
    const persistence = fakePersistence([{
      header: { id: 'run-cache-read', origin: 'subagent', parentSession: 'parent-1', createdAt: 11500 },
      location: { kind: 'jsonl', path },
    }])

    const first = await readMirrorRun(store as unknown as SessionStore, undefined, persistence, 'run-cache-read', fakeLogger)
    assert.ok(first)
    assert.equal(first.label, undefined) // no label in mirrorLogLines default
    await rm(path)
    const second = await readMirrorRun(store as unknown as SessionStore, undefined, persistence, 'run-cache-read', fakeLogger)
    assert.ok(second, 'the cached cold run must survive artifact deletion')
    assert.equal(second.sessionId, 'run-cache-read')
    // Unknown ids stay uncached: a second miss must not invent anything.
    assert.equal(await readMirrorRun(store as unknown as SessionStore, undefined, persistence, 'never-seen', fakeLogger), undefined)
  })

  it('never caches live runs: a live session re-folds fresh after each change', async () => {
    const store = await buildRun('run-live-cache', { prompt: 'first prompt' })
    const first = await listMirrorRuns(store as unknown as SessionStore, undefined, undefined, fakeLogger)
    assert.equal(first.length, 1)
    const before = first[0].steps.length

    // Append a tool call + result to the LIVE session: the next fold must
    // include them (a cached live run would return the stale fold).
    const session = store.get('run-live-cache' as unknown as SessionId)
    assert.ok(session)
    session.append('tool/call', { turn: 1, step: 1, callId: 'tc-live', name: 'late_tool', arguments: '{}' })
    session.append('tool/result', { turn: 1, step: 1, message: { content: [{ type: 'text', text: 'late result' }], isError: false } })

    const second = await listMirrorRuns(store as unknown as SessionStore, undefined, undefined, fakeLogger)
    assert.equal(second.length, 1)
    assert.ok(second[0].steps.length > before, 'live runs must re-fold fresh, never serve a stale cache entry')
    assert.ok(second[0].steps.some(step => step.kind === 'tool' && step.name === 'late_tool'))
  })

  it('a cleanly completed query corpus pass skips the raw persistence scan', async () => {
    const { engine, state } = fakeQueryEngine([
      { id: 'run-q', header: { id: 'run-q', origin: 'subagent', parentSession: 'parent-1', createdAt: 12000 }, events: coldMirrorEvents('run-q', 'q prompt') },
    ])
    let persistenceLists = 0
    const persistence = {
      list: async () => { persistenceLists += 1; return [] },
      stat: async () => undefined,
    } as never

    const store = new FakeSessionStore()
    const runs = await listMirrorRuns(store as unknown as SessionStore, engine, persistence as never, fakeLogger)
    assert.equal(runs.length, 1)
    assert.equal(runs[0].sessionId, 'run-q')
    assert.equal(state.readSessionCalls, 1)
    assert.equal(persistenceLists, 0, 'a clean corpus pass must not list raw persistence')

    // Second call: the cold record is cached — no corpus read, no scan.
    const again = await listMirrorRuns(store as unknown as SessionStore, engine, persistence as never, fakeLogger)
    assert.equal(again.length, 1)
    assert.equal(state.readSessionCalls, 1, 'the cached cold record must not be re-read from the corpus')
    assert.equal(persistenceLists, 0)
  })

  it('a query-engine rejection runs the raw persistence fallback scan', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'mirror-cache-reject-'))
    const path = join(dir, 'run-reject.jsonl')
    await writeFile(path, mirrorLogLines({ runId: 'run-reject', parent: 'parent-1', prompt: 'rejected by engine' }).join('\n') + '\n')

    const { engine } = fakeQueryEngine(
      [{ id: 'run-reject', header: { id: 'run-reject', origin: 'subagent', parentSession: 'parent-1', createdAt: 12500 }, events: coldMirrorEvents('run-reject', 'x') }],
      { rejectRead: true },
    )
    let persistenceLists = 0
    const persistence = {
      list: async () => {
        persistenceLists += 1
        return [{ header: { id: 'run-reject', origin: 'subagent', parentSession: 'parent-1', createdAt: 12500 }, location: { kind: 'jsonl', path } }]
      },
      stat: async () => undefined,
    } as never

    const store = new FakeSessionStore()
    const runs = await listMirrorRuns(store as unknown as SessionStore, engine, persistence as never, fakeLogger)
    // The engine rejected the record; the raw fallback must have decoded it.
    assert.equal(runs.length, 1)
    assert.equal(runs[0].sessionId, 'run-reject')
    assert.ok(persistenceLists >= 1, 'a rejected record must re-enable the raw persistence scan')

    // Second call: the corpus-pass cache hit precedes the engine read, so
    // the rejection never happens again — the pass stays clean, Pass 3 is
    // skipped, and the run is served straight from the cache.
    const again = await listMirrorRuns(store as unknown as SessionStore, engine, persistence as never, fakeLogger)
    assert.equal(again.length, 1)
    assert.equal(again[0].sessionId, 'run-reject')
    assert.equal(persistenceLists, 1, 'the cached run must not trigger a new raw scan')
  })
})

// ---------------------------------------------------------------------------
// Cold-cache poisoning guards (MEDIUM 1) + LRU cap (MEDIUM 2).
//
// The guard invariants: a fold enters the cache only when the live store is
// composed, the run is NOT live in the store at cache time (re-checked after
// every artifact await), and the fold is terminal (not 'running'). The cache
// is LRU-capped so historical runs across all sessions cannot grow the heap
// without bound.
// ---------------------------------------------------------------------------

describe('mirror-reader cold-cache guards (MEDIUM 1)', () => {
  it('never caches a running (incomplete) cold run', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'mirror-guard-run-'))
    const path = join(dir, 'run-running.jsonl')
    // An artifact WITHOUT turn/end: the run is in progress, or this is the
    // detach-before-drain teardown window where the trailing events have not
    // been written yet.
    const lines = mirrorLogLines({ runId: 'run-running', parent: 'parent-1', prompt: 'still going' })
      .filter((line) => !line.includes('"turn/end"'))
    await writeFile(path, lines.join('\n') + '\n')

    const store = new FakeSessionStore()
    const persistence = fakePersistence([{
      header: { id: 'run-running', origin: 'subagent', parentSession: 'parent-1', createdAt: 13000 },
      location: { kind: 'jsonl', path },
    }])

    const first = await listMirrorRuns(store as unknown as SessionStore, undefined, persistence, fakeLogger)
    assert.equal(first.length, 1)
    assert.equal(first[0].status, 'running')

    // The artifact is gone: had the 'running' fold been cached, the second
    // list would still return it. It must not be — the artifact can still
    // gain its turn/end events, and a cached fold would freeze the view.
    await rm(path)
    const second = await listMirrorRuns(store as unknown as SessionStore, undefined, persistence, fakeLogger)
    assert.equal(second.length, 0, 'a running fold must never be cached')
  })

  it('folds a corpus-live record missed by the store snapshot fresh, and seen for Pass 3', async () => {
    // The live run is in the store, but Pass 1's list() snapshot misses it
    // (it entered between the two passes) while the corpus lists it as live.
    const liveStore = await buildRun('run-race', { prompt: 'live prompt' })
    const session = liveStore.get('run-race' as unknown as SessionId)
    assert.ok(session)
    const wrapperStore = {
      list: () => [],
      get: (id: SessionId) => (String(id) === 'run-race' ? session : undefined),
    } as unknown as SessionStore

    // The engine rejects the second record (forcing Pass 3 to run), and the
    // Pass-3 snapshot carries a DIFFERENT artifact for run-race: if the
    // Pass-2 seen gap let Pass 3 read it, the disk fold would surface (and
    // the partial view would be cached).
    const { engine } = fakeQueryEngine([
      { id: 'run-race', header: { id: 'run-race', origin: 'subagent', parentSession: PARENT, createdAt: 13500 }, events: [], live: true },
      { id: 'run-reject2', header: { id: 'run-reject2', origin: 'subagent', parentSession: PARENT, createdAt: 13600 }, events: [] },
    ], { rejectRead: true })

    const dir = await mkdtemp(join(tmpdir(), 'mirror-guard-live-'))
    const path = join(dir, 'run-race.jsonl')
    await writeFile(path, mirrorLogLines({ runId: 'run-race', parent: 'parent-session', prompt: 'disk prompt' }).join('\n') + '\n')
    const persistence = fakePersistence([{
      header: { id: 'run-race', origin: 'subagent', parentSession: PARENT, createdAt: 13500 },
      location: { kind: 'jsonl', path },
    }])

    const runs = await listMirrorRuns(wrapperStore, engine, persistence as never, fakeLogger)
    const raceRuns = runs.filter(run => run.sessionId === 'run-race')
    assert.equal(raceRuns.length, 1, 'exactly one run-race entry (the fresh live fold)')
    assert.equal(
      raceRuns[0].steps.find(step => step.kind === 'prompt')?.text,
      'live prompt',
      'the live session fold wins; Pass 3 must never read the disk artifact',
    )
  })

  it('never caches a Pass-3 cold read whose session is live in the store', async () => {
    const liveStore = await buildRun('run-guard-live', { prompt: 'live prompt' })
    const session = liveStore.get('run-guard-live' as unknown as SessionId)
    assert.ok(session)
    // Pass 1 misses the session (list-snapshot race), but it IS in the store
    // when Pass 3 reaches it: the cacheColdRun liveness re-check must refuse.
    const wrapperStore = {
      list: () => [],
      get: (id: SessionId) => (String(id) === 'run-guard-live' ? session : undefined),
    } as unknown as SessionStore

    const dir = await mkdtemp(join(tmpdir(), 'mirror-guard-p3-'))
    const path = join(dir, 'run-guard-live.jsonl')
    await writeFile(path, mirrorLogLines({ runId: 'run-guard-live', parent: 'parent-session', prompt: 'disk prompt' }).join('\n') + '\n')
    const persistence = fakePersistence([{
      header: { id: 'run-guard-live', origin: 'subagent', parentSession: PARENT, createdAt: 13700 },
      location: { kind: 'jsonl', path },
    }])

    // The cold read itself is still SERVED (the push precedes the guard)…
    const first = await listMirrorRuns(wrapperStore, undefined, persistence, fakeLogger)
    assert.equal(first.length, 1)
    assert.equal(first[0].steps.find(step => step.kind === 'prompt')?.text, 'disk prompt')

    // …but it was never MEMOIZED: with the session detached and the artifact
    // gone, a later list must come up empty (a cached fold would survive).
    const detachedStore = { list: () => [], get: () => undefined } as unknown as SessionStore
    await rm(path)
    const second = await listMirrorRuns(detachedStore, undefined, persistence, fakeLogger)
    assert.equal(second.length, 0, 'the live-at-read-time run was never cached')
  })

  it('caches nothing when no live store is composed (liveness cannot be re-checked)', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'mirror-guard-nostore-'))
    const path = join(dir, 'run-nostore.jsonl')
    await writeFile(path, mirrorLogLines({ runId: 'run-nostore', parent: 'parent-1', prompt: 'no store' }).join('\n') + '\n')
    const persistence = fakePersistence([{
      header: { id: 'run-nostore', origin: 'subagent', parentSession: 'parent-1', createdAt: 13800 },
      location: { kind: 'jsonl', path },
    }])

    const first = await listMirrorRuns(undefined, undefined, persistence, fakeLogger)
    assert.equal(first.length, 1, 'the run is still listed')
    await rm(path)
    const second = await listMirrorRuns(undefined, undefined, persistence, fakeLogger)
    assert.equal(second.length, 0, 'without a store to re-check liveness, nothing is cached')
  })
})

describe('mirror-reader cold-cache LRU (MEDIUM 2)', () => {
  it('caps the cache at 256 entries, evicting the least-recently-used runs', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'mirror-lru-'))
    const count = 300
    const snapshots: Array<{ header: Record<string, unknown>; location: { kind: string; path: string } }> = []
    for (let i = 0; i < count; i++) {
      const path = join(dir, `run-lru-${String(i)}.jsonl`)
      await writeFile(path, mirrorLogLines({ runId: `run-lru-${String(i)}`, parent: 'parent-lru', prompt: `p${String(i)}` }).join('\n') + '\n')
      snapshots.push({
        header: { id: `run-lru-${String(i)}`, origin: 'subagent', parentSession: 'parent-lru', createdAt: 20000 + i },
        location: { kind: 'jsonl', path },
      })
    }
    const store = new FakeSessionStore()
    const persistence = fakePersistence(snapshots)

    const first = await listMirrorRuns(store as unknown as SessionStore, undefined, persistence, fakeLogger)
    assert.equal(first.length, count, 'every cold run is listed on the first pass')

    // 300 inserts into a 256-entry cache: the last 44 inserts each evicted
    // one entry, so ids 0..43 are gone and ids 44..299 remain. Delete every
    // artifact: only the cached runs survive the second list.
    for (let i = 0; i < count; i++) await rm(join(dir, `run-lru-${String(i)}.jsonl`))
    const second = await listMirrorRuns(store as unknown as SessionStore, undefined, persistence, fakeLogger)
    assert.equal(second.length, 256, 'the cache is capped at MAX_COLD_CACHE_ENTRIES')
    assert.ok(second.some(run => run.sessionId === 'run-lru-299'), 'the newest run is cached')
    assert.ok(second.some(run => run.sessionId === 'run-lru-44'), 'the 256th-newest run is cached')
    assert.ok(!second.some(run => run.sessionId === 'run-lru-43'), 'the oldest runs were evicted')
  })

  it('refreshes recency on a cache hit so eviction claims the true LRU', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'mirror-lru-rec-'))
    // 260 runs, each with a DISTINCT parent so a filtered list touches
    // exactly one record (hits and misses on demand).
    const count = 260
    const snapshots: Array<{ header: Record<string, unknown>; location: { kind: string; path: string } }> = []
    for (let i = 0; i < count; i++) {
      const parent = `parent-lru-rec-${String(i)}`
      const path = join(dir, `run-lru-rec-${String(i)}.jsonl`)
      await writeFile(path, mirrorLogLines({ runId: `run-lru-rec-${String(i)}`, parent, prompt: `p${String(i)}` }).join('\n') + '\n')
      snapshots.push({
        header: { id: `run-lru-rec-${String(i)}`, origin: 'subagent', parentSession: parent, createdAt: 30000 + i },
        location: { kind: 'jsonl', path },
      })
    }
    const store = new FakeSessionStore()
    const persistence = fakePersistence(snapshots)

    // Fill the cache: 260 inserts, cap 256 → ids 0..3 evicted, order 4..259
    // (4 is the LRU end).
    const first = await listMirrorRuns(store as unknown as SessionStore, undefined, persistence, fakeLogger)
    assert.equal(first.length, count)

    // Touch record 4 (a hit): the refresh moves it to the MRU end, so the
    // LRU end becomes 5.
    const touched = await listMirrorRuns(store as unknown as SessionStore, undefined, persistence, fakeLogger, 'parent-lru-rec-4')
    assert.equal(touched.length, 1)

    // Insert record 0 (a miss — evicted above): at cap, the insert evicts the
    // LRU end. With the refresh above that is id 5; without the refresh it
    // would be id 4.
    const inserted = await listMirrorRuns(store as unknown as SessionStore, undefined, persistence, fakeLogger, 'parent-lru-rec-0')
    assert.equal(inserted.length, 1)

    // Delete the artifacts for ids 4 and 5 and probe both:
    await rm(join(dir, 'run-lru-rec-4.jsonl'))
    await rm(join(dir, 'run-lru-rec-5.jsonl'))
    const probe5 = await listMirrorRuns(store as unknown as SessionStore, undefined, persistence, fakeLogger, 'parent-lru-rec-5')
    assert.equal(probe5.length, 0, 'id 5 was the LRU end and was evicted by the insert')
    const probe4 = await listMirrorRuns(store as unknown as SessionStore, undefined, persistence, fakeLogger, 'parent-lru-rec-4')
    assert.equal(probe4.length, 1, 'id 4 survived: the cache hit refreshed its recency')
  })
})

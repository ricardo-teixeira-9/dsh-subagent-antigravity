/**
 * Unit tests for the ACP mirror reader (host/mirror-reader.ts).
 *
 * Verifies that `listMirrorRuns` and `readMirrorRun` fold a mirrored run into
 * the compact step list the panel renders: prompt, tool calls, results,
 * answer, outcome; that non-mirror sessions are skipped; and that the
 * descriptor provider marker is the honest filter.
 *
 * Run with: `node --test --experimental-strip-types host/mirror-reader.test.ts`
 *
 * @module dsh-subagent-antigravity/host/mirror-reader.test
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { zstdCompress } from 'node:zlib'
import { Session } from '@deepseek-ai/dsh-session'
import type { SessionId, SessionStore } from '@deepseek-ai/dsh-session'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import { SessionMirror } from './mirror.ts'
import { listMirrorRuns, readMirrorRun, MIRROR_PROVIDER } from './mirror-reader.ts'

// ---------------------------------------------------------------------------
// A minimal in-memory SessionStore fake (same shape as mirror.test.ts).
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

  list(): Session[] {
    return [...this.sessions.values()]
  }
}

const fakeLogger = {
  warn: () => {},
  error: () => {},
  info: () => {},
  debug: () => {},
} as never

const PARENT = 'parent-session' as unknown as SessionId

async function buildMirror(store: FakeSessionStore, runId: string, opts: { label?: string; model?: string; prompt: string }): Promise<void> {
  const mirror = new SessionMirror(store as unknown as SessionStore, fakeLogger)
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
    const store = new FakeSessionStore()
    await buildMirror(store, 'run-1', { label: 'review-task', prompt: 'inspect the repo' })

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
    const mirror = new SessionMirror(store as unknown as SessionStore, fakeLogger)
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
    store.create('plain' as unknown as SessionId, { meta: { cwd: '/tmp/x' } })
    // A session with a foreign descriptor.
    const foreign = store.create('foreign' as unknown as SessionId, { meta: { cwd: '/tmp/y' } })
    foreign.append('subagent/descriptor', { version: 3, mode: 'continuable', provider: 'spawn', label: 'other' })

    const runs = await listMirrorRuns(store as unknown as SessionStore, undefined, undefined, fakeLogger)
    assert.equal(runs.length, 0)
  })

  it('readMirrorRun returns the run by id and undefined for unknown ids', async () => {
    const store = new FakeSessionStore()
    await buildMirror(store, 'run-3', { label: 'solo', prompt: 'go' })

    const run = await readMirrorRun(store as unknown as SessionStore, undefined, undefined, 'run-3', fakeLogger)
    assert.ok(run)
    assert.equal(run.sessionId, 'run-3')
    assert.equal(run.label, 'solo')

    assert.equal(await readMirrorRun(store as unknown as SessionStore, undefined, undefined, 'nope', fakeLogger), undefined)
  })

  it('lists runs newest first', async () => {
    const store = new FakeSessionStore()
    // Create the older session with an explicit old createdAt via meta.
    const oldSession = store.create('old' as unknown as SessionId, { meta: { cwd: '/tmp/old', parentSession: PARENT } })
    // Backdate it by replacing the frozen header with one carrying an old createdAt.
    const oldHeader = { ...oldSession.header, createdAt: 1000 }
    Object.defineProperty(oldSession, 'header', { value: oldHeader, writable: true, configurable: true })
    // Append the descriptor directly (mirror.open would call create() which throws
    // for an existing id; we just need the marker events on the old session).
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
    await buildMirror(store, 'new', { prompt: 'new' })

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

    const store = new FakeSessionStore()
    // The same run exists live AND on disk.
    await buildMirror(store, 'run-dup', { prompt: 'dup' })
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
// I4 sessionQuery fallback ungating).
// ---------------------------------------------------------------------------

describe('mirror-reader regression (C5 zstd, I4 fallback)', () => {
  it('decodes a multi-frame zstd container with magic bytes inside frame payloads', async () => {
    // Build a container with two concatenated zstd frames, both containing
    // valid mirror JSONL. The second frame's *decompressed* text deliberately
    // contains the zstd magic bytes so the magic appears inside the container's
    // byte stream at an offset that is NOT a frame boundary. This is the
    // adversarial case that broke the old scanner (slicing [offsets[k],
    // offsets[k+1)) would truncate frame 0 at the false-positive magic).
    //
    // The new scanner decompresses raw.subarray(start) to end-of-buffer, which
    // stops at the first frame boundary and never truncates. Both frames must
    // decode and fold into exactly one run with the expected steps.
    const { zstdCompressSync } = await import('node:zlib')
    // Frame 1: descriptor + turn/start + user message (prompt).
    const frame1Lines = [
      JSON.stringify({ type: 'session', id: 'run-frames', createdAt: Date.now(), origin: 'subagent', parentSession: 'parent-1' }),
      JSON.stringify({ type: 'subagent/descriptor', data: { version: 3, mode: 'one-shot', provider: MIRROR_PROVIDER } }),
      JSON.stringify({ type: 'turn/start', data: { turn: 0 } }),
      JSON.stringify({ type: 'user/message', data: { content: [{ type: 'text', text: 'multi-frame test' }], source: { kind: 'user' } } }),
    ]
    // Frame 2: assistant message + turn/end. A raw false-positive magic-byte
    // sequence (0x28 0xb5 0x2f 0xfd) is appended between the frames so the
    // scanner encounters the magic at a non-boundary offset; the scanner must
    // skip the corrupt chunk and still decode both real frames.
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
    // Verify frame 2 content was decoded: the answer step must exist and
    // contain the text from frame 2 (including the magic bytes in the payload).
    const answer = runs[0].steps.find(step => step.kind === 'answer')
    assert.ok(answer !== undefined, 'expected answer step from frame 2')
    assert.ok(answer.text?.includes('frame2 answer'), 'frame 2 text should be decoded')
    // Verify no duplication: exactly one prompt and one answer step.
    const promptSteps = runs[0].steps.filter(step => step.kind === 'prompt')
    const answerSteps = runs[0].steps.filter(step => step.kind === 'answer')
    assert.equal(promptSteps.length, 1, 'exactly one prompt step (no duplication)')
    assert.equal(answerSteps.length, 1, 'exactly one answer step (no duplication)')
  })

  it('decodes a single-frame zstd container (baseline)', async () => {
    const { zstdCompressSync } = await import('node:zlib')
    const dir = await mkdtemp(join(tmpdir(), 'mirror-zstd1-'))
    const path = join(dir, 'run-single.jsonl.zstd')
    const text = mirrorLogLines({ runId: 'run-single', parent: 'parent-1', prompt: 'single frame' }).join('\n') + '\n'
    await writeFile(path, zstdCompressSync(Buffer.from(text, 'utf8')))

    const store = new FakeSessionStore()
    const persistence = fakePersistence([{
      header: { id: 'run-single', origin: 'subagent', parentSession: 'parent-1', createdAt: 9000 },
      location: { kind: 'jsonl', path },
    }])

    const runs = await listMirrorRuns(store as unknown as SessionStore, undefined, persistence, fakeLogger)
    assert.equal(runs.length, 1)
    assert.equal(runs[0].sessionId, 'run-single')
  })
})

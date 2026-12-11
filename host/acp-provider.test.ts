/**
 * Unit tests for AcpAntigravityProvider (host/acp-provider.ts).
 *
 * Exercises the provider's start() path with a fake spawnAcpProcess that
 * drives a scripted AcpClient through initialize → createSession → prompt →
 * closeSession, covering: normal completion, byte-cap enforcement, permission
 * policy (auto-allow / auto-deny / ask), cancellation, and empty-prompt
 * rejection.
 *
 * Run with: `node --test --experimental-strip-types host/acp-provider.test.ts`
 *
 * @module dsh-subagent-antigravity/host/acp-provider.test
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { PassThrough } from 'node:stream'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { EventEmitter } from 'node:events'
import { AcpAntigravityProvider, type AcpProviderDeps, type AcpProviderConfig } from './acp-provider.ts'
import { AcpClient, type AcpSessionUpdate } from './acp-client.ts'
import type { ResolvedSubagentStartRequest, SubagentRun } from '@deepseek-ai/dsh-subagent'
import type Agent from '@deepseek-ai/dsh-llm'

const fakeLogger = {
  warn: () => {},
  error: () => {},
  info: () => {},
  debug: () => {},
} as never

/** A fake Agent satisfying the minimal shape the provider reads. */
function fakeAgent(): Agent {
  return { id: 'parent-agent', name: 'parent' } as unknown as Agent
}

/** A fake ResolvedSubagentStartRequest. */
function fakeRequest(overrides?: Partial<ResolvedSubagentStartRequest>): ResolvedSubagentStartRequest {
  return {
    cwd: '', // filled by test
    prompt: [{ type: 'text', text: 'do the thing' }],
    parent: fakeAgent(),
    signal: new AbortController().signal,
    ...overrides,
  } as unknown as ResolvedSubagentStartRequest
}

let realCwd = ''

/** A fake ChildProcess that never exits until we tell it to. */
class FakeChild extends EventEmitter {
  exitCode: number | null = null
  signalCode: string | null = null
  killed = false
  kill(sig?: string): boolean {
    this.killed = true
    return true
  }
}

/**
 * Build a fake AcpClient that scripts a full turn: initialize, createSession,
 * then prompt streams the given updates and resolves with the given result.
 * When `onPromptRequest` is provided, the scripted server sends a
 * session/request_permission request to the client before streaming updates.
 */
function scriptedClient(
  updates: AcpSessionUpdate[],
  result: { text: string; stopReason?: string },
  onPromptRequest?: (requestId: number) => void,
) {
  const stdin = new PassThrough()
  const stdout = new PassThrough()
  const stderr = new PassThrough()
  const client = new AcpClient({ stdin, stdout, stderr, requestTimeoutMs: 5000 })

  let nextId = 1
  const respond = (id: number, payload: unknown) => {
    stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result: payload }) + '\n')
  }

  // Intercept stdin writes to auto-respond to requests.
  let buffer = ''
  stdin.on('data', (chunk: Buffer) => {
    buffer += chunk.toString('utf8')
    let nl: number
    while ((nl = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, nl)
      buffer = buffer.slice(nl + 1)
      if (line.trim() === '') continue
      let msg: { id?: number; method?: string; params?: Record<string, unknown> }
      try { msg = JSON.parse(line) } catch { continue }
      if (msg.method === 'initialize') {
        respond(msg.id!, { protocolVersion: 1, capabilities: {} })
      } else if (msg.method === 'session/new') {
        respond(msg.id!, { sessionId: 'fake-session-1' })
      } else if (msg.method === 'session/prompt') {
        // Send a permission request from the agent if requested.
        if (onPromptRequest) {
          const permId = nextId++
          onPromptRequest(permId)
          stdout.write(JSON.stringify({
            jsonrpc: '2.0',
            id: permId,
            method: 'session/request_permission',
            params: {
              toolCall: { name: 'bash', title: 'Run command', kind: 'execute' },
              options: [
                { optionId: 'allow', name: 'Allow', kind: 'allow_once' },
                { optionId: 'allow_always', name: 'Always allow', kind: 'allow_always' },
                { optionId: 'deny', name: 'Deny', kind: 'deny' },
              ],
            },
          }) + '\n')
          // Wait for the client to respond, then stream updates.
          // Use a longer delay to ensure the client has time to process.
          setTimeout(() => {
            for (const u of updates) {
              stdout.write(JSON.stringify({
                jsonrpc: '2.0',
                method: 'session/update',
                params: { sessionId: 'fake-session-1', update: u },
              }) + '\n')
            }
            respond(msg.id!, { stopReason: result.stopReason ?? 'end_turn', usage: undefined })
          }, 200)
          return
        }
        // Stream updates then resolve the prompt.
        for (const u of updates) {
          stdout.write(JSON.stringify({
            jsonrpc: '2.0',
            method: 'session/update',
            params: { sessionId: 'fake-session-1', update: u },
          }) + '\n')
        }
        respond(msg.id!, { stopReason: result.stopReason ?? 'end_turn', usage: undefined })
      } else if (msg.method === 'session/close') {
        respond(msg.id!, {})
      } else if (msg.method === 'session/cancel') {
        // notification, no response
      }
    }
  })

  return { client, stdin, stdout, stderr }
}

function baseConfig(overrides?: Partial<AcpProviderConfig>): AcpProviderConfig {
  return {
    providerName: 'subagent-antigravity-acp',
    command: 'agy',
    mode: 'accept-edits',
    model: 'gemini-3-pro',
    effort: 'medium',
    extraArgs: [],
    printTimeoutMs: 30_000,
    maxOutputBytes: 1_000_000,
    graceMs: 1_000,
    permissionMode: () => 'auto-allow',
    ...overrides,
  }
}

function baseDeps(client: AcpClient, child: FakeChild, overrides?: Partial<AcpProviderDeps>): AcpProviderDeps {
  // The deps interface expects node:child_process.ChildProcess; our FakeChild
  // only implements the handful of methods the provider actually calls. Cast
  // through unknown — the test controls both sides.
  const childProc = child as unknown as import('node:child_process').ChildProcess
  return {
    resolveExecutable: async () => '/usr/bin/agy',
    useCases: () => [],
    spawnAcpProcess: () => ({ process: childProc, client }),
    logger: fakeLogger,
    ...overrides,
  }
}

describe('AcpAntigravityProvider', () => {
  // Create a real accessible directory for each test (assertUsableCwd checks
  // accessSync + statSync).
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let tempDir: any
  // We can't use async beforeEach with node:test's describe directly in the
  // same way; instead create the dir synchronously-ish before each test.
  // Simplest: use a module-level promise resolved lazily.
  const cwdPromise = mkdtemp(join(tmpdir(), 'acp-provider-'))

  it('rejects an empty prompt', async () => {
    realCwd = await cwdPromise
    const { client } = scriptedClient([], { text: '' })
    const child = new FakeChild()
    const provider = new AcpAntigravityProvider(baseDeps(client, child), baseConfig())
    const request = { ...fakeRequest({ prompt: [{ type: 'text', text: '' }] }), cwd: realCwd } as ResolvedSubagentStartRequest
    await assert.rejects(provider.start(request), /delegation prompt is empty/i)
  })

  it('completes a normal turn and returns text output', async () => {
    realCwd = await cwdPromise
    const updates: AcpSessionUpdate[] = [
      { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Hello ' } },
      { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'world' } },
    ] as AcpSessionUpdate[]
    const { client } = scriptedClient(updates, { text: 'Hello world', stopReason: 'end_turn' })
    const child = new FakeChild()
    const provider = new AcpAntigravityProvider(baseDeps(client, child), baseConfig())

    const run = await provider.start({ ...fakeRequest(), cwd: realCwd } as ResolvedSubagentStartRequest)
    const result = await run.result
    assert.equal(result.stopReason, 'completed')
    const text = result.output.map(b => (b as { text?: string }).text ?? '').join('')
    assert.ok(text.includes('Hello'), `expected 'Hello' in output, got: ${text}`)
    assert.ok(text.includes('world'), `expected 'world' in output, got: ${text}`)
    await run.dispose()
  })

  it('enforces maxOutputBytes cap on accumulated output', async () => {
    realCwd = await cwdPromise
    // Send a huge message chunk that exceeds the cap.
    const hugeText = 'x'.repeat(2000)
    const updates: AcpSessionUpdate[] = [
      { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: hugeText } },
    ] as AcpSessionUpdate[]
    const { client } = scriptedClient(updates, { text: hugeText, stopReason: 'end_turn' })
    const child = new FakeChild()
    const provider = new AcpAntigravityProvider(
      baseDeps(client, child),
      baseConfig({ maxOutputBytes: 100 }), // tiny cap
    )

    const run = await provider.start({ ...fakeRequest(), cwd: realCwd } as ResolvedSubagentStartRequest)
    const result = await run.result
    assert.equal(result.stopReason, 'completed')
    const text = result.output.map(b => (b as { text?: string }).text ?? '').join('')
    // The output must be capped at ~100 bytes, not 2000.
    assert.ok(text.length <= 200, `output length ${text.length} exceeds cap`)
    await run.dispose()
  })

  it('auto-deny mode rejects tool permissions', async () => {
    realCwd = await cwdPromise
    const updates: AcpSessionUpdate[] = [
      { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'done' } },
    ] as AcpSessionUpdate[]
    // Track the permission request ID so we can verify the client's response.
    let permissionRequestId: number | null = null
    const { client, stdin, stdout } = scriptedClient(updates, { text: 'done', stopReason: 'end_turn' }, (id) => {
      permissionRequestId = id
    })
    // Capture the client's response to the permission request.
    // Note: the client responds to stdin (which the scripted server reads),
    // so we listen on stdin instead of stdout.
    let clientResponse: any = null
    let responseBuffer = ''
    stdin.on('data', (chunk: Buffer) => {
      responseBuffer += chunk.toString('utf8')
      let nl: number
      while ((nl = responseBuffer.indexOf('\n')) >= 0) {
        const line = responseBuffer.slice(0, nl)
        responseBuffer = responseBuffer.slice(nl + 1)
        if (line.trim() === '') continue
        try {
          const msg = JSON.parse(line)
          // The client responds to the permission request with id === permissionRequestId.
          if (msg.id === permissionRequestId && msg.result) {
            clientResponse = msg.result
          }
        } catch { /* not JSON */ }
      }
    })
    const child = new FakeChild()
    const provider = new AcpAntigravityProvider(
      baseDeps(client, child),
      baseConfig({ permissionMode: () => 'auto-deny' }),
    )

    const run = await provider.start({ ...fakeRequest(), cwd: realCwd } as ResolvedSubagentStartRequest)
    const result = await run.result
    assert.equal(result.stopReason, 'completed')
    // Verify the client responded with 'cancelled' (deny) to the permission request.
    assert.ok(permissionRequestId !== null, 'permission request should have been sent')
    assert.ok(clientResponse !== null, 'client should have responded to permission request')
    assert.equal(clientResponse.outcome.outcome, 'cancelled', 'auto-deny should cancel the permission request')
    await run.dispose()
  })

  it('auto-allow mode grants tool permissions', async () => {
    realCwd = await cwdPromise
    const updates: AcpSessionUpdate[] = [
      { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'done' } },
    ] as AcpSessionUpdate[]
    let permissionRequestId: number | null = null
    const { client, stdin, stdout } = scriptedClient(updates, { text: 'done', stopReason: 'end_turn' }, (id) => {
      permissionRequestId = id
    })
    let clientResponse: any = null
    let responseBuffer = ''
    stdin.on('data', (chunk: Buffer) => {
      responseBuffer += chunk.toString('utf8')
      let nl: number
      while ((nl = responseBuffer.indexOf('\n')) >= 0) {
        const line = responseBuffer.slice(0, nl)
        responseBuffer = responseBuffer.slice(nl + 1)
        if (line.trim() === '') continue
        try {
          const msg = JSON.parse(line)
          if (msg.id === permissionRequestId && msg.result) {
            clientResponse = msg.result
          }
        } catch { /* not JSON */ }
      }
    })
    const child = new FakeChild()
    const provider = new AcpAntigravityProvider(
      baseDeps(client, child),
      baseConfig({ permissionMode: () => 'auto-allow' }),
    )

    const run = await provider.start({ ...fakeRequest(), cwd: realCwd } as ResolvedSubagentStartRequest)
    const result = await run.result
    assert.equal(result.stopReason, 'completed')
    assert.ok(permissionRequestId !== null, 'permission request should have been sent')
    assert.ok(clientResponse !== null, 'client should have responded to permission request')
    assert.equal(clientResponse.outcome.outcome, 'selected', 'auto-allow should select an option')
    assert.ok(clientResponse.outcome.optionId === 'allow' || clientResponse.outcome.optionId === 'allow_always',
      'auto-allow should pick allow or allow_always')
    await run.dispose()
  })

  it('ask mode fails closed when no approval channel is available', async () => {
    realCwd = await cwdPromise
    const updates: AcpSessionUpdate[] = [
      { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'done' } },
    ] as AcpSessionUpdate[]
    let permissionRequestId: number | null = null
    // baseDeps provides NO approval channel → ask mode must deny (fail closed).
    const { client, stdin } = scriptedClient(updates, { text: 'done', stopReason: 'end_turn' }, (id) => {
      permissionRequestId = id
    })
    let clientResponse: any = null
    let responseBuffer = ''
    stdin.on('data', (chunk: Buffer) => {
      responseBuffer += chunk.toString('utf8')
      let nl: number
      while ((nl = responseBuffer.indexOf('\n')) >= 0) {
        const line = responseBuffer.slice(0, nl)
        responseBuffer = responseBuffer.slice(nl + 1)
        if (line.trim() === '') continue
        try {
          const msg = JSON.parse(line)
          if (msg.id === permissionRequestId && msg.result) clientResponse = msg.result
        } catch { /* not JSON */ }
      }
    })
    const child = new FakeChild()
    const provider = new AcpAntigravityProvider(
      baseDeps(client, child),
      baseConfig({ permissionMode: () => 'ask' }),
    )

    const run = await provider.start({ ...fakeRequest(), cwd: realCwd } as ResolvedSubagentStartRequest)
    const result = await run.result
    assert.equal(result.stopReason, 'completed')
    assert.ok(permissionRequestId !== null, 'permission request should have been sent')
    assert.ok(clientResponse !== null, 'client should have responded to permission request')
    assert.equal(clientResponse.outcome.outcome, 'cancelled', 'ask mode with no approval channel must fail closed')
    await run.dispose()
  })

  it('ask mode grants the single-use allow option when approval returns allowed-once', async () => {
    realCwd = await cwdPromise
    const updates: AcpSessionUpdate[] = [
      { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'done' } },
    ] as AcpSessionUpdate[]
    let permissionRequestId: number | null = null
    const { client, stdin } = scriptedClient(updates, { text: 'done', stopReason: 'end_turn' }, (id) => {
      permissionRequestId = id
    })
    let clientResponse: any = null
    let responseBuffer = ''
    stdin.on('data', (chunk: Buffer) => {
      responseBuffer += chunk.toString('utf8')
      let nl: number
      while ((nl = responseBuffer.indexOf('\n')) >= 0) {
        const line = responseBuffer.slice(0, nl)
        responseBuffer = responseBuffer.slice(nl + 1)
        if (line.trim() === '') continue
        try {
          const msg = JSON.parse(line)
          if (msg.id === permissionRequestId && msg.result) clientResponse = msg.result
        } catch { /* not JSON */ }
      }
    })
    const child = new FakeChild()
    const deps = baseDeps(client, child, {
      // Provide an approval channel that grants this one call.
      approval: () => ({
        request: async () => 'allowed-once' as const,
      }),
    })
    const provider = new AcpAntigravityProvider(
      deps,
      baseConfig({ permissionMode: () => 'ask' }),
    )

    const run = await provider.start({ ...fakeRequest(), cwd: realCwd } as ResolvedSubagentStartRequest)
    const result = await run.result
    assert.equal(result.stopReason, 'completed')
    assert.ok(permissionRequestId !== null, 'permission request should have been sent')
    assert.ok(clientResponse !== null, 'client should have responded to permission request')
    assert.equal(clientResponse.outcome.outcome, 'selected', 'ask mode with allowed-once must select an option')
    // Must pick the single-use 'allow', never escalate to 'allow_always'.
    assert.equal(clientResponse.outcome.optionId, 'allow', 'ask mode must not escalate to allow_always')
    await run.dispose()
  })

  it('ask mode cancels when the user rejects the approval', async () => {
    realCwd = await cwdPromise
    const updates: AcpSessionUpdate[] = [
      { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'done' } },
    ] as AcpSessionUpdate[]
    let permissionRequestId: number | null = null
    const { client, stdin } = scriptedClient(updates, { text: 'done', stopReason: 'end_turn' }, (id) => {
      permissionRequestId = id
    })
    let clientResponse: any = null
    let responseBuffer = ''
    stdin.on('data', (chunk: Buffer) => {
      responseBuffer += chunk.toString('utf8')
      let nl: number
      while ((nl = responseBuffer.indexOf('\n')) >= 0) {
        const line = responseBuffer.slice(0, nl)
        responseBuffer = responseBuffer.slice(nl + 1)
        if (line.trim() === '') continue
        try {
          const msg = JSON.parse(line)
          if (msg.id === permissionRequestId && msg.result) clientResponse = msg.result
        } catch { /* not JSON */ }
      }
    })
    const child = new FakeChild()
    const deps = baseDeps(client, child, {
      // Approval channel that rejects.
      approval: () => ({
        request: async () => 'rejected' as const,
      }),
    })
    const provider = new AcpAntigravityProvider(
      deps,
      baseConfig({ permissionMode: () => 'ask' }),
    )

    const run = await provider.start({ ...fakeRequest(), cwd: realCwd } as ResolvedSubagentStartRequest)
    const result = await run.result
    assert.equal(result.stopReason, 'completed')
    assert.ok(permissionRequestId !== null, 'permission request should have been sent')
    assert.ok(clientResponse !== null, 'client should have responded to permission request')
    assert.equal(clientResponse.outcome.outcome, 'cancelled', 'ask mode with rejected approval must cancel')
    await run.dispose()
  })

  it('handles a cancelled run gracefully', async () => {
    realCwd = await cwdPromise
    const controller = new AbortController()
    const { client } = scriptedClient([], { text: '', stopReason: 'end_turn' })
    const child = new FakeChild()
    const provider = new AcpAntigravityProvider(baseDeps(client, child), baseConfig())

    const run = await provider.start({ ...fakeRequest({ signal: controller.signal }), cwd: realCwd } as ResolvedSubagentStartRequest)
    // Cancel before the turn settles.
    controller.abort()
    const result = await run.result
    assert.equal(result.stopReason, 'aborted')
    await run.dispose()
  })
})

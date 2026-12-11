/**
 * Tests for the ACP JSON-RPC 2.0 client.
 *
 * Uses PassThrough streams to simulate the child process stdio without
 * spawning a real `agy acp --stdio` process.
 */
import { describe, it, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { PassThrough } from 'node:stream'
import { AcpClient, AcpError, AcpProcessError, type AcpSessionUpdate } from './acp-client.ts'

function makeStreams() {
  const stdin = new PassThrough()
  const stdout = new PassThrough()
  const stderr = new PassThrough()
  return { stdin, stdout, stderr }
}

function sendResponse(stdout: PassThrough, id: number, result: unknown) {
  stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\n')
}

function sendError(stdout: PassThrough, id: number, code: number, message: string) {
  stdout.write(JSON.stringify({ jsonrpc: '2.0', id, error: { code, message } }) + '\n')
}

function sendNotification(stdout: PassThrough, method: string, params?: Record<string, unknown>) {
  stdout.write(JSON.stringify({ jsonrpc: '2.0', method, params }) + '\n')
}

describe('AcpClient', () => {
  let client: AcpClient
  let stdin: PassThrough
  let stdout: PassThrough
  let stderr: PassThrough
  let pendingStdinChunks: string[] = []

  beforeEach(() => {
    const streams = makeStreams()
    stdin = streams.stdin
    stdout = streams.stdout
    stderr = streams.stderr
    pendingStdinChunks = []
    // Capture all stdin writes for later inspection
    stdin.on('data', chunk => pendingStdinChunks.push(chunk.toString()))
    client = new AcpClient({ stdin, stdout, stderr, requestTimeoutMs: 5000, graceMs: 1000 })
  })

  afterEach(async () => {
    if (!client.isClosed) await client.close().catch(() => {})
  })

  function waitForRequest(method: string, timeoutMs = 1000): Promise<{ id: number; params?: Record<string, unknown> }> {
    return new Promise((resolve, reject) => {
      const start = Date.now()
      const check = () => {
        for (let i = 0; i < pendingStdinChunks.length; i++) {
          const chunk = pendingStdinChunks[i]
          for (const line of chunk.split('\n')) {
            if (line.trim() === '') continue
            try {
              const msg = JSON.parse(line)
              if (msg.method === method && msg.id !== undefined) {
                // Remove this chunk from the array to avoid re-matching
                pendingStdinChunks.splice(i, 1)
                resolve(msg)
                return
              }
            } catch { /* skip */ }
          }
        }
        if (Date.now() - start > timeoutMs) {
          reject(new Error(`Timeout waiting for request: ${method}. Pending chunks: ${pendingStdinChunks.length}`))
          return
        }
        setTimeout(check, 10)
      }
      check()
    })
  }

  it('should parse initialize response', async () => {
    const initPromise = client.initialize()

    // Wait for and read the request that was sent
    const request = await waitForRequest('initialize')
    assert.equal(request.params?.protocolVersion, 1)

    // Send the response
    sendResponse(stdout, request.id, {
      protocolVersion: 1,
      agentCapabilities: { loadSession: true },
      agentInfo: { name: 'Test Agent', version: '1.0.0' },
    })

    const result = await initPromise
    assert.equal(result.protocolVersion, 1)
    assert.equal(result.agentInfo.name, 'Test Agent')
    assert.equal(client.capabilities?.agentInfo.version, '1.0.0')
  })

  it('should reject initialize with version mismatch', async () => {
    const initPromise = client.initialize()

    const request = await waitForRequest('initialize')

    sendResponse(stdout, request.id, {
      protocolVersion: 2,
      agentCapabilities: {},
      agentInfo: { name: 'Test', version: '1.0.0' },
    })

    await assert.rejects(initPromise, /protocol version mismatch/)
  })

  it('should create session and track activeSessionId', async () => {
    // First initialize
    const initPromise = client.initialize()
    const initRequest = await waitForRequest('initialize')
    sendResponse(stdout, initRequest.id, {
      protocolVersion: 1,
      agentCapabilities: { loadSession: true },
      agentInfo: { name: 'Test Agent', version: '1.0.0' },
    })
    await initPromise

    const sessionPromise = client.createSession('/tmp/test')
    const sessionRequest = await waitForRequest('session/new')
    assert.equal(sessionRequest.params?.cwd, '/tmp/test')

    sendResponse(stdout, sessionRequest.id, {
      sessionId: 'test-session-123',
      models: { availableModels: [] },
    })

    const session = await sessionPromise
    assert.equal(session.sessionId, 'test-session-123')
    assert.equal(client.activeSessionId, 'test-session-123')
  })

  it('should stream prompt chunks and collect text', async () => {
    // Initialize and create session
    const initPromise = client.initialize()
    const initRequest = await waitForRequest('initialize')
    sendResponse(stdout, initRequest.id, {
      protocolVersion: 1,
      agentCapabilities: { loadSession: true },
      agentInfo: { name: 'Test Agent', version: '1.0.0' },
    })
    await initPromise

    const sessionPromise = client.createSession('/tmp/test')
    const sessionRequest = await waitForRequest('session/new')
    sendResponse(stdout, sessionRequest.id, {
      sessionId: 'test-session-123',
      models: { availableModels: [] },
    })
    await sessionPromise

    const promptPromise = client.prompt('Hello')

    // Read the prompt request
    const promptRequest = await waitForRequest('session/prompt')
    assert.equal(promptRequest.params?.sessionId, 'test-session-123')

    // Stream some chunks
    sendNotification(stdout, 'session/update', {
      update: {
        sessionUpdate: 'agent_message_chunk',
        content: { type: 'text', text: 'Hello ' },
      },
    })
    sendNotification(stdout, 'session/update', {
      update: {
        sessionUpdate: 'agent_message_chunk',
        content: { type: 'text', text: 'world!' },
      },
    })

    // Send the final response
    sendResponse(stdout, promptRequest.id, { stopReason: 'end_turn' })

    const result = await promptPromise
    assert.equal(result.text, 'Hello world!')
    assert.equal(result.stopReason, 'end_turn')
  })

  it('should handle timeout on slow requests', async () => {
    const fastClient = new AcpClient({ stdin, stdout, stderr, requestTimeoutMs: 100, graceMs: 1000 })

    const promise = fastClient.initialize()

    // Don't send a response — let it timeout
    await assert.rejects(promise, /timed out/)
  })

  it('should handle permission requests', async () => {
    // Initialize
    const initPromise = client.initialize()
    const initRequest = await waitForRequest('initialize')
    sendResponse(stdout, initRequest.id, {
      protocolVersion: 1,
      agentCapabilities: { loadSession: true },
      agentInfo: { name: 'Test Agent', version: '1.0.0' },
    })
    await initPromise

    let permissionReceived = false
    client.setPermissionHandler(async (req) => {
      permissionReceived = true
      assert.equal(req.sessionId, 'test-session')
      return { optionId: 'allow' }
    })

    // Simulate agent requesting permission
    stdout.write(JSON.stringify({
      jsonrpc: '2.0',
      id: 999,
      method: 'session/request_permission',
      params: {
        sessionId: 'test-session',
        toolCall: { toolCallId: 'tc-1', title: 'Execute command' },
        options: [{ optionId: 'allow', name: 'Allow' }],
      },
    }) + '\n')

    // Wait for the response
    const response = await new Promise<unknown>(resolve => {
      stdin.once('data', chunk => {
        const msg = JSON.parse(chunk.toString().trim())
        resolve(msg)
      })
    })

    const msg = response as { id: number; result?: { outcome: { outcome: string; optionId?: string } }; error?: { message: string } }
    assert.equal(msg.id, 999)
    assert.ok(msg.result)
    assert.equal(msg.result!.outcome.outcome, 'selected')
    assert.equal(msg.result!.outcome.optionId, 'allow')
    assert.ok(permissionReceived)
  })

  it('should reject unknown client methods', async () => {
    // Initialize
    const initPromise = client.initialize()
    const initRequest = await waitForRequest('initialize')
    sendResponse(stdout, initRequest.id, {
      protocolVersion: 1,
      agentCapabilities: { loadSession: true },
      agentInfo: { name: 'Test Agent', version: '1.0.0' },
    })
    await initPromise

    // Agent sends an unknown request
    stdout.write(JSON.stringify({
      jsonrpc: '2.0',
      id: 1000,
      method: 'unknown/method',
      params: {},
    }) + '\n')

    // Wait for the response - check all chunks
    let response: unknown
    const start = Date.now()
    while (Date.now() - start < 1000) {
      for (let i = 0; i < pendingStdinChunks.length; i++) {
        const chunk = pendingStdinChunks[i]
        for (const line of chunk.split('\n')) {
          if (line.trim() === '') continue
          try {
            const msg = JSON.parse(line)
            if (msg.id === 1000) {
              response = msg
              pendingStdinChunks.splice(i, 1)
              break
            }
          } catch { /* skip */ }
        }
        if (response) break
      }
      if (response) break
      await new Promise(resolve => setTimeout(resolve, 10))
    }

    assert.ok(response, 'Should have received a response')
    const msg = response as { id: number; error?: { code: number; message: string } }
    assert.equal(msg.id, 1000)
    assert.ok(msg.error)
    assert.equal(msg.error!.code, -32601)
  })

  it('should close cleanly and reject pending requests', async () => {
    const promise = client.initialize()

    // Read the request
    await waitForRequest('initialize')

    await client.close()

    await assert.rejects(promise, /Client closed/)
    assert.ok(client.isClosed)
  })

  it('should handle stream end gracefully', async () => {
    const promise = client.initialize()

    // Read the request
    await waitForRequest('initialize')

    // Simulate process exit
    stdout.end()

    await assert.rejects(promise, /ACP process exited/)
  })

  it('should forward session/update to registered handlers', async () => {
    // Initialize
    const initPromise = client.initialize()
    const initRequest = await waitForRequest('initialize')
    sendResponse(stdout, initRequest.id, {
      protocolVersion: 1,
      agentCapabilities: { loadSession: true },
      agentInfo: { name: 'Test Agent', version: '1.0.0' },
    })
    await initPromise

    const updates: AcpSessionUpdate[] = []
    client.onSessionUpdate(update => updates.push(update))

    sendNotification(stdout, 'session/update', {
      update: { sessionUpdate: 'plan', entries: [{ content: 'step 1' }] },
    })

    // Give the event loop a tick to process
    await new Promise(resolve => setTimeout(resolve, 50))

    assert.equal(updates.length, 1)
    assert.equal(updates[0].sessionUpdate, 'plan')
  })
})
// ---------------------------------------------------------------------------
// Regression tests for the round-2 review fixes (C3 close(), C4 markClosed(),
// I1 printTimeoutMs:0 indefinite).
// ---------------------------------------------------------------------------

describe('AcpClient lifecycle regressions', () => {
  let stdin: PassThrough, stdout: PassThrough, stderr: PassThrough

  beforeEach(() => {
    const s = makeStreams()
    stdin = s.stdin; stdout = s.stdout; stderr = s.stderr
  })

  it('close() sends session/close before killing the process', async () => {
    const client = new AcpClient({ stdin, stdout, stderr, requestTimeoutMs: 5000 })
    const initPromise = client.initialize({ protocolVersion: 1 })
    sendResponse(stdout, 1, { protocolVersion: 1 })
    await initPromise

    const createPromise = client.createSession('/tmp', [])
    sendResponse(stdout, 2, { sessionId: 's-1' })
    await createPromise

    // close() should send session/close and wait up to 2s for the response.
    // close() takes no sessionId — it closes the active session.
    const closePromise = client.close()
    // The server responds to session/close (request id 3).
    sendResponse(stdout, 3, {})
    await closePromise

    // After close, the client is marked closed (isClosed is a getter).
    assert.equal(client.isClosed, true)
  })

  it('markClosed() rejects pending requests and prevents new ones', async () => {
    const client = new AcpClient({ stdin, stdout, stderr, requestTimeoutMs: 5000 })
    const initPromise = client.initialize({ protocolVersion: 1 })
    sendResponse(stdout, 1, { protocolVersion: 1 })
    await initPromise

    // Start a request that will never get a response.
    // prompt(text, options?) — the first arg is the prompt text.
    const promptPromise = client.prompt('hi', { sessionId: 's-1' })
    // Simulate process death.
    client.markClosed()

    await assert.rejects(promptPromise, /closed/i)
    await assert.rejects(client.prompt('again', { sessionId: 's-1' }), /closed/i)
  })

  it('printTimeoutMs:0 means no timer (indefinite)', async () => {
    const client = new AcpClient({ stdin, stdout, stderr, requestTimeoutMs: 0 })
    const initPromise = client.initialize({ protocolVersion: 1 })
    sendResponse(stdout, 1, { protocolVersion: 1 })
    await initPromise

    // With timeoutMs:0 the request should NOT time out after 30s (or any
    // short window). We verify by waiting 100ms — far less than any timer
    // would fire — and confirming the request is still pending.
    const promptPromise = client.prompt('long task', { sessionId: 's-1', timeoutMs: 0 })
    await new Promise(r => setTimeout(r, 100))
    // The promise should still be pending (not rejected).
    let settled = false
    promptPromise.then(() => { settled = true }).catch(() => { settled = true })
    await new Promise(r => setTimeout(r, 50))
    assert.equal(settled, false, 'request with timeoutMs:0 must not time out')

    // Clean up.
    client.markClosed()
    await promptPromise.catch(() => {})
  })
})

/**
 * ACP (Agent Client Protocol) JSON-RPC 2.0 client for the Antigravity CLI.
 *
 * Manages a persistent `agy acp --stdio` process with bidirectional pipe stdio.
 * Implements the client side of the ACP protocol: initialize, session lifecycle,
 * prompt turns with streaming notifications, cancellation, and permission requests.
 *
 * Protocol reference: https://agentclientprotocol.com/protocol/v1/overview
 */
import type { Writable, Readable } from 'node:stream';
import { spawn } from 'node:child_process';

// ─── Protocol types ──────────────────────────────────────────────────────────

export interface AcpJsonRpcRequest {
  jsonrpc: '2.0';
  id: number | string;
  method: string;
  params?: Record<string, unknown>;
}

export interface AcpJsonRpcResponse {
  jsonrpc: '2.0';
  id: number | string;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

export interface AcpJsonRpcNotification {
  jsonrpc: '2.0';
  method: string;
  params?: Record<string, unknown>;
}

export type AcpMessage = AcpJsonRpcRequest | AcpJsonRpcResponse | AcpJsonRpcNotification;

export interface AcpAgentCapabilities {
  loadSession?: boolean;
  promptCapabilities?: { image?: boolean; audio?: boolean; embeddedContext?: boolean };
  sessionCapabilities?: Record<string, unknown>;
  auth?: Record<string, unknown>;
  _meta?: Record<string, unknown>;
}

export interface AcpInitializeResult {
  protocolVersion: number;
  agentCapabilities: AcpAgentCapabilities;
  agentInfo: { name: string; version: string };
  authMethods?: Array<{ id: string; name: string; description?: string }>;
}

export interface AcpSessionInfo {
  sessionId: string;
  models?: { availableModels?: Array<{ modelId: string; name?: string }> };
}

export interface AcpSessionUpdate {
  sessionUpdate: string;
  sessionId?: string;
  [key: string]: unknown;
}

export interface AcpPermissionRequest {
  sessionId: string;
  toolCall: {
    sessionUpdate?: string;
    toolCallId: string;
    name?: string;
    title?: string;
    kind?: string;
    status?: string;
    args?: unknown;
    rawInput?: unknown;
    content?: unknown[];
    locations?: unknown[];
  };
  options: Array<{ optionId: string; name: string; kind?: string }>;
}

export interface AcpUsageUpdate {
  used: number;
  size?: number;
  remaining?: number;
  reset?: string;
}

export type AcpNotificationHandler = (method: string, params: Record<string, unknown>) => void;
export type AcpSessionUpdateHandler = (update: AcpSessionUpdate) => void;
export type AcpPermissionHandler = (request: AcpPermissionRequest) => Promise<{ optionId: string } | null>;

/** Result of a completed `session/prompt` turn. */
export interface AcpPromptResult {
  /** Accumulated agent message text for the turn. */
  text: string;
  /** `end_turn` = normal completion; also `refusal`, `cancelled`, `max_tokens`. */
  stopReason?: string;
  usage?: {
    inputTokens?: number;
    outputTokens?: number;
    cachedReadTokens?: number;
    cachedWriteTokens?: number;
    thoughtTokens?: number;
    totalTokens?: number;
  };
}

// ─── Error types ─────────────────────────────────────────────────────────────

export class AcpError extends Error {
  public readonly code: number
  public readonly data?: unknown

  constructor(message: string, code: number, data?: unknown) {
    super(message)
    this.name = 'AcpError'
    this.code = code
    this.data = data
  }
}

export class AcpProcessError extends Error {
  public readonly exitCode: number | null
  public readonly signal: string | null

  constructor(message: string, exitCode: number | null, signal: string | null) {
    super(message)
    this.name = 'AcpProcessError'
    this.exitCode = exitCode
    this.signal = signal
  }
}

// ─── Client ──────────────────────────────────────────────────────────────────

export interface AcpClientOptions {
  /** Stdin writable stream to the child process. */
  stdin: Writable;
  /** Stdout readable stream from the child process. */
  stdout: Readable;
  /** Stderr readable stream from the child process (for diagnostics). */
  stderr?: Readable;
  /** Timeout for RPC requests in ms. Default: 30000. 0 waits indefinitely. */
  requestTimeoutMs?: number;
  /** Grace period for process termination in ms. Default: 5000. */
  graceMs?: number;
  /** Max accumulated chars in prompt() before truncation. Default: 16 MiB chars.
   *  Transport-level safety net against unbounded buffer growth on verbose turns. */
  maxPromptChars?: number;
  /** Callback when the process exits unexpectedly. */
  onExit?: (code: number | null, signal: string | null) => void;
}

/**
 * ACP protocol client managing a persistent JSON-RPC connection over stdio.
 *
 * Lifecycle:
 * 1. Construct with stdin/stdout streams from a spawned `agy acp --stdio` process.
 * 2. Call `initialize()` to negotiate protocol version and capabilities.
 * 3. Call `createSession()` or `loadSession()` to start/resume a session.
 * 4. Call `prompt()` to send a prompt and stream the response.
 * 5. Call `close()` to shut down cleanly.
 */
export class AcpClient {
  private readonly stdin: Writable;
  private readonly stdout: Readable;
  private readonly stderr: Readable | undefined;
  private readonly requestTimeoutMs: number;
  private readonly graceMs: number;
  private readonly maxPromptChars: number;
  private readonly onExit: ((code: number | null, signal: string | null) => void) | undefined;

  private nextId = 1;
  private readonly pending = new Map<number | string, {
    resolve: (value: unknown) => void;
    reject: (reason: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  }>();

  private buffer = '';
  private closed = false;
  /** True while close() is in flight: new external requests are blocked, but
   *  the internal session/close RPC is still allowed through. */
  private closing = false;

  /** Memoized close() promise so concurrent callers share one shutdown sequence. */
  private closePromise: Promise<void> | null = null;
  private readonly notificationHandlers: AcpNotificationHandler[] = [];
  private readonly sessionUpdateHandlers: AcpSessionUpdateHandler[] = [];
  private permissionHandler: AcpPermissionHandler | null = null;

  /** Parsed capabilities from initialize. */
  public capabilities: AcpInitializeResult | null = null;
  /** Current active session ID, if any. */
  public activeSessionId: string | null = null;

  /** Optional debug hooks for raw JSON-RPC traffic (used by trial scripts). */
  public onStdinChunk: ((data: string) => void) | null = null;
  public onStdoutChunk: ((data: string) => void) | null = null;

  constructor(options: AcpClientOptions) {
    this.stdin = options.stdin;
    this.stdout = options.stdout;
    this.stderr = options.stderr;
    this.requestTimeoutMs = options.requestTimeoutMs ?? 30_000;
    this.graceMs = options.graceMs ?? 5_000;
    this.maxPromptChars = options.maxPromptChars ?? 16 * 1024 * 1024;
    this.onExit = options.onExit;

    // Start reading stdout for JSON-RPC messages
    this.stdout.setEncoding('utf8');
    this.stdout.on('data', (chunk: string) => this.onData(chunk));
    this.stdout.on('end', () => this.onStreamEnd());
    this.stdout.on('error', () => this.onStreamEnd());

    // Capture stderr for diagnostics
    if (this.stderr) {
      this.stderr.setEncoding('utf8');
      this.stderr.on('data', () => { /* discard — diagnostics only */ });
    }
  }

  // ─── Public API ────────────────────────────────────────────────────────────

  /** Send an `initialize` request and negotiate protocol capabilities. */
  async initialize(clientCapabilities?: Record<string, unknown>, options?: { timeoutMs?: number }): Promise<AcpInitializeResult> {
    const result = await this.request<AcpInitializeResult>('initialize', {
      protocolVersion: 1,
      clientCapabilities: clientCapabilities ?? {
        fs: { readTextFile: false, writeTextFile: false },
        terminal: false,
      },
    }, options?.timeoutMs);

    if (result.protocolVersion !== 1) {
      throw new AcpError(
        `ACP protocol version mismatch: server returned ${result.protocolVersion}, client expects 1`,
        -32600,
      );
    }

    this.capabilities = result;
    return result;
  }

  /** Create a new session via `session/new`. The agent accepts optional
   *  `model` and `effort` params selecting the session's model/effort tier
   *  (see `models.availableModels` in the result). */
  async createSession(
    cwd: string,
    mcpServers?: unknown[],
    modelOptions?: { model?: string; effort?: string },
    options?: { timeoutMs?: number },
  ): Promise<AcpSessionInfo> {
    const params: Record<string, unknown> = {
      cwd,
      mcpServers: mcpServers ?? [],
    };
    if (modelOptions?.model) params.model = modelOptions.model;
    if (modelOptions?.effort) params.effort = modelOptions.effort;
    const result = await this.request<AcpSessionInfo>('session/new', params, options?.timeoutMs);
    this.activeSessionId = result.sessionId;
    return result;
  }

  /** Load an existing session via `session/load`. */
  async loadSession(
    sessionId: string,
    cwd: string,
    mcpServers?: unknown[],
    modelOptions?: { model?: string; effort?: string },
    options?: { timeoutMs?: number },
  ): Promise<AcpSessionInfo> {
    const params: Record<string, unknown> = {
      sessionId,
      cwd,
      mcpServers: mcpServers ?? [],
    };
    if (modelOptions?.model) params.model = modelOptions.model;
    if (modelOptions?.effort) params.effort = modelOptions.effort;
    const result = await this.request<AcpSessionInfo>('session/load', params, options?.timeoutMs);
    this.activeSessionId = sessionId;
    return result;
  }

  /**
   * Send a prompt to the active session and stream the response.
   *
   * Registers a temporary session-update handler that collects agent message
   * chunks. The turn completes when the `session/prompt` RPC resolves — the
   * agent sends its final `stopReason` there (`end_turn` = normal completion,
   * `refusal` / `cancelled` / `max_tokens` = abnormal).
   *
   * @returns The accumulated text plus the stop reason and usage.
   */
  async prompt(
    text: string,
    options?: {
      sessionId?: string;
      onUpdate?: (update: AcpSessionUpdate) => void;
      timeoutMs?: number;
    },
  ): Promise<AcpPromptResult> {
    const sessionId = options?.sessionId ?? this.activeSessionId;
    if (!sessionId) {
      throw new AcpError('No active session. Call createSession() or loadSession() first.', -32600);
    }

    const timeoutMs = options?.timeoutMs ?? this.requestTimeoutMs;
    const chunks: string[] = [];
    // Cap the accumulated text so a verbose agent cannot grow this buffer
    // without bound (OOM risk on long turns). The provider's own maxOutputBytes
    // cap governs the returned output; this is a transport-level safety net.
    const maxChars = this.maxPromptChars;
    let charCount = 0;

    // Register a temporary handler to collect streaming updates for THIS
    // session only. Without the sessionId filter, updates from concurrent
    // sessions would be mixed into this turn's text.
    const handler = (update: AcpSessionUpdate): void => {
      if (update.sessionId !== undefined && update.sessionId !== sessionId) return;
      if (update.sessionUpdate === 'agent_message_chunk') {
        const content = update.content as { type?: string; text?: string } | undefined;
        if (content?.text && charCount < maxChars) {
          const remaining = maxChars - charCount;
          const text = content.text.slice(0, remaining);
          chunks.push(text);
          charCount += text.length;
        }
      }
      // Forward to caller's handler if provided
      options?.onUpdate?.(update);
    };

    this.sessionUpdateHandlers.push(handler);

    try {
      // Send the prompt request and wait for the turn-complete response.
      const result = await this.request<Record<string, unknown>>('session/prompt', {
        sessionId,
        prompt: [{ type: 'text', text }],
      }, timeoutMs);

      return {
        text: chunks.join(''),
        stopReason: typeof result?.stopReason === 'string' ? result.stopReason : undefined,
        usage: result?.usage as AcpPromptResult['usage'] | undefined,
      };
    } finally {
      // Remove the temporary handler
      const idx = this.sessionUpdateHandlers.indexOf(handler);
      if (idx >= 0) this.sessionUpdateHandlers.splice(idx, 1);
    }
  }

  /** Cancel the current prompt turn via `session/cancel` notification. */
  async cancel(sessionId?: string): Promise<void> {
    const sid = sessionId ?? this.activeSessionId;
    if (!sid) return;
    this.notify('session/cancel', { sessionId: sid });
  }

  /** Close a session via `session/close`. */
  async closeSession(sessionId?: string, options?: { timeoutMs?: number }): Promise<void> {
    const sid = sessionId ?? this.activeSessionId;
    if (!sid) return;
    try {
      // allowWhileClosing: the internal close() path sets `closing` before
      // calling this, so the session/close RPC must be allowed through.
      await this.request('session/close', { sessionId: sid }, options?.timeoutMs, true);
    } catch {
      // Session might already be closed — not fatal
    }
    if (this.activeSessionId === sid) {
      this.activeSessionId = null;
    }
  }

  /** List sessions via `session/list`. */
  async listSessions(): Promise<Array<{ sessionId: string; title?: string }>> {
    const result = await this.request<{ sessions?: Array<{ sessionId: string; title?: string }> }>(
      'session/list', {},
    );
    return result.sessions ?? [];
  }

  /** Register a handler for all notifications (including session/update). */
  onNotification(handler: AcpNotificationHandler): void {
    this.notificationHandlers.push(handler);
  }

  /** Register a handler for session/update notifications specifically. */
  onSessionUpdate(handler: AcpSessionUpdateHandler): void {
    this.sessionUpdateHandlers.push(handler);
  }

  /** Register a handler for session/request_permission (client-side method). */
  setPermissionHandler(handler: AcpPermissionHandler | null): void {
    this.permissionHandler = handler;
  }

  /**
   * Gracefully close the connection: block new external requests, send
   * session/close (with a short timeout so we never hang for the full
   * requestTimeoutMs), reject pending requests, and signal the process to
   * exit.
   *
   * Uses a `closing` flag so the internal session/close RPC can still be
   * transmitted while external callers are rejected — without it, marking
   * `closed` first would make `request()` reject the session/close before
   * it is ever written to stdin.
   */
  async close(): Promise<void> {
    if (this.closed) return;
    // Single-flight: if close() is already in progress, share its promise.
    if (this.closePromise !== null) return this.closePromise;
    this.closePromise = this.doClose();
    return this.closePromise;
  }

  private async doClose(): Promise<void> {
    this.closing = true;

    // Best-effort session close with a short timeout. The `closing` flag
    // lets this internal request through while external ones are blocked.
    if (this.activeSessionId) {
      await this.closeSession(undefined, { timeoutMs: 2000 }).catch(() => {});
    }

    // Now fully closed: reject all pending requests and end stdin.
    this.closed = true;
    for (const [id, entry] of this.pending) {
      clearTimeout(entry.timer);
      entry.reject(new AcpProcessError('Client closed', null, null));
    }
    this.pending.clear();

    // Close stdin to signal the child process
    this.stdin.end();
  }

  /** Whether the client has been closed. */
  get isClosed(): boolean {
    return this.closed;
  }

  /**
   * Mark the client as closed without performing the full close sequence.
   * Used when the underlying process exits unexpectedly — rejects pending
   * requests and prevents new ones, but does not attempt session/close or
   * stdin.end() since the process is already gone.
   */
  markClosed(): void {
    if (this.closed) return;
    this.closed = true;
    for (const [id, entry] of this.pending) {
      clearTimeout(entry.timer);
      entry.reject(new AcpProcessError('Client closed', null, null));
    }
    this.pending.clear();
  }

  // ─── Internal: JSON-RPC transport ──────────────────────────────────────────

  /** Send a JSON-RPC request and wait for the matching response.
   *
   *  `allowWhileClosing` lets internal shutdown RPCs (session/close) through
   *  while external callers are blocked during close().
   */
  private request<T>(method: string, params?: Record<string, unknown>, timeoutMs?: number, allowWhileClosing = false): Promise<T> {
    if (this.closed || (this.closing && !allowWhileClosing)) {
      return Promise.reject(new AcpProcessError('Client is closed', null, null));
    }

    const id = this.nextId++;
    const message: AcpJsonRpcRequest = { jsonrpc: '2.0', id, method, params };

    return new Promise<T>((resolve, reject) => {
      // timeoutMs === 0 (or Infinity) means "wait indefinitely" — no timer.
      const effectiveTimeout = timeoutMs ?? this.requestTimeoutMs;
      let timer: ReturnType<typeof setTimeout>;
      if (effectiveTimeout > 0 && Number.isFinite(effectiveTimeout)) {
        timer = setTimeout(() => {
          this.pending.delete(id);
          reject(new AcpError(`Request timed out: ${method} (id=${id})`, -32000));
        }, effectiveTimeout);
      } else {
        timer = null as unknown as ReturnType<typeof setTimeout>;
      }

      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject, timer });

      this.writeLine(message);
    });
  }

  /** Send a JSON-RPC notification (no response expected). */
  private notify(method: string, params?: Record<string, unknown>): void {
    if (this.closed || this.closing) return;
    const message: AcpJsonRpcNotification = { jsonrpc: '2.0', method, params };
    this.writeLine(message);
  }

  /** Serialize a message as newline-delimited JSON and write to stdin. */
  private writeLine(message: AcpMessage): void {
    // I5/I3: Guard against writing to an ended/destroyed stream. Node emits
    // ERR_STREAM_WRITE_AFTER_END as an async 'error' event (not a sync throw),
    // so a try/catch around .write() won't catch it. Check stream state first.
    if (this.closed || this.stdin.writableEnded || this.stdin.destroyed) {
      // I3: If the stream is dead but we haven't marked ourselves closed yet,
      // trigger onStreamEnd so pending request() promises reject immediately
      // instead of hanging until timeout (which may be indefinite).
      if (!this.closed) this.onStreamEnd();
      return;
    }
    try {
      const json = JSON.stringify(message);
      if (this.onStdinChunk) this.onStdinChunk(json);
      this.stdin.write(json + '\n');
    } catch (err) {
      // Stream write failed — process likely dead
      this.onStreamEnd();
    }
  }

  /** Process incoming data from stdout, splitting on newlines. */
  private onData(chunk: string): void {
    if (this.onStdoutChunk) this.onStdoutChunk(chunk);
    this.buffer += chunk;

    // Process complete lines
    let newlineIdx: number;
    while ((newlineIdx = this.buffer.indexOf('\n')) >= 0) {
      const line = this.buffer.slice(0, newlineIdx).trim();
      this.buffer = this.buffer.slice(newlineIdx + 1);

      if (line.length === 0) continue;

      let message: AcpMessage;
      try {
        const parsed = JSON.parse(line);
        if (parsed === null || typeof parsed !== 'object') {
          // Not a valid JSON-RPC message — skip
          continue;
        }
        message = parsed as AcpMessage;
      } catch {
        // Not valid JSON — skip (might be a log line)
        continue;
      }

      this.dispatch(message);
    }
  }

  /** Dispatch a parsed JSON-RPC message. */
  private dispatch(message: AcpMessage): void {
    // Response to a pending request
    if ('id' in message && message.id !== undefined && ('result' in message || 'error' in message)) {
      const response = message as AcpJsonRpcResponse;
      const entry = this.pending.get(response.id);
      if (entry) {
        clearTimeout(entry.timer);
        this.pending.delete(response.id);

        if (response.error) {
          entry.reject(new AcpError(
            response.error.message,
            response.error.code,
            response.error.data,
          ));
        } else {
          entry.resolve(response.result);
        }
      }
      return;
    }

    // Notification (no id, has method)
    if ('method' in message && !('id' in message && message.id !== undefined)) {
      const notification = message as AcpJsonRpcNotification;
      this.handleNotification(notification);
      return;
    }

    // Client-side request from the agent (e.g. session/request_permission)
    if ('id' in message && message.id !== undefined && 'method' in message) {
      const request = message as AcpJsonRpcRequest;
      this.handleClientRequest(request);
    }
  }

  /** Handle a notification from the agent. */
  private handleNotification(notification: AcpJsonRpcNotification): void {
    const { method, params } = notification;

    // Forward to general notification handlers
    for (const handler of this.notificationHandlers) {
      try { handler(method, params ?? {}); } catch { /* handler error */ }
    }

    // Handle session/update specifically
    if (method === 'session/update') {
      // The ACP spec puts sessionId on params, not params.update. Propagate it
      // so prompt()'s per-session filter works for concurrent sessions.
      const update = params?.update as AcpSessionUpdate | undefined;
      // I6: Guard against malformed params.update (primitive instead of object).
      if (update && typeof update === 'object') {
        const paramsSessionId = (params as Record<string, unknown>)?.sessionId as string | undefined
        if (paramsSessionId !== undefined && update.sessionId === undefined) {
          update.sessionId = paramsSessionId
        }
        // I6: Iterate over a copy so a handler unregistering itself during
        // dispatch doesn't corrupt the iteration.
        for (const handler of [...this.sessionUpdateHandlers]) {
          try { handler(update); } catch { /* handler error */ }
        }
      }
    }
  }

  /** Handle a request from the agent that expects a response (client-side). */
  private async handleClientRequest(request: AcpJsonRpcRequest): Promise<void> {
    // I5: Guard against writing to a dead/closing stdin.
    if (this.closed || this.closing) return;
    const { id, method, params } = request;

    if (method === 'session/request_permission') {
      try {
        const permissionReq = params as unknown as AcpPermissionRequest;
        let result: { outcome: { outcome: 'selected'; optionId: string } | { outcome: 'cancelled' } };
        if (this.permissionHandler) {
          const handlerResult = await this.permissionHandler(permissionReq);
          // Re-check closed after the async handler resolves: the process may
          // have died while we were prompting the user. Writing to a dead
          // stdin would throw ERR_STREAM_WRITE_AFTER_END; return early
          // instead of falling through to writeLine.
          if (this.closed || this.closing) {
            return;
          }
          if (handlerResult && handlerResult.optionId) {
            result = { outcome: { outcome: 'selected', optionId: handlerResult.optionId } };
          } else {
            result = { outcome: { outcome: 'cancelled' } };
          }
        } else {
          // No handler registered — fail closed (deny)
          result = { outcome: { outcome: 'cancelled' } };
        }
        this.writeLine({ jsonrpc: '2.0', id, result } as AcpJsonRpcResponse);
      } catch (err) {
        // Guard against writing to a dead stdin in the error path too.
        if (this.closed || this.closing) return;
        this.writeLine({
          jsonrpc: '2.0', id,
          error: { code: -32000, message: err instanceof Error ? err.message : 'Permission handler error' },
        } as AcpJsonRpcResponse);
      }
      return;
    }

    // Unknown client request — respond with method not found
    this.writeLine({
      jsonrpc: '2.0', id,
      error: { code: -32601, message: `Unsupported client method: ${method}` },
    } as AcpJsonRpcResponse);
  }

  /** Handle stream end — process exited. */
  private onStreamEnd(): void {
    if (this.closed) return;
    this.closed = true;

    // Reject all pending requests
    for (const [, entry] of this.pending) {
      clearTimeout(entry.timer);
      entry.reject(new AcpProcessError('ACP process exited', null, null));
    }
    this.pending.clear();

    if (this.onExit) {
      this.onExit(null, null);
    }
  }
}

// ─── Factory ─────────────────────────────────────────────────────────────────

export interface AcpClientSpawnOptions {
  /** Path to the agy binary. Default: 'agy'. */
  command?: string;
  /** Additional arguments for agy acp. */
  extraArgs?: string[];
  /** Working directory for the session. */
  cwd: string;
  /** Request timeout in ms. */
  requestTimeoutMs?: number;
  /** Grace period for termination in ms. */
  graceMs?: number;
  /**
   * Environment variables for the child process. REQUIRED: passing undefined
   * would make Node inherit the entire process.env (leaking DSH_* secrets).
   * The caller must supply an explicitly scoped env (see agyEnv()).
   */
  env: Record<string, string>;
}

/**
 * Spawn an `agy acp --stdio` process and return a connected AcpClient.
 *
 * This is a convenience wrapper that uses Node's child_process directly
 * (not through DSH's subprocess seam) because we need persistent pipe
 * stdio with raw stream access, which the seam provides but requires
 * more boilerplate to set up for the ACP protocol.
 *
 * @returns The connected client and the child process handle.
 */
export function spawnAcpProcess(options: AcpClientSpawnOptions): {
  client: AcpClient;
  process: import('node:child_process').ChildProcess;
} {
  const args = ['acp', '--stdio', ...(options.extraArgs ?? [])];
  const child = spawn(options.command ?? 'agy', args, {
    cwd: options.cwd,
    stdio: ['pipe', 'pipe', 'pipe'],
    // Do NOT spread process.env: it leaks DSH_* harness variables and
    // secrets into the child. Only pass the explicitly scoped env.
    // `env` is required (not optional) — undefined would make Node
    // inherit the entire process.env, defeating this isolation.
    env: options.env,
    // Do NOT pass signal to spawn(): it kills the child immediately on
    // abort, bypassing the graceful session/cancel → SIGTERM → SIGKILL
    // sequence. The caller (AcpAntigravityProvider) wires abort handling
    // via request.signal.addEventListener + client.cancel() instead.
  });

  // Prevent unhandled 'error' events from crashing the process.
  child.on('error', () => { /* client handles cleanup via markClosed */ })
  child.stdin!.on('error', () => { /* EPIPE when child exits; safe to ignore */ })

  const client = new AcpClient({
    stdin: child.stdin!,
    stdout: child.stdout!,
    stderr: child.stderr!,
    requestTimeoutMs: options.requestTimeoutMs,
    graceMs: options.graceMs,
  });

  // 'close' (not 'exit'): Node emits 'exit' before buffered stdout drains;
  // 'close' fires after all stdio streams finish, so markClosed() won't
  // discard a final batch of notifications.
  child.on('close', () => {
    client.markClosed();
  });

  return { client, process: child };
}
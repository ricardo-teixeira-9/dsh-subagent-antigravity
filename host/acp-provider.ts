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
import type { SessionId } from '@deepseek-ai/dsh-session'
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
import type { QuotaGate } from './quota.ts'
import type { UseCase } from './types.ts'
import { AcpClient, AcpError, type AcpSessionUpdate, type AcpUsageUpdate } from './acp-client.ts'

const DIAGNOSTIC_LIMIT = 4_096

function clip(text: string): string {
  if (text.length <= DIAGNOSTIC_LIMIT) return text
  return text.slice(0, DIAGNOSTIC_LIMIT) + '\n[truncated]'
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
   * Spawn the `agy acp --stdio` process with bidirectional pipe stdio.
   * Returns the child process and its stdin/stdout streams.
   */
  spawnAcpProcess(options: {
    executable: string
    cwd: string
    args: readonly string[]
    env: Record<string, string>
    signal?: AbortSignal
  }): {
    process: import('node:child_process').ChildProcess
    client: AcpClient
  }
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

  /** Build the `agy acp` argv for this delegation. */
  private buildArgs(model: string, effort: string, mode: string, sandbox: boolean): string[] {
    const args: string[] = ['acp', '--stdio']
    if (model !== undefined && model !== '') args.push('--model', model)
    if (effort !== undefined && effort !== '') args.push('--effort', effort)
    // agy acp has no --mode flag; mode is a headless-only concept.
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
    const { model, effort, mode, sandbox } = this.route(request)
    const args = this.buildArgs(model, effort, mode, sandbox)

    // Spawn the ACP process
    const { process: child, client } = this.deps.spawnAcpProcess({
      executable,
      cwd,
      args,
      env: this.agyEnv(),
      signal: request.signal,
    })

    let cancelled = false
    const onAbort = () => {
      cancelled = true
      // Try graceful ACP cancel first, then kill
      client.cancel().catch(() => {})
      setTimeout(() => {
        try { child.kill('SIGTERM') } catch { /* already dead */ }
      }, this.config.graceMs)
    }
    request.signal.addEventListener('abort', onAbort)

    // Accumulated output and tool call log for this turn
    const outputChunks: string[] = []
    const toolCalls: string[] = []
    const thoughts: string[] = []
    let lastUsage: AcpUsageUpdate | null = null
    let byteCount = 0

    // Register streaming handler
    client.onSessionUpdate((update: AcpSessionUpdate) => {
      if (byteCount >= this.config.maxOutputBytes) return

      switch (update.sessionUpdate) {
        case 'agent_message_chunk': {
          const content = update.content as { type?: string; text?: string } | undefined
          if (content?.text) {
            const remaining = this.config.maxOutputBytes - byteCount
            const text = content.text.slice(0, remaining)
            outputChunks.push(text)
            byteCount += text.length
          }
          break
        }
        case 'agent_thought_chunk': {
          const content = update.content as { type?: string; text?: string } | undefined
          if (content?.text) {
            const remaining = this.config.maxOutputBytes - byteCount
            const text = content.text.slice(0, remaining)
            thoughts.push(text)
            byteCount += text.length
          }
          break
        }
        case 'tool_call': {
          const toolCall = update as { title?: string; kind?: string; status?: string }
          const desc = `[tool_call] ${toolCall.title ?? toolCall.kind ?? 'unknown'} (${toolCall.status ?? 'pending'})`
          toolCalls.push(desc)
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
      try {
        // 1. Initialize
        await client.initialize()

        // 2. Create session
        const session = await client.createSession(cwd)

        // 3. Send prompt and wait for response
        const responseText = await client.prompt(prompt, {
          sessionId: session.sessionId,
          timeoutMs: this.config.printTimeoutMs || undefined,
        })

        // 4. Close session
        await client.closeSession(session.sessionId).catch(() => {})

        if (cancelled || request.signal.aborted) {
          return { output: [], stopReason: 'aborted' }
        }

        // Build output blocks
        const blocks: { type: 'text'; text: string }[] = []
        if (responseText !== '') {
          blocks.push({ type: 'text', text: responseText })
        }

        // Append tool call summary if any
        if (toolCalls.length > 0) {
          blocks.push({ type: 'text', text: '\n--- Tool Activity ---\n' + toolCalls.join('\n') })
        }

        return { output: blocks, stopReason: 'completed' }
      } catch (err) {
        if (cancelled || request.signal.aborted) {
          return { output: [], stopReason: 'aborted' }
        }

        // Clean up on error
        await client.close().catch(() => {})

        const message = err instanceof Error ? err.message : String(err)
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
        if (toolCalls.length > 0) return toolCalls.join('\n')
        if (lastUsage) return `quota: ${lastUsage.used}/${lastUsage.size ?? '?'}`
        return undefined
      },
      cancelled: () => cancelled,
      signal: request.signal,
      onAbort,
    })

    return subprocessRunHandle({
      id: randomUUID() as unknown as SessionId,
      result,
      signal: request.signal,
      onAbort,
      requestCancel: () => {
        cancelled = true
        client.cancel().catch(() => {})
      },
      teardown: async () => {
        await client.close().catch(() => {})
        // Ensure process is dead
        if (!child.killed) {
          child.kill('SIGTERM')
        }
        // Wait for process exit with grace
        await new Promise<void>(resolve => {
          const timer = setTimeout(() => {
            try { child.kill('SIGKILL') } catch { /* already dead */ }
            resolve()
          }, this.config.graceMs)
          child.on('exit', () => {
            clearTimeout(timer)
            resolve()
          })
        })
      },
    })
  }
}
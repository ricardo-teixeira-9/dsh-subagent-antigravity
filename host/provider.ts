/**
 * The Antigravity subagent provider.
 *
 * Drives the official `agy` CLI in headless mode through the `ctx.subprocess`
 * seam (argv only, never a shell). Before each delegation it matches the task
 * against the stored use cases and, on a match, pins `--model`/`--effort` to
 * the use case's route. The child never sees the parent conversation.
 *
 * ToS boundary: only the official `agy` binary is invoked. Never extract
 * credentials, call Google backend endpoints directly, or patch the runtime.
 *
 * @module dsh-subagent-antigravity/host/provider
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
import { PERMISSION_PRESETS, buildPresetSettings, type PermissionPreset } from './presets.ts'
import type { QuotaGate } from './quota.ts'
import type { UseCase } from './types.ts'

const DIAGNOSTIC_LIMIT = 4_096

/** Render a millisecond budget as a Go duration string (agy --print-timeout). */
export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0'
  return `${ms}ms`
}

function clip(text: string): string {
  if (text.length <= DIAGNOSTIC_LIMIT) return text
  return text.slice(0, DIAGNOSTIC_LIMIT) + '\n[truncated]'
}

/**
 * Parse the agy JSON envelope defensively: stdout may carry leading stderr
 * noise, and structured fields can arrive as nested JSON strings, so every
 * field is inspected before use.
 */
export function parseEnvelope(stdout: string):
  | { readonly ok: true; readonly envelope: Record<string, unknown> }
  | { readonly ok: false; readonly error: string } {
  const text = String(stdout ?? '').trim()
  if (text === '') return { ok: false, error: 'agy produced no output' }
  const start = text.search(/[{[]/)
  if (start < 0) return { ok: false, error: `agy produced no JSON envelope: ${clip(text.slice(0, 400))}` }
  let envelope: unknown
  try {
    envelope = JSON.parse(text.slice(start))
  } catch {
    return { ok: false, error: `agy output is not valid JSON: ${clip(text.slice(start, start + 400))}` }
  }
  if (envelope === null || typeof envelope !== 'object' || Array.isArray(envelope)) {
    return { ok: false, error: 'agy envelope is not a JSON object' }
  }
  return { ok: true, envelope: envelope as Record<string, unknown> }
}

function responseText(envelope: Record<string, unknown>): string {
  const response = envelope.response
  if (typeof response === 'string') return response
  if (Array.isArray(response)) {
    return response
      .map(block => block !== null && typeof block === 'object' && typeof (block as { text?: unknown }).text === 'string'
        ? (block as { text: string }).text
        : '')
      .join('')
  }
  return ''
}

/** The jetski auto-deny signature: headless shell tools are soft-denied and end the turn. */
function jetskiDenial(stderr: string): string | undefined {
  return /jetski:/.test(stderr) || /auto-denied/.test(stderr) ? clip(stderr.slice(0, 2_000)) : undefined
}

export interface ProviderDeps {
  readonly subprocess: {
    resolveExecutable(command: string, env?: Readonly<Record<string, string>>, signal?: AbortSignal): Promise<string>
    spawn(spec: {
      argv: readonly string[]
      cwd: string
      stdio: { stdin: 'ignore'; stdout: { maxBytes: number }; stderr: { maxBytes: number } }
      graceMs: number
      signal?: AbortSignal
      env?: Record<string, string>
    }): {
      done: Promise<{ exitCode: number | null; signal: string | null }>
      terminate(): void
      waitForExit(signal?: AbortSignal): Promise<boolean>
      collected: {
        stdout?: { readFrom(offset: number): { text: string } }
        stderr?: { readFrom(offset: number): { text: string } }
      }
    }
  }
  /** Current stored use cases (read synchronously from the opened domain). */
  useCases(): readonly UseCase[]
  /**
   * Optional pre-delegation quota gate. When present, every start runs
   * through it before the `agy` child spawns: a quota breach at or above the
   * configured threshold raises a one-shot approval ask, and only a
   * `allowed-once` grant starts the delegation (rejection/cancellation and a
   * missing approval channel fail closed). A failed probe fails open.
   */
  quotaGate?: QuotaGate
}

export interface ProviderConfig {
  readonly providerName: string
  readonly command: string
  readonly mode: string
  readonly model: string
  readonly effort: string
  readonly extraArgs: readonly string[]
  readonly printTimeoutMs: number
  readonly maxOutputBytes: number
  readonly graceMs: number
}

/**
 * One delegation to Google Antigravity through the official `agy` CLI.
 * External backend: no start-time capabilities, the child never sees the
 * parent conversation, and runs are one-shot.
 */
export class AntigravityProvider implements SubagentProvider {
  readonly name: string
  readonly capabilities = NO_START_CAPABILITIES
  readonly inheritsParentContext = false

  constructor(
    private readonly deps: ProviderDeps,
    private readonly config: ProviderConfig,
    /** Live permission preset accessor (volatile config); read at each delegation. */
    private readonly permissionPreset: () => string = () => 'off',
  ) {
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
   * scrubbed base (which keeps PATH, HOME, user dirs, and proxy vars and drops
   * DSH_* plus anything matching /KEY|PASSWORD|SECRET|TOKEN/i). We re-state the
   * non-sensitive user keys and add GEMINI_* config vars (no credential; agy
   * reads credentials only from its own ~/.gemini/antigravity-cli store).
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

  /** Resolve the model/effort/mode/sandbox/preset route for one delegation: use-case match wins; else config defaults. */
  private route(request: ResolvedSubagentStartRequest): { model: string; effort: string; mode: string; sandbox: boolean; permissionPreset: string } {
    const taskText = [request.label ?? '', this.promptText(request.prompt)].filter(part => part !== '').join('\n')
    const match = matchUseCase(this.deps.useCases(), taskText)
    if (match !== undefined) {
      return {
        model: match.useCase.model,
        effort: match.useCase.effort,
        mode: match.useCase.mode || this.config.mode,
        sandbox: match.useCase.sandbox,
        permissionPreset: match.useCase.permissionPreset || this.permissionPreset(),
      }
    }
    return { model: this.config.model, effort: this.config.effort, mode: this.config.mode, sandbox: false, permissionPreset: this.permissionPreset() }
  }

  async start(request: ResolvedSubagentStartRequest): Promise<SubagentRun> {
    const cwd = assertUsableCwd('subagent-antigravity', 'child working directory', request.cwd)
    assertPositiveFinite('subagent-antigravity', 'graceMs', this.config.graceMs)
    if (this.config.printTimeoutMs < 0) {
      throw new Error('subagent-antigravity: printTimeoutMs must be >= 0 (0 waits indefinitely)')
    }

    const prompt = this.promptText(request.prompt)
    if (prompt === '') {
      throw new Error('subagent-antigravity: the delegation prompt is empty')
    }

    // Pre-delegation quota gate: when account quota usage is at or above the
    // configured threshold, a one-shot approval ask must grant before the
    // `agy` child may spawn (fail-closed on rejection/cancellation/unavailable).
    if (this.deps.quotaGate !== undefined) {
      await this.deps.quotaGate.ensure({
        agent: request.parent,
        signal: request.signal,
        ...(request.label === undefined ? {} : { label: request.label }),
        prompt,
      })
    }

    // Resolve the executable before spawning (fails loud, not as ENOENT).
    const executable = await this.deps.subprocess.resolveExecutable(this.config.command, undefined, request.signal)
    const { model, effort, mode, sandbox, permissionPreset } = this.route(request)

    const argv = [
      executable,
      '-p', prompt,
      '--output-format', 'json',
      '--print-timeout', formatDuration(this.config.printTimeoutMs),
    ]
    if (mode !== undefined && mode !== '') argv.push('--mode', mode)
    if (model !== undefined && model !== '') argv.push('--model', model)
    if (effort !== undefined && effort !== '') argv.push('--effort', effort)
    if (sandbox) argv.push('--sandbox')
    // Workspace permission preset: session-only --settings rules scoped to the
    // delegation's workspace (headless-only; `agy acp` has no --settings flag).
    // Per-use-case preset wins; empty falls back to the plugin-level config default.
    // Defensive: unknown values fall back to 'off' (no extra rules) rather than throwing.
    const rawPreset = permissionPreset || this.permissionPreset()
    const preset: PermissionPreset = PERMISSION_PRESETS.includes(rawPreset as PermissionPreset)
      ? (rawPreset as PermissionPreset)
      : 'off'
    const presetSettings = buildPresetSettings(preset, cwd)
    if (presetSettings !== undefined) {
      argv.push('--settings', JSON.stringify(presetSettings))
    }
    argv.push(...this.config.extraArgs)

    const handle = this.deps.subprocess.spawn({
      argv,
      cwd,
      env: this.agyEnv(),
      stdio: {
        stdin: 'ignore',
        stdout: { maxBytes: this.config.maxOutputBytes },
        stderr: { maxBytes: 64 * 1024 },
      },
      graceMs: this.config.graceMs,
      signal: request.signal,
    })

    let cancelled = false
    const onAbort = () => {
      cancelled = true
      handle.terminate()
    }
    request.signal.addEventListener('abort', onAbort)

    const stderrTail = (): string => {
      try {
        return handle.collected.stderr?.readFrom(0).text ?? ''
      } catch {
        return ''
      }
    }

    const attempt = async () => {
      const outcome = await handle.done
      if (cancelled || request.signal.aborted) {
        return { output: [], stopReason: 'aborted' as const }
      }
      const collected = handle.collected.stdout?.readFrom(0)
      const stdout = collected?.text ?? ''
      const stderr = stderrTail()
      const denial = jetskiDenial(stderr)
      if (denial !== undefined) {
        return {
          output: [],
          stopReason: 'error' as const,
          diagnostic: 'Antigravity headless auto-denied a tool it needed (shell commands are soft-denied by default). '
            + 'Add scoped allow-rules under permissions.allow in ~/.gemini/antigravity-cli/settings.json '
            + '(e.g. "command(git)"), set a per-use-case permission preset (workspace-readonly, workspace-git, full-auto), '
            + 'or switch to ACP transport which handles permissions through the plugin. stderr: ' + denial,
        }
      }
      const parsed = parseEnvelope(stdout)
      if (!parsed.ok) {
        return {
          output: [],
          stopReason: 'error' as const,
          diagnostic: `${parsed.error}; agy exit code ${outcome.exitCode ?? 'null'}${outcome.signal === null ? '' : ` (signal ${outcome.signal})`}. stderr tail: ${clip(stderr.slice(-2_000))}`,
        }
      }
      const envelope = parsed.envelope
      const status = envelope.status
      const response = responseText(envelope)
      const blocks = response === '' ? [] : [{ type: 'text' as const, text: response }]
      if (status === 'SUCCESS') {
        return { output: blocks, stopReason: 'completed' as const }
      }
      return {
        output: blocks,
        stopReason: 'error' as const,
        diagnostic: `agy reported status "${typeof status === 'string' ? clip(status) : String(status)}". stderr tail: ${clip(stderr.slice(-2_000))}`,
      }
    }

    const result = settleRunResult({
      attempt,
      collectOutput: () => [],
      collectDiagnostic: stderrTail,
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
        handle.terminate()
      },
      teardown: async () => { await handle.waitForExit() },
    })
  }
}
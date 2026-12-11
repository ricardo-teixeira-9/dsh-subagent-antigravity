/**
 * End-to-end trial of the ACP transport provider against the real `agy` CLI.
 *
 * Not part of the shipped plugin: exercises AcpAntigravityProvider.start()
 * with the same deps shape host/index.ts wires in production (real
 * resolveExecutable + spawnAcpProcess, no quota gate, no use cases).
 *
 * Usage: node --experimental-strip-types scripts/acp-trial.ts [prompt]
 */
import { homedir } from 'node:os'
import { spawn } from 'node:child_process'
import { AcpAntigravityProvider } from '../host/acp-provider.ts'
import { AcpClient } from '../host/acp-client.ts'
import type { ResolvedSubagentStartRequest } from '@deepseek-ai/dsh-subagent'

const prompt = process.argv[2] ?? 'Reply with exactly one short sentence confirming the ACP transport works. Do not use any tools.'

const deps: import('../host/acp-provider.ts').AcpProviderDeps = {
  async resolveExecutable(command) {
    // Trial shortcut: resolve via PATH like the seam does.
    const { execSync } = await import('node:child_process')
    return execSync(`command -v ${command}`).toString().trim()
  },
  useCases: () => [],
  spawnAcpProcess: (opts) => {
    const child = spawn(opts.executable, opts.args, {
      cwd: opts.cwd,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, ...opts.env },
      signal: opts.signal,
    })
    const client = new AcpClient({
      stdin: child.stdin!,
      stdout: child.stdout!,
      stderr: child.stderr!,
      requestTimeoutMs: 60_000,
      graceMs: 5_000,
    })
    // Surface stderr for diagnostics.
    child.stderr?.setEncoding('utf8')
    child.stderr?.on('data', chunk => {
      const text = String(chunk).trim()
      if (text) console.error(`[agy stderr] ${text.slice(0, 500)}`)
    })
    // Log raw ACP JSON-RPC traffic for debugging.
    client.onStdinChunk = (data: string) => console.log(`[ACP →] ${data.slice(0, 4000)}`)
    client.onStdoutChunk = (data: string) => console.log(`[ACP ←] ${data.slice(0, 4000)}`)
    return { process: child, client }
  },
}

const config: import('../host/acp-provider.ts').AcpProviderConfig = {
  providerName: 'antigravity',
  command: 'agy',
  mode: 'accept-edits',
  model: '',
  effort: '',
  extraArgs: [],
  printTimeoutMs: 300_000,
  maxOutputBytes: 1024 * 1024,
  graceMs: 5_000,
  permissionMode: 'auto-allow',
}

const request = {
  prompt: [{ type: 'text', text: prompt }],
  cwd: homedir(),
  label: 'acp-trial',
  parent: 'lead',
  signal: new AbortController().signal,
} as unknown as ResolvedSubagentStartRequest

const provider = new AcpAntigravityProvider(deps, config)
console.log(`[trial] starting ACP delegation (prompt: ${JSON.stringify(prompt.slice(0, 80))})`)

const run = await provider.start(request)
console.log(`[trial] run started, awaiting result…`)

const result = await run.result
console.log(`[trial] stopReason: ${result.stopReason}`)
console.log(`[trial] output blocks: ${result.output?.length ?? 0}`)
for (const block of result.output ?? []) {
  const text = (block as { text?: string }).text ?? JSON.stringify(block)
  console.log(`[trial] --- output ---\n${text.slice(0, 2000)}`)
}
if (result.diagnostic) {
  console.log(`[trial] --- diagnostic ---\n${String(result.diagnostic).slice(0, 1000)}`)
}

await run.dispose?.().catch?.(() => {})
console.log('[trial] done')
process.exit(0)
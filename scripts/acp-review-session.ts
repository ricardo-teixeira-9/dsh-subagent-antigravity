/**
 * Spawn a read-only ACP session to review the feature branch.
 * Uses the AcpClient directly to simulate what the plugin would do.
 */
import { homedir } from 'node:os'
import { spawn } from 'node:child_process'
import { AcpClient } from '../host/acp-client.ts'

const prompt = `Review the git changes on the feat/interactive-acp-transport branch in /home/ricardo/dsh-subagent-antigravity.

Run: git log --oneline main..feat/interactive-acp-transport

Then summarize:
1. What files were added or modified
2. The key components implemented (ACP client, provider, tests, docs)
3. Any potential issues or improvements

Be concise and read-only. Do not make any file changes.`

console.log('[review] spawning ACP session for code review…')

const child = spawn('agy', ['acp', '--stdio'], {
  cwd: '/home/ricardo/dsh-subagent-antigravity',
  stdio: ['pipe', 'pipe', 'pipe'],
  env: process.env,
})

const client = new AcpClient({
  stdin: child.stdin!,
  stdout: child.stdout!,
  stderr: child.stderr!,
  requestTimeoutMs: 120_000,
  graceMs: 5_000,
})

child.stderr?.setEncoding('utf8')
child.stderr?.on('data', chunk => {
  const text = String(chunk).trim()
  if (text && !text.includes('Usage:')) {
    console.error(`[agy] ${text.slice(0, 300)}`)
  }
})

// Track output
let outputText = ''
let toolCalls: string[] = []

client.onSessionUpdate((update) => {
  if (update.sessionUpdate === 'agent_message_chunk') {
    const content = (update as { content?: { text?: string } }).content
    if (content?.text) {
      outputText += content.text
      process.stdout.write(content.text)
    }
  } else if (update.sessionUpdate === 'tool_call') {
    const toolCall = update as { title?: string; kind?: string; status?: string }
    const desc = `[tool] ${toolCall.title ?? toolCall.kind ?? 'unknown'} (${toolCall.status ?? 'pending'})`
    toolCalls.push(desc)
    console.log(`\n${desc}\n`)
  } else if (update.sessionUpdate === 'tool_call_update') {
    const update = update as { title?: string; status?: string }
    console.log(`[tool update] ${update.title ?? 'unknown'} → ${update.status ?? 'unknown'}`)
  }
})

// Set up permission handler to auto-approve for read-only review
client.setPermissionHandler(async (request) => {
  console.log(`\n[permission request] ${request.toolCall.title ?? 'unknown'} — auto-approving…`)
  return { optionId: 'allow_always' }
})

try {
  // 1. Initialize
  console.log('[review] initializing…')
  await client.initialize()

  // 2. Create session
  console.log('[review] creating session…')
  const session = await client.createSession('/home/ricardo/dsh-subagent-antigravity')
  console.log(`[review] session: ${session.sessionId}`)

  // 3. Send prompt
  console.log('[review] sending prompt…\n')
  const responseText = await client.prompt(prompt, {
    sessionId: session.sessionId,
    timeoutMs: 120_000,
  })

  console.log('\n\n[review] completed')
  console.log(`[review] response length: ${responseText.length} chars`)
  console.log(`[review] tool calls: ${toolCalls.length}`)
  
  if (responseText.length > 0) {
    console.log('\n--- RESPONSE ---')
    console.log(responseText.slice(0, 2000))
    if (responseText.length > 2000) {
      console.log(`… (${responseText.length - 2000} more chars)`)
    }
  }

  // 4. Close session
  await client.closeSession(session.sessionId).catch(() => {})

} catch (err) {
  console.error(`[review] error: ${err instanceof Error ? err.message : String(err)}`)
} finally {
  child.kill('SIGTERM')
  setTimeout(() => {
    try { child.kill('SIGKILL') } catch { /* already dead */ }
  }, 2000)
}

process.exit(0)
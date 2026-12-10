/**
 * Unit tests for the quota probe/evaluation/gate logic.
 *
 * Run with: `node --test --experimental-strip-types host/quota.test.ts`
 * or via `npm test` (which wires the flag automatically).
 *
 * @module dsh-subagent-antigravity/host/quota.test
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  parseQuotaReport,
  quotaUsages,
  quotaBreach,
  formatPercent,
  describeUsage,
  QuotaGate,
  QuotaGateError,
  type QuotaGroup,
  type QuotaApprovalRequester,
  type QuotaGateConfig,
  type QuotaApprovalAsk,
} from './quota.ts'

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const USAGE_JSON = JSON.stringify({
  command: {
    name: 'usage',
    data: {
      groups: [
        {
          name: 'Gemini Models',
          buckets: [
            { id: 'gemini-weekly', name: 'Weekly Limit Remaining', window: 'weekly', remaining_fraction: 0.72, reset_time: '2026-12-15T17:36:46Z' },
            { id: 'gemini-5h', name: 'Five Hour Limit Remaining', window: '5h', remaining_fraction: 1, reset_time: '2026-12-10T21:34:02Z' },
          ],
        },
        {
          name: 'Claude and GPT models',
          buckets: [
            { id: '3p-weekly', name: 'Weekly Limit Remaining', window: 'weekly', remaining_fraction: 0.95 },
            { id: '3p-5h', name: 'Five Hour Limit Remaining', window: '5h', remaining_fraction: 1 },
          ],
        },
      ],
    },
  },
})

const EMPTY_GROUPS_JSON = JSON.stringify({ command: { data: { groups: [] } } })
const INVALID_JSON = 'not json { at all'
const NO_GROUPS_JSON = JSON.stringify({ status: 'SUCCESS' })

const HIGH_USAGE_JSON = JSON.stringify({
  command: {
    data: {
      groups: [
        {
          name: 'Gemini Models',
          buckets: [
            { id: 'gemini-weekly', name: 'Weekly Limit Remaining', window: 'weekly', remaining_fraction: 0.1, reset_time: '2026-12-15T17:36:46Z' },
            { id: 'gemini-5h', name: 'Five Hour Limit Remaining', window: '5h', remaining_fraction: 0.4, reset_time: '2026-12-10T21:34:02Z' },
          ],
        },
      ],
    },
  },
})

function makeConfig(overrides: Partial<QuotaGateConfig> = {}): QuotaGateConfig {
  const base: QuotaGateConfig = {
    enabled: () => true,
    thresholdPercent: () => 80,
    cacheTtlMs: () => 60_000,
    toolName: 'subagent:antigravity',
  }
  return {
    enabled: overrides.enabled ?? base.enabled,
    thresholdPercent: overrides.thresholdPercent ?? base.thresholdPercent,
    cacheTtlMs: overrides.cacheTtlMs ?? base.cacheTtlMs,
    toolName: overrides.toolName ?? base.toolName,
  }
}

/** Wrap a plain value as a constant accessor. */
const val = <T,>(value: T): (() => T) => () => value

function makeDeps(stdout = USAGE_JSON) {
  return {
    resolveExecutable: async (cmd: string) => `/usr/local/bin/${cmd}`,
    run: async (_argv: readonly string[]) => stdout,
    command: 'agy',
  }
}

function makeApproval(outcome: 'allowed-once' | 'rejected' | 'cancelled' | 'unavailable' = 'allowed-once') {
  const calls: QuotaApprovalAsk[] = []
  const requester: QuotaApprovalRequester = {
    request: async (ask) => { calls.push(ask); return outcome },
  }
  return { requester, calls }
}

// ---------------------------------------------------------------------------
// parseQuotaReport
// ---------------------------------------------------------------------------

describe('parseQuotaReport', () => {
  it('parses the standard agy usage --json envelope', () => {
    const groups = parseQuotaReport(USAGE_JSON)
    assert.equal(groups.length, 2)
    assert.equal(groups[0].name, 'Gemini Models')
    assert.equal(groups[0].buckets.length, 2)
    assert.equal(groups[0].buckets[0].id, 'gemini-weekly')
    assert.equal(groups[0].buckets[0].remainingFraction, 0.72)
    assert.equal(groups[0].buckets[0].resetTime, '2026-12-15T17:36:46Z')
    assert.equal(groups[1].name, 'Claude and GPT models')
    assert.equal(groups[1].buckets[0].remainingFraction, 0.95)
    assert.equal(groups[1].buckets[0].resetTime, null)
  })

  it('parses an envelope with no groups', () => {
    const groups = parseQuotaReport(EMPTY_GROUPS_JSON)
    assert.equal(groups.length, 0)
  })

  it('throws on invalid JSON', () => {
    assert.throws(() => parseQuotaReport(INVALID_JSON), /not valid JSON/)
  })

  it('throws on empty output', () => {
    assert.throws(() => parseQuotaReport(''), /no output/)
  })

  it('throws when no groups are present', () => {
    assert.throws(() => parseQuotaReport(NO_GROUPS_JSON), /no quota groups/)
  })

  it('handles missing remaining_fraction gracefully', () => {
    const json = JSON.stringify({ command: { data: { groups: [{ name: 'G', buckets: [{ id: 'b', name: 'B', window: 'weekly' }] }] } } })
    const groups = parseQuotaReport(json)
    assert.equal(groups[0].buckets[0].remainingFraction, null)
  })

  it('clamps out-of-range remaining_fraction to null', () => {
    const json = JSON.stringify({ command: { data: { groups: [{ name: 'G', buckets: [{ id: 'b', name: 'B', window: 'w', remaining_fraction: 1.5 }] }] } } })
    const groups = parseQuotaReport(json)
    assert.equal(groups[0].buckets[0].remainingFraction, null)
  })

  it('accepts a flat envelope (groups at top level)', () => {
    const json = JSON.stringify({ groups: [{ name: 'G', buckets: [{ id: 'b', name: 'B', window: 'w', remaining_fraction: 0.5 }] }] })
    const groups = parseQuotaReport(json)
    assert.equal(groups.length, 1)
    assert.equal(groups[0].buckets[0].remainingFraction, 0.5)
  })
})

// ---------------------------------------------------------------------------
// quotaUsages
// ---------------------------------------------------------------------------

describe('quotaUsages', () => {
  it('flattens buckets with usable fractions', () => {
    const groups = parseQuotaReport(USAGE_JSON)
    const usages = quotaUsages(groups)
    // gemini-weekly (0.72), gemini-5h (1.0), 3p-weekly (0.95), 3p-5h (1.0)
    assert.equal(usages.length, 4)
    const weekly = usages.find(u => u.bucketId === 'gemini-weekly')
    assert.ok(weekly)
    assert.ok(Math.abs(weekly.usedPercent - 28) < 1e-9, `usedPercent ${weekly.usedPercent}`)
    assert.equal(weekly.group, 'Gemini Models')
  })

  it('skips buckets with null remainingFraction', () => {
    const groups: QuotaGroup[] = [{
      name: 'G',
      buckets: [
        { id: 'a', name: 'A', window: 'w', remainingFraction: null, resetTime: null },
        { id: 'b', name: 'B', window: 'w', remainingFraction: 0.5, resetTime: null },
      ],
    }]
    const usages = quotaUsages(groups)
    assert.equal(usages.length, 1)
    assert.equal(usages[0].bucketId, 'b')
  })
})

// ---------------------------------------------------------------------------
// quotaBreach
// ---------------------------------------------------------------------------

describe('quotaBreach', () => {
  const usages = [
    { group: 'G', bucket: 'A', bucketId: 'a', window: 'w', usedPercent: 28, resetTime: null },
    { group: 'G', bucket: 'B', bucketId: 'b', window: 'w', usedPercent: 85, resetTime: null },
    { group: 'G', bucket: 'C', bucketId: 'c', window: 'w', usedPercent: 50, resetTime: null },
  ]

  it('returns undefined when no bucket crosses the threshold', () => {
    assert.equal(quotaBreach(usages, 90), undefined)
  })

  it('returns the highest-usage bucket at or above the threshold', () => {
    const breach = quotaBreach(usages, 80)
    assert.ok(breach)
    assert.equal(breach.bucketId, 'b')
    assert.equal(breach.usedPercent, 85)
  })

  it('includes the boundary (usage == threshold)', () => {
    const breach = quotaBreach(usages, 85)
    assert.ok(breach)
    assert.equal(breach.bucketId, 'b')
  })

  it('returns undefined for an empty list', () => {
    assert.equal(quotaBreach([], 50), undefined)
  })
})

// ---------------------------------------------------------------------------
// formatPercent / describeUsage
// ---------------------------------------------------------------------------

describe('formatPercent', () => {
  it('formats whole numbers', () => {
    assert.equal(formatPercent(80), '80%')
  })
  it('formats one decimal place', () => {
    assert.equal(formatPercent(27.999), '28%')
    assert.equal(formatPercent(28.0), '28%')
    assert.equal(formatPercent(85.3), '85.3%')
  })
})

describe('describeUsage', () => {
  it('describes a usage entry', () => {
    const usage = { group: 'Gemini', bucket: 'Weekly', bucketId: 'gw', window: 'weekly', usedPercent: 85, resetTime: null }
    assert.equal(describeUsage(usage), 'Gemini · Weekly (85% used)')
  })
})

// ---------------------------------------------------------------------------
// QuotaGate
// ---------------------------------------------------------------------------

describe('QuotaGate', () => {
  it('is a no-op when disabled', async () => {
    const gate = new QuotaGate(makeDeps(), makeConfig({ enabled: () => false }), () => undefined)
    // Should not throw even though the usage is above the threshold.
    await gate.ensure({ agent: {}, signal: new AbortController().signal, prompt: 'test' })
  })

  it('passes when no bucket crosses the threshold', async () => {
    const gate = new QuotaGate(makeDeps(), makeConfig({ thresholdPercent: val(90) }), () => undefined)
    await gate.ensure({ agent: {}, signal: new AbortController().signal, prompt: 'test' })
  })

  it('asks for approval when a bucket crosses the threshold and proceeds on allowed-once', async () => {
    const { requester, calls } = makeApproval('allowed-once')
    const gate = new QuotaGate(makeDeps(HIGH_USAGE_JSON), makeConfig({ thresholdPercent: val(80) }), () => requester)
    await gate.ensure({ agent: {}, signal: new AbortController().signal, prompt: 'test task' })
    assert.equal(calls.length, 1)
    assert.ok(calls[0].reason.includes('90%'))
  })

  it('fails closed on rejection', async () => {
    const { requester } = makeApproval('rejected')
    const gate = new QuotaGate(makeDeps(HIGH_USAGE_JSON), makeConfig({ thresholdPercent: val(80) }), () => requester)
    await assert.rejects(
      gate.ensure({ agent: {}, signal: new AbortController().signal, prompt: 'test' }),
      (err: unknown) => err instanceof QuotaGateError && err.code === 'rejected',
    )
  })

  it('fails closed on cancelled', async () => {
    const { requester } = makeApproval('cancelled')
    const gate = new QuotaGate(makeDeps(HIGH_USAGE_JSON), makeConfig({ thresholdPercent: val(80) }), () => requester)
    await assert.rejects(
      gate.ensure({ agent: {}, signal: new AbortController().signal, prompt: 'test' }),
      (err: unknown) => err instanceof QuotaGateError && err.code === 'cancelled',
    )
  })

  it('fails closed on unavailable', async () => {
    const { requester } = makeApproval('unavailable')
    const gate = new QuotaGate(makeDeps(HIGH_USAGE_JSON), makeConfig({ thresholdPercent: val(80) }), () => requester)
    await assert.rejects(
      gate.ensure({ agent: {}, signal: new AbortController().signal, prompt: 'test' }),
      (err: unknown) => err instanceof QuotaGateError && err.code === 'unavailable',
    )
  })

  it('fails closed when no approval service is composed', async () => {
    const gate = new QuotaGate(makeDeps(HIGH_USAGE_JSON), makeConfig({ thresholdPercent: val(20) }), () => undefined)
    await assert.rejects(
      gate.ensure({ agent: {}, signal: new AbortController().signal, prompt: 'test' }),
      (err: unknown) => err instanceof QuotaGateError && err.code === 'unavailable',
    )
  })

  it('fails open when the probe itself fails', async () => {
    const deps = { resolveExecutable: async () => '/usr/bin/agy', run: async () => { throw new Error('CLI not found') }, command: 'agy' }
    const gate = new QuotaGate(deps, makeConfig(), () => undefined)
    // Should not throw — the probe failure is swallowed.
    await gate.ensure({ agent: {}, signal: new AbortController().signal, prompt: 'test' })
  })

  it('caches the probe result within the TTL', async () => {
    let runCount = 0
    const deps = {
      resolveExecutable: async () => '/usr/bin/agy',
      run: async () => { runCount++; return USAGE_JSON },
      command: 'agy',
    }
    const gate = new QuotaGate(deps, makeConfig({ cacheTtlMs: val(60_000), thresholdPercent: val(99) }), () => undefined)
    await gate.ensure({ agent: {}, signal: new AbortController().signal, prompt: 'a' })
    await gate.ensure({ agent: {}, signal: new AbortController().signal, prompt: 'b' })
    assert.equal(runCount, 1)
  })

  it('reports status before any probe', () => {
    const gate = new QuotaGate(makeDeps(), makeConfig(), () => undefined)
    const status = gate.status()
    assert.equal(status.enabled, true)
    assert.equal(status.checkedAt, null)
    assert.equal(status.groups.length, 0)
    assert.equal(status.error, null)
  })

  it('reports status after a successful probe', async () => {
    const gate = new QuotaGate(makeDeps(), makeConfig({ thresholdPercent: val(99) }), () => undefined)
    await gate.ensure({ agent: {}, signal: new AbortController().signal, prompt: 'test' })
    const status = gate.status()
    assert.ok(status.checkedAt !== null)
    assert.equal(status.groups.length, 2)
    assert.equal(status.error, null)
  })

  it('records a probe error in the status', async () => {
    const deps = { resolveExecutable: async () => '/usr/bin/agy', run: async () => { throw new Error('CLI crash') }, command: 'agy' }
    const gate = new QuotaGate(deps, makeConfig(), () => undefined)
    await gate.ensure({ agent: {}, signal: new AbortController().signal, prompt: 'test' })
    const status = gate.status()
    assert.ok(status.error !== null)
    assert.ok(status.error.includes('CLI crash'))
  })

  it('current() probes when the cache is stale', async () => {
    const gate = new QuotaGate(makeDeps(), makeConfig({ thresholdPercent: val(99) }), () => undefined)
    const status = await gate.current()
    assert.ok(status.checkedAt !== null)
    assert.equal(status.groups.length, 2)
  })

  it('does not ask when the signal is already aborted', async () => {
    const { requester, calls } = makeApproval('allowed-once')
    const gate = new QuotaGate(makeDeps(), makeConfig({ thresholdPercent: val(20) }), () => requester)
    const controller = new AbortController()
    controller.abort()
    await assert.rejects(
      gate.ensure({ agent: {}, signal: controller.signal, prompt: 'test' }),
      (err: unknown) => (err as Error).name === 'AbortError',
    )
    assert.equal(calls.length, 0)
  })

  it('passes the label through to the approval reason', async () => {
    const { requester, calls } = makeApproval('allowed-once')
    const gate = new QuotaGate(makeDeps(), makeConfig({ thresholdPercent: val(20) }), () => requester)
    await gate.ensure({ agent: {}, signal: new AbortController().signal, label: 'my-task', prompt: 'do something' })
    assert.ok(calls[0].reason.includes('my-task'))
  })

  it('truncates the prompt in the reason when no label is given', async () => {
    const { requester, calls } = makeApproval('allowed-once')
    const gate = new QuotaGate(makeDeps(), makeConfig({ thresholdPercent: val(20) }), () => requester)
    const longPrompt = 'x'.repeat(200)
    await gate.ensure({ agent: {}, signal: new AbortController().signal, prompt: longPrompt })
    assert.ok(calls[0].reason.length < 300)
  })

  it('contains an approval-service throw as unavailable', async () => {
    const requester: QuotaApprovalRequester = {
      request: async () => { throw new Error('service exploded') },
    }
    const gate = new QuotaGate(makeDeps(), makeConfig({ thresholdPercent: val(20) }), () => requester)
    await assert.rejects(
      gate.ensure({ agent: {}, signal: new AbortController().signal, prompt: 'test' }),
      (err: unknown) => err instanceof QuotaGateError && err.code === 'unavailable',
    )
  })
})
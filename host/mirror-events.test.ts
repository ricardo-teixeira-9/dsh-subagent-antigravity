/**
 * Unit tests for the mirror-change hub and the `mirrorEvents` stream
 * generator (host/mirror-events.ts).
 *
 * Covers the wake semantics the side-card live updates rely on:
 * - parent-session filtering (one side card never wakes for another's runs),
 * - unsubscribe via the disposer,
 * - a throwing listener contained inside notify(),
 * - the generator's ready-then-changed sequence,
 * - coalescing of a wake burst into one `changed` item,
 * - clean unwinding on abort (subscription removed, iteration done).
 *
 * Test note: async generators queue requests, so a `next()` that a timeout
 * race abandons must still be awaited afterwards (the same promise receives
 * the next wake or the abort) — the tests below keep that promise around
 * instead of letting it dangle, which would desynchronize the generator.
 *
 * Run with: `node --test --experimental-strip-types host/mirror-events.test.ts`
 *
 * @module dsh-subagent-antigravity/host/mirror-events.test
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { MirrorChangeBus, mirrorChangeStream, type MirrorEventsItem } from './mirror-events.ts'

/** Resolve after `ms` with a sentinel the races compare against. The timer
 *  is deliberately NOT unref'd: an unref'd timer leaves the event loop empty
 *  while the test's promise is still pending, and `node --test` reports that
 *  as a hang. */
function timeout<T>(ms: number, sentinel: T): Promise<T> {
  return new Promise(resolve => { setTimeout(() => resolve(sentinel), ms) })
}

const NO_CHANGE = Symbol('no-change')

/** A changed item for `parentSessionId`, the shape every wake produces. */
function changed(parentSessionId: string): MirrorEventsItem {
  return { type: 'changed', parentSessionId }
}

describe('MirrorChangeBus', () => {
  it('wakes only the subscribers of the notified parent session', () => {
    const bus = new MirrorChangeBus()
    const wokeA: string[] = []
    const wokeB: string[] = []
    bus.subscribe('parent-a', () => { wokeA.push('a') })
    bus.subscribe('parent-a', () => { wokeA.push('a2') })
    bus.subscribe('parent-b', () => { wokeB.push('b') })
    assert.equal(bus.size, 3)
    bus.notify('parent-a')
    assert.deepEqual(wokeA, ['a', 'a2'])
    assert.deepEqual(wokeB, [])
    bus.notify('parent-b')
    assert.deepEqual(wokeB, ['b'])
    assert.deepEqual(wokeA, ['a', 'a2'], 'parent-a subscribers stay untouched by other parents')
  })

  it('stops waking a subscriber after its disposer runs (idempotent)', () => {
    const bus = new MirrorChangeBus()
    let wakes = 0
    const dispose = bus.subscribe('parent-a', () => { wakes += 1 })
    bus.notify('parent-a')
    assert.equal(wakes, 1)
    dispose()
    dispose() // idempotent
    bus.notify('parent-a')
    assert.equal(wakes, 1)
    assert.equal(bus.size, 0)
  })

  it('contains a throwing listener: the others still wake and notify never throws', () => {
    const bus = new MirrorChangeBus()
    let woke = 0
    bus.subscribe('parent-a', () => { throw new Error('broken listener') })
    bus.subscribe('parent-a', () => { woke += 1 })
    bus.notify('parent-a') // must not throw
    assert.equal(woke, 1)
  })
})

describe('mirrorChangeStream', () => {
  it('yields ready first, then one changed per notify for its parent', async () => {
    const bus = new MirrorChangeBus()
    const controller = new AbortController()
    const gen = mirrorChangeStream(bus, 'parent-a', controller.signal)
    const first = await gen.next()
    assert.equal(first.done, false)
    assert.deepEqual(first.value, { type: 'ready' })
    // A notify for another parent must not produce an item: race a pull
    // against a short timer, then hand the SAME pending promise the real
    // wake so the generator stays in sync.
    bus.notify('parent-b')
    const pending = gen.next()
    const raced = await Promise.race([pending, timeout(50, NO_CHANGE)])
    assert.equal(raced, NO_CHANGE, 'a notify for another parent must not produce an item')
    bus.notify('parent-a')
    const second = await pending
    assert.equal(second.done, false)
    assert.deepEqual(second.value, changed('parent-a'))
    controller.abort()
    const end = await gen.next()
    assert.equal(end.done, true)
  })

  it('coalesces a burst of wakes into one changed item', async () => {
    const bus = new MirrorChangeBus()
    const controller = new AbortController()
    const gen = mirrorChangeStream(bus, 'parent-a', controller.signal)
    await gen.next() // ready
    bus.notify('parent-a')
    bus.notify('parent-a')
    bus.notify('parent-a')
    const first = await gen.next()
    assert.equal(first.done, false)
    assert.deepEqual(first.value, changed('parent-a'))
    // The burst was consumed as ONE item: the next pull stays pending…
    const pending = gen.next()
    const raced = await Promise.race([pending, timeout(50, NO_CHANGE)])
    assert.equal(raced, NO_CHANGE, 'the coalesced wakes must not produce a second item')
    // …until the abort settles it (the pending pull receives the unwind).
    controller.abort()
    const end = await pending
    assert.equal(end.done, true)
    assert.equal(bus.size, 0, 'the abort must remove the bus subscription')
  })

  it('reports each post-burst change as its own item (no lost wakes)', async () => {
    const bus = new MirrorChangeBus()
    const controller = new AbortController()
    const gen = mirrorChangeStream(bus, 'parent-a', controller.signal)
    await gen.next() // ready
    bus.notify('parent-a')
    assert.deepEqual((await gen.next()).value, changed('parent-a'))
    // A wake landing while the previous item is being delivered still counts.
    bus.notify('parent-a')
    assert.deepEqual((await gen.next()).value, changed('parent-a'))
    controller.abort()
    assert.equal((await gen.next()).done, true)
  })

  it('unwinds on abort while suspended mid-await: ends iteration, unsubscribes', async () => {
    const bus = new MirrorChangeBus()
    const controller = new AbortController()
    const gen = mirrorChangeStream(bus, 'parent-a', controller.signal)
    await gen.next() // ready
    // Suspend the generator INSIDE its wait (no pending wake), then abort:
    // the abort listener resolves the wait and the loop exits.
    const pending = gen.next()
    controller.abort()
    const end = await pending
    assert.equal(end.done, true)
    assert.equal(bus.size, 0, 'the abort must remove the bus subscription')
  })

  it('ends promptly when aborted while suspended at a yield', async () => {
    const bus = new MirrorChangeBus()
    const controller = new AbortController()
    const gen = mirrorChangeStream(bus, 'parent-a', controller.signal)
    assert.deepEqual((await gen.next()).value, { type: 'ready' })
    // The generator is suspended at the yield point; the abort fires with no
    // waiter, and the next pull exits the loop immediately.
    controller.abort()
    const end = await gen.next()
    assert.equal(end.done, true)
    assert.equal(bus.size, 0)
  })

  it('ends immediately for a pre-aborted signal without subscribing', async () => {
    const bus = new MirrorChangeBus()
    const controller = new AbortController()
    controller.abort()
    const gen = mirrorChangeStream(bus, 'parent-a', controller.signal)
    // No `ready` item and no bus subscription: the stream is over before it
    // began (client cancelled before the first pull, or the service lifetime
    // ended during the open round-trip).
    const first = await gen.next()
    assert.equal(first.done, true)
    assert.equal(bus.size, 0, 'a pre-aborted stream must not subscribe')
  })

  it('ends when a service-lifetime signal joined into the stream aborts', async () => {
    // Mirrors the host wiring: the gateway's carrier signal joined with the
    // service's disposal controller. Aborting the LIFETIME (plugin reload)
    // must end the stream — and leave the carrier untouched — so the client
    // reconnects to the replacement service instead of blacking out.
    const bus = new MirrorChangeBus()
    const carrier = new AbortController()
    const lifetime = new AbortController()
    const gen = mirrorChangeStream(bus, 'parent-a', AbortSignal.any([carrier.signal, lifetime.signal]))
    assert.deepEqual((await gen.next()).value, { type: 'ready' })
    // Suspend the generator inside its wait, then dispose the service.
    const pending = gen.next()
    lifetime.abort(new Error('service fiber disposed'))
    const end = await pending
    assert.equal(end.done, true)
    assert.equal(bus.size, 0, 'the disposed stream must unsubscribe')
    assert.equal(carrier.signal.aborted, false, 'the carrier signal stays untouched')
  })
})

/**
 * Change-notification hub and stream generator for the ACP mirror runs.
 *
 * The side-card delegations section updates live instead of polling: the host
 * service exposes `mirrorEvents` as a Typert Remote **stream** method
 * (`@Remote({ mode: 'stream' })`), delivered over the api gateway's WebSocket
 * mux (`/api/remote.mux`) — the same carrier DSH's own live session views use
 * (the session controller's `observeEvent`/`follow` are stream methods on the
 * same gateway). This module provides the two pieces that method needs:
 *
 * - {@link MirrorChangeBus}: a tiny pub/sub hub the mirror (via the ACP
 *   provider's `onChange` seam) wakes on every run change — a new run, a new
 *   appended step, or a terminal state. Subscribers filter by parent session,
 *   so one side card never wakes for another session's runs.
 * - {@link mirrorChangeStream}: the async generator the Remote method yields
 *   from. It emits one `ready` item once the subscription is live (the client
 *   refetches on it, closing the mount→subscribe race), then one `changed`
 *   item per coalesced batch of changes until the carrier signal aborts.
 *
 * Notifications are wake-ups, not payloads: the client re-reads the folded
 * run list through the existing `mirrorsForSession` RPC, so the stream stays
 * cheap (one small frame per change batch) and the fold logic stays on the
 * host, shared with the cold-read paths.
 *
 * @module dsh-subagent-antigravity/host/mirror-events
 */

/** One item delivered by the `mirrorEvents` Remote stream. */
export type MirrorEventsItem =
  /** The host subscription is live; refetch the run list to close any race. */
  | { readonly type: 'ready' }
  /** Mirror runs under the parent session changed; refetch the run list. */
  | { readonly type: 'changed'; readonly parentSessionId: string }

/** One bus subscriber: a parent-session filter plus its wake listener. */
interface MirrorChangeSubscriber {
  readonly parentSessionId: string
  readonly listener: () => void
}

/**
 * Pub/sub hub waking subscribers whenever a mirror run under one parent
 * session changes. The ACP provider's mirror calls {@link notify} after every
 * observable change (open success, an appended step, run close); the
 * `mirrorEvents` stream subscribes per open side card.
 *
 * Listeners are wake-ups only (they never carry run data), run synchronously
 * inside `notify`, and a listener that throws is contained: a broken
 * notification path must never fail a delegation or another subscriber.
 */
export class MirrorChangeBus {
  private readonly subscribers = new Map<number, MirrorChangeSubscriber>()
  private nextId = 0

  /**
   * Register a wake listener for one parent session.
   * @param parentSessionId - only changes under this parent wake the listener.
   * @param listener - synchronous wake-up; must not carry run data.
   * @returns disposer removing this subscription (idempotent).
   */
  subscribe(parentSessionId: string, listener: () => void): () => void {
    const id = this.nextId++
    this.subscribers.set(id, { parentSessionId, listener })
    return () => { this.subscribers.delete(id) }
  }

  /**
   * Wake every subscriber of one parent session. A listener failure is
   * contained (logged nowhere by design — the mirror path stays best-effort);
   * remaining subscribers still receive their wake.
   * @param parentSessionId - the parent whose mirror runs changed.
   */
  notify(parentSessionId: string): void {
    for (const subscriber of [...this.subscribers.values()]) {
      if (subscriber.parentSessionId !== parentSessionId) continue
      try {
        subscriber.listener()
      } catch {
        // Contained: notification failures never propagate into the mirror.
      }
    }
  }

  /** Number of live subscriptions (diagnostics and tests). */
  get size(): number {
    return this.subscribers.size
  }
}

/**
 * Yield one `ready` item once the bus subscription is live, then one
 * `changed` item per coalesced batch of mirror changes under
 * `parentSessionId`, until `signal` aborts.
 *
 * Coalescing: wakes that arrive while the generator is producing a `changed`
 * item (or between items) accumulate and are reported as ONE next item, so a
 * burst of appends (e.g. a tool call and its result in the same tick) costs
 * one stream frame, never one per append. The item carries no run data: the
 * consumer re-reads the folded list through the unary RPC, which always sees
 * every event appended before its wake.
 *
 * The generator unwinds cleanly on abort: the gateway races each `next()`
 * against the carrier signal and calls `return()` on cancellation, which runs
 * the `finally` and removes the bus subscription.
 *
 * @param bus - the change hub the mirror notifies.
 * @param parentSessionId - the parent session whose runs this stream watches.
 * @param signal - carrier cancellation (client dispose, socket loss, peer end).
 * @returns the ready-then-changed item sequence.
 */
export async function* mirrorChangeStream(
  bus: MirrorChangeBus,
  parentSessionId: string,
  signal: AbortSignal,
): AsyncGenerator<MirrorEventsItem> {
  // An already-aborted carrier (client cancelled before the first pull, or
  // the service lifetime ended during the open round-trip) must not take a
  // subscription or emit a `ready`: the stream is over before it began.
  if (signal.aborted) return
  const state = { wakes: 0, wake: undefined as (() => void) | undefined }
  /** Clear the pending wake and invoke it. Both wake paths (bus notify and
   *  abort) use this identical bookkeeping, so neither can resolve a stale
   *  reference and burst-wake handling stays consistent: the `wakes` counter
   *  is the source of truth for "an item is owed", the cleared `wake` only
   *  ever suspends a read that has not been resolved yet. */
  const fireWake = (): void => {
    const wake = state.wake
    state.wake = undefined
    wake?.()
  }
  const unsubscribe = bus.subscribe(parentSessionId, () => {
    state.wakes += 1
    fireWake()
  })
  const onAbort = (): void => { fireWake() }
  signal.addEventListener('abort', onAbort, { once: true })
  try {
    yield { type: 'ready' }
    while (!signal.aborted) {
      if (state.wakes === 0) {
        await new Promise<void>((resolve) => {
          state.wake = resolve
          // The signal may have aborted between the loop check and this
          // subscription; the one-shot abort listener above may already have
          // fired, so re-check here to avoid hanging on a lost wake.
          if (signal.aborted) resolve()
        })
        state.wake = undefined
      }
      if (signal.aborted) break
      state.wakes = 0
      yield { type: 'changed', parentSessionId }
    }
  } finally {
    signal.removeEventListener('abort', onAbort)
    unsubscribe()
  }
}

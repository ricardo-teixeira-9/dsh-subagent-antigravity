/**
 * Read-only projection of the ACP mirror sessions for the Antigravity panel.
 *
 * The ACP transport records every delegation as a durable mirror session
 * (see `mirror.ts`): a child session whose `parentSession` points at the
 * delegating parent and whose first event is a `subagent/descriptor` with
 * `provider: 'subagent-antigravity-acp'`. That descriptor is the honest
 * marker — headless and local runs never produce it, so filtering on it
 * keeps this projection specific to ACP mirrors.
 *
 * This module folds each mirror's event log into a compact list of steps
 * (prompt, tool calls, result, outcome) that the sidebar panel renders.
 * It is best-effort and read-only: a malformed or unreadable mirror is
 * skipped (with a warning) rather than failing the whole list.
 */
import type { Session, SessionEvent, SessionHeader, SessionId, SessionStore } from '@deepseek-ai/dsh-session'
import type { Logger } from '@deepseek-ai/cordis'
import type SessionPersistence from '@deepseek-ai/dsh-session-persistence'
import type { SessionQueryEngine } from '@deepseek-ai/dsh-session-query'
import { readFile } from 'node:fs/promises'
import { zstdDecompressSync } from 'node:zlib'

/** The descriptor provider marker written by `mirror.ts` on every ACP mirror. */
export const MIRROR_PROVIDER = 'subagent-antigravity-acp'

/** One folded step of a mirror run. */
export interface MirrorStep {
  /** Step kind discriminator. */
  kind: 'prompt' | 'tool' | 'result' | 'answer' | 'outcome'
  /** Tool name (tool steps only). */
  name?: string
  /** Truncated text body (prompt/answer/result/outcome). */
  text?: string
  /** Whether a tool result was an error. */
  isError?: boolean
  /** Step ordinal within the run. */
  index: number
}

/** One ACP mirror run, ready for panel rendering. */
export interface MirrorRun {
  /** Mirror session id (doubles as the runtime run id). */
  sessionId: string
  /** Parent session id that delegated this run, when recorded. */
  parentSessionId?: string
  /** Display label from the descriptor, when present. */
  label?: string
  /** Model recorded on the assistant message source, when present. */
  model?: string
  /** Creation time (ms epoch). */
  createdAt: number
  /** Terminal disposition: 'completed' | 'aborted' | 'error' | 'running'. */
  status: string
  /** Folded steps in log order. */
  steps: MirrorStep[]
}

/**
 * Hard cap on memoized cold runs. Answer steps are untruncated (up to
 * MAX_MIRROR_CHARS of text per run) and `@Remote('mirrors')` folds every
 * historical cold run across ALL sessions — an unbounded Map would grow the
 * heap monotonically with delegation history. Map iteration order is
 * insertion order, so the first key is the least-recently-used.
 */
const MAX_COLD_CACHE_ENTRIES = 256

/**
 * Cache of folded COLD mirror runs, keyed by session id (LRU, capped at
 * {@link MAX_COLD_CACHE_ENTRIES}).
 *
 * A cold run (one not in the live session store) is immutable: its
 * persistence handle closed at run end and nothing appends to a session that
 * is not live, so re-reading and decompressing the same artifact always
 * produces the same fold. The side-card wake-up refetches call
 * `listMirrorRuns` several times per second during a live delegation; without
 * this cache every refetch re-read and re-decompressed every historical run
 * of the parent session from disk.
 *
 * Only successful folds pass the {@link cacheColdRun} guard and are cached;
 * the guard re-checks AFTER every artifact read that the run is still cold
 * (not live in the store) and terminal (not 'running'), which closes every
 * poisoning path: a run that opens mid-read, a query-engine read that
 * preferred a live session without flagging it, and the plugin-reload
 * teardown window where `detach()` runs before the write handle's `close()`
 * drains the remaining events (the fold of that window is an incomplete
 * 'running' log, and this module-level Map outlives plugin reloads).
 * LIVE runs are never cached and never read from the cache — they are always
 * re-folded fresh from the in-memory session.
 */
const coldMirrorRunCache = new Map<string, MirrorRun>()

/** LRU read: a hit refreshes recency (delete + re-insert moves the key to
 *  the most-recently-used end, so eviction claims the truly oldest runs). */
function cacheGet(sessionId: string): MirrorRun | undefined {
  const run = coldMirrorRunCache.get(sessionId)
  if (run === undefined) return undefined
  coldMirrorRunCache.delete(sessionId)
  coldMirrorRunCache.set(sessionId, run)
  return run
}

/** LRU write: evict the least-recently-used key when at cap, then insert as
 *  most-recently-used (delete first so re-inserting an existing key also
 *  refreshes its recency). */
function cacheSet(sessionId: string, run: MirrorRun): void {
  coldMirrorRunCache.delete(sessionId)
  if (coldMirrorRunCache.size >= MAX_COLD_CACHE_ENTRIES) {
    const oldest = coldMirrorRunCache.keys().next()
    if (oldest.done !== true) coldMirrorRunCache.delete(oldest.value)
  }
  coldMirrorRunCache.set(sessionId, run)
}

/**
 * Cache a cold fold ONLY when memoizing it is safe — every call site runs
 * this AFTER its artifact read (the awaits in between are exactly where a
 * run can open, a live session can be preferred by the query engine, or a
 * teardown drain can be mid-flight):
 * - no live store composed: liveness cannot be re-checked, so cache nothing
 *   (the run stays re-read until the store is composed);
 * - the run is LIVE in the store right now: its log is still growing (or a
 *   query-engine read silently preferred it) — never cache;
 * - the fold is 'running': either the run is in progress, or this is the
 *   detach-before-drain teardown window where the artifact still lacks its
 *   `turn/end` events — a cached fold would freeze the incomplete view
 *   forever, while the uncached fold is re-read once the drain completes.
 */
function cacheColdRun(sessions: SessionStore | undefined, run: MirrorRun): void {
  if (sessions === undefined) return
  if (run.status === 'running') return
  if (sessions.get(run.sessionId as SessionId) !== undefined) return
  cacheSet(run.sessionId, run)
}

/** Drop every cached cold mirror run. Test hygiene only: production processes
 *  never need to invalidate (cold artifacts are immutable). */
export function clearMirrorRunCache(): void {
  coldMirrorRunCache.clear()
}

/**
 * Zstd magic bytes: 0x28 0xB5 0x2F 0xFD (little-endian frame descriptor).
 * The session persistence layer writes `.jsonl.zstd` artifacts with this
 * signature; plaintext `.jsonl` artifacts have no such prefix.
 */
const ZSTD_MAGIC = Buffer.from([0x28, 0xb5, 0x2f, 0xfd])

/**
 * Scan a zstd container for frame boundaries and decompress every frame.
 *
 * The session persistence layer writes one zstd frame per `append()` call
 * (each frame is self-contained), then concatenates them into a single
 * `.jsonl.zstd` artifact. This scanner recovers each frame's plaintext and
 * concatenates it.
 *
 * Strategy: collect every offset where the 4-byte zstd magic appears, then
 * for each candidate start, walk the LATER magic offsets as candidate frame
 * ends and keep the first slice that decodes. The first success is the
 * frame's true end: in a pure frame-concatenation artifact a real frame ends
 * exactly at the next real frame's magic, and garbage between frames only
 * contributes extra (failed) candidates. False-positive magics inside a
 * compressed payload also only contribute failed attempts — slicing
 * `[magic_k, magic_{k+1})` alone would truncate the frame at such a magic,
 * while decompressing `[magic_k, end-of-buffer)` alone fails under Node 24's
 * strict decoder (see below). The walk is capped to keep pathological or
 * corrupt input bounded.
 *
 * Node-version note (measured on v22.23.3 and v24.24.0): Node 22's
 * `zstdDecompressSync` ignored trailing bytes past the first frame and
 * returned partial output — without throwing — for truncated frames. Node 24
 * (the line DSH 0.3 requires) is shape-dependent: trailing bytes after a
 * complete frame are decoded as part of the stream when they start with a
 * full magic (a pure frame concatenation decodes entirely), silently ignored
 * when they are non-magic junk, and rejected with `Z_BUF_ERROR` /
 * `ZSTD_error_corruption_detected` when they start with a full magic but are
 * incomplete or corrupt; a truncated frame always throws. The old
 * "decompress to end-of-buffer" scanner therefore DUPLICATED frames on pure
 * concatenations (offset k decoded frames k..N — a suffix of the stream —
 * and every offset pushed its own suffix) and lost every frame but the last
 * on magic-garbage containers. The candidate walk below is correct under
 * Node 24's decoder shapes; Node 22 is out of support per `engines.node`
 * (its lenient partial-output-on-truncation could break the walk on an
 * internal false positive). The plugin declares
 * `engines.node ^24.22.3 || >=26.13.1`, matching DSH.
 */
function decodeZstdContainer(raw: Buffer, logger?: Logger): string {
  const offsets: number[] = []
  for (let i = 0; i + 4 <= raw.length; i++) {
    if (raw[i] === 0x28 && raw[i + 1] === 0xb5 && raw[i + 2] === 0x2f && raw[i + 3] === 0xfd) {
      offsets.push(i)
    }
  }
  if (offsets.length === 0) {
    // No magic found: fall back to one-shot decompress (single-frame case).
    try {
      return zstdDecompressSync(raw).toString('utf8')
    } catch {
      return raw.toString('utf8')
    }
  }
  // Cap the candidate-end walk per frame: a real frame's end is the very
  // next candidate (plus at most a few false-positive magics inside its
  // compressed payload); the cap only bounds corrupt/adversarial input.
  const MAX_END_WALK = 64
  const chunks: string[] = []
  for (let k = 0; k < offsets.length; k++) {
    const start = offsets[k]
    let decoded = false
    for (let e = k + 1; e <= Math.min(k + MAX_END_WALK, offsets.length); e++) {
      const end = e < offsets.length ? offsets[e] : raw.length
      if (end <= start) continue
      try {
        chunks.push(zstdDecompressSync(raw.subarray(start, end)).toString('utf8'))
        decoded = true
        break
      } catch {
        // Not the frame's true end (partial frame, garbage, or corrupt data):
        // try the next candidate end.
      }
    }
    if (!decoded) {
      // A magic-started region no candidate end decoded: negligible (>=64
      // internal false-positive magics inside one frame) or corrupt data —
      // make the otherwise-silent loss diagnosable. An internal false
      // positive lands here too (it is not a frame); that is rare in
      // self-written artifacts and diagnostic-only.
      logger?.warn(
        `subagent-antigravity-acp: undecodable zstd region at offset ${String(start)} — no decodable frame (false-positive magic or corrupt data); skipped`,
      )
    }
  }
  return chunks.join('')
}

/**
 * Read a session log artifact (`.jsonl.zstd` or plaintext `.jsonl`) into
 * decoded text. Decompression uses Node's built-in `node:zlib`
 * `zstdDecompressSync` — no external binary required. The file read itself
 * is async; the synchronous decompression runs on the event loop but is
 * bounded by the artifact size (session logs are typically < 1 MB).
 *
 * Detection is by magic bytes first, `.zstd` extension second: the
 * persistence layer reports `kind: 'jsonl'` for both compressed and
 * plaintext artifacts, so the extension alone is not a reliable signal.
 */
async function readSessionLogText(path: string, logger?: Logger): Promise<string> {
  const raw = await readFile(path)
  if (raw.length >= 4 && raw.subarray(0, 4).equals(ZSTD_MAGIC)) {
    // Multi-frame container: the persistence layer writes one zstd frame per
    // append() call. Use the frame walk instead of a one-shot decompress,
    // which cannot recover the frames under Node 24's decoder shapes.
    return decodeZstdContainer(raw, logger)
  }
  if (path.endsWith('.zstd')) {
    // Extension says zstd but magic bytes do not match: treat as plaintext
    // (a truncated or corrupt file) rather than failing the whole scan.
    return raw.toString('utf8')
  }
  return raw.toString('utf8')
}

/**
 * Parse JSONL text into session events, tolerating torn trailing lines
 * (interrupted writes) and the leading `session` header line. Each line is
 * parsed independently; a single malformed line is skipped, not fatal.
 */
function parseEventLines(text: string): readonly SessionEvent[] {
  const events: SessionEvent[] = []
  for (const line of text.split('\n')) {
    const trimmed = line.trim()
    if (trimmed === '') continue
    try {
      const parsed = JSON.parse(trimmed) as { type?: string }
      // Skip the session header line: it is not a SessionEvent.
      if (parsed.type === 'session') continue
      events.push(parsed as SessionEvent)
    } catch {
      // Torn line (interrupted write) or malformed JSON: skip, do not abort.
    }
  }
  return events
}

/**
 * Read and parse one cold session's events from its persistence location.
 * Returns undefined when the artifact is missing or unreadable.
 */
async function readColdEvents(
  location: { kind: string; path?: string } | undefined,
  sessionId: string,
  logger?: Logger,
): Promise<readonly SessionEvent[] | undefined> {
  if (location !== undefined && location.kind === 'jsonl' && location.path !== undefined) {
    try {
      const text = await readSessionLogText(location.path, logger)
      return parseEventLines(text)
    } catch (error) {
      logger?.warn(
        `subagent-antigravity-acp: cold mirror read failed for ${sessionId} (${location.path}): ${error instanceof Error ? error.message : String(error)}`,
      )
      return undefined
    }
  }
  // No usable location artifact: the session cannot be read from disk.
  return undefined
}

/**
 * List every ACP mirror session (live + persisted), newest first, with folded steps.
 * Sessions whose descriptor is missing or not ours are skipped.
 *
 * Merges live sessions (in-memory SessionStore) with cold/persisted sessions
 * (on-disk via sessionQuery's live-preferred corpus) so the delegation history
 * survives restart. The sessionQuery engine is the honest cold-read path: it
 * resolves the persistence location, validates the format, and replays the log
 * through the same reader the rest of the host uses. A raw persistence-list +
 * manual-artifact-read fallback remains for engines that are not composed.
 *
 * @param sessions - the live in-memory session store.
 * @param query - the session query engine, when composed (preferred cold path).
 * @param persistence - raw session persistence service (fallback cold path).
 * @param logger - optional logger for cold-read diagnostics.
 * @param parentSessionId - when set, only mirrors delegated from this parent
 *   session are returned; the header check happens before any disk read, so
 *   unrelated subagent logs are never decompressed.
 *
 * Cold runs are memoized in {@link coldMirrorRunCache} (immutable artifacts),
 * and the raw persistence scan is skipped when the session-query corpus
 * listed and processed every record without a rejection — the corpus is built
 * from the same persistence artifacts, so a clean corpus pass covers exactly
 * what the raw scan would have found.
 */
export async function listMirrorRuns(
  sessions: SessionStore | undefined,
  query: SessionQueryEngine | undefined,
  persistence: SessionPersistence | undefined,
  logger?: Logger,
  parentSessionId?: string,
): Promise<MirrorRun[]> {
  const runs: MirrorRun[] = []
  const seen = new Set<string>()

  // 1. Live sessions (in-memory). Skip when the session store is not composed.
  for (const session of (sessions?.list() ?? [])) {
    try {
      if (parentSessionId !== undefined) {
        const header = session.header as SessionHeader
        if (header.parentSession !== parentSessionId) continue
      }
      const run = foldMirror(session.header as SessionHeader, session.snapshotEvents())
      if (run !== undefined) {
        runs.push(run)
        seen.add(run.sessionId)
      }
      // Mark EVERY live session as seen — even non-ACP ones — so the cold
      // passes below never re-list/re-decompress artifacts that are already
      // in memory. Without this, non-ACP subagent sessions are re-scanned
      // from disk on every listMirrorRuns call.
      seen.add(String(session.header.id))
    } catch (error) {
      logger?.warn(
        `subagent-antigravity-acp: mirror read failed for ${String(session.header.id)}: ${error instanceof Error ? error.message : String(error)}`,
      )
    }
  }

  // Shared persistence snapshot list: loaded once, reused by Pass 2 fallback
  // and Pass 3 raw scan. Avoids O(N²) disk scans from per-record list() calls
  // and duplicate decompression in Pass 3.
  let fallbackSnapshots: readonly { header: { id: unknown }; location?: unknown }[] | undefined
  const loadFallbackSnapshots = async () => {
    if (fallbackSnapshots !== undefined) return fallbackSnapshots
    if (persistence === undefined) return undefined
    try {
      fallbackSnapshots = await persistence.list()
    } catch {
      fallbackSnapshots = undefined
    }
    return fallbackSnapshots
  }

  // 2. Cold/persisted sessions via the sessionQuery corpus (preferred path).
  //    The corpus is live-preferred and format-validated; listSessions gives
  //    cloned headers, readSession replays the full log for non-live ids.
  //    `queryClean` tracks whether this pass listed AND processed every record
  //    without a rejection; only then may Pass 3 be skipped.
  let queryClean = false
  if (query !== undefined) {
    try {
      const records = await query.listSessions()
      queryClean = true
      for (const record of records) {
        const header = record.header
        if (seen.has(header.id)) continue
        if (header.origin !== 'subagent' || header.parentSession === undefined) continue
        if (parentSessionId !== undefined && header.parentSession !== parentSessionId) continue
        if (record.live) {
          // A corpus-live record that Pass 1's store snapshot missed (the
          // session entered between the two passes — Pass 1 ran `sessions.list()`
          // before `listSessions()`). Mark it seen so a later Pass 3 can never
          // read its in-progress artifact from disk and cache it, and — when
          // it is in the store now — fold it fresh from the live session.
          // Never from, and never into, the cold cache: a live run's log is
          // still growing.
          seen.add(header.id)
          const live = sessions?.get(header.id as SessionId)
          if (live !== undefined) {
            try {
              const run = foldMirror(live.header as SessionHeader, live.snapshotEvents())
              if (run !== undefined) runs.push(run)
            } catch (error) {
              logger?.warn(
                `subagent-antigravity-acp: mirror read failed for ${String(header.id)}: ${error instanceof Error ? error.message : String(error)}`,
              )
            }
          }
          continue
        }
        // Cold runs are immutable: reuse an earlier fold instead of re-reading
        // and re-decompressing the artifact. The header filters above already
        // ran (headers come free from the corpus listing), and the cache is
        // keyed by the same id a fold would produce.
        const cached = cacheGet(header.id)
        if (cached !== undefined) {
          runs.push(cached)
          seen.add(header.id)
          continue
        }
        try {
          const events = (await query.readSession(header.id)).events
          if (events === undefined) continue
          const run = foldMirror(header, events)
          if (run !== undefined) {
            runs.push(run)
            // Guarded: re-checks liveness AFTER the await (the engine read may
            // have preferred a live session, or the run may have opened
            // mid-read) and refuses 'running' folds.
            cacheColdRun(sessions, run)
          }
          // Mark as seen regardless of fold result: Pass 3 must not
          // re-decompress this session.
          seen.add(header.id)
        } catch (error) {
          // The query engine rejects this session (e.g. format validation
          // failure on an artifact written by an older plugin version). The
          // corpus pass is no longer clean (Pass 3 must still run for the
          // sessions this engine could not process), and the raw persistence
          // reader — lenient, multi-frame zstd decoder — handles it below.
          queryClean = false
          let fellBack = false
          const snapshots = await loadFallbackSnapshots()
          if (snapshots !== undefined) {
            try {
              const snap = snapshots.find(s => s.header.id === header.id)
              if (snap !== undefined) {
                const events = await readColdEvents(snap.location as { kind: string; path?: string } | undefined, String(header.id), logger)
                if (events !== undefined) {
                  const run = foldMirror(header, events)
                  if (run !== undefined) {
                    runs.push(run)
                    // Guarded: the run may have opened mid-read, or this is
                    // the detach-before-drain teardown window.
                    cacheColdRun(sessions, run)
                    fellBack = true
                  }
                }
                // Mark as seen: the fallback already inspected this session.
                seen.add(header.id)
              }
            } catch { /* persistence fallback also failed; skip */ }
          }
          if (!fellBack) {
            logger?.warn(
              `subagent-antigravity-acp: cold mirror fold failed for ${String(header.id)}: ${error instanceof Error ? error.message : String(error)}`,
            )
          }
        }
      }
    } catch (error) {
      // listSessions() itself failed: the corpus pass covered nothing.
      queryClean = false
      logger?.warn(
        `subagent-antigravity-acp: sessionQuery cold scan failed: ${error instanceof Error ? error.message : String(error)}`,
      )
    }
  }

  // 3. Raw persistence fallback. Runs when the query engine is absent OR the
  //    corpus pass did not complete cleanly (listSessions failed, or at least
  //    one record was rejected). A clean corpus pass already inspected every
  //    cold session — the corpus is built from the same persistence artifacts
  //    — so rescanning raw persistence on every wake-up refetch was pure
  //    waste. Reuses the snapshot list loaded in Pass 2 when available.
  if (persistence !== undefined && !queryClean) {
    try {
      const snapshots = (await loadFallbackSnapshots()) ?? await persistence.list()
      for (const snap of snapshots) {
        const header = snap.header as SessionHeader
        if (seen.has(header.id)) continue
        if (header.origin !== 'subagent' || header.parentSession === undefined) continue
        if (parentSessionId !== undefined && header.parentSession !== parentSessionId) continue
        // Immutable cold run: reuse an earlier fold when present.
        const cached = cacheGet(header.id)
        if (cached !== undefined) {
          runs.push(cached)
          seen.add(header.id)
          continue
        }
        try {
          const events = await readColdEvents(snap.location as { kind: string; path?: string } | undefined, String(header.id), logger)
          if (events === undefined) continue
          const run = foldMirror(header, events)
          if (run !== undefined) {
            runs.push(run)
            // Guarded: the session may have entered the live store while this
            // scan was reading, or this is the detach-before-drain teardown
            // window (fold incomplete, 'running', uncached).
            cacheColdRun(sessions, run)
          }
          // Mark as seen regardless of fold result: Pass 3 must not
          // re-decompress this session.
          seen.add(header.id)
        } catch (error) {
          logger?.warn(
            `subagent-antigravity-acp: cold mirror fold failed for ${String(header.id)}: ${error instanceof Error ? error.message : String(error)}`,
          )
        }
      }
    } catch (error) {
      logger?.warn(
        `subagent-antigravity-acp: cold mirror scan failed: ${error instanceof Error ? error.message : String(error)}`,
      )
    }
  }

  runs.sort((a, b) => b.createdAt - a.createdAt)
  return runs
}

/**
 * Fold one mirror session by id (live first, then persisted), or undefined
 * when it is not an ACP mirror (missing descriptor, different provider, or
 * unknown id).
 */
export async function readMirrorRun(
  sessions: SessionStore | undefined,
  query: SessionQueryEngine | undefined,
  persistence: SessionPersistence | undefined,
  sessionId: string,
  logger?: Logger,
): Promise<MirrorRun | undefined> {
  // Try live first (skip when the session store is not composed).
  const session = sessions?.get(sessionId as SessionId)
  if (session !== undefined) {
    try {
      return foldMirror(session.header as SessionHeader, session.snapshotEvents())
    } catch (error) {
      logger?.warn(
        `subagent-antigravity-acp: mirror read failed for ${sessionId}: ${error instanceof Error ? error.message : String(error)}`,
      )
      return undefined
    }
  }

  // Cold runs are immutable: reuse an earlier fold when present (live reads
  // above are always fresh and never consult or populate the cache).
  const cached = cacheGet(sessionId)
  if (cached !== undefined) return cached

  // Try the sessionQuery corpus (preferred cold path).
  if (query !== undefined) {
    try {
      const snapshot = await query.readSession(sessionId as SessionId)
      const run = foldMirror(snapshot.session, snapshot.events)
      // Guarded: `query.readSession` prefers a LIVE session without flagging
      // it, and the run may have opened during the read — the guard re-checks
      // liveness after the await and refuses to cache either case.
      if (run !== undefined) cacheColdRun(sessions, run)
      return run
    } catch (error) {
      logger?.warn(
        `subagent-antigravity-acp: sessionQuery mirror lookup failed for ${sessionId}: ${error instanceof Error ? error.message : String(error)}`,
      )
    }
  }

  // Raw persistence fallback (ungated by `query === undefined`): the query
  // engine can reject a session (format validation failure, read error) even
  // when the raw artifact is decodable by the lenient reader. Without this
  // fallback, sessionQuery-rejected sessions would be invisible.
  if (persistence !== undefined) {
    try {
      const snapshots = await persistence.list()
      const snap = snapshots.find(s => s.header.id === sessionId)
      if (snap !== undefined) {
        const events = await readColdEvents(snap.location, sessionId, logger)
        if (events !== undefined) {
          const run = foldMirror(snap.header as SessionHeader, events)
          // Guarded: the session may have entered the live store mid-read, or
          // this is the detach-before-drain teardown window.
          if (run !== undefined) cacheColdRun(sessions, run)
          return run
        }
      }
    } catch (error) {
      logger?.warn(
        `subagent-antigravity-acp: cold mirror lookup failed for ${sessionId}: ${error instanceof Error ? error.message : String(error)}`,
      )
    }
  }

  return undefined
}

/**
 * Fold one session's header + events into a MirrorRun, or undefined when it
 * is not an ACP mirror. Works with both live and cold session data.
 */
function foldMirror(header: SessionHeader, events: readonly SessionEvent[]): MirrorRun | undefined {
  // The descriptor is the mirror marker; without it this is not our session.
  const descriptor = events.find((event) => event.type === 'subagent/descriptor')
  const data = (descriptor?.data ?? {}) as { provider?: unknown; label?: unknown }
  if (data.provider !== MIRROR_PROVIDER) return undefined

  const steps: MirrorStep[] = []
  let index = 0
  let model: string | undefined
  let status = 'running'

  for (const event of events) {
    const payload = (event.data ?? {}) as Record<string, unknown>
    switch (event.type) {
      case 'user/message': {
        const text = firstUserText(payload)
        if (text !== undefined && text !== '') {
          steps.push({ kind: 'prompt', text: truncate(text), index: index++ })
        }
        break
      }
      case 'tool/call': {
        steps.push({ kind: 'tool', name: stringOr(payload.name, 'tool'), index: index++ })
        break
      }
      case 'tool/result': {
        const message = payload.message as { content?: unknown; isError?: unknown } | undefined
        steps.push({
          kind: 'result',
          text: truncate(resultText(message?.content)),
          isError: message?.isError === true,
          index: index++,
        })
        break
      }
      case 'assistant/message': {
        const message = payload.message as { content?: unknown; source?: { model?: unknown } } | undefined
        // Type-guard the model field: a non-string value from a malformed cold
        // log would fail the client's strict zod codec for the whole response.
        if (typeof message?.source?.model === 'string') model = message.source.model
        const text = answerText(message?.content)
        if (text !== undefined && text !== '') {
          steps.push({ kind: 'answer', text, index: index++ })
        }
        break
      }
      case 'turn/end': {
        const reason = payload.reason as { kind?: unknown } | undefined
        // Type-guard the reason kind: same codec-safety rationale as model.
        status = typeof reason?.kind === 'string' ? reason.kind : 'completed'
        steps.push({ kind: 'outcome', text: status, index: index++ })
        break
      }
      default:
        break
    }
  }

  const parentSessionId = typeof header.parentSession === 'string' ? header.parentSession : undefined
  const label = typeof data.label === 'string' ? data.label : undefined
  return {
    sessionId: String(header.id ?? ''),
    ...(parentSessionId === undefined ? {} : { parentSessionId }),
    ...(label === undefined ? {} : { label }),
    ...(model === undefined ? {} : { model }),
    createdAt: typeof header.createdAt === 'number' ? header.createdAt : 0,
    status,
    steps,
  }
}

/** First non-empty user text block, skipping system-reminder injections. */
function firstUserText(payload: Record<string, unknown>): string | undefined {
  const content = payload.content
  if (!Array.isArray(content)) return undefined
  for (const block of content) {
    if (block && typeof block === 'object' && (block as { type?: string }).type === 'text') {
      const text = (block as { text?: string }).text ?? ''
      if (text !== '' && !text.startsWith('<system-reminder>')) return text
    }
  }
  return undefined
}

/** Concatenate the text blocks of an assistant message (reasoning excluded). */
function answerText(content: unknown): string | undefined {
  if (!Array.isArray(content)) return undefined
  const parts = content
    .filter((block): block is { type: string; text: string } =>
      Boolean(block) && typeof block === 'object' && (block as { type?: string }).type === 'text'
      && typeof (block as { text?: unknown }).text === 'string')
    .map((block) => block.text)
  return parts.length > 0 ? parts.join('\n') : undefined
}

/** Human-readable text for a tool result payload. */
function resultText(content: unknown): string {
  if (typeof content === 'string') return content
  if (Array.isArray(content)) {
    const parts = content
      .map((block) => {
        if (typeof block === 'string') return block
        if (block && typeof block === 'object' && typeof (block as { text?: unknown }).text === 'string') {
          return (block as { text: string }).text
        }
        return ''
      })
      .filter((text) => text !== '')
    if (parts.length > 0) return parts.join('\n')
  }
  return ''
}

function stringOr(value: unknown, fallback: string): string {
  return typeof value === 'string' && value !== '' ? value : fallback
}

/** Truncate a text body to a panel-friendly length. */
function truncate(text: string, max = 400): string {
  return text.length <= max ? text : `${text.slice(0, max)}…`
}

/** Re-export the session id brand type for callers that need it. */
export type { SessionId }

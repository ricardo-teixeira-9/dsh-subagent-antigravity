/**
 * Antigravity use-case browser panel.
 *
 * Registers a sidebar entry and a main panel that lists the stored use cases
 * and lets the user create/edit/delete them with a natural-language
 * description plus model/effort pickers fed by the host's `agy models`
 * catalog. The panel mounts its own Typert Remote contribution through the
 * gateway's `createTypertRemoteInfo` (real zod codecs, strict inputs), the
 * same shape the generated client artifacts use.
 *
 * @module dsh-subagent-antigravity/client
 */

import type { Context as ClientContext } from '@deepseek-ai/cordis'
import { createTypertRemoteInfo } from '@deepseek-ai/dsh-typert-protocol/remote-info'
import React, { type CSSProperties } from 'react'
// Portal the delegation modal into document.body so ancestor overflow/stacking
// contexts of the footer slot can never clip it. `react-dom` is a DSH web
// platform seed (the shell exposes react/react-dom/react-dom/client), so the
// plugin stays dependency-free and shares the host's single React instance.
// Types: `declare module 'react-dom'` in client/types.d.ts (not a real dep).
import { createPortal } from 'react-dom'
import { z } from 'zod'
import type { TypertRemoteCodecSpec } from '@deepseek-ai/dsh-typert-protocol'

/**
 * Minimal local augmentation of the cordis Context for the client-side
 * services this plugin injects. The shipped DSH client bundles are
 * untyped JS, so the real augmentations (dsh-client-ui-renderer/client,
 * dsh-client-locale/client, dsh-api-remotes/client) cannot be imported as
 * TypeScript modules. These declarations mirror the shapes the panel actually
 * uses — the runtime implementations are injected by the host.
 */
declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Locale registry (dsh-client-locale). */
    locale: {
      register(namespace: string, dicts: Record<string, Record<string, string>>): () => void
      bind(namespace: string): (key: string) => string
    }
    /** Slot registry (dsh-client-ui-renderer). */
    slots: {
      inject(name: string, factory: () => unknown): () => void
      register(descriptor: unknown, component: unknown): void
      /** Version counter of a slot's occupants; changes on every register/unregister. */
      getVersion(name: string): number
    }
    /** Remote gateway (dsh-api-remotes). */
    remote: {
      $mount(contribution: unknown): Promise<void>
      [method: string]: unknown
    }
  }
}

const NS = 'antigravity.useCases'
const PANEL_ID = 'antigravity-use-cases'
const PACKAGE = 'dsh-subagent-antigravity'
const SERVICE = 'antigravityUseCases'
const NAMESPACE = 'antigravityUseCases'
/**
 * Key of this plugin's `plugins.row.config` registration, matching the
 * plugin-manager ledger: `${package}#${rowId}`, where rowId is the loader
 * entry id of the host row (`subagent-antigravity` in a default profile).
 */
const ROW_CONFIG_KEY = `${PACKAGE}#subagent-antigravity`
/**
 * Local mirror of the plugin-manager's `plugins.row.config` owner props.
 * The shipped client bundles are untyped JS, so the real
 * PluginConfigViewProps/ConfigPageForm types cannot be imported; these
 * declarations mirror only the surface the config page reads. The form's
 * state/revision/mutate come straight from the host's settings mirror for
 * this entry's volatile projection, so a save here and the host-side quota
 * gate read the same live document.
 */
interface ConfigFormSnapshot {
  status: 'loading' | 'ready' | 'unavailable'
  value: Record<string, unknown> | undefined
  base: unknown
  user: unknown
  revision: number | undefined
  writable: boolean
}
interface ConfigPageForm {
  state: ConfigFormSnapshot
  mutate: (ops: readonly ConfigPathOp[], expectedRevision?: number) => Promise<boolean>
}
type ConfigPathOp = { op: 'set'; path: string[]; value: JsonValue } | { op: 'unset'; path: string[] }
type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue }
/** Owner props of a `plugins.row.config` registration (view + page form). */
interface RowConfigProps extends Record<string, unknown> {
  view: 'summary' | 'page'
  form?: ConfigPageForm | undefined
  t?: (key: string) => string
}
interface AgyModelTier { id: string; tier: string; label: string }
interface AgyModelFamily { id: string; name: string; tiers: AgyModelTier[] }
interface UseCase {
  id: string
  name: string
  description: string
  keywords: string[]
  model: string
  effort: string
  mode: string
  sandbox: boolean
  permissionPreset: string
  createdAt: number
  updatedAt: number
}
interface UseCaseInput { name: string; description: string; keywords?: string[]; model: string; effort: string; mode: string; sandbox: boolean; permissionPreset?: string }
interface UseCaseUpdate { id: string; name?: string; description?: string; keywords?: string[]; model?: string; effort?: string; mode?: string; sandbox?: boolean; permissionPreset?: string }
interface QuotaBucket { id: string; name: string; window: string; remainingFraction: number | null; resetTime: string | null }
interface QuotaGroup { name: string; buckets: QuotaBucket[] }
interface QuotaStatus { enabled: boolean; thresholdPercent: number; checkedAt: number | null; groups: QuotaGroup[]; error: string | null }
interface MirrorStep { kind: 'prompt' | 'tool' | 'result' | 'answer' | 'outcome'; name?: string; text?: string; isError?: boolean; index: number }
interface MirrorRun { sessionId: string; parentSessionId?: string; label?: string; model?: string; createdAt: number; status: string; steps: MirrorStep[] }

const AGY_MODES = ['accept-edits', 'auto', 'plan'] as const

// ---------------------------------------------------------------------------
// Remote contribution (mirrors the generated typert.remote-client.js shape)
// ---------------------------------------------------------------------------

const tierSchema = () => z.object({
  id: z.string(),
  tier: z.string(),
  label: z.string(),
})

const familySchema = () => z.object({
  id: z.string(),
  name: z.string(),
  tiers: z.array(tierSchema()),
})

const useCaseSchema = () => z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  keywords: z.array(z.string()),
  model: z.string(),
  effort: z.string(),
  mode: z.string(),
  sandbox: z.boolean(),
  permissionPreset: z.string(),
  createdAt: z.number(),
  updatedAt: z.number(),
})

const inputSchema = () => z.object({
  name: z.string(),
  description: z.string(),
  keywords: z.array(z.string()).optional(),
  model: z.string(),
  effort: z.string(),
  mode: z.string(),
  sandbox: z.boolean(),
  permissionPreset: z.string().optional(),
})

const updateSchema = () => z.object({
  id: z.string(),
  name: z.string().optional(),
  description: z.string().optional(),
  keywords: z.array(z.string()).optional(),
  model: z.string().optional(),
  effort: z.string().optional(),
  mode: z.string().optional(),
  sandbox: z.boolean().optional(),
  permissionPreset: z.string().optional(),
})

const strictString = () => ({
  mode: 'strict' as const,
  typeSymbol: `${PACKAGE}#string`,
  create: () => z.string(),
  jsonSchema: { type: 'string' as const },
})

const strictUseCase = () => ({
  mode: 'strict' as const,
  typeSymbol: `${PACKAGE}#UseCase`,
  create: useCaseSchema,
  jsonSchema: { type: 'object' as const, additionalProperties: true },
})

const strictUseCaseInput = () => ({
  mode: 'strict' as const,
  typeSymbol: `${PACKAGE}#UseCaseInput`,
  create: inputSchema,
  jsonSchema: { type: 'object' as const, additionalProperties: true },
})

const strictUseCaseUpdate = () => ({
  mode: 'strict' as const,
  typeSymbol: `${PACKAGE}#UseCaseUpdate`,
  create: updateSchema,
  jsonSchema: { type: 'object' as const, additionalProperties: true },
})

const strictFamilyList = () => ({
  mode: 'strict' as const,
  typeSymbol: `${PACKAGE}#AgyModelFamilyList`,
  create: () => z.array(familySchema()),
  jsonSchema: { type: 'array' as const, items: { type: 'object' as const, additionalProperties: true } },
})

const strictBoolean = () => ({
  mode: 'strict' as const,
  typeSymbol: `${PACKAGE}#boolean`,
  create: () => z.boolean(),
  jsonSchema: { type: 'boolean' as const },
})

const quotaStatusSchema = () => z.object({
  enabled: z.boolean(),
  thresholdPercent: z.number(),
  checkedAt: z.number().nullable(),
  groups: z.array(z.object({
    name: z.string(),
    buckets: z.array(z.object({
      id: z.string(),
      name: z.string(),
      window: z.string(),
      remainingFraction: z.number().nullable(),
      resetTime: z.string().nullable(),
    })),
  })),
  error: z.string().nullable(),
})

const strictQuotaStatus = () => ({
  mode: 'strict' as const,
  typeSymbol: `${PACKAGE}#QuotaStatus`,
  create: quotaStatusSchema,
  jsonSchema: { type: 'object' as const, additionalProperties: true },
})

const setQuotaConfigResultSchema = () => z.union([
  z.object({ ok: z.literal(true), revision: z.number() }),
  z.object({ ok: z.literal(false), error: z.string() }),
])

const strictSetQuotaConfigResult = () => ({
  mode: 'strict' as const,
  typeSymbol: `${PACKAGE}#SetQuotaConfigResult`,
  create: setQuotaConfigResultSchema,
  jsonSchema: { type: 'object' as const, additionalProperties: true },
})

const setTransportInputSchema = () => z.object({
  mode: z.union([z.literal('headless'), z.literal('acp')]),
  expectedRevision: z.number().optional(),
})

const strictSetTransportInput = () => ({
  mode: 'strict' as const,
  typeSymbol: `${PACKAGE}#SetTransportInput`,
  create: setTransportInputSchema,
  jsonSchema: { type: 'object' as const, additionalProperties: true },
})

const setTransportResultSchema = () => z.union([
  z.object({ ok: z.literal(true), revision: z.number() }),
  z.object({ ok: z.literal(false), error: z.string() }),
])

const strictSetTransportResult = () => ({
  mode: 'strict' as const,
  typeSymbol: `${PACKAGE}#SetTransportResult`,
  create: setTransportResultSchema,
  jsonSchema: { type: 'object' as const, additionalProperties: true },
})

const permissionPresetStatusSchema = () => z.object({ preset: z.string() })

const strictPermissionPresetStatus = () => ({
  mode: 'strict' as const,
  typeSymbol: `${PACKAGE}#PermissionPresetStatus`,
  create: permissionPresetStatusSchema,
  jsonSchema: { type: 'object' as const, additionalProperties: true },
})

const setPermissionPresetInputSchema = () => z.object({
  preset: z.string(),
  expectedRevision: z.number().optional(),
})

const strictSetPermissionPresetInput = () => ({
  mode: 'strict' as const,
  typeSymbol: `${PACKAGE}#SetPermissionPresetInput`,
  create: setPermissionPresetInputSchema,
  jsonSchema: { type: 'object' as const, additionalProperties: true },
})

const setPermissionPresetResultSchema = () => z.union([
  z.object({ ok: z.literal(true), revision: z.number() }),
  z.object({ ok: z.literal(false), error: z.string() }),
])

const strictSetPermissionPresetResult = () => ({
  mode: 'strict' as const,
  typeSymbol: `${PACKAGE}#SetPermissionPresetResult`,
  create: setPermissionPresetResultSchema,
  jsonSchema: { type: 'object' as const, additionalProperties: true },
})

// ---------------------------------------------------------------------------
// Mirror runs (ACP delegation transcripts)
// ---------------------------------------------------------------------------

const mirrorStepSchema = () => z.object({
  kind: z.enum(['prompt', 'tool', 'result', 'answer', 'outcome']),
  name: z.string().optional(),
  text: z.string().optional(),
  isError: z.boolean().optional(),
  index: z.number(),
})

const mirrorRunSchema = () => z.object({
  sessionId: z.string(),
  parentSessionId: z.string().optional(),
  label: z.string().optional(),
  model: z.string().optional(),
  createdAt: z.number(),
  status: z.string(),
  steps: z.array(mirrorStepSchema()),
})

const strictMirrorRunList = () => ({
  mode: 'strict' as const,
  typeSymbol: `${PACKAGE}#MirrorRunList`,
  create: () => z.array(mirrorRunSchema()),
  jsonSchema: { type: 'array' as const, items: { type: 'object' as const, additionalProperties: true } },
})

const strictMirrorStepList = () => ({
  mode: 'strict' as const,
  typeSymbol: `${PACKAGE}#MirrorStepList`,
  create: () => z.array(mirrorStepSchema()),
  jsonSchema: { type: 'array' as const, items: { type: 'object' as const, additionalProperties: true } },
})

/** One `mirrorEvents` stream item: a generation-ready wake or a change wake.
 *  Items carry no run data — the client re-reads the folded list through
 *  `mirrorsForSession`, which always sees every event appended before its
 *  wake. Mirrors the host's `MirrorEventsItem` (host/mirror-events.ts). */
const mirrorEventsItemSchema = () => z.union([
  z.object({ type: z.literal('ready') }),
  z.object({ type: z.literal('changed'), parentSessionId: z.string() }),
])

const strictMirrorEventsItem = () => ({
  mode: 'strict' as const,
  typeSymbol: `${PACKAGE}#MirrorEventsItem`,
  create: mirrorEventsItemSchema,
  jsonSchema: {
    anyOf: [
      { type: 'object' as const, properties: { type: { type: 'string' as const, const: 'ready' } }, required: ['type'], additionalProperties: false },
      { type: 'object' as const, properties: { type: { type: 'string' as const, const: 'changed' }, parentSessionId: { type: 'string' as const } }, required: ['type', 'parentSessionId'], additionalProperties: false },
    ],
  },
})

const setQuotaConfigInputSchema = () => z.object({
  enabled: z.boolean().optional(),
  thresholdPercent: z.number().optional(),
  cacheTtlMs: z.number().optional(),
  expectedRevision: z.number().optional(),
})

const strictSetQuotaConfigInput = () => ({
  mode: 'strict' as const,
  typeSymbol: `${PACKAGE}#SetQuotaConfigInput`,
  create: setQuotaConfigInputSchema,
  jsonSchema: { type: 'object' as const, additionalProperties: true },
})

const param = (name: string, codec: TypertRemoteCodecSpec) => ({
  name,
  wire: name,
  description: name,
  source: 'json' as const,
  codec,
  strictCodec: codec,
})

/**
 * The client-side contribution for the host service's Remote face. Method
 * names must avoid the namespace service's own prototype fields (`remove`,
 * `has`, `empty`, …), which is why deletion is exported as `delete`.
 */
const CONTRIBUTION = createTypertRemoteInfo({
  package: PACKAGE,
  methods: {
    'antigravityUseCases/list': {
      service: SERVICE,
      description: 'List the stored Antigravity use cases.',
      invocation: { kind: 'direct' },
      parameters: [],
      result: { mode: 'strict', typeSymbol: `${PACKAGE}#UseCaseList`, create: () => z.array(useCaseSchema()), jsonSchema: { type: 'array' as const, items: { type: 'object' as const, additionalProperties: true } } },
    },
    'antigravityUseCases/models': {
      service: SERVICE,
      description: 'List the agy model families with their effort tiers.',
      invocation: { kind: 'direct' },
      parameters: [],
      result: strictFamilyList(),
    },
    'antigravityUseCases/quota': {
      service: SERVICE,
      description: 'Read the Antigravity account quota status.',
      invocation: { kind: 'direct' },
      parameters: [],
      result: strictQuotaStatus(),
    },
    'antigravityUseCases/transport': {
      service: SERVICE,
      description: 'Read the current transport mode (headless or acp).',
      invocation: { kind: 'direct' },
      parameters: [],
      result: { mode: 'strict', typeSymbol: `${PACKAGE}#TransportStatus`, create: () => z.object({ mode: z.string() }), jsonSchema: { type: 'object' as const, additionalProperties: true } },
    },
    'antigravityUseCases/permissionPreset': {
      service: SERVICE,
      description: 'Read the current workspace permission preset.',
      invocation: { kind: 'direct' },
      parameters: [],
      result: strictPermissionPresetStatus(),
    },
    'antigravityUseCases/mirrors': {
      service: SERVICE,
      description: 'List the ACP mirror runs (delegation transcripts) for the panel.',
      invocation: { kind: 'direct' },
      parameters: [],
      result: strictMirrorRunList(),
    },
    'antigravityUseCases/mirrorsForSession': {
      service: SERVICE,
      description: 'List the ACP mirror runs delegated from one parent session.',
      invocation: { kind: 'direct' },
      parameters: [param('parentSessionId', strictString())],
      result: strictMirrorRunList(),
    },
    'antigravityUseCases/mirrorSteps': {
      service: SERVICE,
      description: 'Read one ACP mirror run folded steps by session id.',
      invocation: { kind: 'direct' },
      parameters: [param('sessionId', strictString())],
      result: strictMirrorStepList(),
    },
    // The side card's live push channel: a Typert Remote STREAM method (the
    // gateway delivers every yielded item over the /api/remote.mux WebSocket
    // as the host produces it — the same carrier the live session views use).
    // Calling it on the mounted namespace returns a stream handle instead of
    // a promise; watchMirrors() below owns its lifecycle.
    'antigravityUseCases/mirrorEvents': {
      service: SERVICE,
      description: 'Stream ACP mirror-run change notifications for one parent session (side-card live updates).',
      invocation: { kind: 'direct' },
      mode: 'stream',
      parameters: [param('parentSessionId', strictString())],
      result: strictMirrorEventsItem(),
    },
    'antigravityUseCases/setQuotaConfig': {
      service: SERVICE,
      description: 'Persist the quota-gate settings (enable, threshold, cache TTL) from the panel quota box.',
      invocation: { kind: 'direct' },
      parameters: [param('input', strictSetQuotaConfigInput())],
      result: strictSetQuotaConfigResult(),
    },
    'antigravityUseCases/setTransport': {
      service: SERVICE,
      description: 'Switch the transport mode (headless or acp) from the panel.',
      invocation: { kind: 'direct' },
      parameters: [param('input', strictSetTransportInput())],
      result: strictSetTransportResult(),
    },
    'antigravityUseCases/setPermissionPreset': {
      service: SERVICE,
      description: 'Switch the workspace permission preset (headless delegations only).',
      invocation: { kind: 'direct' },
      parameters: [param('input', strictSetPermissionPresetInput())],
      result: strictSetPermissionPresetResult(),
    },
    'antigravityUseCases/create': {
      service: SERVICE,
      description: 'Create one use case.',
      invocation: { kind: 'direct' },
      parameters: [param('input', strictUseCaseInput())],
      result: strictUseCase(),
    },
    'antigravityUseCases/update': {
      service: SERVICE,
      description: 'Update one use case (partial fields).',
      invocation: { kind: 'direct' },
      parameters: [param('update', strictUseCaseUpdate())],
      result: strictUseCase(),
    },
    'antigravityUseCases/delete': {
      service: SERVICE,
      description: 'Delete one use case by id.',
      invocation: { kind: 'direct' },
      parameters: [param('id', strictString())],
      result: strictBoolean(),
    },
  },
}, z)

// ---------------------------------------------------------------------------
// Panel
// ---------------------------------------------------------------------------

export const inject = ['slots', 'locale', 'remote']

export function apply(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(NS, {
    en: {
      panel: 'Antigravity',
      title: 'Antigravity use cases',
      subtitle: 'Describe a kind of task; the matching model, effort, and mode are applied automatically when you delegate to Antigravity.',
      add: 'New use case',
      name: 'Name',
      description: 'Task description',
      descriptionHelp: 'Natural-language description of the kind of task this covers, e.g. "hard multi-file implementation and refactoring".',
      keywords: 'Keywords',
      keywordsHelp: 'Optional explicit words that strengthen matching, comma-separated.',
      model: 'Model',
      effort: 'Effort',
      mode: 'Mode',
      sandbox: 'Sandbox',
      sandboxHelp: 'Run in a sandbox with terminal restrictions enabled.',
      defaultModel: 'Account default',
      defaultEffort: 'Let the model decide',
      defaultMode: 'Plugin default',
      effortUnsupported: 'This model does not accept --effort',
      save: 'Save',
      cancel: 'Cancel',
      edit: 'Edit',
      delete: 'Delete',
      empty: 'No use cases yet. Add one to pin a model and effort for a kind of task.',
      loading: 'Loading…',
      loadError: 'Could not load use cases.',
      saved: 'Saved.',
      deleted: 'Deleted.',
      saveError: 'Could not save. Your input is preserved.',
      deleteError: 'Could not delete.',
      modelsError: 'Could not load the model catalog.',
      quotaDisabled: 'Quota checking is disabled for this plugin (quotaCheckEnabled = false in the plugin config).',
      quotaThreshold: 'Quota check: delegations ask for your permission when any bucket\u2019s usage reaches the configured threshold.',
      quotaError: 'Could not read the Antigravity quota.',
      quotaEditEnable: 'Quota check',
      quotaEditThreshold: 'Threshold (% used)',
      quotaSave: 'Save',
      quotaSaving: 'Saving…',
      quotaSaved: 'Saved.',
      quotaThresholdInvalid: 'Enter a threshold between 0 and 100.',
      configTitle: 'Quota gate',
      configSummary: 'Quota gate: {status} at {threshold}% usage.',
      configEnabled: 'Ask for permission before delegating when quota is high',
      configEnabledHelp: 'Before each delegation, the plugin probes the Antigravity usage quota; when any bucket reaches the threshold, you are asked for permission first.',
      configThreshold: 'Permission threshold (% usage)',
      configThresholdHelp: 'A bucket\u2019s usage is a percentage 0–100. When any bucket reaches this percentage, delegations ask for permission.',
      configCacheTtl: 'Probe cache lifetime (ms)',
      configCacheTtlHelp: 'How long a quota probe result is reused before probing again (minimum 1000 ms).',
      configPermissionMode: 'ACP permission mode',
      configPermissionModeHelp: 'How the ACP transport answers the agent\u2019s tool-permission prompts: auto-allow (default), auto-deny, or ask (raises an approval card per prompt).',
      configPermissionPreset: 'Headless permission preset',
      configPermissionPresetHelp: 'Workspace permission preset applied to headless delegations: off (default), workspace-readonly (read_file of the child cwd, no commands), workspace-git (read_file of the child cwd + write_file denied, BUT all shell commands pass under always-proceed — not a git-only sandbox), or full-auto (read/write + all commands, no restrictions).',
      configSave: 'Save settings',
      configSaving: 'Saving…',
      configSaved: 'Settings saved.',
      configSaveError: 'Could not save. The document changed elsewhere; reopen to retry.',
      configLoading: 'Loading settings…',
      configUnavailable: 'Settings are unavailable for this plugin entry.',
      configReadOnly: 'This document is read-only right now.',
      close: 'Close',
      acpActive: 'ACP transport active — sessions use bidirectional JSON-RPC',
      headlessActive: 'Headless transport active — sessions use one-shot agy -p',
      transportMode: 'Transport',
      transportHeadless: 'Headless',
      transportAcp: 'ACP',
      transportSaving: 'Saving…',
      transportSaved: 'Saved.',
      presetOff: 'Off',
      presetReadonly: 'Workspace read-only',
      presetGit: 'Workspace + git (all commands allowed)',
      presetFullAuto: 'Full auto',
      presetInherit: 'Inherit (plugin default)',
      permissionPreset: 'Workspace permissions',
      permissionPresetHelp: 'Per-use-case permission preset for headless delegations. "Inherit" uses the plugin-level default. ACP transport ignores this (uses permissionMode instead). Note: workspace-git allows ALL shell commands under always-proceed (only write_file is denied) — it is not a git-only sandbox.',
      mirrorsLoading: 'Loading delegations…',
      mirrorStatusCompleted: 'completed',
      mirrorStatusAborted: 'aborted',
      mirrorStatusError: 'error',
      mirrorStatusRunning: 'running',
      mirrorStepPrompt: 'Prompt',
      mirrorStepTool: 'Tool',
      mirrorStepResult: 'Result',
      mirrorStepAnswer: 'Answer',
      mirrorStepOutcome: 'Outcome',
      // Delegation footer button + floating window
      delegations: 'Antigravity delegations',
      delegationsEmpty: 'No ACP delegations for this session yet.',
      delegationsRefresh: 'Refresh',
      delegationsClose: 'Close',
    },
  }), 'antigravity-use-cases: dictionaries')
  const t = ctx.locale.bind(NS)

  // Mount the remote namespace once, then hold a typed handle to it.
  let mounted: Promise<RemoteHandle | undefined> | undefined
  const handle = (): Promise<RemoteHandle | undefined> => {
    mounted ??= (async () => {
      try {
        await ctx.remote.$mount(CONTRIBUTION)
        return ctx.get(`remote.${NAMESPACE}`) as RemoteHandle | undefined
      } catch {
        // Transient mount failure (gateway busy, page still booting): forget
        // the cached promise so the next caller — the panel's next action or
        // watchMirrors' retry ladder — re-attempts $mount instead of reading
        // a cached `undefined` forever.
        mounted = undefined
        return undefined
      }
    })()
    return mounted
  }

  const call = async <T>(method: string, ...args: unknown[]): Promise<{ ok: true; value: T } | { ok: false; error: string }> => {
    const ns = await handle()
    if (ns === undefined) return { ok: false, error: t('loadError') }
    const fn = (ns as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>)[method]
    if (fn === undefined) return { ok: false, error: t('loadError') }
    try {
      const result = await fn(...args) as { ok: boolean; value?: unknown; error?: { message?: string } }
      if (result.ok) return { ok: true, value: result.value as T }
      return { ok: false, error: result.error?.message ?? t('loadError') }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : t('loadError') }
    }
  }

  /**
   * Open the host's live mirror-change stream (`antigravityUseCases/mirrorEvents`,
   * a Typert Remote stream method) for one parent session and keep it open
   * for the side card's lifetime.
   *
   * `handlers.onReady` fires once per stream generation right after the host
   * subscription is live — refetch then to close the mount→subscribe race.
   * `handlers.onChanged` fires once per coalesced batch of mirror changes.
   * The host yields wake-ups only; the payloads come from the existing
   * `mirrorsForSession` RPC.
   *
   * A lost generation (carrier loss, host restart, peer end) ends iteration;
   * this retries with exponential backoff (500 ms → 15 s cap) while the
   * section is mounted, resetting the ladder after every successful ready.
   * The returned disposer stops the ladder and cancels the open stream.
   */
  const watchMirrors = (
    parentSessionId: string,
    handlers: { onReady(): void; onChanged(): void },
  ): (() => void) => {
    let disposed = false
    let stream: (AsyncIterable<unknown> & { dispose(): void }) | undefined
    let retryTimer: number | undefined
    let attempt = 0

    const scheduleRetry = (): void => {
      if (disposed || retryTimer !== undefined) return
      attempt += 1
      const base = Math.min(500 * 2 ** (attempt - 1), 15_000)
      // ±20% jitter: tabs that lost the same host restart should not
      // reconnect in lockstep.
      const delay = Math.round(base * (0.8 + Math.random() * 0.4))
      retryTimer = window.setTimeout(() => {
        retryTimer = undefined
        void open()
      }, delay)
    }

    const open = async (): Promise<void> => {
      if (disposed) return
      const ns = await handle()
      if (disposed) return
      const method = ns === undefined
        ? undefined
        : (ns as unknown as Record<string, unknown>)['mirrorEvents']
      if (typeof method !== 'function') { scheduleRetry(); return }
      try {
        const current = (method as (id: string) => AsyncIterable<unknown> & { dispose(): void })
          .call(ns, parentSessionId)
        stream = current
        for await (const item of current) {
          if (disposed) break
          const type = (item as { type?: unknown } | null | undefined)?.type
          if (type === 'ready') {
            attempt = 0
            handlers.onReady()
          } else if (type === 'changed') {
            handlers.onChanged()
          }
        }
        // The host ended the generation (peer disposal or stream close):
        // fall through to the retry ladder unless the section went away.
      } catch {
        // Carrier loss or host failure: the retry ladder covers it.
      } finally {
        stream = undefined
      }
      if (!disposed) scheduleRetry()
    }

    void open()

    return () => {
      disposed = true
      if (retryTimer !== undefined) {
        window.clearTimeout(retryTimer)
        retryTimer = undefined
      }
      stream?.dispose()
    }
  }

  ctx.effect(() => ctx.slots.inject('main', () => ctx.slots.register({
    name: 'main',
    key: PANEL_ID,
    locale: NS,
    inject: () => ({
      list: () => call<UseCase[]>('list'),
      models: () => call<AgyModelFamily[]>('models'),
      quota: () => call<QuotaStatus>('quota'),
      transport: () => call<{ mode: string }>('transport'),
      permissionPreset: () => call<{ preset: string }>('permissionPreset'),
      setQuotaConfig: (input: { enabled?: boolean; thresholdPercent?: number; cacheTtlMs?: number; expectedRevision?: number }) =>
        call<{ ok: true; revision: number } | { ok: false; error: string }>('setQuotaConfig', input),
      setTransport: (input: { mode: 'headless' | 'acp'; expectedRevision?: number }) =>
        call<{ ok: true; revision: number } | { ok: false; error: string }>('setTransport', input),
      setPermissionPreset: (input: { preset: string; expectedRevision?: number }) =>
        call<{ ok: true; revision: number } | { ok: false; error: string }>('setPermissionPreset', input),
      create: (input: UseCaseInput) => call<UseCase>('create', input),
      update: (update: UseCaseUpdate) => call<UseCase>('update', update),
      delete: (id: string) => call<boolean>('delete', id),
    }),
  }, UseCasePanel)), 'antigravity-use-cases: panel')

  ctx.effect(() => ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
    name: 'sidebar.panellist',
    id: PANEL_ID,
    order: 20,
    locale: NS,
    label: () => t('panel'),
  }, PanelIcon)), 'antigravity-use-cases: sidebar entry')

  // Plugin-manager row configuration. The plugin manager renders the
  // Configure affordance and the settings page from the `plugins.row.config`
  // slot, keyed by `${package}#${rowId}`; without this registration the row
  // exposes nothing to configure. The page's form is the host's volatile
  // projection for this entry, so saves apply live to the quota gate.
  ctx.effect(() => ctx.slots.inject('plugins.row.config', () => ctx.slots.register({
    name: 'plugins.row.config',
    key: ROW_CONFIG_KEY,
    locale: NS,
  }, QuotaConfigEntry)), 'antigravity-use-cases: row config')

  // Side-card section (DSH 0.3 session panel): surface the delegations entry in
  // the right-hand side card as an expandable section, alongside the built-in
  // Environment / Context / Subagents / Background-jobs sections. The body
  // reuses the delegation button + floating window (proven wiring).
  ctx.effect(() => ctx.slots.inject('conversation.session.panel.section', () => ctx.slots.register({
    name: 'conversation.session.panel.section',
    id: 'antigravity-delegations',
    order: 60,
    label: () => t('delegations'),
    children: {},
    inject: () => ({
      mirrorsForSession: (parentSessionId: string) => call<MirrorRun[]>('mirrorsForSession', parentSessionId),
      // Live push channel: opens the host's mirrorEvents stream for this
      // session; onReady/onChanged are coalesced wake-ups (see watchMirrors).
      watchMirrors,
      // The session-panel section renderer does not pass a locale bind as a
      // prop (unlike the list slots), so supply it via inject; without it the
      // component's `t` falls back to identity and prints raw locale keys.
      t: (key: string) => t(key),
    }),
  }, DelegationSection)), 'antigravity-use-cases: side-card delegations section')
}

interface RemoteHandle { [method: string]: (...args: unknown[]) => Promise<unknown> }

function PanelIcon() {
  return React.createElement('svg', {
    viewBox: '0 0 24 24', width: 18, height: 18, 'aria-hidden': true,
    fill: 'none', stroke: 'currentColor', strokeWidth: 2,
    style: { display: 'block', pointerEvents: 'none' },
  },
  React.createElement('path', { d: 'M 3 9 L 6.5 12 L 3 15' }),
  React.createElement('path', { d: 'M 10.5 12 C 14 12, 14 6, 17.5 6' }),
  React.createElement('path', { d: 'M 10.5 12 L 17.5 12' }),
  React.createElement('path', { d: 'M 10.5 12 C 14 12, 14 18, 17.5 18' }),
  React.createElement('circle', { cx: 10.5, cy: 12, r: 2, fill: 'currentColor', stroke: 'none' }),
  React.createElement('circle', { cx: 19.5, cy: 6, r: 2 }),
  React.createElement('circle', { cx: 19.5, cy: 12, r: 2, fill: 'currentColor' }),
  React.createElement('circle', { cx: 19.5, cy: 18, r: 2 }),
  )
}

/** The panel's remote face: use-case catalog plus the quota-gate knobs. */
interface QuotaApi {
  quota(): Promise<{ ok: true; value: QuotaStatus } | { ok: false; error: string }>
  transport(): Promise<{ ok: true; value: { mode: string } } | { ok: false; error: string }>
  permissionPreset(): Promise<{ ok: true; value: { preset: string } } | { ok: false; error: string }>
  setQuotaConfig(input: { enabled?: boolean; thresholdPercent?: number; cacheTtlMs?: number; expectedRevision?: number }): Promise<{ ok: true; value: { ok: true; revision: number } | { ok: false; error: string } } | { ok: false; error: string }>
  setTransport(input: { mode: 'headless' | 'acp'; expectedRevision?: number }): Promise<{ ok: true; value: { ok: true; revision: number } | { ok: false; error: string } } | { ok: false; error: string }>
  setPermissionPreset(input: { preset: string; expectedRevision?: number }): Promise<{ ok: true; value: { ok: true; revision: number } | { ok: false; error: string } } | { ok: false; error: string }>
}

/** The panel's full RPC surface (quota/transport/preset + use-case CRUD). */
interface UseCasePanelApi extends QuotaApi {
  list(): Promise<{ ok: true; value: UseCase[] } | { ok: false; error: string }>
  models(): Promise<{ ok: true; value: AgyModelFamily[] } | { ok: false; error: string }>
  create(input: UseCaseInput): Promise<{ ok: true; value: UseCase } | { ok: false; error: string }>
  update(update: UseCaseUpdate): Promise<{ ok: true; value: UseCase } | { ok: false; error: string }>
  delete(id: string): Promise<{ ok: true; value: boolean } | { ok: false; error: string }>
}

function UseCasePanel(props: Record<string, unknown>) {
  const { createElement: h } = React
  const t = (props.t as (key: string) => string) ?? ((key: string) => key)
  // Stable api object: the slot passes a fresh `props` object on every parent
  // re-render, so depending on `api` directly would re-create `refresh` (and
  // re-fetch) on every render. Memoize the cast once; the underlying `call`
  // function is stable for the slot's lifetime.
  const api = React.useMemo(() => props as unknown as UseCasePanelApi, [])
  const [state, setState] = React.useState<{ status: 'loading' | 'ready' | 'error'; items: UseCase[]; families: AgyModelFamily[]; error?: string }>({ status: 'loading', items: [], families: [] })
  const [quota, setQuota] = React.useState<QuotaStatus | null>(null)
  const [transportMode, setTransportMode] = React.useState<string>('headless')
  const [editing, setEditing] = React.useState<UseCase | 'new' | null>(null)
  const [deleteError, setDeleteError] = React.useState<string | null>(null)

  const refresh = React.useCallback(async () => {
    const [listResult, modelsResult, quotaResult, transportResult] = await Promise.all([api.list(), api.models(), api.quota(), api.transport()])
    if (!listResult.ok) { setState({ status: 'error', items: [], families: [], error: listResult.error }); return }
    if (quotaResult.ok) setQuota(quotaResult.value)
    if (transportResult.ok) setTransportMode(transportResult.value.mode)
    setState({
      status: 'ready',
      items: listResult.value,
      families: modelsResult.ok ? modelsResult.value : [],
      error: modelsResult.ok ? undefined : modelsResult.error,
    })
  }, [api])

  React.useEffect(() => { void refresh() }, [refresh])

  const onSave = async (input: UseCaseInput, id?: string) => {
    const result = id !== undefined ? await api.update({ id, ...input }) : await api.create(input)
    if (result.ok) { setEditing(null); await refresh() }
    return result
  }
  const onDelete = async (id: string) => {
    setDeleteError(null)
    const result = await api.delete(id)
    if (result.ok) { await refresh() } else { setDeleteError(result.error) }
    return result
  }

  return h('div', { style: panelStyle },
    h('header', { style: headerStyle },
      h('h2', { style: titleStyle }, t('title')),
      h('p', { style: subtitleStyle }, t('subtitle')),
      h('button', { type: 'button', style: buttonStyle, onClick: () => setEditing('new') }, t('add')),
    ),
    transportMode === 'acp' ? h('div', { style: acpBadgeStyle }, t('acpActive')) : transportMode === 'headless' ? h('div', { style: headlessBadgeStyle }, t('headlessActive')) : null,
    h(TransportToggle, { t, transportMode, api, onModeChange: setTransportMode }),
    state.status === 'ready' && state.error !== undefined ? h('p', { style: warningStyle }, t('modelsError'), ': ', state.error) : null,
    deleteError !== null ? h('p', { style: errorStyle }, t('deleteError'), ': ', deleteError) : null,
    quota !== null ? h(QuotaSummary, { t, quota, api, onConfigSaved: refresh }) : null,
    state.status === 'loading' ? h('p', { style: mutedStyle }, t('loading'))
      : state.status === 'error' ? h('p', { style: errorStyle }, state.error ?? t('loadError'))
        : state.items.length === 0 ? h('p', { style: mutedStyle }, t('empty'))
          : h('ul', { style: listStyle },
            state.items.map(item => h('li', { key: item.id, style: itemStyle },
              h('div', { style: itemMainStyle },
                h('strong', null, item.name),
                h('div', { style: mutedStyle }, item.description),
                h('div', { style: metaStyle }, `${item.model || t('defaultModel')} · ${item.effort || t('defaultEffort')}${item.mode ? ` · ${item.mode}` : ''}${item.sandbox ? ' · sandbox' : ''}${item.permissionPreset ? ` · ${item.permissionPreset}` : ''}`),
              ),
              h('div', { style: itemActionsStyle },
                h('button', { type: 'button', style: buttonStyle, onClick: () => setEditing(item) }, t('edit')),
                h('button', { type: 'button', style: dangerButtonStyle, onClick: () => void onDelete(item.id) }, t('delete')),
              ),
            )),
          ),
    editing !== null ? h(UseCaseForm, {
      key: editing === 'new' ? 'new' : editing.id,
      t,
      initial: editing === 'new' ? undefined : editing,
      families: state.families,
      onSave,
      onCancel: () => setEditing(null),
    }) : null,
  )
}

/**
 * Plugin-manager row configuration for the quota gate.
 *
 * `view: 'summary'` renders the compact strip the plugin list shows next to
 * the row; `view: 'page'` renders the editable settings page backed by the
 * host's volatile config projection (`props.form`). The page edits the three
 * volatile fields of this plugin's host config; saves go through the same
 * settings mutate path the host uses, so the gate picks them up live.
 */
function QuotaConfigEntry(props: RowConfigProps) {
  const { createElement: h } = React
  const t = props.t ?? ((key: string) => key)
  if (props.view === 'summary') {
    return h('span', { style: { fontSize: 13, color: 'var(--dsw-alias-label-secondary)' } },
      t('quotaThreshold'))
  }
  // Guard BEFORE rendering QuotaConfigPage: the page calls React hooks
  // unconditionally, so passing form=undefined would crash on the first
  // render (hooks after an early return violate Rules of Hooks).
  if (props.form === undefined) {
    return h('p', { style: mutedStyle }, t('configLoading'))
  }
  return h(QuotaConfigPage, { t, form: props.form })
}

function QuotaConfigPage(props: { t: (key: string) => string; form: ConfigPageForm }) {
  const { createElement: h } = React
  const { t, form } = props
  const { state, mutate } = form
  const value = state.value
  const enabled = typeof value?.quotaCheckEnabled === 'boolean' ? value.quotaCheckEnabled : false
  const thresholdRaw = typeof value?.quotaUsageThresholdPercent === 'number' ? value.quotaUsageThresholdPercent : 80
  const ttlRaw = typeof value?.quotaCacheTtlMs === 'number' ? value.quotaCacheTtlMs : 60000
  // ACP permission mode + headless permission preset (exposed for the first
  // time so the user can tune them from the panel without editing YAML).
  const permissionModeRaw = typeof value?.permissionMode === 'string' ? value.permissionMode : 'auto-allow'
  const permissionPresetRaw = typeof value?.permissionPreset === 'string' ? value.permissionPreset : 'off'
  // Draft state, seeded from the live document and re-seeded whenever the
  // host pushes a new revision (external saves, reloads).
  const [enabledDraft, setEnabledDraft] = React.useState(enabled)
  const [thresholdDraft, setThresholdDraft] = React.useState(String(thresholdRaw))
  const [ttlDraft, setTtlDraft] = React.useState(String(ttlRaw))
  const [permissionModeDraft, setPermissionModeDraft] = React.useState(permissionModeRaw)
  const [permissionPresetDraft, setPermissionPresetDraft] = React.useState(permissionPresetRaw)
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [saved, setSaved] = React.useState(false)
  // I9: Track whether the current revision bump was caused by this form's own
  // save, so the useEffect below doesn't immediately wipe the "Settings saved."
  // confirmation when the host pushes the new revision.
  const selfSaveRef = React.useRef(false)
  const revision = state.revision
  React.useEffect(() => {
    setEnabledDraft(typeof value?.quotaCheckEnabled === 'boolean' ? value.quotaCheckEnabled : false)
    setThresholdDraft(String(typeof value?.quotaUsageThresholdPercent === 'number' ? value.quotaUsageThresholdPercent : 80))
    setTtlDraft(String(typeof value?.quotaCacheTtlMs === 'number' ? value.quotaCacheTtlMs : 60000))
    setPermissionModeDraft(typeof value?.permissionMode === 'string' ? value.permissionMode : 'auto-allow')
    setPermissionPresetDraft(typeof value?.permissionPreset === 'string' ? value.permissionPreset : 'off')
    setError(null)
    // I9: Only clear `saved` when the revision change came from an external
    // save (reload, another tab), not from this form's own successful save.
    if (selfSaveRef.current) {
      selfSaveRef.current = false
    } else {
      setSaved(false)
    }
  }, [revision])

  if (state.status === 'loading') return h('p', { style: mutedStyle }, t('configLoading'))
  if (state.status === 'unavailable') return h('p', { style: warningStyle }, t('configUnavailable'))

  const submit = async (event: { preventDefault(): void }) => {
    event.preventDefault()
    const threshold = Number(thresholdDraft)
    const ttl = Number(ttlDraft)
    if (!Number.isFinite(threshold) || threshold < 0 || threshold > 100) { setError(t('configSaveError')); return }
    if (!Number.isFinite(ttl) || ttl < 1000) { setError(t('configSaveError')); return }
    setBusy(true)
    setError(null)
    setSaved(false)
    // I9 nit-fix: mark the upcoming revision bump as self-caused BEFORE
    // awaiting, so a revision push that lands before mutate() resolves is
    // still recognised (otherwise the latch stays set and a later external
    // bump would not clear "Settings saved.").
    selfSaveRef.current = true
    const ok = await mutate([
      { op: 'set', path: ['quotaCheckEnabled'], value: enabledDraft },
      { op: 'set', path: ['quotaUsageThresholdPercent'], value: threshold },
      { op: 'set', path: ['quotaCacheTtlMs'], value: ttl },
      { op: 'set', path: ['permissionMode'], value: permissionModeDraft },
      { op: 'set', path: ['permissionPreset'], value: permissionPresetDraft },
    ], revision)
    setBusy(false)
    if (ok) {
      setSaved(true)
    } else {
      // Save failed: no revision bump is coming from us, release the latch.
      selfSaveRef.current = false
      setError(t('configSaveError'))
    }
  }

  return h('form', { style: formStyle, onSubmit: submit },
    h('label', { style: checkboxLabelStyle },
      h('input', {
        type: 'checkbox', style: checkboxStyle, checked: enabledDraft,
        disabled: !state.writable,
        onChange: (event: { target: { checked: boolean } }) => { setEnabledDraft(event.target.checked); setSaved(false) },
      }),
      t('configEnabled'),
      h('span', { style: helpStyle }, t('configEnabledHelp')),
    ),
    h('label', { style: labelStyle }, t('configThreshold'),
      h('input', {
        style: inputStyle, type: 'number', min: 0, max: 100, step: 1,
        value: thresholdDraft, disabled: !state.writable || !enabledDraft,
        onChange: (event: { target: { value: string } }) => { setThresholdDraft(event.target.value); setSaved(false) },
      }),
      h('span', { style: helpStyle }, t('configThresholdHelp'))),
    h('label', { style: labelStyle }, t('configCacheTtl'),
      h('input', {
        style: inputStyle, type: 'number', min: 1000, step: 1000,
        value: ttlDraft, disabled: !state.writable || !enabledDraft,
        onChange: (event: { target: { value: string } }) => { setTtlDraft(event.target.value); setSaved(false) },
      }),
      h('span', { style: helpStyle }, t('configCacheTtlHelp'))),
    h('label', { style: labelStyle }, t('configPermissionMode'),
      h('select', {
        style: inputStyle, value: permissionModeDraft, disabled: !state.writable,
        onChange: (event: { target: { value: string } }) => { setPermissionModeDraft(event.target.value); setSaved(false) },
      },
        h('option', { value: 'auto-allow' }, 'auto-allow'),
        h('option', { value: 'auto-deny' }, 'auto-deny'),
        h('option', { value: 'ask' }, 'ask'),
      ),
      h('span', { style: helpStyle }, t('configPermissionModeHelp'))),
    h('label', { style: labelStyle }, t('configPermissionPreset'),
      h('select', {
        style: inputStyle, value: permissionPresetDraft, disabled: !state.writable,
        onChange: (event: { target: { value: string } }) => { setPermissionPresetDraft(event.target.value); setSaved(false) },
      },
        h('option', { value: 'off' }, 'off'),
        h('option', { value: 'workspace-readonly' }, 'workspace-readonly'),
        h('option', { value: 'workspace-git' }, 'workspace-git'),
        h('option', { value: 'full-auto' }, 'full-auto'),
      ),
      h('span', { style: helpStyle }, t('configPermissionPresetHelp'))),
    !state.writable ? h('p', { style: warningStyle }, t('configReadOnly')) : null,
    error !== null ? h('p', { style: errorStyle }, error) : null,
    saved ? h('p', { style: mutedStyle }, t('configSaved')) : null,
    h('div', { style: formActionsStyle },
      h('button', { type: 'submit', style: buttonStyle, disabled: busy || !state.writable }, busy ? t('configSaving') : t('configSave')),
    ),
  )
}

function TransportToggle(props: { t: (key: string) => string; transportMode: string; api: QuotaApi; onModeChange: (mode: string) => void }) {
  const { createElement: h } = React
  const { t, transportMode, api, onModeChange } = props
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [saved, setSaved] = React.useState(false)

  const save = async (mode: 'headless' | 'acp') => {
    if (mode === transportMode) return // already active: no redundant RPC
    setBusy(true); setError(null); setSaved(false)
    const result = await api.setTransport({ mode })
    setBusy(false)
    if (!result.ok) { setError(result.error); return }
    if (!result.value.ok) { setError(result.value.error); return }
    setSaved(true); onModeChange(mode)
  }

  return h('div', { style: { display: 'flex', alignItems: 'center', gap: 10, fontSize: 13 } },
    h('span', { style: { color: 'var(--dsw-alias-label-secondary)' } }, t('transportMode')),
    h('button', {
      type: 'button',
      style: transportMode === 'headless'
        ? { ...buttonStyle, background: 'var(--dsw-alias-action-primary)', color: 'var(--dsw-alias-label-inverse, #fff)', borderColor: 'var(--dsw-alias-action-primary)' }
        : buttonStyle,
      disabled: busy,
      onClick: () => void save('headless'),
    }, t('transportHeadless')),
    h('button', {
      type: 'button',
      style: transportMode === 'acp'
        ? { ...buttonStyle, background: 'var(--dsw-alias-action-primary)', color: 'var(--dsw-alias-label-inverse, #fff)', borderColor: 'var(--dsw-alias-action-primary)' }
        : buttonStyle,
      disabled: busy,
      onClick: () => void save('acp'),
    }, t('transportAcp')),
    busy ? h('span', { style: mutedStyle }, t('transportSaving')) : null,
    error !== null ? h('span', { style: errorStyle }, error) : null,
    saved && !busy ? h('span', { style: mutedStyle }, t('transportSaved')) : null,
  )
}

function QuotaSummary(props: { t: (key: string) => string; quota: QuotaStatus; api: QuotaApi; onConfigSaved: () => void }) {
  const { createElement: h } = React
  const { t, quota, api, onConfigSaved } = props
  const [thresholdDraft, setThresholdDraft] = React.useState(String(quota.thresholdPercent))
  const [enabledDraft, setEnabledDraft] = React.useState(quota.enabled)
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [saved, setSaved] = React.useState(false)
  // I9-style: track whether the incoming quota prop change was caused by this
  // component's own save (onConfigSaved → refresh), so the useEffect below
  // doesn't immediately wipe the "Saved." confirmation.
  const selfSaveRef = React.useRef(false)
  // Keep the drafts in step when a fresh quota read lands (e.g. after save or
  // a panel refresh) and the stored threshold differs from what is typed.
  React.useEffect(() => {
    setThresholdDraft(String(quota.thresholdPercent))
    setEnabledDraft(quota.enabled)
    setError(null)
    // Only clear `saved` when the refresh was NOT caused by this save.
    if (selfSaveRef.current) {
      selfSaveRef.current = false
    } else {
      setSaved(false)
    }
  }, [quota.thresholdPercent, quota.enabled])
  const save = async () => {
    const threshold = Number(thresholdDraft)
    if (!Number.isFinite(threshold) || threshold < 0 || threshold > 100) { setError(t('quotaThresholdInvalid')); return }
    setBusy(true)
    setError(null)
    setSaved(false)
    // Mark the upcoming refresh as self-caused BEFORE awaiting, so the
    // revision/quota bump triggered by onConfigSaved is recognised even if
    // it lands before the promise resolves.
    selfSaveRef.current = true
    const result = await api.setQuotaConfig({ enabled: enabledDraft, thresholdPercent: threshold })
    setBusy(false)
    if (!result.ok) { selfSaveRef.current = false; setError(result.error); return }
    if (result.value.ok) {
      setSaved(true)
      // I8: Notify the parent to re-fetch quota so the displayed threshold,
      // breach highlighting, and enabled/disabled state refresh immediately.
      onConfigSaved()
    } else {
      selfSaveRef.current = false
      setError(result.value.error)
    }
  }
  if (!quota.enabled) {
    return h('p', { style: mutedStyle }, t('quotaDisabled'))
  }
  const rows: { group: string; label: string; usedPercent: number; resetTime: string | null }[] = []
  for (const group of quota.groups) {
    for (const bucket of group.buckets) {
      if (bucket.remainingFraction === null) continue
      rows.push({
        group: group.name,
        label: bucket.window === '' ? `${group.name} · ${bucket.name}` : `${group.name} · ${bucket.window}`,
        // Normalize to 4 decimal places to absorb IEEE-754 representation
        // error: (1 - 0.8) * 100 yields 19.999999999999996 in binary64,
        // which would render 20% usage as 19.9% and miss an inclusive
        // 20% threshold breach. Mirrors host/quota.ts quotaUsages().
        usedPercent: Math.round((1 - bucket.remainingFraction) * 1e6) / 1e4,
        resetTime: bucket.resetTime,
      })
    }
  }
  return h('div', { style: quotaBoxStyle },
    h('p', { style: helpStyle }, t('quotaThreshold'), ` (${String(quota.thresholdPercent)}%)`),
    h('div', { style: quotaEditStyle },
      h('label', { style: checkboxLabelStyle },
        h('input', {
          type: 'checkbox', style: checkboxStyle, checked: enabledDraft,
          disabled: busy,
          onChange: (event: { target: { checked: boolean } }) => { setEnabledDraft(event.target.checked); setSaved(false) },
        }),
        t('quotaEditEnable'),
      ),
      h('label', { style: inlineLabelStyle }, t('quotaEditThreshold'),
        h('input', {
          style: inlineInputStyle, type: 'number', min: 0, max: 100, step: 1,
          value: thresholdDraft, disabled: busy || !enabledDraft,
          onChange: (event: { target: { value: string } }) => { setThresholdDraft(event.target.value); setSaved(false) },
        }),
      ),
      h('button', { type: 'button', style: buttonStyle, disabled: busy, onClick: () => void save() }, busy ? t('quotaSaving') : t('quotaSave')),
    ),
    error !== null ? h('p', { style: errorStyle }, error) : null,
    saved ? h('p', { style: mutedStyle }, t('quotaSaved')) : null,
    rows.length === 0
      ? h('p', { style: warningStyle }, t('quotaError'), quota.error !== null ? `: ${quota.error}` : '')
      : h('ul', { style: quotaListStyle },
        rows.map((row, index) => {
          const breach = row.usedPercent >= quota.thresholdPercent
          return h('li', { key: `${row.group}-${index}`, style: quotaRowStyle },
            h('span', { style: breach ? quotaBreachStyle : quotaOkStyle },
              `${row.label}: ${Math.round(row.usedPercent * 10) / 10}% used`),
            row.resetTime !== null ? h('span', { style: helpStyle }, `reset ${row.resetTime}`) : null,
          )
        }),
      ),
    quota.error !== null ? h('p', { style: warningStyle }, t('quotaError'), ': ', quota.error) : null,
  )
}

function UseCaseForm(props: {
  t: (key: string) => string
  initial?: UseCase
  families: AgyModelFamily[]
  onSave(input: UseCaseInput, id?: string): Promise<{ ok: boolean }>
  onCancel(): void
}) {
  const { createElement: h } = React
  const { t, initial, families, onSave, onCancel } = props
  const [name, setName] = React.useState(initial?.name ?? '')
  const [description, setDescription] = React.useState(initial?.description ?? '')
  const [keywords, setKeywords] = React.useState((initial?.keywords ?? []).join(', '))
  const [model, setModel] = React.useState(initial?.model ?? '')
  const [effort, setEffort] = React.useState(initial?.effort ?? '')
  const [mode, setMode] = React.useState(initial?.mode ?? '')
  const [sandbox, setSandbox] = React.useState(initial?.sandbox ?? false)
  const [permissionPreset, setPermissionPreset] = React.useState(initial?.permissionPreset ?? '')
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)

  // Effort options depend on the selected model family: tiers the CLI lists
  // for that family, or nothing when the family does not accept --effort.
  const selected = families.find(family => family.id === model)
  const effortOptions = selected === undefined
    ? []
    : selected.tiers.length > 0
      ? selected.tiers.map(tier => tier.tier)
      : []
  const effortUnsupported = selected !== undefined && selected.tiers.length === 0

  const changeModel = (value: string) => {
    setModel(value)
    const family = families.find(item => item.id === value)
    if (family !== undefined && family.tiers.length === 0) setEffort('')
    else if (effort !== '' && family !== undefined && !family.tiers.some(tier => tier.tier === effort)) setEffort(family.tiers[0]?.tier ?? '')
  }

  const submit = async (event: { preventDefault(): void }) => {
    event.preventDefault()
    setBusy(true)
    setError(null)
    const parsedKeywords = keywords.split(',').map(word => word.trim()).filter(word => word !== '')
    const result = await onSave({ name, description, keywords: parsedKeywords, model, effort: effortUnsupported ? '' : effort, mode, sandbox, permissionPreset }, initial?.id)
    setBusy(false)
    if (!result.ok) setError(t('saveError'))
  }

  return h('form', { style: formStyle, onSubmit: submit },
    h('label', { style: labelStyle }, t('name'),
      h('input', { style: inputStyle, value: name, onChange: (event: { target: { value: string } }) => setName(event.target.value), required: true })),
    h('label', { style: labelStyle }, t('description'),
      h('textarea', { style: textareaStyle, value: description, onChange: (event: { target: { value: string } }) => setDescription(event.target.value), required: true }),
      h('span', { style: helpStyle }, t('descriptionHelp'))),
    h('label', { style: labelStyle }, t('keywords'),
      h('input', { style: inputStyle, value: keywords, onChange: (event: { target: { value: string } }) => setKeywords(event.target.value) }),
      h('span', { style: helpStyle }, t('keywordsHelp'))),
    h('label', { style: labelStyle }, t('model'),
      h('select', { style: selectStyle, value: model, onChange: (event: { target: { value: string } }) => changeModel(event.target.value) },
        h('option', { value: '' }, t('defaultModel')),
        families.map(family => h('option', { key: family.id, value: family.id }, family.name)),
      )),
    h('label', { style: labelStyle }, t('effort'),
      h('select', {
        style: selectStyle,
        value: effortUnsupported ? '' : effort,
        disabled: effortUnsupported || (model !== '' && effortOptions.length === 0),
        onChange: (event: { target: { value: string } }) => setEffort(event.target.value),
      },
        h('option', { value: '' }, t('defaultEffort')),
        effortOptions.map(level => h('option', { key: level, value: level }, level)),
      ),
      effortUnsupported ? h('span', { style: helpStyle }, t('effortUnsupported')) : null),
    h('label', { style: labelStyle }, t('mode'),
      h('select', { style: selectStyle, value: mode, onChange: (event: { target: { value: string } }) => setMode(event.target.value) },
        h('option', { value: '' }, t('defaultMode')),
        AGY_MODES.map(m => h('option', { key: m, value: m }, m)),
      )),
    h('label', { style: checkboxLabelStyle },
      h('input', { type: 'checkbox', style: checkboxStyle, checked: sandbox, onChange: (event: { target: { checked: boolean } }) => setSandbox(event.target.checked) }),
      t('sandbox'),
      h('span', { style: helpStyle }, t('sandboxHelp')),
    ),
    h('label', { style: labelStyle }, t('permissionPreset'),
      h('select', { style: selectStyle, value: permissionPreset, onChange: (event: { target: { value: string } }) => setPermissionPreset(event.target.value) },
        h('option', { value: '' }, t('presetInherit')),
        h('option', { value: 'off' }, t('presetOff')),
        h('option', { value: 'workspace-readonly' }, t('presetReadonly')),
        h('option', { value: 'workspace-git' }, t('presetGit')),
        h('option', { value: 'full-auto' }, t('presetFullAuto')),
      ),
      h('span', { style: helpStyle }, t('permissionPresetHelp'))),
    error !== null ? h('p', { style: errorStyle }, error) : null,
    h('div', { style: formActionsStyle },
      h('button', { type: 'submit', style: buttonStyle, disabled: busy }, t('save')),
      h('button', { type: 'button', style: buttonStyle, onClick: onCancel }, t('cancel')),
    ),
  )
}

const panelStyle: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 16, padding: 24, maxWidth: 860, margin: '0 auto', color: 'var(--dsw-alias-label-primary)', overflowY: 'auto', height: '100%', boxSizing: 'border-box', maxHeight: 'calc(100vh - 48px)' }
const headerStyle: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 6 }
const titleStyle: CSSProperties = { margin: 0, fontSize: 20, fontWeight: 600 }
const subtitleStyle: CSSProperties = { margin: 0, fontSize: 13, color: 'var(--dsw-alias-label-secondary)' }
const listStyle: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 8, margin: 0, padding: 0, listStyle: 'none' }
const itemStyle: CSSProperties = { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: '10px 12px', border: '0.5px solid var(--dsw-alias-border-l3)', borderRadius: 8 }
const itemMainStyle: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }
const itemActionsStyle: CSSProperties = { display: 'flex', gap: 6, flexShrink: 0 }
const metaStyle: CSSProperties = { fontSize: 12, color: 'var(--dsw-alias-label-tertiary)' }
const mutedStyle: CSSProperties = { color: 'var(--dsw-alias-label-secondary)', fontSize: 13 }
const errorStyle: CSSProperties = { color: 'var(--dsw-alias-state-error-primary)', fontSize: 13 }
const warningStyle: CSSProperties = { color: 'var(--dsw-alias-state-warning-primary, #b45309)', fontSize: 13, padding: '6px 10px', borderRadius: 6, background: 'var(--dsw-alias-bg-secondary, rgba(180,83,9,0.08))' }
const buttonStyle: CSSProperties = { padding: '5px 12px', fontSize: 13, borderRadius: 6, border: '0.5px solid var(--dsw-alias-border-l3)', background: 'var(--dsw-alias-bg-base)', color: 'var(--dsw-alias-label-primary)', cursor: 'pointer' }
const dangerButtonStyle: CSSProperties = { ...buttonStyle, color: 'var(--dsw-alias-state-error-primary)' }
const formStyle: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 12, padding: 16, border: '0.5px solid var(--dsw-alias-border-l3)', borderRadius: 8 }
const labelStyle: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13, color: 'var(--dsw-alias-label-secondary)' }
const inputStyle: CSSProperties = { padding: '6px 8px', fontSize: 13, borderRadius: 6, border: '0.5px solid var(--dsw-alias-border-l3)', background: 'var(--dsw-alias-bg-base)', color: 'var(--dsw-alias-label-primary)' }
const textareaStyle: CSSProperties = { ...inputStyle, minHeight: 64, resize: 'vertical' }
const selectStyle: CSSProperties = { ...inputStyle }
const helpStyle: CSSProperties = { fontSize: 12, color: 'var(--dsw-alias-label-tertiary)' }
const checkboxLabelStyle: CSSProperties = { display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: 'var(--dsw-alias-label-secondary)' }
const checkboxStyle: CSSProperties = { width: 16, height: 16, accentColor: 'var(--dsw-alias-action-primary)' }
const formActionsStyle: CSSProperties = { display: 'flex', gap: 8 }
const quotaBoxStyle: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 6, padding: '10px 12px', border: '0.5px solid var(--dsw-alias-border-l3)', borderRadius: 8 }
const quotaListStyle: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 4, margin: 0, padding: 0, listStyle: 'none' }
const quotaRowStyle: CSSProperties = { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, fontSize: 13 }
const quotaOkStyle: CSSProperties = { color: 'var(--dsw-alias-label-primary)' }
const quotaBreachStyle: CSSProperties = { color: 'var(--dsw-alias-state-warning-primary, #b45309)', fontWeight: 600 }
const quotaEditStyle: CSSProperties = { display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', padding: '4px 0' }
const inlineLabelStyle: CSSProperties = { display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, color: 'var(--dsw-alias-label-secondary)' }
const inlineInputStyle: CSSProperties = { width: 64, padding: '4px 6px', fontSize: 13, borderRadius: 6, border: '0.5px solid var(--dsw-alias-border-l3)', background: 'var(--dsw-alias-bg-base)', color: 'var(--dsw-alias-label-primary)' }
const acpBadgeStyle: CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: 6, padding: '4px 10px', borderRadius: 6, background: 'var(--dsw-alias-bg-tertiary, rgba(59,130,246,0.1))', color: 'var(--dsw-alias-label-secondary)', fontSize: 12, border: '0.5px solid var(--dsw-alias-border-l2, rgba(59,130,246,0.3))' }
const headlessBadgeStyle: CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: 6, padding: '4px 10px', borderRadius: 6, background: 'var(--dsw-alias-bg-tertiary, rgba(34,197,94,0.1))', color: 'var(--dsw-alias-label-secondary)', fontSize: 12, border: '0.5px solid var(--dsw-alias-border-l2, rgba(34,197,94,0.3))' }
const mirrorCardStyle: CSSProperties = { border: '0.5px solid var(--dsw-alias-border-l3)', borderRadius: 8, overflow: 'hidden' }
const mirrorHeaderStyle: CSSProperties = { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, width: '100%', padding: '10px 12px', border: 'none', background: 'var(--dsw-alias-bg-base)', color: 'var(--dsw-alias-label-primary)', cursor: 'pointer', textAlign: 'left' }
const mirrorHeaderMainStyle: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }
const mirrorTitleStyle: CSSProperties = { fontSize: 14, fontWeight: 600 }
const mirrorStepsStyle: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 6, padding: '8px 12px 12px', borderTop: '0.5px solid var(--dsw-alias-border-l3)', background: 'var(--dsw-alias-bg-secondary, rgba(0,0,0,0.02))' }
const mirrorStepStyle: CSSProperties = { display: 'flex', alignItems: 'baseline', gap: 8, fontSize: 13 }
const mirrorStepKindStyle: CSSProperties = { flexShrink: 0, fontSize: 11, fontWeight: 600, textTransform: 'uppercase', letterSpacing: 0.4, color: 'var(--dsw-alias-label-tertiary)', minWidth: 52 }
const mirrorStepNameStyle: CSSProperties = { flexShrink: 0, fontSize: 12, fontWeight: 600, color: 'var(--dsw-alias-label-primary)' }
const mirrorStepTextStyle: CSSProperties = { minWidth: 0, whiteSpace: 'pre-wrap', wordBreak: 'break-word', color: 'var(--dsw-alias-label-secondary)' }
const mirrorStepErrorTextStyle: CSSProperties = { ...mirrorStepTextStyle, color: 'var(--dsw-alias-state-error-primary)' }
function mirrorStatusStyle(status: string): CSSProperties {
  const base: CSSProperties = { flexShrink: 0, fontSize: 12, fontWeight: 600 }
  switch (status) {
    case 'completed': return { ...base, color: 'var(--dsw-alias-state-success-primary, #16a34a)' }
    case 'aborted': return { ...base, color: 'var(--dsw-alias-state-warning-primary, #b45309)' }
    case 'error': return { ...base, color: 'var(--dsw-alias-state-error-primary)' }
    default: return { ...base, color: 'var(--dsw-alias-label-tertiary)' }
  }
}

// ---------------------------------------------------------------------------
// Side-card delegations section body
// ---------------------------------------------------------------------------

/** Relative "59m ago"-style timestamp, matching the Subagents tab. */
function relTime(ts: number): string {
  const s = Math.max(0, Math.round((Date.now() - ts) / 1000))
  if (s < 60) return `${s}s ago`
  const m = Math.round(s / 60)
  if (m < 60) return `${m}m ago`
  const h = Math.round(m / 60)
  if (h < 24) return `${h}h ago`
  return `${Math.round(h / 24)}d ago`
}

/** Status icon: a green check circle when done, a spinning progress ring otherwise. */
function DelegationStatusIcon(props: { done: boolean }) {
  const { createElement: h } = React
  if (props.done) {
    return h('svg', { width: 14, height: 14, viewBox: '0 0 16 16', style: { flexShrink: 0 } },
      h('circle', { cx: 8, cy: 8, r: 6.5, fill: 'none', stroke: '#3fb950', strokeWidth: 1.5 }),
      h('path', { d: 'M5.2 8.2 L7.2 10.2 L10.8 6.2', fill: 'none', stroke: '#3fb950', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round' }),
    )
  }
  return h('svg', { width: 14, height: 14, viewBox: '0 0 16 16', style: { flexShrink: 0 } },
    h('circle', { cx: 8, cy: 8, r: 6.5, fill: 'none', stroke: 'var(--dsw-alias-border-l3, #3a3a3a)', strokeWidth: 1.5 }),
    h('path', { d: 'M8 1.5 A6.5 6.5 0 0 1 14.5 8', fill: 'none', stroke: 'var(--dsw-alias-label-secondary, #8a8a8a)', strokeWidth: 1.6, strokeLinecap: 'round' },
      h('animateTransform', { attributeName: 'transform', type: 'rotate', from: '0 8 8', to: '360 8 8', dur: '1s', repeatCount: 'indefinite' })),
  )
}

/** Chevron that rotates when the row is expanded. */
function DelegationChevron(props: { open: boolean }) {
  const { createElement: h } = React
  return h('span', {
    style: {
      flexShrink: 0, fontSize: 12, lineHeight: 1,
      color: 'var(--dsw-alias-label-secondary)',
      transform: props.open ? 'rotate(90deg)' : 'none',
      transition: 'transform 120ms ease',
    },
  }, '›')
}

/**
 * The side-card section body: lists this session's ACP delegations as
 * clickable rows (mirroring the Subagents tab's layout). Each row is a button
 * that opens — expands inline — that delegation's mirror transcript with its
 * step cards, plus a Refresh control.
 */
function DelegationSection(props: Record<string, unknown>) {
  const { createElement: h } = React
  const t = (props.t as (key: string) => string) ?? ((key: string) => key)
  // Stable api object: the slot passes a fresh `props` object on every parent
  // re-render, so depending on it directly would restart the live stream
  // (and its retry ladder) on every render. Memoize once; the underlying
  // `call`/`watchMirrors` closures are stable for the section's lifetime.
  const api = React.useMemo(() => props as unknown as {
    mirrorsForSession(parentSessionId: string): Promise<{ ok: true; value: MirrorRun[] } | { ok: false; error: string }>
    watchMirrors(parentSessionId: string, handlers: { onReady(): void; onChanged(): void }): () => void
  }, [])
  const sessionId = typeof props.sessionId === 'string' ? props.sessionId : ''
  const [state, setState] = React.useState<{ status: 'loading' | 'ready' | 'error'; runs: MirrorRun[]; error?: string }>({ status: 'loading', runs: [] })
  const [expandedId, setExpandedId] = React.useState<string | null>(null)
  const [expandedSteps, setExpandedSteps] = React.useState<Set<string>>(new Set())

  // Refetch coordination: single-flight + per-session generation guard +
  // trailing dirty coalesce. Stream wakes and the safety-net poll can overlap
  // with a fetch already in flight, so:
  // - only one fetch runs at a time (inFlightRef); wakes that land during one
  //   set dirtyRef and earn exactly ONE trailing re-run (no pile-up),
  // - every fetch carries the generation captured at call time; a response
  //   whose generation no longer matches (the watched session changed, or the
  //   section unmounted mid-flight) is dropped, never overwriting current
  //   state — including the A→B→A switch, where a late A response must not
  //   clobber the newer B (or newer A) state,
  // - a stale response with a pending dirty flag still hands over to one
  //   trailing fetch at the CURRENT session/generation.
  const sessionIdRef = React.useRef(sessionId)
  const genRef = React.useRef(0)
  const inFlightRef = React.useRef(false)
  const dirtyRef = React.useRef(false)
  /** False once the section unmounts: an in-flight fetch must then neither
   *  setState nor hand over to a trailing re-fetch. */
  const mountedRef = React.useRef(true)

  const runRefresh = React.useCallback(async (targetSessionId: string, gen: number): Promise<void> => {
    if (targetSessionId === '') {
      // Nothing watched: nothing to fetch; only clear if this generation is
      // still current.
      if (gen === genRef.current) setState({ status: 'ready', runs: [] })
      return
    }
    if (inFlightRef.current) {
      // A fetch is already running: remember another is due and let the
      // in-flight one re-run once when it settles.
      dirtyRef.current = true
      return
    }
    inFlightRef.current = true
    try {
      let session = targetSessionId
      let generation = gen
      for (;;) {
        const result = await api.mirrorsForSession(session)
        // Unmounted mid-flight: drop the response — never setState on an
        // unmounted section, never hand over to a trailing re-fetch.
        if (!mountedRef.current) return
        // Apply only a response of the CURRENT generation; a stale one is
        // dropped (the dirty hand-over below still honours pending wakes).
        if (generation === genRef.current) {
          if (result.ok) {
            setState({ status: 'ready', runs: result.value })
          } else {
            // Transient failure: never wipe what is on screen — an open
            // transcript stays and the failure shows as a non-destructive
            // warning; only a cold load with nothing to keep falls to the
            // error state.
            setState((prev) => prev.status === 'ready'
              ? { ...prev, error: result.error }
              : { status: 'error', runs: [], error: result.error })
          }
        }
        // Trailing coalesce: wakes that landed during this fetch earn one
        // more fetch, at the CURRENT session/generation — but only while
        // still mounted.
        if (!dirtyRef.current || !mountedRef.current) return
        dirtyRef.current = false
        session = sessionIdRef.current
        generation = genRef.current
        if (session === '') {
          if (generation === genRef.current) setState({ status: 'ready', runs: [] })
          return
        }
      }
    } finally {
      inFlightRef.current = false
    }
  }, [api])

  // Per-session guard: bumped on session change AND unmount, so in-flight
  // responses of the old session (or of an unmounted section) are dropped.
  // React runs every effect cleanup before any new setup, and this effect is
  // declared first, so sessionIdRef/generation are current when the stream
  // effect below fires.
  React.useEffect(() => {
    sessionIdRef.current = sessionId
    genRef.current += 1
    // Session switch (or mount): the rendered list belongs to the NEW
    // session, so reset to a clean slate — showing the previous session's
    // runs (or its pinned non-destructive error state) under the new session
    // would be a bleed. Same-session refetches (ready/changed/30s) never
    // re-run this effect, so the non-destructive error path there is kept.
    setState(sessionId === '' ? { status: 'ready', runs: [] } : { status: 'loading', runs: [] })
    setExpandedId(null)
    setExpandedSteps(new Set())
    return () => {
      genRef.current += 1
      // A wake that landed for the OLD session must not carry over as a
      // dirty hand-over into the fresh session's first fetch.
      dirtyRef.current = false
    }
  }, [sessionId])

  // Mount guard: an unmounted section stops any trailing re-fetch and any
  // setState from a fetch that was in flight when it went away.
  React.useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      dirtyRef.current = false
    }
  }, [])

  // Live push — the primary update path AND the only initial fetch. The host
  // streams a wake per coalesced batch of mirror changes (new run, appended
  // step, terminal state) over the gateway's Remote stream mux. The 'ready'
  // wake arrives once the host's bus subscription is live (the generator
  // subscribes BEFORE yielding ready), so the fetch it triggers reads a
  // consistent point and cannot miss a pre-subscription change — a separate
  // mount fetch would be redundant (it double-fetched every session view).
  // 'changed' wakes refetch, coalesced into one fetch per 250 ms window. A
  // lost generation retries on the watchMirrors side (exponential backoff
  // with jitter).
  React.useEffect(() => {
    if (!sessionId) {
      // Nothing watched: nothing to fetch or stream (the per-session effect
      // above already reset the state to ready/empty).
      return
    }
    let debounce: number | undefined
    let readyFired = false
    const fetchNow = (): void => { void runRefresh(sessionIdRef.current, genRef.current) }
    const stop = api.watchMirrors(sessionId, {
      onReady: () => { readyFired = true; fetchNow() },
      onChanged: () => {
        if (debounce !== undefined) return
        debounce = window.setTimeout(() => { debounce = undefined; fetchNow() }, 250)
      },
    })
    // Fallback for a generation whose stream never delivers 'ready' (passive
    // peer, mount-time race): one direct fetch so the section is not stuck on
    // 'loading'. The retry ladder keeps trying, and the poll keeps the data
    // fresh meanwhile.
    const fallback = window.setTimeout(() => { if (!readyFired) fetchNow() }, 2_000)
    // Slow safety net (push is primary): covers a stream generation lost
    // without its retry landing, and keeps relative timestamps fresh between
    // changes. It lives inside this effect so it never runs for an empty
    // session.
    const poll = window.setInterval(fetchNow, 30_000)
    return () => {
      stop()
      window.clearTimeout(fallback)
      window.clearInterval(poll)
      if (debounce !== undefined) window.clearTimeout(debounce)
    }
  }, [api, sessionId, runRefresh])

  const stepLabel = (kind: MirrorStep['kind']): string => {
    switch (kind) {
      case 'prompt': return t('mirrorStepPrompt')
      case 'tool': return t('mirrorStepTool')
      case 'result': return t('mirrorStepResult')
      case 'answer': return t('mirrorStepAnswer')
      case 'outcome': return t('mirrorStepOutcome')
    }
  }

  if (state.status === 'loading') return h('p', { style: mutedStyle }, t('mirrorsLoading'))
  if (state.status === 'error') return h('p', { style: errorStyle }, state.error ?? t('loadError'))
  // A failed refetch never wipes what is on screen: the runs stay and the
  // failure shows as a non-destructive warning above them.
  const failureWarning = state.error !== undefined
    ? h('p', { style: warningStyle }, state.error)
    : null
  if (state.runs.length === 0) {
    return failureWarning !== null
      ? h('div', { style: { display: 'flex', flexDirection: 'column', gap: 4 } },
          failureWarning,
          h('p', { style: mutedStyle }, t('delegationsEmpty')),
        )
      : h('p', { style: mutedStyle }, t('delegationsEmpty'))
  }

  return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 4 } },
    failureWarning,
    state.runs.map(run => h('div', { key: run.sessionId },
      h('button', {
        type: 'button',
        style: {
          display: 'flex', alignItems: 'center', gap: 8, width: '100%',
          padding: '6px 8px', border: 'none', background: 'transparent',
          cursor: 'pointer', textAlign: 'left',
        },
        onClick: () => setExpandedId(expandedId === run.sessionId ? null : run.sessionId),
      },
        h(DelegationStatusIcon, { done: run.status === 'completed' }),
        h('span', {
          style: {
            flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
            fontSize: 12, fontWeight: 400, color: 'var(--dsw-alias-label-primary, inherit)',
          },
        }, run.label ?? run.sessionId.slice(0, 8)),
        h('span', { style: { fontSize: 11, color: 'var(--dsw-alias-label-secondary)', flexShrink: 0 } }, relTime(run.createdAt)),
        h(DelegationChevron, { open: expandedId === run.sessionId }),
      ),
      expandedId === run.sessionId
        ? h('div', { style: mirrorStepsStyle },
            run.steps.length === 0 ? h('p', { style: mutedStyle }, '—')
              : run.steps.map(step => {
                  const isLong = (step.text?.length ?? 0) > 300
                  const stepKey = `${run.sessionId}:${step.index}`
                  const isExpanded = expandedSteps.has(stepKey)
                  const displayText = isLong && !isExpanded ? step.text!.slice(0, 300) + '…' : step.text
                  return h('div', { key: step.index, style: mirrorStepStyle },
                    h('span', { style: mirrorStepKindStyle }, stepLabel(step.kind)),
                    step.name !== undefined ? h('span', { style: mirrorStepNameStyle }, step.name) : null,
                    displayText !== undefined ? h('span', {
                      style: step.isError === true ? mirrorStepErrorTextStyle : mirrorStepTextStyle,
                    }, displayText) : null,
                    isLong ? h('button', {
                      type: 'button',
                      style: { ...buttonStyle, padding: '2px 6px', fontSize: 11, marginLeft: 6, flexShrink: 0 },
                      onClick: () => {
                        const next = new Set(expandedSteps)
                        if (isExpanded) next.delete(stepKey)
                        else next.add(stepKey)
                        setExpandedSteps(next)
                      },
                    }, isExpanded ? 'collapse' : 'expand') : null,
                  )
                }),
          )
        : null,
    )),
  )
}

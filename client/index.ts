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
      await ctx.remote.$mount(CONTRIBUTION)
      return ctx.get(`remote.${NAMESPACE}`) as RemoteHandle | undefined
    })().catch(() => undefined)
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

  // Delegation footer button: registers in the subagent catalog dropdown's
  // footer slot. The footer slot is {kind:'list', scope:'session'} so the
  // renderer passes sessionId as a prop. Clicking opens a floating window
  // listing this session's ACP delegations with expandable step cards.
  ctx.effect(() => ctx.slots.inject('conversation.session.header.actions.subagent.footer', () => ctx.slots.register({
    name: 'conversation.session.header.actions.subagent.footer',
    id: 'antigravity-delegations',
    order: 100,
    locale: NS,
    inject: () => ({
      mirrorsForSession: (parentSessionId: string) => call<MirrorRun[]>('mirrorsForSession', parentSessionId),
    }),
  }, DelegationFooterButton)), 'antigravity-use-cases: delegation footer button')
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
// Delegation footer button + floating window (Route B)
// ---------------------------------------------------------------------------

/** The footer button rendered in the subagent catalog dropdown. */
function DelegationFooterButton(props: Record<string, unknown>) {
  const { createElement: h } = React
  const t = (props.t as (key: string) => string) ?? ((key: string) => key)
  const api = props as unknown as {
    mirrorsForSession(parentSessionId: string): Promise<{ ok: true; value: MirrorRun[] } | { ok: false; error: string }>
  }
  const [open, setOpen] = React.useState(false)
  const [state, setState] = React.useState<{ status: 'loading' | 'ready' | 'error'; runs: MirrorRun[]; error?: string }>({ status: 'loading', runs: [] })
  const [expandedId, setExpandedId] = React.useState<string | null>(null)
  // Keyed by `${run.sessionId}:${step.index}` so two runs with the same step
  // index don't share expansion state.
  const [expandedSteps, setExpandedSteps] = React.useState<Set<string>>(new Set())

  // The footer slot is {kind:'list', scope:'session'} so the renderer passes
  // sessionId as a prop. We use it to scope the delegation list.
  const sessionId = typeof props.sessionId === 'string' ? props.sessionId : ''

  // Stabilize the API reference: `props` is a new object on every parent
  // re-render (streaming updates change the session header props), so a raw
  // `[api]` dependency would re-fetch on every render while the modal is
  // open. Memoize once per mount — the injected methods are stable.
  const stableApi = React.useMemo(() => ({
    mirrorsForSession: (id: string) => api.mirrorsForSession(id),
  }), [])

  // Track the latest sessionId in a ref so the async refresh callback can
  // detect staleness: a slow response from a previous session must not
  // overwrite the newly active session's runs. A plain `const` captured in
  // the closure would always equal the current `sessionId` (same render),
  // making the guard a no-op.
  const latestSessionRef = React.useRef(sessionId)
  latestSessionRef.current = sessionId

  // Guard against a stale response overwriting fresh state when the session
  // changes mid-flight: capture the sessionId at call time and ignore the
  // result if it no longer matches the ref's current value.
  const refresh = React.useCallback(async () => {
    if (!sessionId) { setState({ status: 'ready', runs: [] }); return }
    const requestedSession = sessionId
    const result = await stableApi.mirrorsForSession(requestedSession)
    if (requestedSession !== latestSessionRef.current) return // stale: session changed mid-flight
    if (!result.ok) { setState({ status: 'error', runs: [], error: result.error }); return }
    setState({ status: 'ready', runs: result.value })
  }, [stableApi, sessionId])

  // Fetch only when the window opens; the explicit Refresh button drives
  // subsequent reloads (no duplicate RPC on open, no re-fetch on re-render).
  React.useEffect(() => { if (open) void refresh() }, [open, refresh])

  // Escape closes the window (keyboard accessibility for the modal).
  React.useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false) }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open])

  // Stop pointer events from bubbling to the document so the parent
  // CatalogDropdown's click-outside handler does not close the dropdown
  // (which would unmount this component and close the modal).
  // Attach in bubble phase on the modal wrapper (which contains BOTH the
  // backdrop and the window), so pointer events anywhere inside the modal
  // — including clicks on the window itself — are stopped before reaching
  // the document. Capture-phase on document would block all pointer events
  // page-wide; bubble-phase on the wrapper only affects modal interactions.
  React.useEffect(() => {
    if (!open) return
    const stopBubble = (event: Event) => { event.stopPropagation() }
    const wrapper = document.getElementById('antigravity-delegations-wrapper')
    if (wrapper) wrapper.addEventListener('pointerdown', stopBubble)
    return () => wrapper?.removeEventListener('pointerdown', stopBubble)
  }, [open])

  const statusLabel = (status: string): string => {
    switch (status) {
      case 'completed': return t('mirrorStatusCompleted')
      case 'aborted': return t('mirrorStatusAborted')
      case 'error': return t('mirrorStatusError')
      default: return t('mirrorStatusRunning')
    }
  }
  const stepLabel = (kind: MirrorStep['kind']): string => {
    switch (kind) {
      case 'prompt': return t('mirrorStepPrompt')
      case 'tool': return t('mirrorStepTool')
      case 'result': return t('mirrorStepResult')
      case 'answer': return t('mirrorStepAnswer')
      case 'outcome': return t('mirrorStepOutcome')
    }
  }

  const footerEntryStyle: CSSProperties = {
    display: 'flex', alignItems: 'center', gap: 8, width: '100%',
    padding: '8px 12px', border: 'none', background: 'transparent',
    color: 'var(--dsw-alias-label-secondary)', cursor: 'pointer',
    fontSize: 13, textAlign: 'left',
  }

  const windowStyle: CSSProperties = {
    position: 'fixed', top: '50%', left: '50%', transform: 'translate(-50%, -50%)',
    zIndex: 10000, width: 520, maxHeight: '70vh', overflowY: 'auto',
    background: 'var(--dsw-alias-bg-base)', border: '0.5px solid var(--dsw-alias-border-l3)',
    borderRadius: 12, boxShadow: '0 8px 32px rgba(0,0,0,0.25)',
    display: 'flex', flexDirection: 'column', padding: 16, gap: 12,
  }
  const overlayStyle: CSSProperties = {
    position: 'fixed', inset: 0, zIndex: 9999, background: 'rgba(0,0,0,0.3)',
  }

  return h(React.Fragment, null,
    h('button', {
      type: 'button',
      style: footerEntryStyle,
      onClick: () => { setOpen(true) },
    }, t('delegations')),
    // Portal the modal into document.body (React keeps the event bubbling
    // through this component's tree, so onClose/refresh handlers still work,
    // but the DOM never passes through the footer slot's clipped subtree).
    // The wrapper div contains BOTH the backdrop and the window, so the
    // pointerdown bubble handler on the wrapper stops propagation for all
    // modal interactions (including clicks inside the window itself).
    open ? createPortal(h('div', {
      id: 'antigravity-delegations-wrapper',
      style: { position: 'fixed', inset: 0, zIndex: 9999 },
    },
      h('div', { id: 'antigravity-delegations-overlay', style: overlayStyle }),
      h('div', { style: windowStyle },
        h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center' } },
          h('strong', { style: { fontSize: 15 } }, t('delegations')),
          h('button', {
            type: 'button',
            style: { ...buttonStyle, padding: '3px 8px', fontSize: 12 },
            onClick: () => setOpen(false),
          }, t('delegationsClose')),
        ),
        state.status === 'loading' ? h('p', { style: mutedStyle }, t('mirrorsLoading'))
          : state.status === 'error' ? h('p', { style: errorStyle }, state.error ?? t('loadError'))
            : state.runs.length === 0 ? h('p', { style: mutedStyle }, t('delegationsEmpty'))
              : h('div', { style: { display: 'flex', flexDirection: 'column', gap: 8 } },
                state.runs.map(run => h('div', { key: run.sessionId, style: mirrorCardStyle },
                  h('button', {
                    type: 'button',
                    style: mirrorHeaderStyle,
                    onClick: () => setExpandedId(expandedId === run.sessionId ? null : run.sessionId),
                  },
                    h('div', { style: mirrorHeaderMainStyle },
                      h('strong', { style: mirrorTitleStyle }, run.label ?? run.sessionId.slice(0, 8)),
                      h('div', { style: metaStyle },
                        `${new Date(run.createdAt).toLocaleString()}`,
                        run.model !== undefined ? ` · ${run.model}` : '',
                      ),
                    ),
                    // Status badge lives in the header row, right-aligned.
                    h('span', { style: mirrorStatusStyle(run.status) }, statusLabel(run.status)),
                  ),
                  expandedId === run.sessionId
                    ? h('div', { style: mirrorStepsStyle },
                        run.steps.length === 0 ? h('p', { style: mutedStyle }, '—')
                          : run.steps.map(step => {
                            const isLong = (step.text?.length ?? 0) > 300
                            // Key expansion state by run+index so two runs with
                            // the same step index don't share expansion state.
                            const stepKey = `${run.sessionId}:${step.index}`
                            const isExpanded = expandedSteps.has(stepKey)
                            const displayText = isLong && !isExpanded
                              ? step.text!.slice(0, 300) + '…'
                              : step.text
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
              ),
        h('div', { style: { display: 'flex', justifyContent: 'flex-end', paddingTop: 4 } },
          h('button', {
            type: 'button',
            style: { ...buttonStyle, padding: '4px 10px', fontSize: 12 },
            onClick: () => void refresh(),
          }, t('delegationsRefresh')),
        ),
      ),
    ), document.body) : null,
  )
}
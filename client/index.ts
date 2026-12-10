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
    /**
     * Live configuration forms (dsh-client-ui-settings). `get(entryId)` returns
     * the controller for one settings namespace — the loader entry id of a
     * plugin row, e.g. `dsh-subagent-antigravity#subagent-antigravity` — whose
     * snapshot/mutate pair is exactly what the plugin-manager config page
     * binds. Declared locally because the shipped client bundles are untyped.
     */
    configForms: {
      get(entryId: string): {
        getSnapshot(): ConfigFormSnapshot
        subscribe(listener: () => void): () => void
        mutate(ops: readonly ConfigPathOp[], expectedRevision?: number): Promise<boolean>
      }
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
 * Settings namespace of the host row that owns the quota-gate config. The
 * settings service keys every form by the loader entry id (`ns: entry.options.id`),
 * and the plugin manager binds the row's Configure page with
 * `configForms.get(rowId)` — the bare entry id, NOT the `pkg#rowId` slot key.
 * The card section must use this same id so it reads/writes the same live
 * volatile projection the Configure page does.
 */
const SETTINGS_ENTRY_ID = 'subagent-antigravity'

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
/**
 * Owner props of a `plugins.detail.section` registration. The plugin manager
 * renders list occupants with `{ subject }`; `form` is declared for the
 * (currently unrendered) case where a future manager pass supplies one.
 */
interface DetailSectionProps extends Record<string, unknown> {
  subject?: { kind?: string; pkg?: { name?: string }; row?: { rowId?: string } } | undefined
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
  createdAt: number
  updatedAt: number
}
interface UseCaseInput { name: string; description: string; keywords?: string[]; model: string; effort: string; mode: string; sandbox: boolean }
interface UseCaseUpdate { id: string; name?: string; description?: string; keywords?: string[]; model?: string; effort?: string; mode?: string; sandbox?: boolean }
interface QuotaBucket { id: string; name: string; window: string; remainingFraction: number | null; resetTime: string | null }
interface QuotaGroup { name: string; buckets: QuotaBucket[] }
interface QuotaStatus { enabled: boolean; thresholdPercent: number; checkedAt: number | null; groups: QuotaGroup[]; error: string | null }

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
    'antigravityUseCases/setQuotaConfig': {
      service: SERVICE,
      description: 'Persist the quota-gate settings (enable, threshold, cache TTL) from the panel quota box.',
      invocation: { kind: 'direct' },
      parameters: [param('input', strictSetQuotaConfigInput())],
      result: strictSetQuotaConfigResult(),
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

export const inject = ['slots', 'locale', 'remote', 'configForms']

export function apply(ctx: ClientContext): void {
  // Expose the client context to React components rendered through slots
  // (which receive only their owner props, not the cordis context). The
  // plugin-card quota section reads `ctx.configForms` through this handle.
  ;(globalThis as { __dsh_ctx?: ClientContext }).__dsh_ctx = ctx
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
      configSave: 'Save settings',
      configSaving: 'Saving…',
      configSaved: 'Settings saved.',
      configSaveError: 'Could not save. The document changed elsewhere; reopen to retry.',
      configLoading: 'Loading settings…',
      configUnavailable: 'Settings are unavailable for this plugin entry.',
      configReadOnly: 'This document is read-only right now.',
      cardQuotaTitle: 'Quota gate',
      cardThreshold: 'Permission threshold (% usage)',
      cardThresholdHelp: 'A bucket\u2019s usage is a percentage 0–100. When any bucket reaches this percentage, delegations ask for permission before the `agy` child may spawn.',
      cardEnable: 'Ask for permission before delegating when quota is high',
      cardEnableHelp: 'Before each delegation, the plugin probes the Antigravity usage quota; when any bucket reaches the threshold, you are asked for permission first.',
      cardCacheTtl: 'Probe cache lifetime (ms)',
      cardCacheTtlHelp: 'How long a quota probe result is reused before probing again (minimum 1000 ms).',
      cardSave: 'Save settings',
      cardSaving: 'Saving…',
      cardSaved: 'Settings saved.',
      cardSaveError: 'Could not save. The document changed elsewhere; reopen to retry.',
      cardLoading: 'Loading settings…',
      cardUnavailable: 'Settings are unavailable for this plugin entry.',
      cardReadOnly: 'This document is read-only right now.',
      close: 'Close',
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
    setQuotaConfig: (input: { enabled?: boolean; thresholdPercent?: number; cacheTtlMs?: number; expectedRevision?: number }) =>
      call<{ ok: true; revision: number } | { ok: false; error: string }>('setQuotaConfig', input),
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

  // Plugin-card quota section. The manager renders `plugins.detail.section`
  // list occupants on every detail view (package, row, item) with only
  // `{ subject }` as props, so this component must not rely on an injected
  // form; it fetches its own live volatile projection through
  // `ctx.configForms.get(ROW_CONFIG_KEY)` (the same controller the row's
  // Configure page binds) and re-renders on snapshot changes. Renders only
  // while the subject is this plugin's row, so it stays invisible on other
  // cards. Saves go through the same settings mutate path, so the host-side
  // quota gate picks them up live without a restart.
  ctx.effect(() => ctx.slots.inject('plugins.detail.section', () => ctx.slots.register({
    name: 'plugins.detail.section',
    id: 'antigravity-quota-section',
    locale: NS,
  }, PluginCardQuotaSection)), 'antigravity-use-cases: plugin card quota section')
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
  setQuotaConfig(input: { enabled?: boolean; thresholdPercent?: number; cacheTtlMs?: number; expectedRevision?: number }): Promise<{ ok: true; value: { ok: true; revision: number } | { ok: false; error: string } } | { ok: false; error: string }>
}

function UseCasePanel(props: Record<string, unknown>) {
  const { createElement: h } = React
  const t = (props.t as (key: string) => string) ?? ((key: string) => key)
  const api = props as unknown as QuotaApi & {
    list(): Promise<{ ok: true; value: UseCase[] } | { ok: false; error: string }>
    models(): Promise<{ ok: true; value: AgyModelFamily[] } | { ok: false; error: string }>
    create(input: UseCaseInput): Promise<{ ok: true; value: UseCase } | { ok: false; error: string }>
    update(update: UseCaseUpdate): Promise<{ ok: true; value: UseCase } | { ok: false; error: string }>
    delete(id: string): Promise<{ ok: true; value: boolean } | { ok: false; error: string }>
  }
  const [state, setState] = React.useState<{ status: 'loading' | 'ready' | 'error'; items: UseCase[]; families: AgyModelFamily[]; error?: string }>({ status: 'loading', items: [], families: [] })
  const [quota, setQuota] = React.useState<QuotaStatus | null>(null)
  const [editing, setEditing] = React.useState<UseCase | 'new' | null>(null)
  const [deleteError, setDeleteError] = React.useState<string | null>(null)

  const refresh = React.useCallback(async () => {
    const [listResult, modelsResult, quotaResult] = await Promise.all([api.list(), api.models(), api.quota()])
    if (!listResult.ok) { setState({ status: 'error', items: [], families: [], error: listResult.error }); return }
    if (quotaResult.ok) setQuota(quotaResult.value)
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
    state.status === 'ready' && state.error !== undefined ? h('p', { style: warningStyle }, t('modelsError'), ': ', state.error) : null,
    deleteError !== null ? h('p', { style: errorStyle }, t('deleteError'), ': ', deleteError) : null,
    quota !== null ? h(QuotaSummary, { t, quota, api }) : null,
    state.status === 'loading' ? h('p', { style: mutedStyle }, t('loading'))
      : state.status === 'error' ? h('p', { style: errorStyle }, state.error ?? t('loadError'))
        : state.items.length === 0 ? h('p', { style: mutedStyle }, t('empty'))
          : h('ul', { style: listStyle },
            state.items.map(item => h('li', { key: item.id, style: itemStyle },
              h('div', { style: itemMainStyle },
                h('strong', null, item.name),
                h('div', { style: mutedStyle }, item.description),
                h('div', { style: metaStyle }, `${item.model || t('defaultModel')} · ${item.effort || t('defaultEffort')}${item.mode ? ` · ${item.mode}` : ''}${item.sandbox ? ' · sandbox' : ''}`),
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
  return h(QuotaConfigPage, { t, form: props.form })
}

function QuotaConfigPage(props: { t: (key: string) => string; form: ConfigPageForm | undefined }) {
  const { createElement: h } = React
  const { t, form } = props
  if (form === undefined) {
    return h('p', { style: mutedStyle }, t('configLoading'))
  }
  const { state, mutate } = form
  const value = state.value
  const enabled = typeof value?.quotaCheckEnabled === 'boolean' ? value.quotaCheckEnabled : false
  const thresholdRaw = typeof value?.quotaUsageThresholdPercent === 'number' ? value.quotaUsageThresholdPercent : 80
  const ttlRaw = typeof value?.quotaCacheTtlMs === 'number' ? value.quotaCacheTtlMs : 60000
  // Draft state, seeded from the live document and re-seeded whenever the
  // host pushes a new revision (external saves, reloads).
  const [enabledDraft, setEnabledDraft] = React.useState(enabled)
  const [thresholdDraft, setThresholdDraft] = React.useState(String(thresholdRaw))
  const [ttlDraft, setTtlDraft] = React.useState(String(ttlRaw))
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [saved, setSaved] = React.useState(false)
  const revision = state.revision
  React.useEffect(() => {
    setEnabledDraft(typeof value?.quotaCheckEnabled === 'boolean' ? value.quotaCheckEnabled : false)
    setThresholdDraft(String(typeof value?.quotaUsageThresholdPercent === 'number' ? value.quotaUsageThresholdPercent : 80))
    setTtlDraft(String(typeof value?.quotaCacheTtlMs === 'number' ? value.quotaCacheTtlMs : 60000))
    setError(null)
    setSaved(false)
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
    const ok = await mutate([
      { op: 'set', path: ['quotaCheckEnabled'], value: enabledDraft },
      { op: 'set', path: ['quotaUsageThresholdPercent'], value: threshold },
      { op: 'set', path: ['quotaCacheTtlMs'], value: ttl },
    ], revision)
    setBusy(false)
    if (ok) setSaved(true)
    else setError(t('configSaveError'))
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
    !state.writable ? h('p', { style: warningStyle }, t('configReadOnly')) : null,
    error !== null ? h('p', { style: errorStyle }, error) : null,
    saved ? h('p', { style: mutedStyle }, t('configSaved')) : null,
    h('div', { style: formActionsStyle },
      h('button', { type: 'submit', style: buttonStyle, disabled: busy || !state.writable }, busy ? t('configSaving') : t('configSave')),
    ),
  )
}

function QuotaSummary(props: { t: (key: string) => string; quota: QuotaStatus; api: QuotaApi }) {
  const { createElement: h } = React
  const { t, quota, api } = props
  const [thresholdDraft, setThresholdDraft] = React.useState(String(quota.thresholdPercent))
  const [enabledDraft, setEnabledDraft] = React.useState(quota.enabled)
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [saved, setSaved] = React.useState(false)
  // Keep the drafts in step when a fresh quota read lands (e.g. after save or
  // a panel refresh) and the stored threshold differs from what is typed.
  React.useEffect(() => {
    setThresholdDraft(String(quota.thresholdPercent))
    setEnabledDraft(quota.enabled)
    setError(null)
    setSaved(false)
  }, [quota.thresholdPercent, quota.enabled])
  const save = async () => {
    const threshold = Number(thresholdDraft)
    if (!Number.isFinite(threshold) || threshold < 0 || threshold > 100) { setError(t('quotaThresholdInvalid')); return }
    setBusy(true)
    setError(null)
    setSaved(false)
    const result = await api.setQuotaConfig({ enabled: enabledDraft, thresholdPercent: threshold })
    setBusy(false)
    if (!result.ok) { setError(result.error); return }
    if (result.value.ok) setSaved(true)
    else setError(result.value.error)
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
        usedPercent: (1 - bucket.remainingFraction) * 100,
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

/**
 * Quota gate section rendered inside the plugin card (Plugins → this plugin).
 *
 * The plugin manager renders `plugins.detail.section` list occupants on every
 * detail view with only `{ subject }` as props, so this component cannot rely
 * on an injected form. It binds the row's volatile config projection directly
 * through `ctx.configForms.get(ROW_CONFIG_KEY)` — the same controller the row's
 * Configure page uses — and re-renders on snapshot changes. Renders only while
 * the subject identifies this plugin's row (`pkg.name === PACKAGE` and, when a
 * row id is present, `row.rowId === 'subagent-antigravity'`), so it stays
 * invisible on other plugin cards. Saves go through the same settings mutate
 * path, so the host-side quota gate picks them up live without a restart.
 */
function PluginCardQuotaSection(props: DetailSectionProps) {
  const { createElement: h } = React
  const t = props.t ?? ((key: string) => key)
  // Only render on this plugin's row card; bail on other subjects (bundle,
  // item, or a different row) so the section stays invisible elsewhere.
  const subject = props.subject
  if (subject === undefined) return null
  if (subject.pkg?.name !== PACKAGE) return null
  if (subject.row !== undefined && subject.row.rowId !== undefined && subject.row.rowId !== 'subagent-antigravity') return null
  return h(PluginCardQuotaForm, { t })
}

/**
 * Live-editable quota gate settings for the plugin card. Fetches its own
 * volatile projection through `ctx.configForms` so it does not depend on the
 * plugin manager injecting a form (it does not for `plugins.detail.section`).
 */
function PluginCardQuotaForm(props: { t: (key: string) => string }) {
  const { createElement: h } = React
  const { t } = props
  const ctx = (globalThis as { __dsh_ctx?: ClientContext }).__dsh_ctx
  if (ctx === undefined || ctx.configForms === undefined) {
    return h('p', { style: mutedStyle }, t('cardUnavailable'))
  }
  const form = ctx.configForms.get(SETTINGS_ENTRY_ID)
  const [snapshot, setSnapshot] = React.useState<ConfigFormSnapshot>(form.getSnapshot())
  React.useEffect(() => form.subscribe(() => setSnapshot(form.getSnapshot())), [form])
  const { state } = { state: snapshot }
  if (state.status === 'loading') return h('p', { style: mutedStyle }, t('cardLoading'))
  if (state.status === 'unavailable') return h('p', { style: warningStyle }, t('cardUnavailable'))
  const value = state.value
  const enabled = typeof value?.quotaCheckEnabled === 'boolean' ? value.quotaCheckEnabled : false
  const thresholdRaw = typeof value?.quotaUsageThresholdPercent === 'number' ? value.quotaUsageThresholdPercent : 80
  const ttlRaw = typeof value?.quotaCacheTtlMs === 'number' ? value.quotaCacheTtlMs : 60000
  const [enabledDraft, setEnabledDraft] = React.useState(enabled)
  const [thresholdDraft, setThresholdDraft] = React.useState(String(thresholdRaw))
  const [ttlDraft, setTtlDraft] = React.useState(String(ttlRaw))
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [saved, setSaved] = React.useState(false)
  const revision = state.revision
  React.useEffect(() => {
    setEnabledDraft(typeof value?.quotaCheckEnabled === 'boolean' ? value.quotaCheckEnabled : false)
    setThresholdDraft(String(typeof value?.quotaUsageThresholdPercent === 'number' ? value.quotaUsageThresholdPercent : 80))
    setTtlDraft(String(typeof value?.quotaCacheTtlMs === 'number' ? value.quotaCacheTtlMs : 60000))
    setError(null)
    setSaved(false)
  }, [revision])
  const submit = async (event: { preventDefault(): void }) => {
    event.preventDefault()
    const threshold = Number(thresholdDraft)
    const ttl = Number(ttlDraft)
    if (!Number.isFinite(threshold) || threshold < 0 || threshold > 100) { setError(t('cardSaveError')); return }
    if (!Number.isFinite(ttl) || ttl < 1000) { setError(t('cardSaveError')); return }
    setBusy(true)
    setError(null)
    setSaved(false)
    const ok = await form.mutate([
      { op: 'set', path: ['quotaCheckEnabled'], value: enabledDraft },
      { op: 'set', path: ['quotaUsageThresholdPercent'], value: threshold },
      { op: 'set', path: ['quotaCacheTtlMs'], value: ttl },
    ], revision)
    setBusy(false)
    if (ok) setSaved(true)
    else setError(t('cardSaveError'))
  }
  return h('section', { style: cardSectionStyle, 'data-antigravity-quota-card': true },
    h('h4', { style: cardSectionTitleStyle }, t('cardQuotaTitle')),
    h('form', { style: formStyle, onSubmit: submit },
      h('label', { style: checkboxLabelStyle },
        h('input', {
          type: 'checkbox', style: checkboxStyle, checked: enabledDraft,
          disabled: !state.writable,
          onChange: (event: { target: { checked: boolean } }) => { setEnabledDraft(event.target.checked); setSaved(false) },
        }),
        t('cardEnable'),
        h('span', { style: helpStyle }, t('cardEnableHelp')),
      ),
      h('label', { style: labelStyle }, t('cardThreshold'),
        h('input', {
          style: inputStyle, type: 'number', min: 0, max: 100, step: 1,
          value: thresholdDraft, disabled: !state.writable || !enabledDraft,
          onChange: (event: { target: { value: string } }) => { setThresholdDraft(event.target.value); setSaved(false) },
        }),
        h('span', { style: helpStyle }, t('cardThresholdHelp'))),
      h('label', { style: labelStyle }, t('cardCacheTtl'),
        h('input', {
          style: inputStyle, type: 'number', min: 1000, step: 1000,
          value: ttlDraft, disabled: !state.writable || !enabledDraft,
          onChange: (event: { target: { value: string } }) => { setTtlDraft(event.target.value); setSaved(false) },
        }),
        h('span', { style: helpStyle }, t('cardCacheTtlHelp'))),
      !state.writable ? h('p', { style: warningStyle }, t('cardReadOnly')) : null,
      error !== null ? h('p', { style: errorStyle }, error) : null,
      saved ? h('p', { style: mutedStyle }, t('cardSaved')) : null,
      h('div', { style: formActionsStyle },
        h('button', { type: 'submit', style: buttonStyle, disabled: busy || !state.writable }, busy ? t('cardSaving') : t('cardSave')),
      ),
    ),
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
    const result = await onSave({ name, description, keywords: parsedKeywords, model, effort: effortUnsupported ? '' : effort, mode, sandbox }, initial?.id)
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
    error !== null ? h('p', { style: errorStyle }, error) : null,
    h('div', { style: formActionsStyle },
      h('button', { type: 'submit', style: buttonStyle, disabled: busy }, t('save')),
      h('button', { type: 'button', style: buttonStyle, onClick: onCancel }, t('cancel')),
    ),
  )
}

const panelStyle: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 16, padding: 24, maxWidth: 860, margin: '0 auto', color: 'var(--dsw-alias-label-primary)' }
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
const cardSectionStyle: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 8 }
const cardSectionTitleStyle: CSSProperties = { margin: 0, fontSize: 15, fontWeight: 600, color: 'var(--dsw-alias-label-primary)' }
const quotaBreachStyle: CSSProperties = { color: 'var(--dsw-alias-state-warning-primary, #b45309)', fontWeight: 600 }
const quotaEditStyle: CSSProperties = { display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', padding: '4px 0' }
const inlineLabelStyle: CSSProperties = { display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, color: 'var(--dsw-alias-label-secondary)' }
const inlineInputStyle: CSSProperties = { width: 64, padding: '4px 6px', fontSize: 13, borderRadius: 6, border: '0.5px solid var(--dsw-alias-border-l3)', background: 'var(--dsw-alias-bg-base)', color: 'var(--dsw-alias-label-primary)' }

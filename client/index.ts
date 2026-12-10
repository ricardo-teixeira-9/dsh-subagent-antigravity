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
}

interface RemoteHandle { [method: string]: (...args: unknown[]) => Promise<unknown> }

function PanelIcon() {
  return React.createElement('svg', {
    viewBox: '0 0 128 128', width: 18, height: 18, 'aria-hidden': true,
    style: { display: 'block', pointerEvents: 'none' },
  },
  React.createElement('defs', null,
    React.createElement('linearGradient', { id: 'ag-bg-ui', x1: '0%', y1: '0%', x2: '100%', y2: '100%' },
      React.createElement('stop', { offset: '0%', stopColor: '#0F172A' }),
      React.createElement('stop', { offset: '100%', stopColor: '#1E293B' }),
    ),
    React.createElement('linearGradient', { id: 'ag-route-top-ui', x1: '0%', y1: '100%', x2: '100%', y2: '0%' },
      React.createElement('stop', { offset: '0%', stopColor: '#38BDF8' }),
      React.createElement('stop', { offset: '100%', stopColor: '#22D3EE' }),
    ),
    React.createElement('linearGradient', { id: 'ag-route-mid-ui', x1: '0%', y1: '50%', x2: '100%', y2: '50%' },
      React.createElement('stop', { offset: '0%', stopColor: '#38BDF8' }),
      React.createElement('stop', { offset: '100%', stopColor: '#818CF8' }),
    ),
    React.createElement('linearGradient', { id: 'ag-route-bot-ui', x1: '0%', y1: '0%', x2: '100%', y2: '100%' },
      React.createElement('stop', { offset: '0%', stopColor: '#6366F1' }),
      React.createElement('stop', { offset: '100%', stopColor: '#C084FC' }),
    ),
  ),
  React.createElement('rect', { x: 6, y: 6, width: 116, height: 116, rx: 28, fill: 'url(#ag-bg-ui)', stroke: '#334155', strokeWidth: 2 }),
  React.createElement('path', { d: 'M 24 53 L 36 64 L 24 75', fill: 'none', stroke: '#38BDF8', strokeWidth: 6.5, strokeLinecap: 'round', strokeLinejoin: 'round' }),
  React.createElement('path', { d: 'M 55 64 C 73 64, 73 36, 96 36', fill: 'none', stroke: 'url(#ag-route-top-ui)', strokeWidth: 5, strokeLinecap: 'round', opacity: 0.85 }),
  React.createElement('path', { d: 'M 55 64 L 96 64', fill: 'none', stroke: 'url(#ag-route-mid-ui)', strokeWidth: 5.5, strokeLinecap: 'round' }),
  React.createElement('path', { d: 'M 55 64 C 73 64, 73 92, 96 92', fill: 'none', stroke: 'url(#ag-route-bot-ui)', strokeWidth: 5, strokeLinecap: 'round', opacity: 0.85 }),
  React.createElement('circle', { cx: 55, cy: 64, r: 11, fill: '#38BDF8', opacity: 0.2 }),
  React.createElement('circle', { cx: 55, cy: 64, r: 6.5, fill: '#F8FAFC' }),
  React.createElement('circle', { cx: 96, cy: 36, r: 8.5, fill: '#22D3EE' }),
  React.createElement('circle', { cx: 96, cy: 64, r: 14.5, fill: '#818CF8', opacity: 0.22 }),
  React.createElement('circle', { cx: 96, cy: 64, r: 9.5, fill: '#818CF8', stroke: '#E0E7FF', strokeWidth: 2 }),
  React.createElement('circle', { cx: 96, cy: 92, r: 8.5, fill: '#C084FC' }),
  )
}

function UseCasePanel(props: Record<string, unknown>) {
  const { createElement: h } = React
  const t = (props.t as (key: string) => string) ?? ((key: string) => key)
  const api = props as unknown as {
    list(): Promise<{ ok: true; value: UseCase[] } | { ok: false; error: string }>
    models(): Promise<{ ok: true; value: AgyModelFamily[] } | { ok: false; error: string }>
    create(input: UseCaseInput): Promise<{ ok: true; value: UseCase } | { ok: false; error: string }>
    update(update: UseCaseUpdate): Promise<{ ok: true; value: UseCase } | { ok: false; error: string }>
    delete(id: string): Promise<{ ok: true; value: boolean } | { ok: false; error: string }>
  }
  const [state, setState] = React.useState<{ status: 'loading' | 'ready' | 'error'; items: UseCase[]; families: AgyModelFamily[]; error?: string }>({ status: 'loading', items: [], families: [] })
  const [editing, setEditing] = React.useState<UseCase | 'new' | null>(null)
  const [deleteError, setDeleteError] = React.useState<string | null>(null)

  const refresh = React.useCallback(async () => {
    const [listResult, modelsResult] = await Promise.all([api.list(), api.models()])
    if (!listResult.ok) { setState({ status: 'error', items: [], families: [], error: listResult.error }); return }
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

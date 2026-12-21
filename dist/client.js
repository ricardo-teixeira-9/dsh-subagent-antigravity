
window.__ModuleLoader__.load({id:'dsh-subagent-antigravity',factory:require=>{var module={exports:{}};var exports=module.exports;Object.defineProperty(exports,Symbol.toStringTag,{value:'Module'});
"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// client/index.ts
var index_exports = {};
__export(index_exports, {
  apply: () => apply,
  inject: () => inject
});
module.exports = __toCommonJS(index_exports);

// ../.nvm/versions/node/v24.24.0/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-typert-protocol/lib/types/remote-info.js
function createTypertRemoteInfo(spec, zod) {
  return new RemoteInfo(spec, zod);
}
var RemoteInfo = class {
  spec;
  zod;
  index;
  constructor(spec, zod) {
    this.spec = spec;
    this.zod = zod;
  }
  get package() {
    return this.spec.package;
  }
  get descriptors() {
    return this.resolve().descriptors;
  }
  get methods() {
    return this.resolve().methods;
  }
  resolve() {
    if (this.index !== void 0)
      return this.index;
    const zod = this.zod;
    const descriptors = [];
    const methods = /* @__PURE__ */ Object.create(null);
    for (const [endpoint, definition] of Object.entries(this.spec.methods)) {
      const separator = endpoint.indexOf("/");
      const namespace = endpoint.slice(0, separator);
      const method = endpoint.slice(separator + 1);
      const parameters = definition.parameters.map((parameter) => ({ ...parameter, wire: parameter.wire ?? parameter.name }));
      const descriptor = {
        ...definition,
        id: `${this.spec.package}#${endpoint}`,
        namespace,
        method,
        parameters,
        result: definition.result.description === void 0 ? definition.result : new ResultValue(definition.result)
      };
      if (definition.invocation.kind === "direct") {
        const inputs = [];
        const direct = Object.assign(descriptor, {
          input(options) {
            const strict = options?.strict === true;
            return inputs[strict ? 1 : 0] ??= new NamedInput(parameters, strict, zod);
          },
          invoke(remote, input, signal) {
            const named = input;
            const values = parameters.map((parameter) => named[parameter.wire]);
            if (definition.cancellation !== void 0)
              values.push(signal);
            const receiver = Reflect.get(remote, namespace);
            const call = Reflect.get(receiver, method);
            return call.apply(receiver, values);
          }
        });
        methods[endpoint] = direct;
      }
      descriptors.push(descriptor);
    }
    return this.index = { descriptors, methods };
  }
};
function optional(parameter) {
  return parameter.source === "json" && parameter.acceptsUndefined === true;
}
var NamedInput = class {
  parameters;
  strict;
  zod;
  schema;
  projection;
  constructor(parameters, strict, zod) {
    this.parameters = parameters;
    this.strict = strict;
    this.zod = zod;
  }
  codec(parameter) {
    return this.strict ? parameter.strictCodec : parameter.codec;
  }
  create = () => this.schema ??= this.zod.strictObject(Object.fromEntries(this.parameters.map((parameter) => {
    const value = this.codec(parameter).create();
    return [parameter.wire, optional(parameter) ? value.optional() : value.nonoptional()];
  })));
  get jsonSchema() {
    return this.project().jsonSchema;
  }
  get jsonSchemaError() {
    return this.project().jsonSchemaError;
  }
  project() {
    if (this.projection !== void 0)
      return this.projection;
    const unavailable = this.parameters.find((parameter) => this.codec(parameter).jsonSchema === void 0);
    if (unavailable !== void 0) {
      return this.projection = { jsonSchemaError: this.codec(unavailable).jsonSchemaError ?? `No JSON Schema for parameter ${unavailable.wire}` };
    }
    return this.projection = {
      jsonSchema: {
        type: "object",
        properties: Object.fromEntries(this.parameters.map((parameter) => [parameter.wire, {
          ...this.codec(parameter).jsonSchema,
          ...parameter.description === void 0 ? {} : { description: parameter.description }
        }])),
        required: this.parameters.filter((parameter) => !optional(parameter)).map((parameter) => parameter.wire),
        additionalProperties: false
      }
    };
  }
};
var ResultValue = class {
  spec;
  projection;
  constructor(spec) {
    this.spec = spec;
  }
  get mode() {
    return this.spec.mode;
  }
  get typeSymbol() {
    return this.spec.typeSymbol;
  }
  get create() {
    return this.spec.create;
  }
  get decode() {
    return this.spec.decode;
  }
  get encode() {
    return this.spec.encode;
  }
  get description() {
    return this.spec.description;
  }
  get jsonSchemaError() {
    return this.spec.jsonSchemaError;
  }
  get jsonSchema() {
    if (this.projection === void 0) {
      const schema = this.spec.jsonSchema;
      this.projection = { value: schema === void 0 ? void 0 : { ...schema, description: this.spec.description } };
    }
    return this.projection.value;
  }
};

// client/index.ts
var import_react = __toESM(require("react"), 1);
var import_react_dom = require("react-dom");
var import_zod = require("zod");
var NS = "antigravity.useCases";
var PANEL_ID = "antigravity-use-cases";
var PACKAGE = "dsh-subagent-antigravity";
var SERVICE = "antigravityUseCases";
var NAMESPACE = "antigravityUseCases";
var ROW_CONFIG_KEY = `${PACKAGE}#subagent-antigravity`;
var AGY_MODES = ["accept-edits", "auto", "plan"];
var tierSchema = () => import_zod.z.object({
  id: import_zod.z.string(),
  tier: import_zod.z.string(),
  label: import_zod.z.string()
});
var familySchema = () => import_zod.z.object({
  id: import_zod.z.string(),
  name: import_zod.z.string(),
  tiers: import_zod.z.array(tierSchema())
});
var useCaseSchema = () => import_zod.z.object({
  id: import_zod.z.string(),
  name: import_zod.z.string(),
  description: import_zod.z.string(),
  keywords: import_zod.z.array(import_zod.z.string()),
  model: import_zod.z.string(),
  effort: import_zod.z.string(),
  mode: import_zod.z.string(),
  sandbox: import_zod.z.boolean(),
  permissionPreset: import_zod.z.string(),
  createdAt: import_zod.z.number(),
  updatedAt: import_zod.z.number()
});
var inputSchema = () => import_zod.z.object({
  name: import_zod.z.string(),
  description: import_zod.z.string(),
  keywords: import_zod.z.array(import_zod.z.string()).optional(),
  model: import_zod.z.string(),
  effort: import_zod.z.string(),
  mode: import_zod.z.string(),
  sandbox: import_zod.z.boolean(),
  permissionPreset: import_zod.z.string().optional()
});
var updateSchema = () => import_zod.z.object({
  id: import_zod.z.string(),
  name: import_zod.z.string().optional(),
  description: import_zod.z.string().optional(),
  keywords: import_zod.z.array(import_zod.z.string()).optional(),
  model: import_zod.z.string().optional(),
  effort: import_zod.z.string().optional(),
  mode: import_zod.z.string().optional(),
  sandbox: import_zod.z.boolean().optional(),
  permissionPreset: import_zod.z.string().optional()
});
var strictString = () => ({
  mode: "strict",
  typeSymbol: `${PACKAGE}#string`,
  create: () => import_zod.z.string(),
  jsonSchema: { type: "string" }
});
var strictUseCase = () => ({
  mode: "strict",
  typeSymbol: `${PACKAGE}#UseCase`,
  create: useCaseSchema,
  jsonSchema: { type: "object", additionalProperties: true }
});
var strictUseCaseInput = () => ({
  mode: "strict",
  typeSymbol: `${PACKAGE}#UseCaseInput`,
  create: inputSchema,
  jsonSchema: { type: "object", additionalProperties: true }
});
var strictUseCaseUpdate = () => ({
  mode: "strict",
  typeSymbol: `${PACKAGE}#UseCaseUpdate`,
  create: updateSchema,
  jsonSchema: { type: "object", additionalProperties: true }
});
var strictFamilyList = () => ({
  mode: "strict",
  typeSymbol: `${PACKAGE}#AgyModelFamilyList`,
  create: () => import_zod.z.array(familySchema()),
  jsonSchema: { type: "array", items: { type: "object", additionalProperties: true } }
});
var strictBoolean = () => ({
  mode: "strict",
  typeSymbol: `${PACKAGE}#boolean`,
  create: () => import_zod.z.boolean(),
  jsonSchema: { type: "boolean" }
});
var quotaStatusSchema = () => import_zod.z.object({
  enabled: import_zod.z.boolean(),
  thresholdPercent: import_zod.z.number(),
  checkedAt: import_zod.z.number().nullable(),
  groups: import_zod.z.array(import_zod.z.object({
    name: import_zod.z.string(),
    buckets: import_zod.z.array(import_zod.z.object({
      id: import_zod.z.string(),
      name: import_zod.z.string(),
      window: import_zod.z.string(),
      remainingFraction: import_zod.z.number().nullable(),
      resetTime: import_zod.z.string().nullable()
    }))
  })),
  error: import_zod.z.string().nullable()
});
var strictQuotaStatus = () => ({
  mode: "strict",
  typeSymbol: `${PACKAGE}#QuotaStatus`,
  create: quotaStatusSchema,
  jsonSchema: { type: "object", additionalProperties: true }
});
var setQuotaConfigResultSchema = () => import_zod.z.union([
  import_zod.z.object({ ok: import_zod.z.literal(true), revision: import_zod.z.number() }),
  import_zod.z.object({ ok: import_zod.z.literal(false), error: import_zod.z.string() })
]);
var strictSetQuotaConfigResult = () => ({
  mode: "strict",
  typeSymbol: `${PACKAGE}#SetQuotaConfigResult`,
  create: setQuotaConfigResultSchema,
  jsonSchema: { type: "object", additionalProperties: true }
});
var setTransportInputSchema = () => import_zod.z.object({
  mode: import_zod.z.union([import_zod.z.literal("headless"), import_zod.z.literal("acp")]),
  expectedRevision: import_zod.z.number().optional()
});
var strictSetTransportInput = () => ({
  mode: "strict",
  typeSymbol: `${PACKAGE}#SetTransportInput`,
  create: setTransportInputSchema,
  jsonSchema: { type: "object", additionalProperties: true }
});
var setTransportResultSchema = () => import_zod.z.union([
  import_zod.z.object({ ok: import_zod.z.literal(true), revision: import_zod.z.number() }),
  import_zod.z.object({ ok: import_zod.z.literal(false), error: import_zod.z.string() })
]);
var strictSetTransportResult = () => ({
  mode: "strict",
  typeSymbol: `${PACKAGE}#SetTransportResult`,
  create: setTransportResultSchema,
  jsonSchema: { type: "object", additionalProperties: true }
});
var permissionPresetStatusSchema = () => import_zod.z.object({ preset: import_zod.z.string() });
var strictPermissionPresetStatus = () => ({
  mode: "strict",
  typeSymbol: `${PACKAGE}#PermissionPresetStatus`,
  create: permissionPresetStatusSchema,
  jsonSchema: { type: "object", additionalProperties: true }
});
var setPermissionPresetInputSchema = () => import_zod.z.object({
  preset: import_zod.z.string(),
  expectedRevision: import_zod.z.number().optional()
});
var strictSetPermissionPresetInput = () => ({
  mode: "strict",
  typeSymbol: `${PACKAGE}#SetPermissionPresetInput`,
  create: setPermissionPresetInputSchema,
  jsonSchema: { type: "object", additionalProperties: true }
});
var setPermissionPresetResultSchema = () => import_zod.z.union([
  import_zod.z.object({ ok: import_zod.z.literal(true), revision: import_zod.z.number() }),
  import_zod.z.object({ ok: import_zod.z.literal(false), error: import_zod.z.string() })
]);
var strictSetPermissionPresetResult = () => ({
  mode: "strict",
  typeSymbol: `${PACKAGE}#SetPermissionPresetResult`,
  create: setPermissionPresetResultSchema,
  jsonSchema: { type: "object", additionalProperties: true }
});
var mirrorStepSchema = () => import_zod.z.object({
  kind: import_zod.z.enum(["prompt", "tool", "result", "answer", "outcome"]),
  name: import_zod.z.string().optional(),
  text: import_zod.z.string().optional(),
  isError: import_zod.z.boolean().optional(),
  index: import_zod.z.number()
});
var mirrorRunSchema = () => import_zod.z.object({
  sessionId: import_zod.z.string(),
  parentSessionId: import_zod.z.string().optional(),
  label: import_zod.z.string().optional(),
  model: import_zod.z.string().optional(),
  createdAt: import_zod.z.number(),
  status: import_zod.z.string(),
  steps: import_zod.z.array(mirrorStepSchema())
});
var strictMirrorRunList = () => ({
  mode: "strict",
  typeSymbol: `${PACKAGE}#MirrorRunList`,
  create: () => import_zod.z.array(mirrorRunSchema()),
  jsonSchema: { type: "array", items: { type: "object", additionalProperties: true } }
});
var strictMirrorStepList = () => ({
  mode: "strict",
  typeSymbol: `${PACKAGE}#MirrorStepList`,
  create: () => import_zod.z.array(mirrorStepSchema()),
  jsonSchema: { type: "array", items: { type: "object", additionalProperties: true } }
});
var setQuotaConfigInputSchema = () => import_zod.z.object({
  enabled: import_zod.z.boolean().optional(),
  thresholdPercent: import_zod.z.number().optional(),
  cacheTtlMs: import_zod.z.number().optional(),
  expectedRevision: import_zod.z.number().optional()
});
var strictSetQuotaConfigInput = () => ({
  mode: "strict",
  typeSymbol: `${PACKAGE}#SetQuotaConfigInput`,
  create: setQuotaConfigInputSchema,
  jsonSchema: { type: "object", additionalProperties: true }
});
var param = (name, codec) => ({
  name,
  wire: name,
  description: name,
  source: "json",
  codec,
  strictCodec: codec
});
var CONTRIBUTION = createTypertRemoteInfo({
  package: PACKAGE,
  methods: {
    "antigravityUseCases/list": {
      service: SERVICE,
      description: "List the stored Antigravity use cases.",
      invocation: { kind: "direct" },
      parameters: [],
      result: { mode: "strict", typeSymbol: `${PACKAGE}#UseCaseList`, create: () => import_zod.z.array(useCaseSchema()), jsonSchema: { type: "array", items: { type: "object", additionalProperties: true } } }
    },
    "antigravityUseCases/models": {
      service: SERVICE,
      description: "List the agy model families with their effort tiers.",
      invocation: { kind: "direct" },
      parameters: [],
      result: strictFamilyList()
    },
    "antigravityUseCases/quota": {
      service: SERVICE,
      description: "Read the Antigravity account quota status.",
      invocation: { kind: "direct" },
      parameters: [],
      result: strictQuotaStatus()
    },
    "antigravityUseCases/transport": {
      service: SERVICE,
      description: "Read the current transport mode (headless or acp).",
      invocation: { kind: "direct" },
      parameters: [],
      result: { mode: "strict", typeSymbol: `${PACKAGE}#TransportStatus`, create: () => import_zod.z.object({ mode: import_zod.z.string() }), jsonSchema: { type: "object", additionalProperties: true } }
    },
    "antigravityUseCases/permissionPreset": {
      service: SERVICE,
      description: "Read the current workspace permission preset.",
      invocation: { kind: "direct" },
      parameters: [],
      result: strictPermissionPresetStatus()
    },
    "antigravityUseCases/mirrors": {
      service: SERVICE,
      description: "List the ACP mirror runs (delegation transcripts) for the panel.",
      invocation: { kind: "direct" },
      parameters: [],
      result: strictMirrorRunList()
    },
    "antigravityUseCases/mirrorsForSession": {
      service: SERVICE,
      description: "List the ACP mirror runs delegated from one parent session.",
      invocation: { kind: "direct" },
      parameters: [param("parentSessionId", strictString())],
      result: strictMirrorRunList()
    },
    "antigravityUseCases/mirrorSteps": {
      service: SERVICE,
      description: "Read one ACP mirror run folded steps by session id.",
      invocation: { kind: "direct" },
      parameters: [param("sessionId", strictString())],
      result: strictMirrorStepList()
    },
    "antigravityUseCases/setQuotaConfig": {
      service: SERVICE,
      description: "Persist the quota-gate settings (enable, threshold, cache TTL) from the panel quota box.",
      invocation: { kind: "direct" },
      parameters: [param("input", strictSetQuotaConfigInput())],
      result: strictSetQuotaConfigResult()
    },
    "antigravityUseCases/setTransport": {
      service: SERVICE,
      description: "Switch the transport mode (headless or acp) from the panel.",
      invocation: { kind: "direct" },
      parameters: [param("input", strictSetTransportInput())],
      result: strictSetTransportResult()
    },
    "antigravityUseCases/setPermissionPreset": {
      service: SERVICE,
      description: "Switch the workspace permission preset (headless delegations only).",
      invocation: { kind: "direct" },
      parameters: [param("input", strictSetPermissionPresetInput())],
      result: strictSetPermissionPresetResult()
    },
    "antigravityUseCases/create": {
      service: SERVICE,
      description: "Create one use case.",
      invocation: { kind: "direct" },
      parameters: [param("input", strictUseCaseInput())],
      result: strictUseCase()
    },
    "antigravityUseCases/update": {
      service: SERVICE,
      description: "Update one use case (partial fields).",
      invocation: { kind: "direct" },
      parameters: [param("update", strictUseCaseUpdate())],
      result: strictUseCase()
    },
    "antigravityUseCases/delete": {
      service: SERVICE,
      description: "Delete one use case by id.",
      invocation: { kind: "direct" },
      parameters: [param("id", strictString())],
      result: strictBoolean()
    }
  }
}, import_zod.z);
var inject = ["slots", "locale", "remote"];
function apply(ctx) {
  ctx.effect(() => ctx.locale.register(NS, {
    en: {
      panel: "Antigravity",
      title: "Antigravity use cases",
      subtitle: "Describe a kind of task; the matching model, effort, and mode are applied automatically when you delegate to Antigravity.",
      add: "New use case",
      name: "Name",
      description: "Task description",
      descriptionHelp: 'Natural-language description of the kind of task this covers, e.g. "hard multi-file implementation and refactoring".',
      keywords: "Keywords",
      keywordsHelp: "Optional explicit words that strengthen matching, comma-separated.",
      model: "Model",
      effort: "Effort",
      mode: "Mode",
      sandbox: "Sandbox",
      sandboxHelp: "Run in a sandbox with terminal restrictions enabled.",
      defaultModel: "Account default",
      defaultEffort: "Let the model decide",
      defaultMode: "Plugin default",
      effortUnsupported: "This model does not accept --effort",
      save: "Save",
      cancel: "Cancel",
      edit: "Edit",
      delete: "Delete",
      empty: "No use cases yet. Add one to pin a model and effort for a kind of task.",
      loading: "Loading\u2026",
      loadError: "Could not load use cases.",
      saved: "Saved.",
      deleted: "Deleted.",
      saveError: "Could not save. Your input is preserved.",
      deleteError: "Could not delete.",
      modelsError: "Could not load the model catalog.",
      quotaDisabled: "Quota checking is disabled for this plugin (quotaCheckEnabled = false in the plugin config).",
      quotaThreshold: "Quota check: delegations ask for your permission when any bucket\u2019s usage reaches the configured threshold.",
      quotaError: "Could not read the Antigravity quota.",
      quotaEditEnable: "Quota check",
      quotaEditThreshold: "Threshold (% used)",
      quotaSave: "Save",
      quotaSaving: "Saving\u2026",
      quotaSaved: "Saved.",
      quotaThresholdInvalid: "Enter a threshold between 0 and 100.",
      configTitle: "Quota gate",
      configSummary: "Quota gate: {status} at {threshold}% usage.",
      configEnabled: "Ask for permission before delegating when quota is high",
      configEnabledHelp: "Before each delegation, the plugin probes the Antigravity usage quota; when any bucket reaches the threshold, you are asked for permission first.",
      configThreshold: "Permission threshold (% usage)",
      configThresholdHelp: "A bucket\u2019s usage is a percentage 0\u2013100. When any bucket reaches this percentage, delegations ask for permission.",
      configCacheTtl: "Probe cache lifetime (ms)",
      configCacheTtlHelp: "How long a quota probe result is reused before probing again (minimum 1000 ms).",
      configPermissionMode: "ACP permission mode",
      configPermissionModeHelp: "How the ACP transport answers the agent\u2019s tool-permission prompts: auto-allow (default), auto-deny, or ask (raises an approval card per prompt).",
      configPermissionPreset: "Headless permission preset",
      configPermissionPresetHelp: "Workspace permission preset applied to headless delegations: off (default), workspace-readonly (read_file of the child cwd, no commands), workspace-git (read_file of the child cwd + write_file denied, BUT all shell commands pass under always-proceed \u2014 not a git-only sandbox), or full-auto (read/write + all commands, no restrictions).",
      configSave: "Save settings",
      configSaving: "Saving\u2026",
      configSaved: "Settings saved.",
      configSaveError: "Could not save. The document changed elsewhere; reopen to retry.",
      configLoading: "Loading settings\u2026",
      configUnavailable: "Settings are unavailable for this plugin entry.",
      configReadOnly: "This document is read-only right now.",
      close: "Close",
      acpActive: "ACP transport active \u2014 sessions use bidirectional JSON-RPC",
      headlessActive: "Headless transport active \u2014 sessions use one-shot agy -p",
      transportMode: "Transport",
      transportHeadless: "Headless",
      transportAcp: "ACP",
      transportSaving: "Saving\u2026",
      transportSaved: "Saved.",
      presetOff: "Off",
      presetReadonly: "Workspace read-only",
      presetGit: "Workspace + git (all commands allowed)",
      presetFullAuto: "Full auto",
      presetInherit: "Inherit (plugin default)",
      permissionPreset: "Workspace permissions",
      permissionPresetHelp: 'Per-use-case permission preset for headless delegations. "Inherit" uses the plugin-level default. ACP transport ignores this (uses permissionMode instead). Note: workspace-git allows ALL shell commands under always-proceed (only write_file is denied) \u2014 it is not a git-only sandbox.',
      mirrorsLoading: "Loading delegations\u2026",
      mirrorStatusCompleted: "completed",
      mirrorStatusAborted: "aborted",
      mirrorStatusError: "error",
      mirrorStatusRunning: "running",
      mirrorStepPrompt: "Prompt",
      mirrorStepTool: "Tool",
      mirrorStepResult: "Result",
      mirrorStepAnswer: "Answer",
      mirrorStepOutcome: "Outcome",
      // Delegation footer button + floating window
      delegations: "Antigravity delegations",
      delegationsEmpty: "No ACP delegations for this session yet.",
      delegationsRefresh: "Refresh",
      delegationsClose: "Close"
    }
  }), "antigravity-use-cases: dictionaries");
  const t = ctx.locale.bind(NS);
  let mounted;
  const handle = () => {
    mounted ??= (async () => {
      await ctx.remote.$mount(CONTRIBUTION);
      return ctx.get(`remote.${NAMESPACE}`);
    })().catch(() => void 0);
    return mounted;
  };
  const call = async (method, ...args) => {
    const ns = await handle();
    if (ns === void 0) return { ok: false, error: t("loadError") };
    const fn = ns[method];
    if (fn === void 0) return { ok: false, error: t("loadError") };
    try {
      const result = await fn(...args);
      if (result.ok) return { ok: true, value: result.value };
      return { ok: false, error: result.error?.message ?? t("loadError") };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : t("loadError") };
    }
  };
  ctx.effect(() => ctx.slots.inject("main", () => ctx.slots.register({
    name: "main",
    key: PANEL_ID,
    locale: NS,
    inject: () => ({
      list: () => call("list"),
      models: () => call("models"),
      quota: () => call("quota"),
      transport: () => call("transport"),
      permissionPreset: () => call("permissionPreset"),
      setQuotaConfig: (input) => call("setQuotaConfig", input),
      setTransport: (input) => call("setTransport", input),
      setPermissionPreset: (input) => call("setPermissionPreset", input),
      create: (input) => call("create", input),
      update: (update) => call("update", update),
      delete: (id) => call("delete", id)
    })
  }, UseCasePanel)), "antigravity-use-cases: panel");
  ctx.effect(() => ctx.slots.inject("sidebar.panellist", () => ctx.slots.register({
    name: "sidebar.panellist",
    id: PANEL_ID,
    order: 20,
    locale: NS,
    label: () => t("panel")
  }, PanelIcon)), "antigravity-use-cases: sidebar entry");
  ctx.effect(() => ctx.slots.inject("plugins.row.config", () => ctx.slots.register({
    name: "plugins.row.config",
    key: ROW_CONFIG_KEY,
    locale: NS
  }, QuotaConfigEntry)), "antigravity-use-cases: row config");
  ctx.effect(() => ctx.slots.inject("conversation.session.header.actions.subagent.footer", () => ctx.slots.register({
    name: "conversation.session.header.actions.subagent.footer",
    id: "antigravity-delegations",
    order: 100,
    locale: NS,
    inject: () => ({
      mirrorsForSession: (parentSessionId) => call("mirrorsForSession", parentSessionId)
    })
  }, DelegationFooterButton)), "antigravity-use-cases: delegation footer button");
}
function PanelIcon() {
  return import_react.default.createElement(
    "svg",
    {
      viewBox: "0 0 24 24",
      width: 18,
      height: 18,
      "aria-hidden": true,
      fill: "none",
      stroke: "currentColor",
      strokeWidth: 2,
      style: { display: "block", pointerEvents: "none" }
    },
    import_react.default.createElement("path", { d: "M 3 9 L 6.5 12 L 3 15" }),
    import_react.default.createElement("path", { d: "M 10.5 12 C 14 12, 14 6, 17.5 6" }),
    import_react.default.createElement("path", { d: "M 10.5 12 L 17.5 12" }),
    import_react.default.createElement("path", { d: "M 10.5 12 C 14 12, 14 18, 17.5 18" }),
    import_react.default.createElement("circle", { cx: 10.5, cy: 12, r: 2, fill: "currentColor", stroke: "none" }),
    import_react.default.createElement("circle", { cx: 19.5, cy: 6, r: 2 }),
    import_react.default.createElement("circle", { cx: 19.5, cy: 12, r: 2, fill: "currentColor" }),
    import_react.default.createElement("circle", { cx: 19.5, cy: 18, r: 2 })
  );
}
function UseCasePanel(props) {
  const { createElement: h } = import_react.default;
  const t = props.t ?? ((key) => key);
  const api = import_react.default.useMemo(() => props, []);
  const [state, setState] = import_react.default.useState({ status: "loading", items: [], families: [] });
  const [quota, setQuota] = import_react.default.useState(null);
  const [transportMode, setTransportMode] = import_react.default.useState("headless");
  const [editing, setEditing] = import_react.default.useState(null);
  const [deleteError, setDeleteError] = import_react.default.useState(null);
  const refresh = import_react.default.useCallback(async () => {
    const [listResult, modelsResult, quotaResult, transportResult] = await Promise.all([api.list(), api.models(), api.quota(), api.transport()]);
    if (!listResult.ok) {
      setState({ status: "error", items: [], families: [], error: listResult.error });
      return;
    }
    if (quotaResult.ok) setQuota(quotaResult.value);
    if (transportResult.ok) setTransportMode(transportResult.value.mode);
    setState({
      status: "ready",
      items: listResult.value,
      families: modelsResult.ok ? modelsResult.value : [],
      error: modelsResult.ok ? void 0 : modelsResult.error
    });
  }, [api]);
  import_react.default.useEffect(() => {
    void refresh();
  }, [refresh]);
  const onSave = async (input, id) => {
    const result = id !== void 0 ? await api.update({ id, ...input }) : await api.create(input);
    if (result.ok) {
      setEditing(null);
      await refresh();
    }
    return result;
  };
  const onDelete = async (id) => {
    setDeleteError(null);
    const result = await api.delete(id);
    if (result.ok) {
      await refresh();
    } else {
      setDeleteError(result.error);
    }
    return result;
  };
  return h(
    "div",
    { style: panelStyle },
    h(
      "header",
      { style: headerStyle },
      h("h2", { style: titleStyle }, t("title")),
      h("p", { style: subtitleStyle }, t("subtitle")),
      h("button", { type: "button", style: buttonStyle, onClick: () => setEditing("new") }, t("add"))
    ),
    transportMode === "acp" ? h("div", { style: acpBadgeStyle }, t("acpActive")) : transportMode === "headless" ? h("div", { style: headlessBadgeStyle }, t("headlessActive")) : null,
    h(TransportToggle, { t, transportMode, api, onModeChange: setTransportMode }),
    state.status === "ready" && state.error !== void 0 ? h("p", { style: warningStyle }, t("modelsError"), ": ", state.error) : null,
    deleteError !== null ? h("p", { style: errorStyle }, t("deleteError"), ": ", deleteError) : null,
    quota !== null ? h(QuotaSummary, { t, quota, api, onConfigSaved: refresh }) : null,
    state.status === "loading" ? h("p", { style: mutedStyle }, t("loading")) : state.status === "error" ? h("p", { style: errorStyle }, state.error ?? t("loadError")) : state.items.length === 0 ? h("p", { style: mutedStyle }, t("empty")) : h(
      "ul",
      { style: listStyle },
      state.items.map((item) => h(
        "li",
        { key: item.id, style: itemStyle },
        h(
          "div",
          { style: itemMainStyle },
          h("strong", null, item.name),
          h("div", { style: mutedStyle }, item.description),
          h("div", { style: metaStyle }, `${item.model || t("defaultModel")} \xB7 ${item.effort || t("defaultEffort")}${item.mode ? ` \xB7 ${item.mode}` : ""}${item.sandbox ? " \xB7 sandbox" : ""}${item.permissionPreset ? ` \xB7 ${item.permissionPreset}` : ""}`)
        ),
        h(
          "div",
          { style: itemActionsStyle },
          h("button", { type: "button", style: buttonStyle, onClick: () => setEditing(item) }, t("edit")),
          h("button", { type: "button", style: dangerButtonStyle, onClick: () => void onDelete(item.id) }, t("delete"))
        )
      ))
    ),
    editing !== null ? h(UseCaseForm, {
      key: editing === "new" ? "new" : editing.id,
      t,
      initial: editing === "new" ? void 0 : editing,
      families: state.families,
      onSave,
      onCancel: () => setEditing(null)
    }) : null
  );
}
function QuotaConfigEntry(props) {
  const { createElement: h } = import_react.default;
  const t = props.t ?? ((key) => key);
  if (props.view === "summary") {
    return h(
      "span",
      { style: { fontSize: 13, color: "var(--dsw-alias-label-secondary)" } },
      t("quotaThreshold")
    );
  }
  if (props.form === void 0) {
    return h("p", { style: mutedStyle }, t("configLoading"));
  }
  return h(QuotaConfigPage, { t, form: props.form });
}
function QuotaConfigPage(props) {
  const { createElement: h } = import_react.default;
  const { t, form } = props;
  const { state, mutate } = form;
  const value = state.value;
  const enabled = typeof value?.quotaCheckEnabled === "boolean" ? value.quotaCheckEnabled : false;
  const thresholdRaw = typeof value?.quotaUsageThresholdPercent === "number" ? value.quotaUsageThresholdPercent : 80;
  const ttlRaw = typeof value?.quotaCacheTtlMs === "number" ? value.quotaCacheTtlMs : 6e4;
  const permissionModeRaw = typeof value?.permissionMode === "string" ? value.permissionMode : "auto-allow";
  const permissionPresetRaw = typeof value?.permissionPreset === "string" ? value.permissionPreset : "off";
  const [enabledDraft, setEnabledDraft] = import_react.default.useState(enabled);
  const [thresholdDraft, setThresholdDraft] = import_react.default.useState(String(thresholdRaw));
  const [ttlDraft, setTtlDraft] = import_react.default.useState(String(ttlRaw));
  const [permissionModeDraft, setPermissionModeDraft] = import_react.default.useState(permissionModeRaw);
  const [permissionPresetDraft, setPermissionPresetDraft] = import_react.default.useState(permissionPresetRaw);
  const [busy, setBusy] = import_react.default.useState(false);
  const [error, setError] = import_react.default.useState(null);
  const [saved, setSaved] = import_react.default.useState(false);
  const selfSaveRef = import_react.default.useRef(false);
  const revision = state.revision;
  import_react.default.useEffect(() => {
    setEnabledDraft(typeof value?.quotaCheckEnabled === "boolean" ? value.quotaCheckEnabled : false);
    setThresholdDraft(String(typeof value?.quotaUsageThresholdPercent === "number" ? value.quotaUsageThresholdPercent : 80));
    setTtlDraft(String(typeof value?.quotaCacheTtlMs === "number" ? value.quotaCacheTtlMs : 6e4));
    setPermissionModeDraft(typeof value?.permissionMode === "string" ? value.permissionMode : "auto-allow");
    setPermissionPresetDraft(typeof value?.permissionPreset === "string" ? value.permissionPreset : "off");
    setError(null);
    if (selfSaveRef.current) {
      selfSaveRef.current = false;
    } else {
      setSaved(false);
    }
  }, [revision]);
  if (state.status === "loading") return h("p", { style: mutedStyle }, t("configLoading"));
  if (state.status === "unavailable") return h("p", { style: warningStyle }, t("configUnavailable"));
  const submit = async (event) => {
    event.preventDefault();
    const threshold = Number(thresholdDraft);
    const ttl = Number(ttlDraft);
    if (!Number.isFinite(threshold) || threshold < 0 || threshold > 100) {
      setError(t("configSaveError"));
      return;
    }
    if (!Number.isFinite(ttl) || ttl < 1e3) {
      setError(t("configSaveError"));
      return;
    }
    setBusy(true);
    setError(null);
    setSaved(false);
    selfSaveRef.current = true;
    const ok = await mutate([
      { op: "set", path: ["quotaCheckEnabled"], value: enabledDraft },
      { op: "set", path: ["quotaUsageThresholdPercent"], value: threshold },
      { op: "set", path: ["quotaCacheTtlMs"], value: ttl },
      { op: "set", path: ["permissionMode"], value: permissionModeDraft },
      { op: "set", path: ["permissionPreset"], value: permissionPresetDraft }
    ], revision);
    setBusy(false);
    if (ok) {
      setSaved(true);
    } else {
      selfSaveRef.current = false;
      setError(t("configSaveError"));
    }
  };
  return h(
    "form",
    { style: formStyle, onSubmit: submit },
    h(
      "label",
      { style: checkboxLabelStyle },
      h("input", {
        type: "checkbox",
        style: checkboxStyle,
        checked: enabledDraft,
        disabled: !state.writable,
        onChange: (event) => {
          setEnabledDraft(event.target.checked);
          setSaved(false);
        }
      }),
      t("configEnabled"),
      h("span", { style: helpStyle }, t("configEnabledHelp"))
    ),
    h(
      "label",
      { style: labelStyle },
      t("configThreshold"),
      h("input", {
        style: inputStyle,
        type: "number",
        min: 0,
        max: 100,
        step: 1,
        value: thresholdDraft,
        disabled: !state.writable || !enabledDraft,
        onChange: (event) => {
          setThresholdDraft(event.target.value);
          setSaved(false);
        }
      }),
      h("span", { style: helpStyle }, t("configThresholdHelp"))
    ),
    h(
      "label",
      { style: labelStyle },
      t("configCacheTtl"),
      h("input", {
        style: inputStyle,
        type: "number",
        min: 1e3,
        step: 1e3,
        value: ttlDraft,
        disabled: !state.writable || !enabledDraft,
        onChange: (event) => {
          setTtlDraft(event.target.value);
          setSaved(false);
        }
      }),
      h("span", { style: helpStyle }, t("configCacheTtlHelp"))
    ),
    h(
      "label",
      { style: labelStyle },
      t("configPermissionMode"),
      h(
        "select",
        {
          style: inputStyle,
          value: permissionModeDraft,
          disabled: !state.writable,
          onChange: (event) => {
            setPermissionModeDraft(event.target.value);
            setSaved(false);
          }
        },
        h("option", { value: "auto-allow" }, "auto-allow"),
        h("option", { value: "auto-deny" }, "auto-deny"),
        h("option", { value: "ask" }, "ask")
      ),
      h("span", { style: helpStyle }, t("configPermissionModeHelp"))
    ),
    h(
      "label",
      { style: labelStyle },
      t("configPermissionPreset"),
      h(
        "select",
        {
          style: inputStyle,
          value: permissionPresetDraft,
          disabled: !state.writable,
          onChange: (event) => {
            setPermissionPresetDraft(event.target.value);
            setSaved(false);
          }
        },
        h("option", { value: "off" }, "off"),
        h("option", { value: "workspace-readonly" }, "workspace-readonly"),
        h("option", { value: "workspace-git" }, "workspace-git"),
        h("option", { value: "full-auto" }, "full-auto")
      ),
      h("span", { style: helpStyle }, t("configPermissionPresetHelp"))
    ),
    !state.writable ? h("p", { style: warningStyle }, t("configReadOnly")) : null,
    error !== null ? h("p", { style: errorStyle }, error) : null,
    saved ? h("p", { style: mutedStyle }, t("configSaved")) : null,
    h(
      "div",
      { style: formActionsStyle },
      h("button", { type: "submit", style: buttonStyle, disabled: busy || !state.writable }, busy ? t("configSaving") : t("configSave"))
    )
  );
}
function TransportToggle(props) {
  const { createElement: h } = import_react.default;
  const { t, transportMode, api, onModeChange } = props;
  const [busy, setBusy] = import_react.default.useState(false);
  const [error, setError] = import_react.default.useState(null);
  const [saved, setSaved] = import_react.default.useState(false);
  const save = async (mode) => {
    if (mode === transportMode) return;
    setBusy(true);
    setError(null);
    setSaved(false);
    const result = await api.setTransport({ mode });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    if (!result.value.ok) {
      setError(result.value.error);
      return;
    }
    setSaved(true);
    onModeChange(mode);
  };
  return h(
    "div",
    { style: { display: "flex", alignItems: "center", gap: 10, fontSize: 13 } },
    h("span", { style: { color: "var(--dsw-alias-label-secondary)" } }, t("transportMode")),
    h("button", {
      type: "button",
      style: transportMode === "headless" ? { ...buttonStyle, background: "var(--dsw-alias-action-primary)", color: "var(--dsw-alias-label-inverse, #fff)", borderColor: "var(--dsw-alias-action-primary)" } : buttonStyle,
      disabled: busy,
      onClick: () => void save("headless")
    }, t("transportHeadless")),
    h("button", {
      type: "button",
      style: transportMode === "acp" ? { ...buttonStyle, background: "var(--dsw-alias-action-primary)", color: "var(--dsw-alias-label-inverse, #fff)", borderColor: "var(--dsw-alias-action-primary)" } : buttonStyle,
      disabled: busy,
      onClick: () => void save("acp")
    }, t("transportAcp")),
    busy ? h("span", { style: mutedStyle }, t("transportSaving")) : null,
    error !== null ? h("span", { style: errorStyle }, error) : null,
    saved && !busy ? h("span", { style: mutedStyle }, t("transportSaved")) : null
  );
}
function QuotaSummary(props) {
  const { createElement: h } = import_react.default;
  const { t, quota, api, onConfigSaved } = props;
  const [thresholdDraft, setThresholdDraft] = import_react.default.useState(String(quota.thresholdPercent));
  const [enabledDraft, setEnabledDraft] = import_react.default.useState(quota.enabled);
  const [busy, setBusy] = import_react.default.useState(false);
  const [error, setError] = import_react.default.useState(null);
  const [saved, setSaved] = import_react.default.useState(false);
  const selfSaveRef = import_react.default.useRef(false);
  import_react.default.useEffect(() => {
    setThresholdDraft(String(quota.thresholdPercent));
    setEnabledDraft(quota.enabled);
    setError(null);
    if (selfSaveRef.current) {
      selfSaveRef.current = false;
    } else {
      setSaved(false);
    }
  }, [quota.thresholdPercent, quota.enabled]);
  const save = async () => {
    const threshold = Number(thresholdDraft);
    if (!Number.isFinite(threshold) || threshold < 0 || threshold > 100) {
      setError(t("quotaThresholdInvalid"));
      return;
    }
    setBusy(true);
    setError(null);
    setSaved(false);
    selfSaveRef.current = true;
    const result = await api.setQuotaConfig({ enabled: enabledDraft, thresholdPercent: threshold });
    setBusy(false);
    if (!result.ok) {
      selfSaveRef.current = false;
      setError(result.error);
      return;
    }
    if (result.value.ok) {
      setSaved(true);
      onConfigSaved();
    } else {
      selfSaveRef.current = false;
      setError(result.value.error);
    }
  };
  if (!quota.enabled) {
    return h("p", { style: mutedStyle }, t("quotaDisabled"));
  }
  const rows = [];
  for (const group of quota.groups) {
    for (const bucket of group.buckets) {
      if (bucket.remainingFraction === null) continue;
      rows.push({
        group: group.name,
        label: bucket.window === "" ? `${group.name} \xB7 ${bucket.name}` : `${group.name} \xB7 ${bucket.window}`,
        // Normalize to 4 decimal places to absorb IEEE-754 representation
        // error: (1 - 0.8) * 100 yields 19.999999999999996 in binary64,
        // which would render 20% usage as 19.9% and miss an inclusive
        // 20% threshold breach. Mirrors host/quota.ts quotaUsages().
        usedPercent: Math.round((1 - bucket.remainingFraction) * 1e6) / 1e4,
        resetTime: bucket.resetTime
      });
    }
  }
  return h(
    "div",
    { style: quotaBoxStyle },
    h("p", { style: helpStyle }, t("quotaThreshold"), ` (${String(quota.thresholdPercent)}%)`),
    h(
      "div",
      { style: quotaEditStyle },
      h(
        "label",
        { style: checkboxLabelStyle },
        h("input", {
          type: "checkbox",
          style: checkboxStyle,
          checked: enabledDraft,
          disabled: busy,
          onChange: (event) => {
            setEnabledDraft(event.target.checked);
            setSaved(false);
          }
        }),
        t("quotaEditEnable")
      ),
      h(
        "label",
        { style: inlineLabelStyle },
        t("quotaEditThreshold"),
        h("input", {
          style: inlineInputStyle,
          type: "number",
          min: 0,
          max: 100,
          step: 1,
          value: thresholdDraft,
          disabled: busy || !enabledDraft,
          onChange: (event) => {
            setThresholdDraft(event.target.value);
            setSaved(false);
          }
        })
      ),
      h("button", { type: "button", style: buttonStyle, disabled: busy, onClick: () => void save() }, busy ? t("quotaSaving") : t("quotaSave"))
    ),
    error !== null ? h("p", { style: errorStyle }, error) : null,
    saved ? h("p", { style: mutedStyle }, t("quotaSaved")) : null,
    rows.length === 0 ? h("p", { style: warningStyle }, t("quotaError"), quota.error !== null ? `: ${quota.error}` : "") : h(
      "ul",
      { style: quotaListStyle },
      rows.map((row, index) => {
        const breach = row.usedPercent >= quota.thresholdPercent;
        return h(
          "li",
          { key: `${row.group}-${index}`, style: quotaRowStyle },
          h(
            "span",
            { style: breach ? quotaBreachStyle : quotaOkStyle },
            `${row.label}: ${Math.round(row.usedPercent * 10) / 10}% used`
          ),
          row.resetTime !== null ? h("span", { style: helpStyle }, `reset ${row.resetTime}`) : null
        );
      })
    ),
    quota.error !== null ? h("p", { style: warningStyle }, t("quotaError"), ": ", quota.error) : null
  );
}
function UseCaseForm(props) {
  const { createElement: h } = import_react.default;
  const { t, initial, families, onSave, onCancel } = props;
  const [name, setName] = import_react.default.useState(initial?.name ?? "");
  const [description, setDescription] = import_react.default.useState(initial?.description ?? "");
  const [keywords, setKeywords] = import_react.default.useState((initial?.keywords ?? []).join(", "));
  const [model, setModel] = import_react.default.useState(initial?.model ?? "");
  const [effort, setEffort] = import_react.default.useState(initial?.effort ?? "");
  const [mode, setMode] = import_react.default.useState(initial?.mode ?? "");
  const [sandbox, setSandbox] = import_react.default.useState(initial?.sandbox ?? false);
  const [permissionPreset, setPermissionPreset] = import_react.default.useState(initial?.permissionPreset ?? "");
  const [busy, setBusy] = import_react.default.useState(false);
  const [error, setError] = import_react.default.useState(null);
  const selected = families.find((family) => family.id === model);
  const effortOptions = selected === void 0 ? [] : selected.tiers.length > 0 ? selected.tiers.map((tier) => tier.tier) : [];
  const effortUnsupported = selected !== void 0 && selected.tiers.length === 0;
  const changeModel = (value) => {
    setModel(value);
    const family = families.find((item) => item.id === value);
    if (family !== void 0 && family.tiers.length === 0) setEffort("");
    else if (effort !== "" && family !== void 0 && !family.tiers.some((tier) => tier.tier === effort)) setEffort(family.tiers[0]?.tier ?? "");
  };
  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const parsedKeywords = keywords.split(",").map((word) => word.trim()).filter((word) => word !== "");
    const result = await onSave({ name, description, keywords: parsedKeywords, model, effort: effortUnsupported ? "" : effort, mode, sandbox, permissionPreset }, initial?.id);
    setBusy(false);
    if (!result.ok) setError(t("saveError"));
  };
  return h(
    "form",
    { style: formStyle, onSubmit: submit },
    h(
      "label",
      { style: labelStyle },
      t("name"),
      h("input", { style: inputStyle, value: name, onChange: (event) => setName(event.target.value), required: true })
    ),
    h(
      "label",
      { style: labelStyle },
      t("description"),
      h("textarea", { style: textareaStyle, value: description, onChange: (event) => setDescription(event.target.value), required: true }),
      h("span", { style: helpStyle }, t("descriptionHelp"))
    ),
    h(
      "label",
      { style: labelStyle },
      t("keywords"),
      h("input", { style: inputStyle, value: keywords, onChange: (event) => setKeywords(event.target.value) }),
      h("span", { style: helpStyle }, t("keywordsHelp"))
    ),
    h(
      "label",
      { style: labelStyle },
      t("model"),
      h(
        "select",
        { style: selectStyle, value: model, onChange: (event) => changeModel(event.target.value) },
        h("option", { value: "" }, t("defaultModel")),
        families.map((family) => h("option", { key: family.id, value: family.id }, family.name))
      )
    ),
    h(
      "label",
      { style: labelStyle },
      t("effort"),
      h(
        "select",
        {
          style: selectStyle,
          value: effortUnsupported ? "" : effort,
          disabled: effortUnsupported || model !== "" && effortOptions.length === 0,
          onChange: (event) => setEffort(event.target.value)
        },
        h("option", { value: "" }, t("defaultEffort")),
        effortOptions.map((level) => h("option", { key: level, value: level }, level))
      ),
      effortUnsupported ? h("span", { style: helpStyle }, t("effortUnsupported")) : null
    ),
    h(
      "label",
      { style: labelStyle },
      t("mode"),
      h(
        "select",
        { style: selectStyle, value: mode, onChange: (event) => setMode(event.target.value) },
        h("option", { value: "" }, t("defaultMode")),
        AGY_MODES.map((m) => h("option", { key: m, value: m }, m))
      )
    ),
    h(
      "label",
      { style: checkboxLabelStyle },
      h("input", { type: "checkbox", style: checkboxStyle, checked: sandbox, onChange: (event) => setSandbox(event.target.checked) }),
      t("sandbox"),
      h("span", { style: helpStyle }, t("sandboxHelp"))
    ),
    h(
      "label",
      { style: labelStyle },
      t("permissionPreset"),
      h(
        "select",
        { style: selectStyle, value: permissionPreset, onChange: (event) => setPermissionPreset(event.target.value) },
        h("option", { value: "" }, t("presetInherit")),
        h("option", { value: "off" }, t("presetOff")),
        h("option", { value: "workspace-readonly" }, t("presetReadonly")),
        h("option", { value: "workspace-git" }, t("presetGit")),
        h("option", { value: "full-auto" }, t("presetFullAuto"))
      ),
      h("span", { style: helpStyle }, t("permissionPresetHelp"))
    ),
    error !== null ? h("p", { style: errorStyle }, error) : null,
    h(
      "div",
      { style: formActionsStyle },
      h("button", { type: "submit", style: buttonStyle, disabled: busy }, t("save")),
      h("button", { type: "button", style: buttonStyle, onClick: onCancel }, t("cancel"))
    )
  );
}
var panelStyle = { display: "flex", flexDirection: "column", gap: 16, padding: 24, maxWidth: 860, margin: "0 auto", color: "var(--dsw-alias-label-primary)", overflowY: "auto", height: "100%", boxSizing: "border-box", maxHeight: "calc(100vh - 48px)" };
var headerStyle = { display: "flex", flexDirection: "column", gap: 6 };
var titleStyle = { margin: 0, fontSize: 20, fontWeight: 600 };
var subtitleStyle = { margin: 0, fontSize: 13, color: "var(--dsw-alias-label-secondary)" };
var listStyle = { display: "flex", flexDirection: "column", gap: 8, margin: 0, padding: 0, listStyle: "none" };
var itemStyle = { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, padding: "10px 12px", border: "0.5px solid var(--dsw-alias-border-l3)", borderRadius: 8 };
var itemMainStyle = { display: "flex", flexDirection: "column", gap: 2, minWidth: 0 };
var itemActionsStyle = { display: "flex", gap: 6, flexShrink: 0 };
var metaStyle = { fontSize: 12, color: "var(--dsw-alias-label-tertiary)" };
var mutedStyle = { color: "var(--dsw-alias-label-secondary)", fontSize: 13 };
var errorStyle = { color: "var(--dsw-alias-state-error-primary)", fontSize: 13 };
var warningStyle = { color: "var(--dsw-alias-state-warning-primary, #b45309)", fontSize: 13, padding: "6px 10px", borderRadius: 6, background: "var(--dsw-alias-bg-secondary, rgba(180,83,9,0.08))" };
var buttonStyle = { padding: "5px 12px", fontSize: 13, borderRadius: 6, border: "0.5px solid var(--dsw-alias-border-l3)", background: "var(--dsw-alias-bg-base)", color: "var(--dsw-alias-label-primary)", cursor: "pointer" };
var dangerButtonStyle = { ...buttonStyle, color: "var(--dsw-alias-state-error-primary)" };
var formStyle = { display: "flex", flexDirection: "column", gap: 12, padding: 16, border: "0.5px solid var(--dsw-alias-border-l3)", borderRadius: 8 };
var labelStyle = { display: "flex", flexDirection: "column", gap: 4, fontSize: 13, color: "var(--dsw-alias-label-secondary)" };
var inputStyle = { padding: "6px 8px", fontSize: 13, borderRadius: 6, border: "0.5px solid var(--dsw-alias-border-l3)", background: "var(--dsw-alias-bg-base)", color: "var(--dsw-alias-label-primary)" };
var textareaStyle = { ...inputStyle, minHeight: 64, resize: "vertical" };
var selectStyle = { ...inputStyle };
var helpStyle = { fontSize: 12, color: "var(--dsw-alias-label-tertiary)" };
var checkboxLabelStyle = { display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: "var(--dsw-alias-label-secondary)" };
var checkboxStyle = { width: 16, height: 16, accentColor: "var(--dsw-alias-action-primary)" };
var formActionsStyle = { display: "flex", gap: 8 };
var quotaBoxStyle = { display: "flex", flexDirection: "column", gap: 6, padding: "10px 12px", border: "0.5px solid var(--dsw-alias-border-l3)", borderRadius: 8 };
var quotaListStyle = { display: "flex", flexDirection: "column", gap: 4, margin: 0, padding: 0, listStyle: "none" };
var quotaRowStyle = { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, fontSize: 13 };
var quotaOkStyle = { color: "var(--dsw-alias-label-primary)" };
var quotaBreachStyle = { color: "var(--dsw-alias-state-warning-primary, #b45309)", fontWeight: 600 };
var quotaEditStyle = { display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap", padding: "4px 0" };
var inlineLabelStyle = { display: "flex", alignItems: "center", gap: 6, fontSize: 13, color: "var(--dsw-alias-label-secondary)" };
var inlineInputStyle = { width: 64, padding: "4px 6px", fontSize: 13, borderRadius: 6, border: "0.5px solid var(--dsw-alias-border-l3)", background: "var(--dsw-alias-bg-base)", color: "var(--dsw-alias-label-primary)" };
var acpBadgeStyle = { display: "inline-flex", alignItems: "center", gap: 6, padding: "4px 10px", borderRadius: 6, background: "var(--dsw-alias-bg-tertiary, rgba(59,130,246,0.1))", color: "var(--dsw-alias-label-secondary)", fontSize: 12, border: "0.5px solid var(--dsw-alias-border-l2, rgba(59,130,246,0.3))" };
var headlessBadgeStyle = { display: "inline-flex", alignItems: "center", gap: 6, padding: "4px 10px", borderRadius: 6, background: "var(--dsw-alias-bg-tertiary, rgba(34,197,94,0.1))", color: "var(--dsw-alias-label-secondary)", fontSize: 12, border: "0.5px solid var(--dsw-alias-border-l2, rgba(34,197,94,0.3))" };
var mirrorCardStyle = { border: "0.5px solid var(--dsw-alias-border-l3)", borderRadius: 8, overflow: "hidden" };
var mirrorHeaderStyle = { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, width: "100%", padding: "10px 12px", border: "none", background: "var(--dsw-alias-bg-base)", color: "var(--dsw-alias-label-primary)", cursor: "pointer", textAlign: "left" };
var mirrorHeaderMainStyle = { display: "flex", flexDirection: "column", gap: 2, minWidth: 0 };
var mirrorTitleStyle = { fontSize: 14, fontWeight: 600 };
var mirrorStepsStyle = { display: "flex", flexDirection: "column", gap: 6, padding: "8px 12px 12px", borderTop: "0.5px solid var(--dsw-alias-border-l3)", background: "var(--dsw-alias-bg-secondary, rgba(0,0,0,0.02))" };
var mirrorStepStyle = { display: "flex", alignItems: "baseline", gap: 8, fontSize: 13 };
var mirrorStepKindStyle = { flexShrink: 0, fontSize: 11, fontWeight: 600, textTransform: "uppercase", letterSpacing: 0.4, color: "var(--dsw-alias-label-tertiary)", minWidth: 52 };
var mirrorStepNameStyle = { flexShrink: 0, fontSize: 12, fontWeight: 600, color: "var(--dsw-alias-label-primary)" };
var mirrorStepTextStyle = { minWidth: 0, whiteSpace: "pre-wrap", wordBreak: "break-word", color: "var(--dsw-alias-label-secondary)" };
var mirrorStepErrorTextStyle = { ...mirrorStepTextStyle, color: "var(--dsw-alias-state-error-primary)" };
function mirrorStatusStyle(status) {
  const base = { flexShrink: 0, fontSize: 12, fontWeight: 600 };
  switch (status) {
    case "completed":
      return { ...base, color: "var(--dsw-alias-state-success-primary, #16a34a)" };
    case "aborted":
      return { ...base, color: "var(--dsw-alias-state-warning-primary, #b45309)" };
    case "error":
      return { ...base, color: "var(--dsw-alias-state-error-primary)" };
    default:
      return { ...base, color: "var(--dsw-alias-label-tertiary)" };
  }
}
function DelegationFooterButton(props) {
  const { createElement: h } = import_react.default;
  const t = props.t ?? ((key) => key);
  const api = props;
  const [open, setOpen] = import_react.default.useState(false);
  const [state, setState] = import_react.default.useState({ status: "loading", runs: [] });
  const [expandedId, setExpandedId] = import_react.default.useState(null);
  const [expandedSteps, setExpandedSteps] = import_react.default.useState(/* @__PURE__ */ new Set());
  const sessionId = typeof props.sessionId === "string" ? props.sessionId : "";
  const stableApi = import_react.default.useMemo(() => ({
    mirrorsForSession: (id) => api.mirrorsForSession(id)
  }), []);
  const latestSessionRef = import_react.default.useRef(sessionId);
  latestSessionRef.current = sessionId;
  const refresh = import_react.default.useCallback(async () => {
    if (!sessionId) {
      setState({ status: "ready", runs: [] });
      return;
    }
    const requestedSession = sessionId;
    const result = await stableApi.mirrorsForSession(requestedSession);
    if (requestedSession !== latestSessionRef.current) return;
    if (!result.ok) {
      setState({ status: "error", runs: [], error: result.error });
      return;
    }
    setState({ status: "ready", runs: result.value });
  }, [stableApi, sessionId]);
  import_react.default.useEffect(() => {
    if (open) void refresh();
  }, [open, refresh]);
  import_react.default.useEffect(() => {
    if (!open) return;
    const onKey = (event) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);
  import_react.default.useEffect(() => {
    if (!open) return;
    const stopBubble = (event) => {
      event.stopPropagation();
    };
    const wrapper = document.getElementById("antigravity-delegations-wrapper");
    if (wrapper) wrapper.addEventListener("pointerdown", stopBubble);
    return () => wrapper?.removeEventListener("pointerdown", stopBubble);
  }, [open]);
  const statusLabel = (status) => {
    switch (status) {
      case "completed":
        return t("mirrorStatusCompleted");
      case "aborted":
        return t("mirrorStatusAborted");
      case "error":
        return t("mirrorStatusError");
      default:
        return t("mirrorStatusRunning");
    }
  };
  const stepLabel = (kind) => {
    switch (kind) {
      case "prompt":
        return t("mirrorStepPrompt");
      case "tool":
        return t("mirrorStepTool");
      case "result":
        return t("mirrorStepResult");
      case "answer":
        return t("mirrorStepAnswer");
      case "outcome":
        return t("mirrorStepOutcome");
    }
  };
  const footerEntryStyle = {
    display: "flex",
    alignItems: "center",
    gap: 8,
    width: "100%",
    padding: "8px 12px",
    border: "none",
    background: "transparent",
    color: "var(--dsw-alias-label-secondary)",
    cursor: "pointer",
    fontSize: 13,
    textAlign: "left"
  };
  const windowStyle = {
    position: "fixed",
    top: "50%",
    left: "50%",
    transform: "translate(-50%, -50%)",
    zIndex: 1e4,
    width: 520,
    maxHeight: "70vh",
    overflowY: "auto",
    background: "var(--dsw-alias-bg-base)",
    border: "0.5px solid var(--dsw-alias-border-l3)",
    borderRadius: 12,
    boxShadow: "0 8px 32px rgba(0,0,0,0.25)",
    display: "flex",
    flexDirection: "column",
    padding: 16,
    gap: 12
  };
  const overlayStyle = {
    position: "fixed",
    inset: 0,
    zIndex: 9999,
    background: "rgba(0,0,0,0.3)"
  };
  return h(
    import_react.default.Fragment,
    null,
    h("button", {
      type: "button",
      style: footerEntryStyle,
      onClick: () => {
        setOpen(true);
      }
    }, t("delegations")),
    // Portal the modal into document.body (React keeps the event bubbling
    // through this component's tree, so onClose/refresh handlers still work,
    // but the DOM never passes through the footer slot's clipped subtree).
    // The wrapper div contains BOTH the backdrop and the window, so the
    // pointerdown bubble handler on the wrapper stops propagation for all
    // modal interactions (including clicks inside the window itself).
    open ? (0, import_react_dom.createPortal)(h(
      "div",
      {
        id: "antigravity-delegations-wrapper",
        style: { position: "fixed", inset: 0, zIndex: 9999 }
      },
      h("div", { id: "antigravity-delegations-overlay", style: overlayStyle }),
      h(
        "div",
        { style: windowStyle },
        h(
          "div",
          { style: { display: "flex", justifyContent: "space-between", alignItems: "center" } },
          h("strong", { style: { fontSize: 15 } }, t("delegations")),
          h("button", {
            type: "button",
            style: { ...buttonStyle, padding: "3px 8px", fontSize: 12 },
            onClick: () => setOpen(false)
          }, t("delegationsClose"))
        ),
        state.status === "loading" ? h("p", { style: mutedStyle }, t("mirrorsLoading")) : state.status === "error" ? h("p", { style: errorStyle }, state.error ?? t("loadError")) : state.runs.length === 0 ? h("p", { style: mutedStyle }, t("delegationsEmpty")) : h(
          "div",
          { style: { display: "flex", flexDirection: "column", gap: 8 } },
          state.runs.map((run) => h(
            "div",
            { key: run.sessionId, style: mirrorCardStyle },
            h(
              "button",
              {
                type: "button",
                style: mirrorHeaderStyle,
                onClick: () => setExpandedId(expandedId === run.sessionId ? null : run.sessionId)
              },
              h(
                "div",
                { style: mirrorHeaderMainStyle },
                h("strong", { style: mirrorTitleStyle }, run.label ?? run.sessionId.slice(0, 8)),
                h(
                  "div",
                  { style: metaStyle },
                  `${new Date(run.createdAt).toLocaleString()}`,
                  run.model !== void 0 ? ` \xB7 ${run.model}` : ""
                )
              ),
              // Status badge lives in the header row, right-aligned.
              h("span", { style: mirrorStatusStyle(run.status) }, statusLabel(run.status))
            ),
            expandedId === run.sessionId ? h(
              "div",
              { style: mirrorStepsStyle },
              run.steps.length === 0 ? h("p", { style: mutedStyle }, "\u2014") : run.steps.map((step) => {
                const isLong = (step.text?.length ?? 0) > 300;
                const stepKey = `${run.sessionId}:${step.index}`;
                const isExpanded = expandedSteps.has(stepKey);
                const displayText = isLong && !isExpanded ? step.text.slice(0, 300) + "\u2026" : step.text;
                return h(
                  "div",
                  { key: step.index, style: mirrorStepStyle },
                  h("span", { style: mirrorStepKindStyle }, stepLabel(step.kind)),
                  step.name !== void 0 ? h("span", { style: mirrorStepNameStyle }, step.name) : null,
                  displayText !== void 0 ? h("span", {
                    style: step.isError === true ? mirrorStepErrorTextStyle : mirrorStepTextStyle
                  }, displayText) : null,
                  isLong ? h("button", {
                    type: "button",
                    style: { ...buttonStyle, padding: "2px 6px", fontSize: 11, marginLeft: 6, flexShrink: 0 },
                    onClick: () => {
                      const next = new Set(expandedSteps);
                      if (isExpanded) next.delete(stepKey);
                      else next.add(stepKey);
                      setExpandedSteps(next);
                    }
                  }, isExpanded ? "collapse" : "expand") : null
                );
              })
            ) : null
          ))
        ),
        h(
          "div",
          { style: { display: "flex", justifyContent: "flex-end", paddingTop: 4 } },
          h("button", {
            type: "button",
            style: { ...buttonStyle, padding: "4px 10px", fontSize: 12 },
            onClick: () => void refresh()
          }, t("delegationsRefresh"))
        )
      )
    ), document.body) : null
  );
}

return module.exports}});

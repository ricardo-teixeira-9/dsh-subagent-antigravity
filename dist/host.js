var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __knownSymbol = (name, symbol) => (symbol = Symbol[name]) ? symbol : Symbol.for("Symbol." + name);
var __typeError = (msg) => {
  throw TypeError(msg);
};
var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });
var __decoratorStart = (base) => [, , , __create(base?.[__knownSymbol("metadata")] ?? null)];
var __decoratorStrings = ["class", "method", "getter", "setter", "accessor", "field", "value", "get", "set"];
var __expectFn = (fn) => fn !== void 0 && typeof fn !== "function" ? __typeError("Function expected") : fn;
var __decoratorContext = (kind, name, done, metadata, fns) => ({ kind: __decoratorStrings[kind], name, metadata, addInitializer: (fn) => done._ ? __typeError("Already initialized") : fns.push(__expectFn(fn || null)) });
var __decoratorMetadata = (array, target) => __defNormalProp(target, __knownSymbol("metadata"), array[3]);
var __runInitializers = (array, flags, self, value) => {
  for (var i = 0, fns = array[flags >> 1], n = fns && fns.length; i < n; i++) flags & 1 ? fns[i].call(self) : value = fns[i].call(self, value);
  return value;
};
var __decorateElement = (array, flags, name, decorators, target, extra) => {
  var fn, it, done, ctx, access, k = flags & 7, s = !!(flags & 8), p = !!(flags & 16);
  var j = k > 3 ? array.length + 1 : k ? s ? 1 : 2 : 0, key = __decoratorStrings[k + 5];
  var initializers = k > 3 && (array[j - 1] = []), extraInitializers = array[j] || (array[j] = []);
  var desc = k && (!p && !s && (target = target.prototype), k < 5 && (k > 3 || !p) && __getOwnPropDesc(k < 4 ? target : { get [name]() {
    return __privateGet(this, extra);
  }, set [name](x) {
    return __privateSet(this, extra, x);
  } }, name));
  k ? p && k < 4 && __name(extra, (k > 2 ? "set " : k > 1 ? "get " : "") + name) : __name(target, name);
  for (var i = decorators.length - 1; i >= 0; i--) {
    ctx = __decoratorContext(k, name, done = {}, array[3], extraInitializers);
    if (k) {
      ctx.static = s, ctx.private = p, access = ctx.access = { has: p ? (x) => __privateIn(target, x) : (x) => name in x };
      if (k ^ 3) access.get = p ? (x) => (k ^ 1 ? __privateGet : __privateMethod)(x, target, k ^ 4 ? extra : desc.get) : (x) => x[name];
      if (k > 2) access.set = p ? (x, y) => __privateSet(x, target, y, k ^ 4 ? extra : desc.set) : (x, y) => x[name] = y;
    }
    it = (0, decorators[i])(k ? k < 4 ? p ? extra : desc[key] : k > 4 ? void 0 : { get: desc.get, set: desc.set } : target, ctx), done._ = 1;
    if (k ^ 4 || it === void 0) __expectFn(it) && (k > 4 ? initializers.unshift(it) : k ? p ? extra = it : desc[key] = it : target = it);
    else if (typeof it !== "object" || it === null) __typeError("Object expected");
    else __expectFn(fn = it.get) && (desc.get = fn), __expectFn(fn = it.set) && (desc.set = fn), __expectFn(fn = it.init) && initializers.unshift(fn);
  }
  return k || __decoratorMetadata(array, target), desc && __defProp(target, name, desc), p ? k ^ 4 ? extra : desc : target;
};
var __publicField = (obj, key, value) => __defNormalProp(obj, typeof key !== "symbol" ? key + "" : key, value);
var __accessCheck = (obj, member, msg) => member.has(obj) || __typeError("Cannot " + msg);
var __privateIn = (member, obj) => Object(obj) !== obj ? __typeError('Cannot use the "in" operator on this value') : member.has(obj);
var __privateGet = (obj, member, getter) => (__accessCheck(obj, member, "read from private field"), getter ? getter.call(obj) : member.get(obj));
var __privateSet = (obj, member, value, setter) => (__accessCheck(obj, member, "write to private field"), setter ? setter.call(obj, value) : member.set(obj, value), value);
var __privateMethod = (obj, member, method) => (__accessCheck(obj, member, "access private method"), method);

// host/index.ts
import { randomUUID as randomUUID3 } from "node:crypto";
import { spawn } from "node:child_process";
import { homedir } from "node:os";
import { Service } from "@deepseek-ai/cordis";
import z2 from "@deepseek-ai/schemastery";
import { RemoteError, Remote, TypertRemoteService } from "@deepseek-ai/dsh-typert-protocol";

// host/provider.ts
import { randomUUID } from "node:crypto";
import {
  NO_START_CAPABILITIES,
  assertPositiveFinite,
  assertUsableCwd,
  settleRunResult,
  subprocessRunHandle
} from "@deepseek-ai/dsh-subagent";

// host/matching.ts
var MATCH_THRESHOLD = 0.34;
var STOP_WORDS = /* @__PURE__ */ new Set([
  "the",
  "and",
  "for",
  "with",
  "that",
  "this",
  "from",
  "then",
  "they",
  "their",
  "will",
  "into",
  "your",
  "you",
  "our",
  "out",
  "has",
  "have",
  "are",
  "was",
  "were",
  "been",
  "being",
  "had",
  "does",
  "did",
  "doing",
  "done",
  "can",
  "could",
  "should",
  "would",
  "may",
  "might",
  "must",
  "shall",
  "not",
  "but",
  "all",
  "any",
  "some",
  "one",
  "two",
  "how",
  "what",
  "when",
  "where",
  "which",
  "who",
  "whom",
  "whose",
  "why",
  "please",
  "need",
  "want",
  "like",
  "just",
  "also",
  "very",
  "more",
  "most",
  "much",
  "many",
  "make",
  "made",
  "using",
  "use",
  "used",
  "task",
  "work",
  "code",
  "file",
  "files",
  "project",
  "repo",
  "repository",
  "directory",
  "folder"
]);
function tokenize(text) {
  return text.toLowerCase().split(/[^a-z0-9]+/).filter((token) => token.length >= 3 && !STOP_WORDS.has(token));
}
function scoreUseCase(useCase, taskText, taskTokens) {
  const keywordSet = new Set(taskTokens);
  let score = 0;
  for (const keyword of useCase.keywords) {
    const normalized = keyword.trim().toLowerCase();
    if (normalized === "") continue;
    if (keywordSet.has(normalized)) score += 0.5;
    else if (taskText.includes(normalized)) score += 0.25;
  }
  const descriptionTokens = tokenize(useCase.description);
  if (descriptionTokens.length > 0) {
    const taskSet = new Set(taskTokens);
    let hits = 0;
    for (const token of descriptionTokens) {
      if (taskSet.has(token)) hits += 1;
    }
    score += Math.min(0.6, hits * 0.12);
  }
  return Math.max(0, Math.min(1, score));
}
function matchUseCase(useCases, taskText) {
  const normalized = taskText.toLowerCase();
  const taskTokens = tokenize(normalized);
  if (taskTokens.length === 0) return void 0;
  let best;
  for (const useCase of useCases) {
    const score = scoreUseCase(useCase, normalized, taskTokens);
    if (score < MATCH_THRESHOLD) continue;
    if (best === void 0 || score > best.score) best = { useCase, score };
  }
  return best;
}

// host/presets.ts
var PERMISSION_PRESETS = ["off", "workspace-readonly", "workspace-git", "full-auto"];
function buildPresetSettings(preset, workspace) {
  if (preset === "off") return void 0;
  const trimmed = workspace.trim();
  if (trimmed === "") {
    throw new Error("permissionPreset workspace must be a non-empty absolute path");
  }
  const isPosixAbs = trimmed.startsWith("/");
  const isWindowsAbs = /^[A-Za-z]:[\\/]/.test(trimmed);
  if (!isPosixAbs && !isWindowsAbs) {
    throw new Error(`permissionPreset workspace must be an absolute path (got ${JSON.stringify(workspace)})`);
  }
  let ws = trimmed.replace(/[/\\]+$/, "");
  if (ws === "" || /^[A-Za-z]:$/.test(ws)) {
    ws = trimmed;
  }
  const wsEscaped = ws.replace(/\\/g, "\\\\").replace(/\)/g, "\\)");
  switch (preset) {
    case "workspace-readonly":
      return {
        toolPermission: "always-proceed",
        permissions: {
          allow: [`read_file(${wsEscaped})`],
          // SECURITY: deny all writes and all shell commands. Without these,
          // `always-proceed` would auto-approve write_file and command tools.
          deny: ["write_file(*)", "command(*)"]
        }
      };
    case "workspace-git":
      return {
        toolPermission: "always-proceed",
        permissions: {
          allow: [
            `read_file(${wsEscaped})`,
            "command(git)"
          ],
          // SECURITY: `always-proceed` auto-approves ALL tool confirmations,
          // so `permissions.deny` is the ONLY enforcement boundary. Deny all
          // file writes. NOTE: agy 1.5.29 deny rules take precedence over
          // allow rules, so adding `command(*)` to deny would block git too
          // (verified empirically). This preset is therefore NOT a git-only
          // sandbox: all shell commands pass under always-proceed. Use `off`
          // or `workspace-readonly` when strict command restriction is needed.
          deny: ["write_file(*)"]
        }
      };
    case "full-auto":
      return {
        toolPermission: "always-proceed",
        permissions: {
          allow: [
            `read_file(${wsEscaped})`,
            `write_file(${wsEscaped})`,
            "command(*)"
          ]
        }
      };
    default: {
      const _exhaustive = preset;
      throw new Error(`unknown permission preset: ${String(_exhaustive)}`);
    }
  }
}

// host/provider.ts
var DIAGNOSTIC_LIMIT = 4096;
function formatDuration(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return "0";
  return `${ms}ms`;
}
function clip(text) {
  if (text.length <= DIAGNOSTIC_LIMIT) return text;
  return text.slice(0, DIAGNOSTIC_LIMIT) + "\n[truncated]";
}
function parseEnvelope(stdout) {
  const text = String(stdout ?? "").trim();
  if (text === "") return { ok: false, error: "agy produced no output" };
  const start = text.search(/[{[]/);
  if (start < 0) return { ok: false, error: `agy produced no JSON envelope: ${clip(text.slice(0, 400))}` };
  let envelope;
  try {
    envelope = JSON.parse(text.slice(start));
  } catch {
    return { ok: false, error: `agy output is not valid JSON: ${clip(text.slice(start, start + 400))}` };
  }
  if (envelope === null || typeof envelope !== "object" || Array.isArray(envelope)) {
    return { ok: false, error: "agy envelope is not a JSON object" };
  }
  return { ok: true, envelope };
}
function responseText(envelope) {
  const response = envelope.response;
  if (typeof response === "string") return response;
  if (Array.isArray(response)) {
    return response.map((block) => block !== null && typeof block === "object" && typeof block.text === "string" ? block.text : "").join("");
  }
  return "";
}
function jetskiDenial(stderr) {
  return /jetski:/.test(stderr) || /auto-denied/.test(stderr) ? clip(stderr.slice(0, 2e3)) : void 0;
}
var AntigravityProvider = class {
  constructor(deps, config, permissionPreset = () => "off") {
    this.deps = deps;
    this.config = config;
    this.permissionPreset = permissionPreset;
    this.name = config.providerName;
  }
  name;
  capabilities = NO_START_CAPABILITIES;
  inheritsParentContext = false;
  promptText(blocks) {
    const parts = [];
    for (const block of blocks ?? []) {
      if (block === null || typeof block !== "object") continue;
      const record = block;
      if (record.type === "text" && typeof record.text === "string") parts.push(record.text);
      else if (typeof record.type === "string") parts.push(`[non-text content: ${record.type}]`);
    }
    return parts.join("\n").trim();
  }
  /**
   * Explicit environment for the official binary, merged over the seam's
   * scrubbed base (which keeps PATH, HOME, user dirs, and proxy vars and drops
   * DSH_* plus anything matching /KEY|PASSWORD|SECRET|TOKEN/i). We re-state the
   * non-sensitive user keys and add GEMINI_* config vars (no credential; agy
   * reads credentials only from its own ~/.gemini/antigravity-cli store).
   */
  agyEnv() {
    const keys = [
      "SystemRoot",
      "SystemDrive",
      "windir",
      "COMSPEC",
      "ComSpec",
      "PATHEXT",
      "PATH",
      "USERPROFILE",
      "HOME",
      "HOMEDRIVE",
      "HOMEPATH",
      "USERNAME",
      "USER",
      "LOCALAPPDATA",
      "APPDATA",
      "TEMP",
      "TMP",
      "TMPDIR",
      "HTTP_PROXY",
      "HTTPS_PROXY",
      "http_proxy",
      "https_proxy",
      "ALL_PROXY",
      "all_proxy",
      "NO_PROXY",
      "no_proxy"
    ];
    const env = {};
    const source = process.env;
    for (const key of keys) {
      const value = source[key];
      if (value !== void 0 && value !== "") env[key] = value;
    }
    for (const [key, value] of Object.entries(source)) {
      if (key.startsWith("GEMINI_") && value !== void 0 && value !== "" && !/KEY|PASSWORD|SECRET|TOKEN/i.test(key)) env[key] = value;
    }
    return env;
  }
  /** Resolve the model/effort/mode/sandbox/preset route for one delegation: use-case match wins; else config defaults. */
  route(request) {
    const taskText = [request.label ?? "", this.promptText(request.prompt)].filter((part) => part !== "").join("\n");
    const match = matchUseCase(this.deps.useCases(), taskText);
    if (match !== void 0) {
      return {
        model: match.useCase.model,
        effort: match.useCase.effort,
        mode: match.useCase.mode || this.config.mode,
        sandbox: match.useCase.sandbox,
        permissionPreset: match.useCase.permissionPreset || this.permissionPreset()
      };
    }
    return { model: this.config.model, effort: this.config.effort, mode: this.config.mode, sandbox: false, permissionPreset: this.permissionPreset() };
  }
  async start(request) {
    const cwd = assertUsableCwd("subagent-antigravity", "child working directory", request.cwd);
    assertPositiveFinite("subagent-antigravity", "graceMs", this.config.graceMs);
    if (this.config.printTimeoutMs < 0) {
      throw new Error("subagent-antigravity: printTimeoutMs must be >= 0 (0 waits indefinitely)");
    }
    const prompt = this.promptText(request.prompt);
    if (prompt === "") {
      throw new Error("subagent-antigravity: the delegation prompt is empty");
    }
    if (this.deps.quotaGate !== void 0) {
      await this.deps.quotaGate.ensure({
        agent: request.parent,
        signal: request.signal,
        ...request.label === void 0 ? {} : { label: request.label },
        prompt
      });
    }
    const executable = await this.deps.subprocess.resolveExecutable(this.config.command, void 0, request.signal);
    const { model, effort, mode, sandbox, permissionPreset } = this.route(request);
    const argv = [
      executable,
      "-p",
      prompt,
      "--output-format",
      "json",
      "--print-timeout",
      formatDuration(this.config.printTimeoutMs)
    ];
    if (mode !== void 0 && mode !== "") argv.push("--mode", mode);
    if (model !== void 0 && model !== "") argv.push("--model", model);
    if (effort !== void 0 && effort !== "") argv.push("--effort", effort);
    if (sandbox) argv.push("--sandbox");
    const rawPreset = permissionPreset || this.permissionPreset();
    const preset = PERMISSION_PRESETS.includes(rawPreset) ? rawPreset : "off";
    const presetSettings = buildPresetSettings(preset, cwd);
    if (presetSettings !== void 0) {
      argv.push("--settings", JSON.stringify(presetSettings));
    }
    argv.push(...this.config.extraArgs);
    const handle = this.deps.subprocess.spawn({
      argv,
      cwd,
      env: this.agyEnv(),
      stdio: {
        stdin: "ignore",
        stdout: { maxBytes: this.config.maxOutputBytes },
        stderr: { maxBytes: 64 * 1024 }
      },
      graceMs: this.config.graceMs,
      signal: request.signal
    });
    let cancelled = false;
    const onAbort = () => {
      cancelled = true;
      handle.terminate();
    };
    request.signal.addEventListener("abort", onAbort);
    const stderrTail = () => {
      try {
        return handle.collected.stderr?.readFrom(0).text ?? "";
      } catch {
        return "";
      }
    };
    const attempt = async () => {
      const outcome = await handle.done;
      if (cancelled || request.signal.aborted) {
        return { output: [], stopReason: "aborted" };
      }
      const collected = handle.collected.stdout?.readFrom(0);
      const stdout = collected?.text ?? "";
      const stderr = stderrTail();
      const denial = jetskiDenial(stderr);
      if (denial !== void 0) {
        return {
          output: [],
          stopReason: "error",
          diagnostic: 'Antigravity headless auto-denied a tool it needed (shell commands are soft-denied by default). Add scoped allow-rules under permissions.allow in ~/.gemini/antigravity-cli/settings.json (e.g. "command(git)"), set a per-use-case permission preset (workspace-readonly, workspace-git, full-auto), or switch to ACP transport which handles permissions through the plugin. stderr: ' + denial
        };
      }
      const parsed = parseEnvelope(stdout);
      if (!parsed.ok) {
        return {
          output: [],
          stopReason: "error",
          diagnostic: `${parsed.error}; agy exit code ${outcome.exitCode ?? "null"}${outcome.signal === null ? "" : ` (signal ${outcome.signal})`}. stderr tail: ${clip(stderr.slice(-2e3))}`
        };
      }
      const envelope = parsed.envelope;
      const status = envelope.status;
      const response = responseText(envelope);
      const blocks = response === "" ? [] : [{ type: "text", text: response }];
      if (status === "SUCCESS") {
        return { output: blocks, stopReason: "completed" };
      }
      return {
        output: blocks,
        stopReason: "error",
        diagnostic: `agy reported status "${typeof status === "string" ? clip(status) : String(status)}". stderr tail: ${clip(stderr.slice(-2e3))}`
      };
    };
    const result = settleRunResult({
      attempt,
      collectOutput: () => [],
      collectDiagnostic: stderrTail,
      cancelled: () => cancelled,
      signal: request.signal,
      onAbort
    });
    return subprocessRunHandle({
      id: randomUUID(),
      result,
      signal: request.signal,
      onAbort,
      requestCancel: () => {
        cancelled = true;
        handle.terminate();
      },
      teardown: async () => {
        await handle.waitForExit();
      }
    });
  }
};

// host/acp-provider.ts
import { randomUUID as randomUUID2 } from "node:crypto";
import {
  NO_START_CAPABILITIES as NO_START_CAPABILITIES2,
  assertPositiveFinite as assertPositiveFinite2,
  assertUsableCwd as assertUsableCwd2,
  settleRunResult as settleRunResult2,
  subprocessRunHandle as subprocessRunHandle2
} from "@deepseek-ai/dsh-subagent";

// host/mirror.ts
import { createUserMessage, createAssistantMessage, createToolResultMessage } from "@deepseek-ai/dsh-llm";
import { SUBAGENT_DESCRIPTOR_VERSION } from "@deepseek-ai/dsh-subagent";
var MAX_MIRROR_CHARS = 16 * 1024 * 1024;
var SessionMirror = class {
  turns = /* @__PURE__ */ new Map();
  sessions;
  logger;
  sessionData;
  effect;
  /** Optional live-change seam: called with the parent session id whenever a
   *  mirror run observably changes (open success, an appended step, run
   *  close). Wired by the host service to the mirror-events bus behind the
   *  `mirrorEvents` Remote stream, so client side cards update live. Never
   *  fails the delegation: a throwing listener is contained here. */
  onChange;
  constructor(sessions, logger, sessionData, effect, onChange) {
    this.sessions = sessions;
    this.logger = logger;
    this.sessionData = sessionData;
    this.effect = effect;
    this.onChange = onChange;
  }
  /** Wake the change subscribers; best-effort, never throws. */
  notifyChange(parentSessionId) {
    if (this.onChange === void 0) return;
    try {
      this.onChange(parentSessionId);
    } catch {
    }
  }
  /**
   * Create the mirror child session and open its first turn. Must be called
   * after the runtime has published the external catalog row (so the run id is
   * already taken and a same-id session would collide); the caller schedules
   * this on a later macrotask for that reason.
   *
   * The session is constructed through the DSH 0.3 data layer:
   * `sessionData.create` builds the header and the writable data (the mounted
   * persistence backend owns the write handle and stores the events),
   * `sessions.prepare` builds the unentered Session, `data.flush()` stores the
   * pre-publication prefix, and the enter/announce lifecycle runs as a
   * fiber-owned effect whose disposer detaches the session and closes the data
   * at fiber teardown.
   *
   * @param runId - the runtime run id; doubles as the mirror session id.
   * @param opts - parent linkage, working directory, display label, model.
   * @returns true when a mirror was created and is ready to receive updates.
   */
  async open(runId, opts) {
    let data;
    let session;
    try {
      data = await this.sessionData.create(runId, {
        cwd: opts.cwd,
        parentSession: opts.parentSessionId,
        // origin:'subagent' makes the subagents tab list the mirror as a
        // child of the delegating session. The catalog rows for children
        // with a non-continuable mode are read-only ('external'), which is
        // the desired behavior: inspect via the plugin's delegation window.
        origin: "subagent"
      });
      session = this.sessions.prepare(data, { mode: "create" });
    } catch (err) {
      if (data !== void 0) {
        try {
          await data.close();
        } catch {
        }
      }
      this.logger.warn(
        `subagent-antigravity-acp: mirror session create failed for run ${runId}: ${err instanceof Error ? err.message : String(err)}`
      );
      return false;
    }
    try {
      await data.flush();
      this.effect(() => {
        const detach = this.sessions.enter(session);
        try {
          this.sessions.announce(session);
        } catch (err) {
          detach();
          throw err;
        }
        return () => {
          detach();
          data.close().catch((err) => {
            this.logger.warn(
              `subagent-antigravity-acp: mirror teardown close failed for run ${runId}: ${err instanceof Error ? err.message : String(err)}`
            );
          });
        };
      }, `subagent-antigravity-acp: mirror ${runId}`);
    } catch (err) {
      try {
        await data.close();
      } catch {
      }
      this.logger.warn(
        `subagent-antigravity-acp: mirror publish failed for run ${runId}: ${err instanceof Error ? err.message : String(err)}`
      );
      return false;
    }
    const turn = {
      session,
      data,
      parentSessionId: String(opts.parentSessionId),
      turn: 1,
      step: 1,
      openToolCalls: /* @__PURE__ */ new Map(),
      anonToolCounter: 0,
      opened: false,
      closed: false,
      text: [],
      reasoning: [],
      mirrorCharCount: 0,
      ...opts.model === "" ? {} : { model: opts.model }
    };
    try {
      session.append("subagent/descriptor", {
        version: SUBAGENT_DESCRIPTOR_VERSION,
        mode: "one-shot",
        provider: "subagent-antigravity-acp",
        ...opts.label === void 0 ? {} : { label: opts.label }
      });
      session.append("turn/start", { turn: 1 });
      session.append("step/start", { turn: 1, step: 1 });
      session.append(
        "user/message",
        createUserMessage({
          content: [{ type: "text", text: opts.prompt }],
          source: { kind: "user" }
        }),
        { surfaceOp: "append" }
      );
      turn.opened = true;
    } catch (err) {
      try {
        await data.close();
      } catch {
      }
      this.logger.warn(
        `subagent-antigravity-acp: mirror open append failed for run ${runId}: ${err instanceof Error ? err.message : String(err)}`
      );
      return false;
    }
    this.turns.set(runId, turn);
    this.notifyChange(turn.parentSessionId);
    return true;
  }
  /** Fold one ACP `session/update` notification into the open mirror turn. */
  update(runId, update) {
    const turn = this.turns.get(runId);
    if (turn === void 0 || turn.closed) return;
    try {
      const appended = this.foldUpdate(turn, update);
      if (appended) this.notifyChange(turn.parentSessionId);
    } catch (err) {
      this.logger.warn(
        `subagent-antigravity-acp: mirror update failed (${update.sessionUpdate}) for run ${runId}: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }
  /**
   * Finalize the assistant message and close the turn. Safe to call once; a
   * second call is a no-op.
   *
   * Releases the write handle so the mirror survives restarts: the handle's
   * close() drains the routed live buffer (the persistence backend writes
   * every appended event live) before releasing the lease. The store entry
   * stays for the process lifetime (the delegation panel lists live mirrors);
   * the publication effect's disposer detaches the session and closes the
   * data again at fiber teardown — idempotent.
   *
   * @param outcome - terminal disposition to record on `turn/end`.
   */
  async close(runId, outcome) {
    const turn = this.turns.get(runId);
    if (turn === void 0 || turn.closed) return;
    turn.closed = true;
    const { session, data } = turn;
    try {
      for (const [, open] of turn.openToolCalls) {
        session.append("tool/result", serializable({
          turn: turn.turn,
          step: turn.step,
          message: createToolResultMessage({
            callId: open.callId,
            content: [{ type: "text", text: "(no result streamed)" }],
            isError: true
          }),
          error: { name: "AcpNoResult", code: "no-result", reason: "tool call closed without a streamed result" }
        }), { surfaceOp: "append" });
      }
      turn.openToolCalls.clear();
      const content = [];
      const reasoning = turn.reasoning.join("").trim();
      if (reasoning !== "") content.push({ type: "reasoning", text: reasoning });
      const text = turn.text.join("");
      if (text !== "") content.push({ type: "text", text });
      if (content.length > 0) {
        session.append("assistant/message", serializable({
          turn: turn.turn,
          step: turn.step,
          message: createAssistantMessage({
            content,
            source: { provider: "antigravity-agy", model: turn.model ?? "agy" }
          }),
          stream: buildStreamRecord(text, reasoning),
          ...turn.usage === void 0 ? {} : { usage: turn.usage }
        }), { surfaceOp: "append" });
      }
      session.append("step/end", { turn: turn.turn, step: turn.step });
      session.append("turn/end", { turn: turn.turn, reason: toTurnEndReason(outcome) });
    } catch (err) {
      this.logger.warn(
        `subagent-antigravity-acp: mirror close failed for run ${runId}: ${err instanceof Error ? err.message : String(err)}`
      );
    } finally {
      try {
        await turn.data.close();
      } catch (err) {
        this.logger.warn(
          `subagent-antigravity-acp: mirror data release failed for run ${runId}: ${err instanceof Error ? err.message : String(err)}`
        );
      }
      this.turns.delete(runId);
      this.notifyChange(turn.parentSessionId);
    }
  }
  /**
   * Fold one update into the turn.
   * @returns true when the fold appended at least one session event (the
   *   folded view changed and subscribers should wake); false for the
   *   silent chunk/telemetry folds.
   */
  foldUpdate(turn, update) {
    const { session } = turn;
    switch (update.sessionUpdate) {
      case "agent_message_chunk": {
        const content = update.content;
        if (content?.text) {
          const remaining = MAX_MIRROR_CHARS - turn.mirrorCharCount;
          if (remaining > 0) {
            const text = content.text.slice(0, remaining);
            turn.text.push(text);
            turn.mirrorCharCount += text.length;
          }
        }
        return false;
      }
      case "agent_thought_chunk": {
        const content = update.content;
        if (content?.text) {
          const remaining = MAX_MIRROR_CHARS - turn.mirrorCharCount;
          if (remaining > 0) {
            const text = content.text.slice(0, remaining);
            turn.reasoning.push(text);
            turn.mirrorCharCount += text.length;
          }
        }
        return false;
      }
      case "tool_call": {
        const call = update;
        const rawId = call.toolCallId ?? `tool-anon-${turn.anonToolCounter++}`;
        const callId = rawId;
        const name = call.name ?? call.title ?? call.kind ?? "tool";
        const event = session.append("tool/call", {
          turn: turn.turn,
          step: turn.step,
          callId,
          name,
          arguments: safeJson(call.rawInput ?? call.args ?? {})
        });
        turn.openToolCalls.set(rawId, { callId, seq: event.seq });
        return true;
      }
      case "tool_call_update": {
        const call = update;
        let rawId;
        if (call.toolCallId !== void 0) {
          rawId = call.toolCallId;
        } else {
          let lastAnon;
          for (const key of turn.openToolCalls.keys()) {
            if (key.startsWith("tool-anon-")) lastAnon = key;
          }
          if (lastAnon === void 0) return false;
          rawId = lastAnon;
        }
        const open = turn.openToolCalls.get(rawId);
        if (open === void 0) return false;
        const status = call.status;
        if (status === void 0) return false;
        const isTerminal = status === "completed" || status === "failed" || status === "error" || status === "cancelled" || status === "canceled";
        if (!isTerminal) {
          return false;
        }
        const isError = status === "failed" || status === "error" || status === "cancelled" || status === "canceled";
        session.append("tool/result", serializable({
          turn: turn.turn,
          step: turn.step,
          message: createToolResultMessage({
            callId: open.callId,
            content: [{ type: "text", text: toolResultText(call) }],
            isError
          }),
          ...isError ? { error: { name: "AcpToolError", code: "tool-failed", reason: `tool status=${status}` } } : {}
        }), { surfaceOp: "append" });
        turn.openToolCalls.delete(rawId);
        return true;
      }
      case "usage_update": {
        return false;
      }
      default:
        return false;
    }
  }
};
function serializable(payload) {
  return JSON.parse(JSON.stringify(payload));
}
function toTurnEndReason(outcome) {
  switch (outcome.kind) {
    case "completed":
      return { kind: "completed" };
    case "aborted":
      return { kind: "aborted", reason: { kind: "user" } };
    case "error":
      return { kind: "error", error: { message: outcome.message, code: outcome.code ?? "acp-error" } };
  }
}
function buildStreamRecord(text, reasoning) {
  const records = [];
  const now = Date.now();
  if (reasoning !== "") {
    records.push({ type: "reasoning-chunks", time0: now, index: 0, dt: [0], texts: [reasoning] });
  }
  if (text !== "") {
    records.push({ type: "text-chunks", time0: now, index: reasoning === "" ? 0 : 1, dt: [0], texts: [text] });
  }
  return records;
}
function safeJson(value) {
  try {
    return JSON.stringify(value ?? {});
  } catch {
    return "{}";
  }
}
function toolResultText(call) {
  const content = call.content;
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    const parts = [];
    for (const block of content) {
      if (typeof block === "string") {
        parts.push(block);
        continue;
      }
      if (block === null || typeof block !== "object") continue;
      const b = block;
      if (typeof b.text === "string") {
        parts.push(b.text);
        continue;
      }
      const inner = b.content;
      if (inner !== null && typeof inner === "object" && typeof inner.text === "string") {
        parts.push(inner.text);
      }
    }
    if (parts.length > 0) return parts.join("\n");
  }
  if (typeof call.rawOutput === "string" && call.rawOutput !== "") return call.rawOutput;
  return `(${call.status ?? "completed"})`;
}

// host/acp-provider.ts
var DIAGNOSTIC_LIMIT2 = 4096;
function clip2(text) {
  const bytes = Buffer.byteLength(text, "utf8");
  if (bytes <= DIAGNOSTIC_LIMIT2) return text;
  const buf = Buffer.from(text, "utf8");
  let end = DIAGNOSTIC_LIMIT2;
  while (end > 0 && (buf[end] & 192) === 128) end--;
  return buf.subarray(0, end).toString("utf8") + "\n[truncated]";
}
var AcpAntigravityProvider = class {
  name;
  capabilities = NO_START_CAPABILITIES2;
  inheritsParentContext = false;
  deps;
  config;
  constructor(deps, config) {
    this.deps = deps;
    this.config = config;
    this.name = config.providerName;
  }
  promptText(blocks) {
    const parts = [];
    for (const block of blocks ?? []) {
      if (block === null || typeof block !== "object") continue;
      const record = block;
      if (record.type === "text" && typeof record.text === "string") parts.push(record.text);
      else if (typeof record.type === "string") parts.push(`[non-text content: ${record.type}]`);
    }
    return parts.join("\n").trim();
  }
  /**
   * Explicit environment for the official binary, merged over the seam's
   * scrubbed base. Same policy as the headless provider.
   */
  agyEnv() {
    const keys = [
      "SystemRoot",
      "SystemDrive",
      "windir",
      "COMSPEC",
      "ComSpec",
      "PATHEXT",
      "PATH",
      "USERPROFILE",
      "HOME",
      "HOMEDRIVE",
      "HOMEPATH",
      "USERNAME",
      "USER",
      "LOCALAPPDATA",
      "APPDATA",
      "TEMP",
      "TMP",
      "TMPDIR",
      "HTTP_PROXY",
      "HTTPS_PROXY",
      "http_proxy",
      "https_proxy",
      "ALL_PROXY",
      "all_proxy",
      "NO_PROXY",
      "no_proxy"
    ];
    const env = {};
    const source = process.env;
    for (const key of keys) {
      const value = source[key];
      if (value !== void 0 && value !== "") env[key] = value;
    }
    for (const [key, value] of Object.entries(source)) {
      if (key.startsWith("GEMINI_") && value !== void 0 && value !== "" && !/KEY|PASSWORD|SECRET|TOKEN/i.test(key)) env[key] = value;
    }
    return env;
  }
  /** Resolve the model/effort/mode/sandbox route for one delegation. */
  route(request) {
    const taskText = [request.label ?? "", this.promptText(request.prompt)].filter((part) => part !== "").join("\n");
    const match = matchUseCase(this.deps.useCases(), taskText);
    if (match !== void 0) {
      return {
        model: match.useCase.model,
        effort: match.useCase.effort,
        mode: match.useCase.mode || this.config.mode,
        sandbox: match.useCase.sandbox
      };
    }
    return { model: this.config.model, effort: this.config.effort, mode: this.config.mode, sandbox: false };
  }
  /** Build the `agy acp` argv for this delegation. Model/effort are NOT
   *  accepted as CLI flags by `agy acp` — they are passed as `session/new`
   *  params instead (see attempt()). */
  buildArgs(sandbox) {
    const args = ["acp", "--stdio"];
    if (sandbox) args.push("--sandbox");
    args.push(...this.config.extraArgs);
    return args;
  }
  async start(request) {
    const cwd = assertUsableCwd2("subagent-antigravity-acp", "child working directory", request.cwd);
    assertPositiveFinite2("subagent-antigravity-acp", "graceMs", this.config.graceMs);
    if (this.config.printTimeoutMs < 0) {
      throw new Error("subagent-antigravity-acp: printTimeoutMs must be >= 0 (0 waits indefinitely)");
    }
    const prompt = this.promptText(request.prompt);
    if (prompt === "") {
      throw new Error("subagent-antigravity-acp: the delegation prompt is empty");
    }
    if (this.deps.quotaGate !== void 0) {
      await this.deps.quotaGate.ensure({
        agent: request.parent,
        signal: request.signal,
        ...request.label === void 0 ? {} : { label: request.label },
        prompt
      });
    }
    const executable = await this.deps.resolveExecutable(this.config.command, void 0, request.signal);
    const { model, effort, sandbox } = this.route(request);
    const args = this.buildArgs(sandbox);
    const resolvePermission = async (req) => {
      const options = req.options ?? [];
      if (options.length === 0) return null;
      const allowOnce = options.find((o) => o.optionId === "allow" || o.kind === "allow_once");
      const allowAlways = options.find((o) => o.optionId === "allow_always" || o.kind === "allow_always");
      const allowAny = allowOnce ?? allowAlways ?? options.find((o) => o.kind?.startsWith("allow") || o.optionId === "allow");
      const mode = this.config.permissionMode();
      if (mode === "auto-deny") return null;
      if (mode !== "auto-allow" && mode !== "ask") return null;
      if (mode === "ask") {
        if (allowOnce === void 0) return null;
        const approval = this.deps.approval?.();
        if (approval === void 0) return null;
        const toolLabel = req.toolCall?.name ?? req.toolCall?.title ?? "unknown tool";
        let outcome;
        try {
          outcome = await approval.request({
            agent: request.parent,
            toolName: `${this.config.providerName}:acp-tool`,
            reason: `Antigravity ACP subagent requests tool permission: ${toolLabel} (task: ${request.label ?? prompt.slice(0, 80)}).`,
            displayReason: {
              en: `The Antigravity subagent wants to run "${toolLabel}". Allow this tool call?`,
              pt: `O subagente Antigravity quer executar "${toolLabel}". Permitir esta chamada de ferramenta?`
            },
            signal: request.signal
          });
        } catch {
          outcome = "unavailable";
        }
        return outcome === "allowed-once" && allowOnce !== void 0 ? { optionId: allowOnce.optionId } : null;
      }
      return allowAny ? { optionId: allowAny.optionId } : null;
    };
    if (request.signal.aborted) {
      const abortResult = settleRunResult2({
        attempt: async () => ({ output: [], stopReason: "aborted" }),
        collectOutput: () => [],
        collectDiagnostic: () => void 0,
        cancelled: () => true,
        signal: request.signal,
        onAbort: () => {
        }
      });
      return subprocessRunHandle2({
        id: randomUUID2(),
        result: abortResult,
        signal: request.signal,
        onAbort: () => {
        },
        requestCancel: () => {
        },
        teardown: async () => {
        }
      });
    }
    const { process: child, client } = this.deps.spawnAcpProcess({
      executable,
      cwd,
      args,
      env: this.agyEnv()
    });
    const runId = randomUUID2();
    const sessionsStore = typeof this.deps.sessions === "function" ? this.deps.sessions() : this.deps.sessions;
    const sessionDataSvc = typeof this.deps.sessionData === "function" ? this.deps.sessionData() : this.deps.sessionData;
    const effectFn = this.deps.effect;
    const mirror = sessionsStore !== void 0 && sessionDataSvc !== void 0 && effectFn !== void 0 ? new SessionMirror(sessionsStore, this.deps.logger, sessionDataSvc, effectFn, this.deps.onChange) : void 0;
    client.setPermissionHandler(async (req) => resolvePermission(req));
    let cancelled = false;
    let abortTimer = null;
    const onAbort = () => {
      cancelled = true;
      client.cancel().catch(() => {
      });
      if (abortTimer === null) {
        abortTimer = setTimeout(() => {
          try {
            child.kill("SIGTERM");
          } catch {
          }
        }, this.config.graceMs);
      }
    };
    request.signal.addEventListener("abort", onAbort);
    const outputChunks = [];
    const toolCalls = [];
    const toolCallsById = /* @__PURE__ */ new Map();
    let lastUsage = null;
    let byteCount = 0;
    let anonCounter = 0;
    let lastAnonId = null;
    const formatToolLine = (call) => {
      const label = call.name ?? call.title ?? call.kind ?? "unknown";
      const status = call.status ?? "pending";
      return { label, status };
    };
    client.onSessionUpdate((update) => {
      mirror?.update(runId, update);
      switch (update.sessionUpdate) {
        case "agent_message_chunk": {
          if (byteCount >= this.config.maxOutputBytes) break;
          const content = update.content;
          if (content?.text) {
            const remaining = this.config.maxOutputBytes - byteCount;
            const buf = Buffer.from(content.text, "utf8");
            let sliceEnd = Math.min(remaining, buf.length);
            while (sliceEnd > 0 && (buf[sliceEnd] & 192) === 128) sliceEnd--;
            const sliced = buf.subarray(0, sliceEnd);
            const text = sliced.toString("utf8");
            outputChunks.push(text);
            byteCount += sliced.length;
          }
          break;
        }
        case "agent_thought_chunk": {
          break;
        }
        case "tool_call":
        case "tool_call_update": {
          const call = update;
          let id;
          if (call.toolCallId !== void 0) {
            id = call.toolCallId;
            lastAnonId = null;
          } else if (update.sessionUpdate === "tool_call") {
            id = `anon-${anonCounter++}`;
            lastAnonId = id;
          } else {
            id = lastAnonId ?? `anon-${anonCounter++}`;
            lastAnonId = id;
          }
          const { label, status } = formatToolLine(call);
          const existing = toolCallsById.get(id);
          const finalLabel = label === "unknown" && existing !== void 0 ? existing.label : label;
          toolCallsById.set(id, { label: finalLabel, status });
          break;
        }
        case "plan": {
          const entries = update.entries;
          if (entries) {
            for (const entry of entries) {
              toolCalls.push(`[plan] ${entry.content ?? "step"} (${entry.status ?? "pending"})`);
            }
          }
          break;
        }
        case "usage_update": {
          lastUsage = update;
          break;
        }
      }
    });
    const attempt = async () => {
      if (cancelled || request.signal.aborted) {
        await mirror?.close(runId, { kind: "aborted" });
        return { output: [], stopReason: "aborted" };
      }
      if (mirror !== void 0) {
        await new Promise((resolve) => setTimeout(resolve, 0));
        if (cancelled || request.signal.aborted) {
          await mirror.close(runId, { kind: "aborted" });
          return { output: [], stopReason: "aborted" };
        }
        await mirror.open(runId, {
          parentSessionId: request.parent.id,
          cwd,
          ...request.label === void 0 ? {} : { label: request.label },
          model,
          prompt
        });
      }
      try {
        if (cancelled || request.signal.aborted) {
          await mirror?.close(runId, { kind: "aborted" });
          return { output: [], stopReason: "aborted" };
        }
        await client.initialize(void 0, { timeoutMs: 1e4 });
        if (cancelled || request.signal.aborted) {
          await mirror?.close(runId, { kind: "aborted" });
          return { output: [], stopReason: "aborted" };
        }
        const session = await client.createSession(cwd, [], {
          ...model === "" ? {} : { model },
          ...effort === "" ? {} : { effort }
        }, { timeoutMs: 3e4 });
        if (cancelled || request.signal.aborted) {
          await mirror?.close(runId, { kind: "aborted" });
          return { output: [], stopReason: "aborted" };
        }
        const turn = await client.prompt(prompt, {
          sessionId: session.sessionId,
          timeoutMs: this.config.printTimeoutMs,
          onUpdate: (update) => {
            void update;
          }
        });
        await client.closeSession(session.sessionId, { timeoutMs: 2e3 }).catch(() => {
        });
        if (cancelled || request.signal.aborted) {
          await mirror?.close(runId, { kind: "aborted" });
          return { output: [], stopReason: "aborted" };
        }
        const cappedText = outputChunks.join("");
        const stopReason = turn.stopReason ?? "end_turn";
        if (stopReason !== "end_turn") {
          await mirror?.close(runId, { kind: "error", message: `ACP turn ended with stopReason=${stopReason}`, code: stopReason });
          return {
            output: [],
            stopReason: "error",
            diagnostic: `ACP turn ended with stopReason=${stopReason}${cappedText === "" ? "" : `: ${clip2(cappedText)}`}`
          };
        }
        const blocks = [];
        if (cappedText !== "") {
          blocks.push({ type: "text", text: cappedText });
        }
        const activityLines = [...[...toolCallsById.values()].map((t) => `[tool ${t.status}] ${t.label}`), ...toolCalls];
        if (activityLines.length > 0) {
          blocks.push({ type: "text", text: "\n--- Tool Activity ---\n" + activityLines.join("\n") });
        }
        if (abortTimer !== null) {
          clearTimeout(abortTimer);
          abortTimer = null;
        }
        request.signal.removeEventListener("abort", onAbort);
        await mirror?.close(runId, { kind: "completed" });
        return { output: blocks, stopReason: "completed" };
      } catch (err) {
        if (cancelled || request.signal.aborted) {
          await mirror?.close(runId, { kind: "aborted" });
          return { output: [], stopReason: "aborted" };
        }
        if (abortTimer !== null) {
          clearTimeout(abortTimer);
          abortTimer = null;
        }
        request.signal.removeEventListener("abort", onAbort);
        await client.close().catch(() => {
        });
        const message = err instanceof Error ? err.message : String(err);
        await mirror?.close(runId, { kind: "error", message, code: "acp-delegation-failed" });
        return {
          output: [],
          stopReason: "error",
          diagnostic: `ACP delegation failed: ${clip2(message)}`
        };
      }
    };
    const result = settleRunResult2({
      attempt,
      collectOutput: () => {
        const blocks = [];
        if (outputChunks.length > 0) {
          blocks.push({ type: "text", text: outputChunks.join("") });
        }
        return blocks;
      },
      collectDiagnostic: () => {
        const activityLines = [...[...toolCallsById.values()].map((t) => `[tool ${t.status}] ${t.label}`), ...toolCalls];
        if (activityLines.length > 0) return activityLines.join("\n");
        if (lastUsage) return `quota: ${lastUsage.used}/${lastUsage.size ?? "?"}`;
        return void 0;
      },
      cancelled: () => cancelled,
      signal: request.signal,
      onAbort
    });
    return subprocessRunHandle2({
      id: runId,
      result,
      signal: request.signal,
      onAbort,
      requestCancel: () => {
        cancelled = true;
        client.cancel().catch(() => {
        });
      },
      teardown: async () => {
        if (abortTimer !== null) {
          clearTimeout(abortTimer);
          abortTimer = null;
        }
        request.signal.removeEventListener("abort", onAbort);
        await mirror?.close(runId, { kind: "aborted" });
        await client.close().catch(() => {
        });
        if (child.pid === void 0) return;
        if (child.exitCode !== null || child.signalCode !== null) return;
        if (!child.killed) {
          try {
            child.kill("SIGTERM");
          } catch {
          }
        }
        await new Promise((resolve) => {
          const timer = setTimeout(() => {
            try {
              child.kill("SIGKILL");
            } catch {
            }
            resolve();
          }, this.config.graceMs);
          child.once("exit", () => {
            clearTimeout(timer);
            resolve();
          });
        });
      }
    });
  }
};

// host/acp-client.ts
var AcpError = class extends Error {
  code;
  data;
  constructor(message, code, data) {
    super(message);
    this.name = "AcpError";
    this.code = code;
    this.data = data;
  }
};
var AcpProcessError = class extends Error {
  exitCode;
  signal;
  constructor(message, exitCode, signal) {
    super(message);
    this.name = "AcpProcessError";
    this.exitCode = exitCode;
    this.signal = signal;
  }
};
var AcpClient = class {
  stdin;
  stdout;
  stderr;
  requestTimeoutMs;
  graceMs;
  maxPromptChars;
  onExit;
  nextId = 1;
  pending = /* @__PURE__ */ new Map();
  buffer = "";
  closed = false;
  /** True while close() is in flight: new external requests are blocked, but
   *  the internal session/close RPC is still allowed through. */
  closing = false;
  /** Memoized close() promise so concurrent callers share one shutdown sequence. */
  closePromise = null;
  notificationHandlers = [];
  sessionUpdateHandlers = [];
  permissionHandler = null;
  /** Parsed capabilities from initialize. */
  capabilities = null;
  /** Current active session ID, if any. */
  activeSessionId = null;
  /** Optional debug hooks for raw JSON-RPC traffic (used by trial scripts). */
  onStdinChunk = null;
  onStdoutChunk = null;
  constructor(options) {
    this.stdin = options.stdin;
    this.stdout = options.stdout;
    this.stderr = options.stderr;
    this.requestTimeoutMs = options.requestTimeoutMs ?? 3e4;
    this.graceMs = options.graceMs ?? 5e3;
    this.maxPromptChars = options.maxPromptChars ?? 16 * 1024 * 1024;
    this.onExit = options.onExit;
    this.stdout.setEncoding("utf8");
    this.stdout.on("data", (chunk) => this.onData(chunk));
    this.stdout.on("end", () => this.onStreamEnd());
    this.stdout.on("error", () => this.onStreamEnd());
    if (this.stderr) {
      this.stderr.setEncoding("utf8");
      this.stderr.on("data", () => {
      });
    }
  }
  // ─── Public API ────────────────────────────────────────────────────────────
  /** Send an `initialize` request and negotiate protocol capabilities. */
  async initialize(clientCapabilities, options) {
    const result = await this.request("initialize", {
      protocolVersion: 1,
      clientCapabilities: clientCapabilities ?? {
        fs: { readTextFile: false, writeTextFile: false },
        terminal: false
      }
    }, options?.timeoutMs);
    if (result.protocolVersion !== 1) {
      throw new AcpError(
        `ACP protocol version mismatch: server returned ${result.protocolVersion}, client expects 1`,
        -32600
      );
    }
    this.capabilities = result;
    return result;
  }
  /** Create a new session via `session/new`. The agent accepts optional
   *  `model` and `effort` params selecting the session's model/effort tier
   *  (see `models.availableModels` in the result). */
  async createSession(cwd, mcpServers, modelOptions, options) {
    const params = {
      cwd,
      mcpServers: mcpServers ?? []
    };
    if (modelOptions?.model) params.model = modelOptions.model;
    if (modelOptions?.effort) params.effort = modelOptions.effort;
    const result = await this.request("session/new", params, options?.timeoutMs);
    this.activeSessionId = result.sessionId;
    return result;
  }
  /** Load an existing session via `session/load`. */
  async loadSession(sessionId, cwd, mcpServers, modelOptions, options) {
    const params = {
      sessionId,
      cwd,
      mcpServers: mcpServers ?? []
    };
    if (modelOptions?.model) params.model = modelOptions.model;
    if (modelOptions?.effort) params.effort = modelOptions.effort;
    const result = await this.request("session/load", params, options?.timeoutMs);
    this.activeSessionId = sessionId;
    return result;
  }
  /**
   * Send a prompt to the active session and stream the response.
   *
   * Registers a temporary session-update handler that collects agent message
   * chunks. The turn completes when the `session/prompt` RPC resolves — the
   * agent sends its final `stopReason` there (`end_turn` = normal completion,
   * `refusal` / `cancelled` / `max_tokens` = abnormal).
   *
   * @returns The accumulated text plus the stop reason and usage.
   */
  async prompt(text, options) {
    const sessionId = options?.sessionId ?? this.activeSessionId;
    if (!sessionId) {
      throw new AcpError("No active session. Call createSession() or loadSession() first.", -32600);
    }
    const timeoutMs = options?.timeoutMs ?? this.requestTimeoutMs;
    const chunks = [];
    const maxChars = this.maxPromptChars;
    let charCount = 0;
    const handler = (update) => {
      if (update.sessionId !== void 0 && update.sessionId !== sessionId) return;
      if (update.sessionUpdate === "agent_message_chunk") {
        const content = update.content;
        if (content?.text && charCount < maxChars) {
          const remaining = maxChars - charCount;
          const text2 = content.text.slice(0, remaining);
          chunks.push(text2);
          charCount += text2.length;
        }
      }
      options?.onUpdate?.(update);
    };
    this.sessionUpdateHandlers.push(handler);
    try {
      const result = await this.request("session/prompt", {
        sessionId,
        prompt: [{ type: "text", text }]
      }, timeoutMs);
      return {
        text: chunks.join(""),
        stopReason: typeof result?.stopReason === "string" ? result.stopReason : void 0,
        usage: result?.usage
      };
    } finally {
      const idx = this.sessionUpdateHandlers.indexOf(handler);
      if (idx >= 0) this.sessionUpdateHandlers.splice(idx, 1);
    }
  }
  /** Cancel the current prompt turn via `session/cancel` notification. */
  async cancel(sessionId) {
    const sid = sessionId ?? this.activeSessionId;
    if (!sid) return;
    this.notify("session/cancel", { sessionId: sid });
  }
  /** Close a session via `session/close`. */
  async closeSession(sessionId, options) {
    const sid = sessionId ?? this.activeSessionId;
    if (!sid) return;
    try {
      await this.request("session/close", { sessionId: sid }, options?.timeoutMs, true);
    } catch {
    }
    if (this.activeSessionId === sid) {
      this.activeSessionId = null;
    }
  }
  /** List sessions via `session/list`. */
  async listSessions() {
    const result = await this.request(
      "session/list",
      {}
    );
    return result.sessions ?? [];
  }
  /** Register a handler for all notifications (including session/update). */
  onNotification(handler) {
    this.notificationHandlers.push(handler);
  }
  /** Register a handler for session/update notifications specifically. */
  onSessionUpdate(handler) {
    this.sessionUpdateHandlers.push(handler);
  }
  /** Register a handler for session/request_permission (client-side method). */
  setPermissionHandler(handler) {
    this.permissionHandler = handler;
  }
  /**
   * Gracefully close the connection: block new external requests, send
   * session/close (with a short timeout so we never hang for the full
   * requestTimeoutMs), reject pending requests, and signal the process to
   * exit.
   *
   * Uses a `closing` flag so the internal session/close RPC can still be
   * transmitted while external callers are rejected — without it, marking
   * `closed` first would make `request()` reject the session/close before
   * it is ever written to stdin.
   */
  async close() {
    if (this.closed) return;
    if (this.closePromise !== null) return this.closePromise;
    this.closePromise = this.doClose();
    return this.closePromise;
  }
  async doClose() {
    this.closing = true;
    if (this.activeSessionId) {
      await this.closeSession(void 0, { timeoutMs: 2e3 }).catch(() => {
      });
    }
    this.closed = true;
    for (const [id, entry] of this.pending) {
      clearTimeout(entry.timer);
      entry.reject(new AcpProcessError("Client closed", null, null));
    }
    this.pending.clear();
    this.stdin.end();
  }
  /** Whether the client has been closed. */
  get isClosed() {
    return this.closed;
  }
  /**
   * Mark the client as closed without performing the full close sequence.
   * Used when the underlying process exits unexpectedly — rejects pending
   * requests and prevents new ones, but does not attempt session/close or
   * stdin.end() since the process is already gone.
   */
  markClosed() {
    if (this.closed) return;
    this.closed = true;
    for (const [id, entry] of this.pending) {
      clearTimeout(entry.timer);
      entry.reject(new AcpProcessError("Client closed", null, null));
    }
    this.pending.clear();
  }
  // ─── Internal: JSON-RPC transport ──────────────────────────────────────────
  /** Send a JSON-RPC request and wait for the matching response.
   *
   *  `allowWhileClosing` lets internal shutdown RPCs (session/close) through
   *  while external callers are blocked during close().
   */
  request(method, params, timeoutMs, allowWhileClosing = false) {
    if (this.closed || this.closing && !allowWhileClosing) {
      return Promise.reject(new AcpProcessError("Client is closed", null, null));
    }
    const id = this.nextId++;
    const message = { jsonrpc: "2.0", id, method, params };
    return new Promise((resolve, reject) => {
      const effectiveTimeout = timeoutMs ?? this.requestTimeoutMs;
      let timer;
      if (effectiveTimeout > 0 && Number.isFinite(effectiveTimeout)) {
        timer = setTimeout(() => {
          this.pending.delete(id);
          reject(new AcpError(`Request timed out: ${method} (id=${id})`, -32e3));
        }, effectiveTimeout);
      } else {
        timer = null;
      }
      this.pending.set(id, { resolve, reject, timer });
      this.writeLine(message);
    });
  }
  /** Send a JSON-RPC notification (no response expected). */
  notify(method, params) {
    if (this.closed || this.closing) return;
    const message = { jsonrpc: "2.0", method, params };
    this.writeLine(message);
  }
  /** Serialize a message as newline-delimited JSON and write to stdin. */
  writeLine(message) {
    if (this.closed || this.stdin.writableEnded || this.stdin.destroyed) {
      if (!this.closed) this.onStreamEnd();
      return;
    }
    try {
      const json = JSON.stringify(message);
      if (this.onStdinChunk) this.onStdinChunk(json);
      this.stdin.write(json + "\n");
    } catch (err) {
      this.onStreamEnd();
    }
  }
  /** Process incoming data from stdout, splitting on newlines. */
  onData(chunk) {
    if (this.onStdoutChunk) this.onStdoutChunk(chunk);
    this.buffer += chunk;
    let newlineIdx;
    while ((newlineIdx = this.buffer.indexOf("\n")) >= 0) {
      const line = this.buffer.slice(0, newlineIdx).trim();
      this.buffer = this.buffer.slice(newlineIdx + 1);
      if (line.length === 0) continue;
      let message;
      try {
        const parsed = JSON.parse(line);
        if (parsed === null || typeof parsed !== "object") {
          continue;
        }
        message = parsed;
      } catch {
        continue;
      }
      this.dispatch(message);
    }
  }
  /** Dispatch a parsed JSON-RPC message. */
  dispatch(message) {
    if ("id" in message && message.id !== void 0 && ("result" in message || "error" in message)) {
      const response = message;
      const entry = this.pending.get(response.id);
      if (entry) {
        clearTimeout(entry.timer);
        this.pending.delete(response.id);
        if (response.error) {
          entry.reject(new AcpError(
            response.error.message,
            response.error.code,
            response.error.data
          ));
        } else {
          entry.resolve(response.result);
        }
      }
      return;
    }
    if ("method" in message && !("id" in message && message.id !== void 0)) {
      const notification = message;
      this.handleNotification(notification);
      return;
    }
    if ("id" in message && message.id !== void 0 && "method" in message) {
      const request = message;
      this.handleClientRequest(request);
    }
  }
  /** Handle a notification from the agent. */
  handleNotification(notification) {
    const { method, params } = notification;
    for (const handler of this.notificationHandlers) {
      try {
        handler(method, params ?? {});
      } catch {
      }
    }
    if (method === "session/update") {
      const update = params?.update;
      if (update && typeof update === "object") {
        const paramsSessionId = params?.sessionId;
        if (paramsSessionId !== void 0 && update.sessionId === void 0) {
          update.sessionId = paramsSessionId;
        }
        for (const handler of [...this.sessionUpdateHandlers]) {
          try {
            handler(update);
          } catch {
          }
        }
      }
    }
  }
  /** Handle a request from the agent that expects a response (client-side). */
  async handleClientRequest(request) {
    if (this.closed || this.closing) return;
    const { id, method, params } = request;
    if (method === "session/request_permission") {
      try {
        const permissionReq = params;
        let result;
        if (this.permissionHandler) {
          const handlerResult = await this.permissionHandler(permissionReq);
          if (this.closed || this.closing) {
            return;
          }
          if (handlerResult && handlerResult.optionId) {
            result = { outcome: { outcome: "selected", optionId: handlerResult.optionId } };
          } else {
            result = { outcome: { outcome: "cancelled" } };
          }
        } else {
          result = { outcome: { outcome: "cancelled" } };
        }
        this.writeLine({ jsonrpc: "2.0", id, result });
      } catch (err) {
        if (this.closed || this.closing) return;
        this.writeLine({
          jsonrpc: "2.0",
          id,
          error: { code: -32e3, message: err instanceof Error ? err.message : "Permission handler error" }
        });
      }
      return;
    }
    this.writeLine({
      jsonrpc: "2.0",
      id,
      error: { code: -32601, message: `Unsupported client method: ${method}` }
    });
  }
  /** Handle stream end — process exited. */
  onStreamEnd() {
    if (this.closed) return;
    this.closed = true;
    for (const [, entry] of this.pending) {
      clearTimeout(entry.timer);
      entry.reject(new AcpProcessError("ACP process exited", null, null));
    }
    this.pending.clear();
    if (this.onExit) {
      this.onExit(null, null);
    }
  }
};

// host/models.ts
var CACHE_TTL_MS = 6e4;
var EFFORT_SUFFIXES = ["xhigh", "medium", "high", "low"];
var EFFORT_ORDER = { none: 0, low: 1, medium: 2, high: 3, xhigh: 4, max: 5 };
var ModelCatalog = class {
  constructor(resolveExecutable, run, command) {
    this.resolveExecutable = resolveExecutable;
    this.run = run;
    this.command = command;
  }
  cached;
  cachedAt = 0;
  inflight;
  /** List model families, reusing a fresh cache when available. */
  async list() {
    const now = Date.now();
    if (this.cached !== void 0 && now - this.cachedAt < CACHE_TTL_MS) return this.cached;
    this.inflight ??= this.load().then(
      (models) => {
        this.cached = models;
        this.cachedAt = Date.now();
        this.inflight = void 0;
        return models;
      },
      (error) => {
        this.inflight = void 0;
        throw error;
      }
    );
    return this.inflight;
  }
  async load() {
    const executable = await this.resolveExecutable(this.command);
    const stdout = await this.run([executable, "models"]);
    return groupModels(parseModels(stdout));
  }
};
function parseModels(stdout) {
  const models = [];
  for (const line of stdout.split("\n")) {
    const trimmed = line.trim();
    if (trimmed === "") continue;
    const tab = trimmed.indexOf("	");
    if (tab < 0) continue;
    const id = trimmed.slice(0, tab).trim();
    const label = trimmed.slice(tab + 1).trim();
    if (id === "") continue;
    models.push({ id, label: label === "" ? id : label });
  }
  return models;
}
function groupModels(models) {
  const families = /* @__PURE__ */ new Map();
  const order = [];
  for (const model of models) {
    const { familyId, tier } = splitTier(model.id);
    let family = families.get(familyId);
    if (family === void 0) {
      family = { id: familyId, name: familyDisplayName(familyId, model.label), tiers: [] };
      families.set(familyId, family);
      order.push(familyId);
    }
    if (tier !== void 0) family.tiers.push({ id: model.id, tier, label: model.label });
  }
  return order.map((id) => {
    const family = families.get(id);
    return { ...family, tiers: [...family.tiers].sort((a, b) => (EFFORT_ORDER[b.tier] ?? 0) - (EFFORT_ORDER[a.tier] ?? 0)) };
  });
}
function splitTier(id) {
  for (const suffix of EFFORT_SUFFIXES) {
    if (id.endsWith(`-${suffix}`)) return { familyId: id.slice(0, -(suffix.length + 1)), tier: suffix };
  }
  return { familyId: id };
}
function familyDisplayName(familyId, label) {
  const stripped = label.replace(/\s*\((?:None|Low|Medium|High|XHigh|Max)\)\s*$/i, "").trim();
  if (stripped !== "" && stripped !== label) return stripped;
  return familyId.split("-").map((part) => part.length <= 2 ? part.toUpperCase() : part.charAt(0).toUpperCase() + part.slice(1)).join(" ");
}

// host/quota.ts
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function parseQuotaReport(stdout) {
  const text = String(stdout ?? "").trim();
  if (text === "") throw new Error("agy usage produced no output");
  const start = text.indexOf("{");
  if (start < 0) throw new Error("agy usage produced no JSON envelope");
  let envelope;
  try {
    envelope = JSON.parse(text.slice(start));
  } catch {
    throw new Error("agy usage output is not valid JSON");
  }
  let groupsValue;
  if (isRecord(envelope) && isRecord(envelope.command) && isRecord(envelope.command.data)) {
    groupsValue = envelope.command.data.groups;
  } else if (isRecord(envelope)) {
    groupsValue = envelope.groups ?? (isRecord(envelope.data) ? envelope.data.groups : void 0);
  }
  if (!Array.isArray(groupsValue)) throw new Error("agy usage envelope carries no quota groups");
  const groups = [];
  for (const entry of groupsValue) {
    if (!isRecord(entry)) continue;
    const rawName = typeof entry.name === "string" ? entry.name.trim() : "";
    const bucketsValue = Array.isArray(entry.buckets) ? entry.buckets : [];
    const buckets = [];
    for (const bucket of bucketsValue) {
      if (!isRecord(bucket)) continue;
      const id = typeof bucket.id === "string" ? bucket.id : "";
      const rawName2 = typeof bucket.name === "string" ? bucket.name.trim() : "";
      const rawWindow = typeof bucket.window === "string" ? bucket.window.trim() : "";
      let remainingFraction = null;
      if (typeof bucket.remaining_fraction === "number" && Number.isFinite(bucket.remaining_fraction) && bucket.remaining_fraction >= 0 && bucket.remaining_fraction <= 1) {
        remainingFraction = bucket.remaining_fraction;
      }
      const resetTime = typeof bucket.reset_time === "string" ? bucket.reset_time : null;
      buckets.push({
        id,
        name: rawName2 === "" ? id === "" ? "unnamed" : id : rawName2,
        window: rawWindow,
        remainingFraction,
        resetTime
      });
    }
    groups.push({ name: rawName === "" ? "quota" : rawName, buckets });
  }
  return groups;
}
function quotaUsages(groups) {
  const usages = [];
  for (const group of groups) {
    for (const bucket of group.buckets) {
      if (bucket.remainingFraction === null) continue;
      usages.push({
        group: group.name,
        bucket: bucket.name,
        bucketId: bucket.id,
        window: bucket.window,
        // Normalize to 4 decimal places to absorb IEEE-754 representation
        // error: (1 - 0.8) * 100 yields 19.999999999999996 in binary64,
        // which would miss an inclusive 20% threshold. Rounding to 1e-4
        // precision keeps the comparison exact for all two-decimal inputs.
        usedPercent: Math.round((1 - bucket.remainingFraction) * 1e6) / 1e4,
        resetTime: bucket.resetTime
      });
    }
  }
  return usages;
}
function quotaBreach(usages, thresholdPercent) {
  let worst;
  for (const usage of usages) {
    if (usage.usedPercent < thresholdPercent) continue;
    if (worst === void 0 || usage.usedPercent > worst.usedPercent) worst = usage;
  }
  return worst;
}
function formatPercent(value) {
  return `${Math.round(value * 10) / 10}%`;
}
function describeUsage(usage) {
  return `${usage.group} \xB7 ${usage.bucket} (${formatPercent(usage.usedPercent)} used)`;
}
function collapseWhitespace(text) {
  return text.replace(/\s+/g, " ").trim();
}
var QuotaGateError = class extends Error {
  /** Why the gate refused, for model-facing diagnostics. */
  code;
  constructor(message, code) {
    super(message);
    this.name = "QuotaGateError";
    this.code = code;
  }
};
var QuotaGate = class {
  deps;
  config;
  getApproval;
  cached;
  lastError;
  inflight;
  constructor(deps, config, getApproval) {
    this.deps = deps;
    this.config = config;
    this.getApproval = getApproval;
  }
  /** Probe `agy usage --json`, reusing a fresh cache; concurrent probes share one run. */
  probe() {
    const now = Date.now();
    if (this.cached !== void 0 && now - this.cached.at < this.config.cacheTtlMs()) {
      return Promise.resolve(this.cached.groups);
    }
    this.inflight ??= (async () => {
      try {
        const executable = await this.deps.resolveExecutable(this.deps.command);
        const stdout = await this.deps.run([executable, "usage", "--json"]);
        const groups = parseQuotaReport(stdout);
        this.cached = { at: Date.now(), groups };
        this.lastError = void 0;
        return groups;
      } catch (error) {
        this.lastError = error instanceof Error ? error.message : String(error);
        this.cached = { at: Date.now(), groups: [] };
        throw error;
      } finally {
        this.inflight = void 0;
      }
    })();
    return this.inflight;
  }
  /**
   * Gate one delegation. Fails open when the check is disabled, the probe
   * fails, or no bucket crosses the threshold; otherwise raises the
   * one-shot permission ask and fails closed on every non-grant outcome.
   */
  async ensure(request) {
    if (!this.config.enabled()) return;
    request.signal.throwIfAborted();
    let groups;
    try {
      let onAbort;
      const abortPromise = new Promise((_, reject) => {
        if (request.signal.aborted) {
          reject(request.signal.reason);
          return;
        }
        onAbort = () => reject(request.signal.reason);
        request.signal.addEventListener("abort", onAbort, { once: true });
      });
      try {
        groups = await Promise.race([this.probe(), abortPromise]);
      } finally {
        if (onAbort !== void 0) request.signal.removeEventListener("abort", onAbort);
      }
    } catch (error) {
      request.signal.throwIfAborted();
      void error;
      return;
    }
    request.signal.throwIfAborted();
    const thresholdPercent = this.config.thresholdPercent();
    const breach = quotaBreach(quotaUsages(groups), thresholdPercent);
    if (breach === void 0) return;
    const approval = this.getApproval();
    if (approval === void 0) {
      throw new QuotaGateError(
        `Antigravity quota gate: ${describeUsage(breach)} is at or above the ${String(thresholdPercent)}% threshold, but no approval service is composed to ask the user; the delegation was not started (fail-closed).`,
        "unavailable"
      );
    }
    const taskLabel = collapseWhitespace(request.label ?? request.prompt.slice(0, 80));
    const threshold = String(thresholdPercent);
    let outcome;
    try {
      outcome = await approval.request({
        agent: request.agent,
        toolName: this.config.toolName,
        reason: `Antigravity quota gate: ${describeUsage(breach)} is at or above the ${threshold}% threshold (task: ${taskLabel}).`,
        displayReason: {
          en: `Antigravity quota check: "${breach.group} \u2014 ${breach.window === "" ? breach.bucket : breach.window}" is ${formatPercent(breach.usedPercent)} used, at or above your ${threshold}% threshold. Allow delegating this task to Antigravity anyway?`,
          pt: `Verifica\xE7\xE3o de cota do Antigravity: "${breach.group} \u2014 ${breach.window === "" ? breach.bucket : breach.window}" est\xE1 ${formatPercent(breach.usedPercent)} usada, no m\xEDnimo do seu limite de ${threshold}%. Permitir delegar esta tarefa ao Antigravity mesmo assim?`
        },
        signal: request.signal
      });
    } catch (error) {
      request.signal.throwIfAborted();
      throw new QuotaGateError(
        `Antigravity quota gate: the permission ask failed (${error instanceof Error ? error.message : String(error)}); the delegation was not started (fail-closed). Breach: ${describeUsage(breach)}.`,
        "unavailable"
      );
    }
    switch (outcome) {
      case "allowed-once":
        return;
      case "rejected":
        throw new QuotaGateError(
          `The user declined this Antigravity delegation: ${describeUsage(breach)} is at or above the ${threshold}% threshold. Do not retry the delegation unless the user asks for it.`,
          "rejected"
        );
      case "cancelled":
        request.signal.throwIfAborted();
        throw new QuotaGateError(
          `The Antigravity quota approval was withdrawn before a decision (${describeUsage(breach)}). The delegation was not started.`,
          "cancelled"
        );
      default:
        throw new QuotaGateError(
          `Antigravity quota gate: ${describeUsage(breach)} is at or above the ${threshold}% threshold, but no approval channel is available; the delegation was not started (fail-closed).`,
          "unavailable"
        );
    }
  }
  /** Synchronous read of the last known status; never probes. */
  status() {
    return {
      enabled: this.config.enabled(),
      thresholdPercent: this.config.thresholdPercent(),
      checkedAt: this.cached?.at ?? null,
      groups: this.cached?.groups ?? [],
      error: this.lastError ?? null
    };
  }
  /** Status read that probes when the cache is missing or stale (panel use). */
  async current() {
    try {
      await this.probe();
    } catch {
    }
    return this.status();
  }
};

// host/domain.ts
import { z } from "zod";
import { defineDomain, domainTable } from "@deepseek-ai/dsh-storage-domain";
var useCaseSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  description: z.string(),
  keywords: z.array(z.string()),
  model: z.string(),
  effort: z.string(),
  mode: z.string(),
  sandbox: z.boolean(),
  // Backward compatibility: records stored before the per-use-case preset
  // feature lack the field; default to '' ("inherit the plugin-level config").
  permissionPreset: z.string().default(""),
  createdAt: z.number(),
  updatedAt: z.number()
});
var useCaseDomain = defineDomain({
  name: "antigravity_use_cases",
  version: 1,
  // The zod input type has `permissionPreset: string | undefined` (it defaults
  // to '' for legacy records) while UseCase.permissionPreset is a required
  // string; the cast bridges that deliberate gap.
  tables: { use_cases: domainTable(useCaseSchema) }
});

// host/mirror-reader.ts
import { readFile } from "node:fs/promises";
import { zstdDecompressSync } from "node:zlib";
var MIRROR_PROVIDER = "subagent-antigravity-acp";
var MAX_COLD_CACHE_ENTRIES = 256;
var coldMirrorRunCache = /* @__PURE__ */ new Map();
function cacheGet(sessionId) {
  const run = coldMirrorRunCache.get(sessionId);
  if (run === void 0) return void 0;
  coldMirrorRunCache.delete(sessionId);
  coldMirrorRunCache.set(sessionId, run);
  return run;
}
function cacheSet(sessionId, run) {
  coldMirrorRunCache.delete(sessionId);
  if (coldMirrorRunCache.size >= MAX_COLD_CACHE_ENTRIES) {
    const oldest = coldMirrorRunCache.keys().next();
    if (oldest.done !== true) coldMirrorRunCache.delete(oldest.value);
  }
  coldMirrorRunCache.set(sessionId, run);
}
function cacheColdRun(sessions, run) {
  if (sessions === void 0) return;
  if (run.status === "running") return;
  if (sessions.get(run.sessionId) !== void 0) return;
  cacheSet(run.sessionId, run);
}
var ZSTD_MAGIC = Buffer.from([40, 181, 47, 253]);
function decodeZstdContainer(raw, logger) {
  const offsets = [];
  for (let i = 0; i + 4 <= raw.length; i++) {
    if (raw[i] === 40 && raw[i + 1] === 181 && raw[i + 2] === 47 && raw[i + 3] === 253) {
      offsets.push(i);
    }
  }
  if (offsets.length === 0) {
    try {
      return zstdDecompressSync(raw).toString("utf8");
    } catch {
      return raw.toString("utf8");
    }
  }
  const MAX_END_WALK = 64;
  const chunks = [];
  for (let k = 0; k < offsets.length; k++) {
    const start = offsets[k];
    let decoded = false;
    for (let e = k + 1; e <= Math.min(k + MAX_END_WALK, offsets.length); e++) {
      const end = e < offsets.length ? offsets[e] : raw.length;
      if (end <= start) continue;
      try {
        chunks.push(zstdDecompressSync(raw.subarray(start, end)).toString("utf8"));
        decoded = true;
        break;
      } catch {
      }
    }
    if (!decoded) {
      logger?.warn(
        `subagent-antigravity-acp: undecodable zstd region at offset ${String(start)} \u2014 no decodable frame (false-positive magic or corrupt data); skipped`
      );
    }
  }
  return chunks.join("");
}
async function readSessionLogText(path, logger) {
  const raw = await readFile(path);
  if (raw.length >= 4 && raw.subarray(0, 4).equals(ZSTD_MAGIC)) {
    return decodeZstdContainer(raw, logger);
  }
  if (path.endsWith(".zstd")) {
    return raw.toString("utf8");
  }
  return raw.toString("utf8");
}
function parseEventLines(text) {
  const events = [];
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (trimmed === "") continue;
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed.type === "session") continue;
      events.push(parsed);
    } catch {
    }
  }
  return events;
}
async function readColdEvents(location, sessionId, logger) {
  if (location !== void 0 && location.kind === "jsonl" && location.path !== void 0) {
    try {
      const text = await readSessionLogText(location.path, logger);
      return parseEventLines(text);
    } catch (error) {
      logger?.warn(
        `subagent-antigravity-acp: cold mirror read failed for ${sessionId} (${location.path}): ${error instanceof Error ? error.message : String(error)}`
      );
      return void 0;
    }
  }
  return void 0;
}
async function listMirrorRuns(sessions, query, persistence, logger, parentSessionId) {
  const runs = [];
  const seen = /* @__PURE__ */ new Set();
  for (const session of sessions?.list() ?? []) {
    try {
      if (parentSessionId !== void 0) {
        const header = session.header;
        if (header.parentSession !== parentSessionId) continue;
      }
      const run = foldMirror(session.header, session.snapshotEvents());
      if (run !== void 0) {
        runs.push(run);
        seen.add(run.sessionId);
      }
      seen.add(String(session.header.id));
    } catch (error) {
      logger?.warn(
        `subagent-antigravity-acp: mirror read failed for ${String(session.header.id)}: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }
  let fallbackSnapshots;
  const loadFallbackSnapshots = async () => {
    if (fallbackSnapshots !== void 0) return fallbackSnapshots;
    if (persistence === void 0) return void 0;
    try {
      fallbackSnapshots = await persistence.list();
    } catch {
      fallbackSnapshots = void 0;
    }
    return fallbackSnapshots;
  };
  let queryClean = false;
  if (query !== void 0) {
    try {
      const records = await query.listSessions();
      queryClean = true;
      for (const record of records) {
        const header = record.header;
        if (seen.has(header.id)) continue;
        if (header.origin !== "subagent" || header.parentSession === void 0) continue;
        if (parentSessionId !== void 0 && header.parentSession !== parentSessionId) continue;
        if (record.live) {
          seen.add(header.id);
          const live = sessions?.get(header.id);
          if (live !== void 0) {
            try {
              const run = foldMirror(live.header, live.snapshotEvents());
              if (run !== void 0) runs.push(run);
            } catch (error) {
              logger?.warn(
                `subagent-antigravity-acp: mirror read failed for ${String(header.id)}: ${error instanceof Error ? error.message : String(error)}`
              );
            }
          }
          continue;
        }
        const cached = cacheGet(header.id);
        if (cached !== void 0) {
          runs.push(cached);
          seen.add(header.id);
          continue;
        }
        try {
          const events = (await query.readSession(header.id)).events;
          if (events === void 0) continue;
          const run = foldMirror(header, events);
          if (run !== void 0) {
            runs.push(run);
            cacheColdRun(sessions, run);
          }
          seen.add(header.id);
        } catch (error) {
          queryClean = false;
          let fellBack = false;
          const snapshots = await loadFallbackSnapshots();
          if (snapshots !== void 0) {
            try {
              const snap = snapshots.find((s) => s.header.id === header.id);
              if (snap !== void 0) {
                const events = await readColdEvents(snap.location, String(header.id), logger);
                if (events !== void 0) {
                  const run = foldMirror(header, events);
                  if (run !== void 0) {
                    runs.push(run);
                    cacheColdRun(sessions, run);
                    fellBack = true;
                  }
                }
                seen.add(header.id);
              }
            } catch {
            }
          }
          if (!fellBack) {
            logger?.warn(
              `subagent-antigravity-acp: cold mirror fold failed for ${String(header.id)}: ${error instanceof Error ? error.message : String(error)}`
            );
          }
        }
      }
    } catch (error) {
      queryClean = false;
      logger?.warn(
        `subagent-antigravity-acp: sessionQuery cold scan failed: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }
  if (persistence !== void 0 && !queryClean) {
    try {
      const snapshots = await loadFallbackSnapshots() ?? await persistence.list();
      for (const snap of snapshots) {
        const header = snap.header;
        if (seen.has(header.id)) continue;
        if (header.origin !== "subagent" || header.parentSession === void 0) continue;
        if (parentSessionId !== void 0 && header.parentSession !== parentSessionId) continue;
        const cached = cacheGet(header.id);
        if (cached !== void 0) {
          runs.push(cached);
          seen.add(header.id);
          continue;
        }
        try {
          const events = await readColdEvents(snap.location, String(header.id), logger);
          if (events === void 0) continue;
          const run = foldMirror(header, events);
          if (run !== void 0) {
            runs.push(run);
            cacheColdRun(sessions, run);
          }
          seen.add(header.id);
        } catch (error) {
          logger?.warn(
            `subagent-antigravity-acp: cold mirror fold failed for ${String(header.id)}: ${error instanceof Error ? error.message : String(error)}`
          );
        }
      }
    } catch (error) {
      logger?.warn(
        `subagent-antigravity-acp: cold mirror scan failed: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }
  runs.sort((a, b) => b.createdAt - a.createdAt);
  return runs;
}
async function readMirrorRun(sessions, query, persistence, sessionId, logger) {
  const session = sessions?.get(sessionId);
  if (session !== void 0) {
    try {
      return foldMirror(session.header, session.snapshotEvents());
    } catch (error) {
      logger?.warn(
        `subagent-antigravity-acp: mirror read failed for ${sessionId}: ${error instanceof Error ? error.message : String(error)}`
      );
      return void 0;
    }
  }
  const cached = cacheGet(sessionId);
  if (cached !== void 0) return cached;
  if (query !== void 0) {
    try {
      const snapshot = await query.readSession(sessionId);
      const run = foldMirror(snapshot.session, snapshot.events);
      if (run !== void 0) cacheColdRun(sessions, run);
      return run;
    } catch (error) {
      logger?.warn(
        `subagent-antigravity-acp: sessionQuery mirror lookup failed for ${sessionId}: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }
  if (persistence !== void 0) {
    try {
      const snapshots = await persistence.list();
      const snap = snapshots.find((s) => s.header.id === sessionId);
      if (snap !== void 0) {
        const events = await readColdEvents(snap.location, sessionId, logger);
        if (events !== void 0) {
          const run = foldMirror(snap.header, events);
          if (run !== void 0) cacheColdRun(sessions, run);
          return run;
        }
      }
    } catch (error) {
      logger?.warn(
        `subagent-antigravity-acp: cold mirror lookup failed for ${sessionId}: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }
  return void 0;
}
function foldMirror(header, events) {
  const descriptor = events.find((event) => event.type === "subagent/descriptor");
  const data = descriptor?.data ?? {};
  if (data.provider !== MIRROR_PROVIDER) return void 0;
  const steps = [];
  let index = 0;
  let model;
  let status = "running";
  for (const event of events) {
    const payload = event.data ?? {};
    switch (event.type) {
      case "user/message": {
        const text = firstUserText(payload);
        if (text !== void 0 && text !== "") {
          steps.push({ kind: "prompt", text: truncate(text), index: index++ });
        }
        break;
      }
      case "tool/call": {
        steps.push({ kind: "tool", name: stringOr(payload.name, "tool"), index: index++ });
        break;
      }
      case "tool/result": {
        const message = payload.message;
        steps.push({
          kind: "result",
          text: truncate(resultText(message?.content)),
          isError: message?.isError === true,
          index: index++
        });
        break;
      }
      case "assistant/message": {
        const message = payload.message;
        if (typeof message?.source?.model === "string") model = message.source.model;
        const text = answerText(message?.content);
        if (text !== void 0 && text !== "") {
          steps.push({ kind: "answer", text, index: index++ });
        }
        break;
      }
      case "turn/end": {
        const reason = payload.reason;
        status = typeof reason?.kind === "string" ? reason.kind : "completed";
        steps.push({ kind: "outcome", text: status, index: index++ });
        break;
      }
      default:
        break;
    }
  }
  const parentSessionId = typeof header.parentSession === "string" ? header.parentSession : void 0;
  const label = typeof data.label === "string" ? data.label : void 0;
  return {
    sessionId: String(header.id ?? ""),
    ...parentSessionId === void 0 ? {} : { parentSessionId },
    ...label === void 0 ? {} : { label },
    ...model === void 0 ? {} : { model },
    createdAt: typeof header.createdAt === "number" ? header.createdAt : 0,
    status,
    steps
  };
}
function firstUserText(payload) {
  const content = payload.content;
  if (!Array.isArray(content)) return void 0;
  for (const block of content) {
    if (block && typeof block === "object" && block.type === "text") {
      const text = block.text ?? "";
      if (text !== "" && !text.startsWith("<system-reminder>")) return text;
    }
  }
  return void 0;
}
function answerText(content) {
  if (!Array.isArray(content)) return void 0;
  const parts = content.filter((block) => Boolean(block) && typeof block === "object" && block.type === "text" && typeof block.text === "string").map((block) => block.text);
  return parts.length > 0 ? parts.join("\n") : void 0;
}
function resultText(content) {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    const parts = content.map((block) => {
      if (typeof block === "string") return block;
      if (block && typeof block === "object" && typeof block.text === "string") {
        return block.text;
      }
      return "";
    }).filter((text) => text !== "");
    if (parts.length > 0) return parts.join("\n");
  }
  return "";
}
function stringOr(value, fallback) {
  return typeof value === "string" && value !== "" ? value : fallback;
}
function truncate(text, max = 400) {
  return text.length <= max ? text : `${text.slice(0, max)}\u2026`;
}

// host/mirror-events.ts
var MirrorChangeBus = class {
  subscribers = /* @__PURE__ */ new Map();
  nextId = 0;
  /**
   * Register a wake listener for one parent session.
   * @param parentSessionId - only changes under this parent wake the listener.
   * @param listener - synchronous wake-up; must not carry run data.
   * @returns disposer removing this subscription (idempotent).
   */
  subscribe(parentSessionId, listener) {
    const id = this.nextId++;
    this.subscribers.set(id, { parentSessionId, listener });
    return () => {
      this.subscribers.delete(id);
    };
  }
  /**
   * Wake every subscriber of one parent session. A listener failure is
   * contained (logged nowhere by design — the mirror path stays best-effort);
   * remaining subscribers still receive their wake.
   * @param parentSessionId - the parent whose mirror runs changed.
   */
  notify(parentSessionId) {
    for (const subscriber of [...this.subscribers.values()]) {
      if (subscriber.parentSessionId !== parentSessionId) continue;
      try {
        subscriber.listener();
      } catch {
      }
    }
  }
  /** Number of live subscriptions (diagnostics and tests). */
  get size() {
    return this.subscribers.size;
  }
};
async function* mirrorChangeStream(bus, parentSessionId, signal) {
  if (signal.aborted) return;
  const state = { wakes: 0, wake: void 0 };
  const fireWake = () => {
    const wake = state.wake;
    state.wake = void 0;
    wake?.();
  };
  const unsubscribe = bus.subscribe(parentSessionId, () => {
    state.wakes += 1;
    fireWake();
  });
  const onAbort = () => {
    fireWake();
  };
  signal.addEventListener("abort", onAbort, { once: true });
  try {
    yield { type: "ready" };
    while (!signal.aborted) {
      if (state.wakes === 0) {
        await new Promise((resolve) => {
          state.wake = resolve;
          if (signal.aborted) resolve();
        });
        state.wake = void 0;
      }
      if (signal.aborted) break;
      state.wakes = 0;
      yield { type: "changed", parentSessionId };
    }
  } finally {
    signal.removeEventListener("abort", onAbort);
    unsubscribe();
  }
}

// host/types.ts
var EFFORT_LEVELS = ["none", "low", "medium", "high", "xhigh", "max"];
var AGY_MODES = ["accept-edits", "auto", "plan"];

// host/index.ts
import { NO_START_CAPABILITIES as NO_START_CAPABILITIES3 } from "@deepseek-ai/dsh-subagent";
function invalid(message) {
  return new RemoteError("antigravity-use-cases/input-invalid", message, {});
}
var SETTINGS_ENTRY_ID = "subagent-antigravity";
function notFound(id) {
  return new RemoteError("antigravity-use-cases/not-found", `${JSON.stringify(id)} was not found`, {});
}
function normalizeKeywords(keywords) {
  if (keywords === void 0) return [];
  return [...new Set(keywords.map((word) => word.trim()).filter((word) => word !== ""))];
}
function validateEffort(effort) {
  if (effort !== "" && !EFFORT_LEVELS.includes(effort)) {
    throw invalid(`effort must be one of ${EFFORT_LEVELS.join(", ")} or empty`);
  }
}
function validateMode(mode) {
  if (mode !== "" && !AGY_MODES.includes(mode)) {
    throw invalid(`mode must be one of ${AGY_MODES.join(", ")} or empty`);
  }
}
function validatePreset(preset) {
  if (preset !== "" && !PERMISSION_PRESETS.includes(preset)) {
    throw invalid(`permissionPreset must be one of ${PERMISSION_PRESETS.join(", ")} or empty`);
  }
}
var DelegatingProvider = class {
  name;
  capabilities = NO_START_CAPABILITIES3;
  inheritsParentContext = false;
  headless;
  acp;
  transport;
  constructor(headless, acp, transport, providerName) {
    this.headless = headless;
    this.acp = acp;
    this.transport = transport;
    this.name = providerName;
  }
  async start(request) {
    const mode = this.transport();
    if (mode === "acp") return this.acp.start(request);
    return this.headless.start(request);
  }
};
var _delete_dec, _update_dec, _create_dec, _setQuotaConfig_dec, _mirrorEvents_dec, _mirrorSteps_dec, _mirrorsForSession_dec, _mirrors_dec, _setTransport_dec, _setPermissionPreset_dec, _permissionPreset_dec, _transport_dec, _quota_dec, _models_dec, _list_dec, _a, _init, _b;
var AntigravityUseCasesService = class extends (_b = TypertRemoteService) {
  constructor(ctx, config) {
    super(ctx, "antigravityUseCases");
    __runInitializers(_init, 5, this);
    __publicField(this, "ready");
    __publicField(this, "catalog");
    __publicField(this, "quotaGate");
    /** Live mirror-change hub behind the `mirrorEvents` Remote stream: the ACP
     *  mirror wakes it on every run change; each open side card subscribes
     *  through its own stream generation. */
    __publicField(this, "mirrorChanges", new MirrorChangeBus());
    /** Aborted when this service's fiber is disposed (plugin reload/unload).
     *  Open `mirrorEvents` streams join it, so they unwind and their clients
     *  reconnect to the replacement service instead of blacking out on a bus
     *  nobody will ever notify again. (The gateway joins carrier/peer signals
     *  into a stream's cancellation but does not end streams on service-fiber
     *  disposal on its own.) */
    __publicField(this, "lifetime", new AbortController());
    __publicField(this, "providerConfig");
    __publicField(this, "transportMode");
    __publicField(this, "readPermissionPreset");
    __publicField(this, "providerDisposal");
    /** True when this fiber opened the domain (so it owns the close); false when reusing a facility-held one. */
    __publicField(this, "openedDomain", false);
    this.providerConfig = {
      providerName: config.providerName,
      command: config.command,
      mode: config.mode,
      model: config.model,
      effort: config.effort,
      extraArgs: config.extraArgs,
      printTimeoutMs: config.printTimeoutMs,
      maxOutputBytes: config.maxOutputBytes,
      graceMs: config.graceMs
    };
    this.transportMode = () => config.transport.get();
    this.readPermissionPreset = () => config.permissionPreset.get();
    this.catalog = new ModelCatalog(
      (command) => ctx.subprocess.resolveExecutable(command, void 0, void 0),
      async (argv) => {
        const handle = ctx.subprocess.spawn({
          argv,
          cwd: homedir(),
          stdio: { stdin: "ignore", stdout: { maxBytes: 1024 * 1024 }, stderr: { maxBytes: 64 * 1024 } },
          graceMs: 5e3,
          signal: AbortSignal.timeout(15e3)
        });
        const outcome = await handle.done;
        if (outcome.exitCode !== 0) {
          const stderr = handle.collected.stderr?.readFrom(0).text ?? "";
          throw new Error(`agy models failed (exit ${String(outcome.exitCode)}): ${stderr.slice(0, 500)}`);
        }
        return handle.collected.stdout?.readFrom(0).text ?? "";
      },
      config.command
    );
    const quotaGateConfig = {
      enabled: () => config.quotaCheckEnabled.get(),
      thresholdPercent: () => config.quotaUsageThresholdPercent.get(),
      cacheTtlMs: () => config.quotaCacheTtlMs.get(),
      toolName: `subagent:${config.providerName}`
    };
    this.quotaGate = new QuotaGate(
      {
        resolveExecutable: (command) => ctx.subprocess.resolveExecutable(command, void 0, void 0),
        run: async (argv) => {
          const handle = ctx.subprocess.spawn({
            argv,
            cwd: homedir(),
            stdio: { stdin: "ignore", stdout: { maxBytes: 1024 * 1024 }, stderr: { maxBytes: 64 * 1024 } },
            graceMs: 5e3,
            signal: AbortSignal.timeout(15e3)
          });
          const outcome = await handle.done;
          if (outcome.exitCode !== 0) {
            const stderr = handle.collected.stderr?.readFrom(0).text ?? "";
            throw new Error(`agy usage failed (exit ${String(outcome.exitCode)}): ${stderr.slice(0, 500)}`);
          }
          return handle.collected.stdout?.readFrom(0).text ?? "";
        },
        command: config.command
      },
      quotaGateConfig,
      // The approval seam is composed by the base bundle; consume it
      // opportunistically so a deployment without it degrades to the gate's
      // documented fail-closed behaviour instead of failing plugin load.
      () => ctx.get("approval")
    );
    this.ready = this.openDomain(ctx);
    ctx.effect(() => {
      let disposed = false;
      this.ready.then((domain) => {
        if (disposed) return;
        const useCases = () => [...domain.table("use_cases").entries()].map(([, value]) => value);
        const acpConfig = {
          providerName: config.providerName,
          command: config.command,
          mode: config.mode,
          model: config.model,
          effort: config.effort,
          extraArgs: config.extraArgs,
          printTimeoutMs: config.printTimeoutMs,
          maxOutputBytes: config.maxOutputBytes,
          graceMs: config.graceMs,
          permissionMode: () => config.permissionMode.get()
        };
        const mirrorChangeNotifier = (parentSessionId) => {
          this.mirrorChanges.notify(parentSessionId);
        };
        const headlessProvider = new AntigravityProvider(
          { subprocess: ctx.subprocess, useCases, quotaGate: this.quotaGate },
          this.providerConfig,
          this.readPermissionPreset
        );
        const acpProvider = new AcpAntigravityProvider(
          {
            resolveExecutable: (command, env, signal) => ctx.subprocess.resolveExecutable(command, env, signal),
            useCases,
            quotaGate: this.quotaGate,
            approval: () => ctx.get("approval"),
            // I6: Pass live getters so a late-loading or restarting
            // sessions/sessionData service is picked up on the next delegation
            // instead of being snapshotted once at startup. The effect seam
            // lets the mirror register its enter/announce publication as a
            // fiber-owned effect (DSH 0.3 session construction).
            sessions: () => ctx.get("sessions"),
            sessionData: () => ctx.get("sessionData"),
            effect: (execute, label) => {
              void ctx.effect(execute, label);
            },
            onChange: mirrorChangeNotifier,
            logger: ctx.logger("subagent-antigravity-acp"),
            spawnAcpProcess: (opts) => {
              const child = spawn(opts.executable, opts.args, {
                cwd: opts.cwd,
                stdio: ["pipe", "pipe", "pipe"],
                env: opts.env
              });
              child.on("error", () => {
              });
              child.stdin.on("error", () => {
              });
              const client = new AcpClient({
                stdin: child.stdin,
                stdout: child.stdout,
                stderr: child.stderr,
                requestTimeoutMs: acpConfig.printTimeoutMs,
                graceMs: acpConfig.graceMs
              });
              child.on("close", () => {
                client.markClosed();
              });
              return { process: child, client };
            }
          },
          acpConfig
        );
        const delegating = new DelegatingProvider(
          headlessProvider,
          acpProvider,
          () => config.transport.get(),
          config.providerName
        );
        this.providerDisposal = ctx.subagents.registerProvider(delegating);
      }).catch(() => {
      });
      return () => {
        disposed = true;
        this.providerDisposal?.();
      };
    }, "antigravity-use-cases: provider registration");
    ctx.effect(() => async () => {
      if (this.openedDomain) {
        try {
          await (await this.ready).close();
        } catch {
        }
      }
    }, "antigravity-use-cases: domain close");
    ctx.effect(() => () => {
      this.lifetime.abort(new Error("antigravity-use-cases: service fiber disposed"));
    }, "antigravity-use-cases: mirror stream lifetime");
  }
  /**
   * Open the use-case domain, reusing an already-open one when the facility
   * still holds it (e.g. after a fiber restart within the same process, where
   * the domain name remains reserved). Returns the domain and sets
   * {@link openedDomain} when this call created it.
   */
  async openDomain(ctx) {
    const existing = ctx.storageDomain.get("antigravity_use_cases");
    if (existing !== void 0) {
      this.openedDomain = false;
      return existing;
    }
    this.openedDomain = true;
    return ctx.storageDomain.open(useCaseDomain);
  }
  async [(_a = Service.init, _list_dec = [Remote("list")], _models_dec = [Remote("models")], _quota_dec = [Remote("quota")], _transport_dec = [Remote("transport")], _permissionPreset_dec = [Remote("permissionPreset")], _setPermissionPreset_dec = [Remote("setPermissionPreset")], _setTransport_dec = [Remote("setTransport")], _mirrors_dec = [Remote("mirrors")], _mirrorsForSession_dec = [Remote("mirrorsForSession")], _mirrorSteps_dec = [Remote("mirrorSteps")], _mirrorEvents_dec = [Remote({ mode: "stream" })], _setQuotaConfig_dec = [Remote("setQuotaConfig")], _create_dec = [Remote("create")], _update_dec = [Remote("update")], _delete_dec = [Remote("delete")], _a)]() {
    await this.ready;
  }
  async list() {
    const domain = await this.ready;
    return [...domain.table("use_cases").entries()].map(([, value]) => value);
  }
  async models() {
    return this.catalog.list();
  }
  async quota() {
    return this.quotaGate.current();
  }
  async transport() {
    return { mode: this.transportMode() };
  }
  async permissionPreset() {
    return { preset: this.readPermissionPreset() };
  }
  async setPermissionPreset(input) {
    if (!PERMISSION_PRESETS.includes(input.preset)) {
      return { ok: false, error: `preset must be one of ${PERMISSION_PRESETS.join(", ")}` };
    }
    const settings = this.ctx.get("settings");
    if (settings === void 0) {
      return { ok: false, error: "the settings service is not composed; the permission preset cannot be saved" };
    }
    try {
      await settings.update(SETTINGS_ENTRY_ID, { permissionPreset: input.preset }, input.expectedRevision);
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
    const row = settings.describe().find((candidate) => candidate.ns === SETTINGS_ENTRY_ID);
    return { ok: true, revision: row?.revision ?? 0 };
  }
  async setTransport(input) {
    if (input.mode !== "headless" && input.mode !== "acp") {
      return { ok: false, error: 'transport mode must be "headless" or "acp"' };
    }
    const settings = this.ctx.get("settings");
    if (settings === void 0) {
      return { ok: false, error: "the settings service is not composed; the transport mode cannot be saved" };
    }
    try {
      await settings.update(SETTINGS_ENTRY_ID, { transport: input.mode }, input.expectedRevision);
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
    const row = settings.describe().find((candidate) => candidate.ns === SETTINGS_ENTRY_ID);
    return { ok: true, revision: row?.revision ?? 0 };
  }
  async mirrors() {
    return listMirrorRuns(this.ctx.get("sessions"), this.ctx.get("sessionQuery"), this.ctx.get("sessionPersistence"), this.ctx.logger?.("subagent-antigravity-acp"));
  }
  async mirrorsForSession(parentSessionId) {
    return listMirrorRuns(this.ctx.get("sessions"), this.ctx.get("sessionQuery"), this.ctx.get("sessionPersistence"), this.ctx.logger?.("subagent-antigravity-acp"), parentSessionId);
  }
  async mirrorSteps(sessionId) {
    const run = await readMirrorRun(this.ctx.get("sessions"), this.ctx.get("sessionQuery"), this.ctx.get("sessionPersistence"), sessionId, this.ctx.logger?.("subagent-antigravity-acp"));
    if (run === void 0) throw notFound(sessionId);
    return run.steps;
  }
  async *mirrorEvents(parentSessionId, signal) {
    yield* mirrorChangeStream(this.mirrorChanges, parentSessionId, AbortSignal.any([signal, this.lifetime.signal]));
  }
  async setQuotaConfig(input) {
    const settings = this.ctx.get("settings");
    if (settings === void 0) {
      return { ok: false, error: "the settings service is not composed; the quota threshold cannot be saved" };
    }
    const patch = {};
    if (typeof input.enabled === "boolean") patch.quotaCheckEnabled = input.enabled;
    if (typeof input.thresholdPercent === "number" && Number.isFinite(input.thresholdPercent) && input.thresholdPercent >= 0 && input.thresholdPercent <= 100) {
      patch.quotaUsageThresholdPercent = input.thresholdPercent;
    }
    if (typeof input.cacheTtlMs === "number" && Number.isFinite(input.cacheTtlMs) && input.cacheTtlMs >= 1e3) {
      patch.quotaCacheTtlMs = input.cacheTtlMs;
    }
    if (Object.keys(patch).length === 0) {
      return { ok: false, error: "no valid quota setting was supplied" };
    }
    try {
      await settings.update(SETTINGS_ENTRY_ID, patch, input.expectedRevision);
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
    const row = settings.describe().find((candidate) => candidate.ns === SETTINGS_ENTRY_ID);
    return { ok: true, revision: row?.revision ?? 0 };
  }
  async create(input) {
    const name = typeof input.name === "string" ? input.name.trim() : "";
    const description = typeof input.description === "string" ? input.description.trim() : "";
    if (name === "") throw invalid("name must be a non-empty string");
    if (description === "") throw invalid("description must be a non-empty string");
    const model = typeof input.model === "string" ? input.model.trim() : "";
    const effort = typeof input.effort === "string" ? input.effort.trim() : "";
    validateEffort(effort);
    const mode = typeof input.mode === "string" ? input.mode.trim() : "";
    validateMode(mode);
    const sandbox = input.sandbox === true;
    const permissionPreset = typeof input.permissionPreset === "string" ? input.permissionPreset.trim() : "";
    if (permissionPreset !== "") validatePreset(permissionPreset);
    const keywords = normalizeKeywords(input.keywords);
    const now = Date.now();
    const record = {
      id: randomUUID3(),
      name,
      description,
      keywords,
      model,
      effort,
      mode,
      sandbox,
      permissionPreset,
      createdAt: now,
      updatedAt: now
    };
    const domain = await this.ready;
    await domain.table("use_cases").put(record.id, record);
    return record;
  }
  async update(update) {
    const domain = await this.ready;
    const table = domain.table("use_cases");
    const current = table.get(update.id);
    if (current === void 0) throw notFound(update.id);
    const next = {
      ...current,
      name: update.name !== void 0 ? update.name.trim() : current.name,
      description: update.description !== void 0 ? update.description.trim() : current.description,
      keywords: update.keywords !== void 0 ? normalizeKeywords(update.keywords) : current.keywords,
      model: update.model !== void 0 ? update.model.trim() : current.model,
      effort: update.effort !== void 0 ? update.effort.trim() : current.effort,
      mode: update.mode !== void 0 ? update.mode.trim() : current.mode,
      sandbox: update.sandbox !== void 0 ? update.sandbox === true : current.sandbox,
      permissionPreset: update.permissionPreset !== void 0 ? update.permissionPreset.trim() : current.permissionPreset,
      updatedAt: Date.now()
    };
    if (next.name === "") throw invalid("name must be a non-empty string");
    if (next.description === "") throw invalid("description must be a non-empty string");
    validateEffort(next.effort);
    validateMode(next.mode);
    if (next.permissionPreset !== "") validatePreset(next.permissionPreset);
    await table.put(next.id, next);
    return next;
  }
  async delete(id) {
    const domain = await this.ready;
    return domain.table("use_cases").delete(id);
  }
};
_init = __decoratorStart(_b);
__decorateElement(_init, 1, "list", _list_dec, AntigravityUseCasesService);
__decorateElement(_init, 1, "models", _models_dec, AntigravityUseCasesService);
__decorateElement(_init, 1, "quota", _quota_dec, AntigravityUseCasesService);
__decorateElement(_init, 1, "transport", _transport_dec, AntigravityUseCasesService);
__decorateElement(_init, 1, "permissionPreset", _permissionPreset_dec, AntigravityUseCasesService);
__decorateElement(_init, 1, "setPermissionPreset", _setPermissionPreset_dec, AntigravityUseCasesService);
__decorateElement(_init, 1, "setTransport", _setTransport_dec, AntigravityUseCasesService);
__decorateElement(_init, 1, "mirrors", _mirrors_dec, AntigravityUseCasesService);
__decorateElement(_init, 1, "mirrorsForSession", _mirrorsForSession_dec, AntigravityUseCasesService);
__decorateElement(_init, 1, "mirrorSteps", _mirrorSteps_dec, AntigravityUseCasesService);
__decorateElement(_init, 1, "mirrorEvents", _mirrorEvents_dec, AntigravityUseCasesService);
__decorateElement(_init, 1, "setQuotaConfig", _setQuotaConfig_dec, AntigravityUseCasesService);
__decorateElement(_init, 1, "create", _create_dec, AntigravityUseCasesService);
__decorateElement(_init, 1, "update", _update_dec, AntigravityUseCasesService);
__decorateElement(_init, 1, "delete", _delete_dec, AntigravityUseCasesService);
__decoratorMetadata(_init, AntigravityUseCasesService);
__publicField(AntigravityUseCasesService, "inject", ["subagents", "subprocess", "storageDomain"]);
__publicField(AntigravityUseCasesService, "Config", z2.object({
  providerName: z2.string().default("antigravity"),
  command: z2.string().default("agy"),
  mode: z2.string().default("accept-edits"),
  model: z2.string().default(""),
  effort: z2.string().default(""),
  extraArgs: z2.array(z2.string()).default([]),
  printTimeoutMs: z2.number().default(36e5),
  maxOutputBytes: z2.number().default(16 * 1024 * 1024),
  graceMs: z2.number().default(5e3),
  transport: z2.string().pattern(/^(headless|acp)$/).default("headless").volatile(),
  // How the ACP transport answers the agent's session/request_permission
  // prompts: auto-allow (default), auto-deny, or ask (raises a DSH approval
  // card per prompt; fails closed when no approval channel is available).
  permissionMode: z2.string().pattern(/^(auto-allow|auto-deny|ask)$/).default("auto-allow").volatile(),
  // Workspace permission preset for headless delegations: off (default, no
  // extra rules), workspace-readonly (read_file of the child cwd),
  // workspace-git (read_file + command(git)), or full-auto (read/write +
  // all commands). Applied per delegation via `agy -p --settings <json>`,
  // scoped to the delegation's workspace. Headless-only: `agy acp` has no
  // --settings flag; ACP permissions go through permissionMode instead.
  permissionPreset: z2.string().pattern(/^(off|workspace-readonly|workspace-git|full-auto)$/).default("off").volatile(),
  // Pre-delegation quota gate: before each delegation, probe `agy usage`
  // and ask the user for one-shot permission (through ctx.approval) when
  // any quota bucket's usage is at or above the threshold percent.
  // The fields are volatile so the Plugins page's generated configuration
  // form renders them (dsh-settings only projects volatile fields).
  quotaCheckEnabled: z2.boolean().default(false).volatile(),
  quotaUsageThresholdPercent: z2.number().min(0).max(100).default(80).volatile(),
  quotaCacheTtlMs: z2.number().min(1e3).default(6e4).volatile()
}));
var index_default = AntigravityUseCasesService;
export {
  AntigravityUseCasesService,
  index_default as default
};

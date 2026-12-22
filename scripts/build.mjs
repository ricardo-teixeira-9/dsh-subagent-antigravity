#!/usr/bin/env node
/**
 * Build the host and client bundles for dsh-subagent-antigravity.
 *
 * Uses the pinned esbuild devDependency (falls back to npx when node_modules
 * is absent). Host: ESM (dist/host.js), node22, external DSH packages
 * (resolved from the profile). The host MUST be ESM: DSH core concurrently
 * dynamic-import()s the ESM DSH packages at boot, and a CJS require() of
 * those modules mid-import crashes with ERR_INTERNAL_ASSERTION
 * ("Unexpected module status 0"). Client: browser bundle wrapped in the
 * window.__ModuleLoader__.load registration, external react + DSH seeds.
 */
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync, mkdirSync, rmSync, symlinkSync, lstatSync, existsSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const dist = join(root, 'dist')
mkdirSync(dist, { recursive: true })

function esbuild(args) {
  const local = join(root, 'node_modules', '.bin', 'esbuild')
  if (existsSync(local)) return execFileSync(local, args, { stdio: 'inherit', cwd: root })
  return execFileSync('npx', ['--yes', 'esbuild', ...args], { stdio: 'inherit', cwd: root })
}

const hostExternals = [
  '@deepseek-ai/cordis',
  '@deepseek-ai/dsh-typert-protocol',
  '@deepseek-ai/dsh-llm',
  '@deepseek-ai/dsh-subagent',
  '@deepseek-ai/dsh-session',
  // Session-data layer (0.3.x): the mirror imports SessionData/
  // SessionDataService types from dsh-session-data (whose augmentation types
  // SessionStore's data-construction members). The link exists for
  // typecheck/test resolution; the bundle's runtime import is type-only and
  // stripped by esbuild.
  '@deepseek-ai/dsh-session-data',
  '@deepseek-ai/dsh-session-persistence',
  '@deepseek-ai/dsh-session-query',
  '@deepseek-ai/dsh-subprocess',
  '@deepseek-ai/schemastery',
  '@deepseek-ai/dsh-storage-domain',
  'zod',
]

/**
 * The plugin lives OUTSIDE the DSH profile tree and is linked into it, so
 * Node's ESM resolution walks up from the plugin's real path and finds no
 * node_modules — its bare imports of the DSH packages would fail with
 * ERR_MODULE_NOT_FOUND. Resolve each external from a DSH installation and
 * symlink it into a local node_modules so the bundle's bare specifiers
 * resolve. Idempotent. The DSH root is located via, in order:
 *   1. $DSH_PLUGIN_DEV_ROOT (explicit override, e.g. the profile dir)
 *   2. the global @deepseek-ai/dsh installation (node's own resolution)
 *   3. ~/.dsh/profiles/<name> directories that contain node_modules
 */
function findDshRequireRoot() {
  const candidates = []
  if (process.env.DSH_PLUGIN_DEV_ROOT) candidates.push(process.env.DSH_PLUGIN_DEV_ROOT)
  try {
    candidates.push(dirname(dirname(fileURLToPath(import.meta.resolve('@deepseek-ai/dsh')))))
  } catch { /* not globally installed */ }
  const profilesRoot = join(process.env.HOME ?? '', '.dsh', 'profiles')
  if (existsSync(profilesRoot)) {
    try {
      for (const entry of readdirSync(profilesRoot, { withFileTypes: true })) {
        if (entry.isDirectory()) candidates.push(join(profilesRoot, entry.name))
      }
    } catch { /* unreadable */ }
  }
  for (const candidate of candidates) {
    if (existsSync(join(candidate, 'node_modules'))) return candidate
  }
  return undefined
}

function linkExternals() {
  const devRoot = findDshRequireRoot()
  if (devRoot === undefined) {
    console.warn('linkExternals: no DSH installation found (set DSH_PLUGIN_DEV_ROOT); skipping symlink step')
    return
  }
  const profileRequire = createRequire(join(devRoot, 'cordis.yml'))
  const localModules = join(root, 'node_modules')
  for (const name of hostExternals) {
    let entry
    try {
      entry = profileRequire.resolve(name)
    } catch {
      console.warn(`linkExternals: cannot resolve ${name}; skipping symlink`)
      continue
    }
    // Walk up from the resolved entry to the package root (the dir holding
    // package.json); Node's bare-specifier resolution needs that root.
    let target = dirname(entry)
    while (target !== dirname(target) && !existsSync(join(target, 'package.json'))) target = dirname(target)
    const linkPath = join(localModules, name)
    mkdirSync(dirname(linkPath), { recursive: true })
    try {
      const st = lstatSync(linkPath)
      if (st.isSymbolicLink()) rmSync(linkPath)
      else if (st.isDirectory()) rmSync(linkPath, { recursive: true })
      else rmSync(linkPath)
    } catch { /* does not exist yet */ }
    symlinkSync(target, linkPath, 'dir')
  }
}

esbuild([
  join(root, 'host', 'index.ts'),
  '--bundle', '--format=esm', '--platform=node', '--target=node22',
  ...hostExternals.map(name => `--external:${name}`),
  '--outfile=dist/host.js',
])
linkExternals()

const clientExternals = [
  'react',
  'react-dom',
  'react/jsx-runtime',
  '@deepseek-ai/dsh-client-ui-primitives',
  '@deepseek-ai/dsh-client-store',
  '@deepseek-ai/dsh-client-ui-slots',
  '@deepseek-ai/dsh-client-ui-renderer',
  '@deepseek-ai/dsh-client-locale',
  '@deepseek-ai/dsh-api-remotes',
  'zod',
]
// NOTE: '@deepseek-ai/dsh-typert-protocol/remote-info' is BUNDLED (not a
// client externals entry): the browser module loader has no registered module
// for that subpath — shipped DSH client plugins inline createTypertRemoteInfo
// the same way (see dsh-client-ui-action-cards).

const clientOut = join(dist, 'client-bundle.js')
esbuild([
  join(root, 'client', 'index.ts'),
  '--bundle', '--format=cjs', '--platform=browser', '--target=es2022', '--jsx=automatic',
  ...clientExternals.map(name => `--external:${name}`),
  '--outfile=dist/client-bundle.js',
])

const bundle = readFileSync(clientOut, 'utf8')
const wrapped = `
window.__ModuleLoader__.load({id:'dsh-subagent-antigravity',factory:require=>{var module={exports:{}};var exports=module.exports;Object.defineProperty(exports,Symbol.toStringTag,{value:'Module'});
${bundle}
return module.exports}});
`
writeFileSync(join(dist, 'client.js'), wrapped)
rmSync(clientOut)
console.log('wrote dist/client.js', wrapped.length, 'bytes')

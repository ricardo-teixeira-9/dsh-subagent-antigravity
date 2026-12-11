/**
 * Unit tests for the workspace permission preset builder.
 *
 * Run with: `node --test --experimental-strip-types host/presets.test.ts`
 * or via `npm test` (which wires the flag automatically).
 *
 * @module dsh-subagent-antigravity/host/presets.test
 */

import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  PERMISSION_PRESETS,
  validatePermissionPreset,
  buildPresetSettings,
  presetSettingsArg,
  type PermissionPreset,
} from './presets.ts'

describe('PERMISSION_PRESETS', () => {
  it('contains exactly the four documented presets', () => {
    assert.deepEqual([...PERMISSION_PRESETS], ['off', 'workspace-readonly', 'workspace-git', 'full-auto'])
  })
})

describe('validatePermissionPreset', () => {
  it('accepts every valid preset', () => {
    for (const preset of PERMISSION_PRESETS) {
      assert.doesNotThrow(() => validatePermissionPreset(preset))
    }
  })

  it('rejects an unknown preset', () => {
    assert.throws(() => validatePermissionPreset('bogus'), /permissionPreset must be one of/)
  })

  it('rejects an empty string', () => {
    assert.throws(() => validatePermissionPreset(''), /permissionPreset must be one of/)
  })
})

describe('buildPresetSettings', () => {
  const WS = '/home/user/project'

  it('returns undefined for the off preset', () => {
    assert.equal(buildPresetSettings('off', WS), undefined)
  })

  it('scopes workspace-readonly to read_file of the workspace', () => {
    const settings = buildPresetSettings('workspace-readonly', WS)
    assert.deepEqual(settings, {
      toolPermission: 'always-proceed',
      permissions: { allow: [`read_file(${WS})`] },
    })
  })

  it('scopes workspace-git to read_file plus command(git)', () => {
    const settings = buildPresetSettings('workspace-git', WS)
    assert.deepEqual(settings, {
      toolPermission: 'always-proceed',
      permissions: { allow: [`read_file(${WS})`, 'command(git)'] },
    })
  })

  it('scopes full-auto to read, write, and all commands', () => {
    const settings = buildPresetSettings('full-auto', WS)
    assert.deepEqual(settings, {
      toolPermission: 'always-proceed',
      permissions: { allow: [`read_file(${WS})`, `write_file(${WS})`, 'command(*)'] },
    })
  })

  it('normalizes trailing slashes in the workspace path', () => {
    const settings = buildPresetSettings('workspace-readonly', '/home/user/project///')
    assert.deepEqual(settings, {
      toolPermission: 'always-proceed',
      permissions: { allow: ['read_file(/home/user/project)'] },
    })
  })

  it('handles the root workspace without producing an empty target', () => {
    const settings = buildPresetSettings('workspace-readonly', '/')
    assert.deepEqual(settings, {
      toolPermission: 'always-proceed',
      permissions: { allow: ['read_file(/)'] },
    })
  })

  it('sets toolPermission always-proceed for every non-off preset', () => {
    for (const preset of PERMISSION_PRESETS) {
      if (preset === 'off') continue
      const settings = buildPresetSettings(preset, WS)
      assert.equal((settings as { toolPermission: string }).toolPermission, 'always-proceed')
    }
  })

  it('produces JSON-serializable output for every non-off preset', () => {
    for (const preset of PERMISSION_PRESETS) {
      if (preset === 'off') continue
      const settings = buildPresetSettings(preset, WS)
      assert.notEqual(settings, undefined)
      const round = JSON.parse(JSON.stringify(settings)) as unknown
      assert.deepEqual(round, settings)
    }
  })
})

describe('presetSettingsArg', () => {
  const WS = '/home/user/project'

  it('returns undefined for the off preset', () => {
    assert.equal(presetSettingsArg('off', WS), undefined)
  })

  it('returns a JSON string for non-off presets', () => {
    const arg = presetSettingsArg('workspace-git', WS)
    assert.equal(typeof arg, 'string')
    const parsed = JSON.parse(arg!) as { toolPermission: string; permissions: { allow: string[] } }
    assert.equal(parsed.toolPermission, 'always-proceed')
    assert.deepEqual(parsed.permissions.allow, [`read_file(${WS})`, 'command(git)'])
  })
})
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

  it('scopes workspace-readonly to read_file with deny rules for writes and commands', () => {
    const settings = buildPresetSettings('workspace-readonly', WS)
    assert.deepEqual(settings, {
      toolPermission: 'always-proceed',
      permissions: {
        allow: [`read_file(${WS})`],
        deny: ['write_file(*)', 'command(*)'],
      },
    })
  })

  it('scopes workspace-git to read_file plus command(git) with deny for writes', () => {
    const settings = buildPresetSettings('workspace-git', WS)
    assert.deepEqual(settings, {
      toolPermission: 'always-proceed',
      permissions: {
        allow: [`read_file(${WS})`, 'command(git)'],
        deny: ['write_file(*)'],
      },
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
      permissions: {
        allow: ['read_file(/home/user/project)'],
        deny: ['write_file(*)', 'command(*)'],
      },
    })
  })

  it('handles the root workspace without producing an empty target', () => {
    const settings = buildPresetSettings('workspace-readonly', '/')
    assert.deepEqual(settings, {
      toolPermission: 'always-proceed',
      permissions: {
        allow: ['read_file(/)'],
        deny: ['write_file(*)', 'command(*)'],
      },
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
    const parsed = JSON.parse(arg!) as { toolPermission: string; permissions: { allow: string[]; deny: string[] } }
    assert.equal(parsed.toolPermission, 'always-proceed')
    assert.deepEqual(parsed.permissions.allow, [`read_file(${WS})`, 'command(git)'])
    assert.deepEqual(parsed.permissions.deny, ['write_file(*)'])
  })
})
// ---------------------------------------------------------------------------
// Regression tests for the round-3 review fixes (C1: deny rules, escape
// order, Windows absolute paths).
// ---------------------------------------------------------------------------

describe('presets round-3 regression', () => {
  it('workspace-readonly denies all writes and commands', () => {
    const settings = buildPresetSettings('workspace-readonly', '/home/user/proj') as {
      permissions: { allow: string[]; deny: string[] }
    }
    assert.ok(settings.permissions.deny.includes('write_file(*)'))
    assert.ok(settings.permissions.deny.includes('command(*)'))
  })

  it('workspace-git denies writes but allows git commands', () => {
    const settings = buildPresetSettings('workspace-git', '/home/user/proj') as {
      permissions: { allow: string[]; deny: string[] }
    }
    assert.ok(settings.permissions.deny.includes('write_file(*)'))
    assert.ok(settings.permissions.allow.includes('command(git)'))
    // Should NOT deny all commands (git must work).
    assert.ok(!settings.permissions.deny.includes('command(*)'))
  })

  it('full-auto has no deny rules', () => {
    const settings = buildPresetSettings('full-auto', '/home/user/proj') as {
      permissions: { allow: string[]; deny?: string[] }
    }
    assert.equal(settings.permissions.deny, undefined)
  })

  it('escapes backslashes before parentheses in workspace path', () => {
    // A path containing both \ and ) must escape \ first, then ).
    const ws = '/tmp/back\\slash)paren'
    const settings = buildPresetSettings('workspace-readonly', ws) as {
      permissions: { allow: string[] }
    }
    const rule = settings.permissions.allow[0]!
    // The rule should contain escaped backslash (\\) and escaped paren (\)).
    // Raw path: /tmp/back\slash)paren → escaped: /tmp/back\\slash\)paren
    // Correct escape order yields: read_file(/tmp/back\\slash\)paren)
    // (literal: two backslashes, "slash", backslash+paren, "paren").
    assert.ok(rule.includes('\\\\'), `expected escaped backslash in: ${rule}`)
    assert.ok(rule.includes('\\)'), `expected escaped paren in: ${rule}`)
    // Verify escape order: inside the read_file(...) argument (between the
    // opening '(' and the final closing ')'), every ')' must be preceded by
    // a backslash. The trailing ')' of read_file(...) is NOT part of the
    // argument and is expected to be unescaped.
    const argStart = rule.indexOf('read_file(') + 'read_file('.length
    const arg = rule.slice(argStart, rule.length - 1)
    for (let i = 0; i < arg.length; i++) {
      if (arg[i] === ')') {
        assert.ok(i > 0 && arg[i - 1] === '\\', `unescaped ) at index ${i} in argument: ${arg}`)
      }
    }
  })

  it('accepts Windows absolute paths with forward slashes', () => {
    const settings = buildPresetSettings('workspace-readonly', 'C:/Users/user/project')
    assert.notEqual(settings, undefined)
    const s = settings as { permissions: { allow: string[] } }
    assert.ok(s.permissions.allow[0]!.startsWith('read_file(C:/Users/user/project'))
  })

  it('accepts Windows absolute paths with backslashes', () => {
    const settings = buildPresetSettings('workspace-readonly', 'C:\\Users\\user\\project')
    assert.notEqual(settings, undefined)
  })

  it('rejects relative paths', () => {
    assert.throws(() => buildPresetSettings('workspace-readonly', 'relative/path'), /absolute path/)
  })

  it('rejects bare drive letters', () => {
    assert.throws(() => buildPresetSettings('workspace-readonly', 'C:'), /absolute path/)
  })
})

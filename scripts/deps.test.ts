import { describe, expect, it } from 'vitest'
import {
  directCrates,
  formatRows,
  isMajor,
  parseBunOutdated,
  parseCargoDryRun,
  rangeDifferences,
} from './deps'

describe('parseBunOutdated', () => {
  it('reads the table, keeping dev markers and minimum-age stars', () => {
    const output = `bun outdated v1.4.5 (a7733435c)
|----------------------------------------------------------------------|
| Package                           | Current  | Update    | Latest    |
|-----------------------------------|----------|-----------|-----------|
| @codemirror/view                  | 6.43.15  | 6.44.2    | 6.44.2    |
|-----------------------------------|----------|-----------|-----------|
| knip (dev)                        | 6.45.1   | 6.50.0 *  | 6.50.0 *  |
|----------------------------------------------------------------------|
Note: The * indicates that version isn't true latest due to minimum release age
`
    expect(parseBunOutdated(output)).toEqual([
      {
        name: '@codemirror/view',
        current: '6.43.15',
        update: '6.44.2',
        latest: '6.44.2',
      },
      {
        name: 'knip (dev)',
        current: '6.45.1',
        update: '6.50.0 *',
        latest: '6.50.0 *',
      },
    ])
  })

  it('reads nothing when everything is up to date', () => {
    expect(parseBunOutdated('bun outdated v1.4.5 (a7733435c)\n')).toEqual([])
  })
})

describe('isMajor', () => {
  it('compares majors, and minors below 1.0', () => {
    expect(isMajor('30.1.3', '31.0.1')).toBe(true)
    expect(isMajor('6.43.15', '6.44.2')).toBe(false)
    expect(isMajor('0.75.0', '0.81.0')).toBe(true)
    expect(isMajor('0.75.0', '0.75.3')).toBe(false)
  })
})

describe('parseCargoDryRun', () => {
  it('splits updates in range from those beyond it', () => {
    const output = `     Locking 168 packages to highest compatible versions
    Updating wry v0.57.1 -> v0.58.2
      Adding zeroize_derive v1.5.0
    Removing winnow v0.5.40
   Unchanged serde-saphyr v2.1.1 (available: v2.2.0)
   Unchanged specta v2.0.0-rc.26 (available: v2.0.0-rc.28)
note: to see how you depend on a package, run \`cargo tree --invert <dep>@<ver>\`
`
    const { inRange, beyondRange } = parseCargoDryRun(output)
    expect([...inRange]).toEqual([
      ['wry', { current: '0.57.1', update: '0.58.2' }],
    ])
    expect([...beyondRange]).toEqual([
      ['serde-saphyr', { current: '2.1.1', latest: '2.2.0' }],
      ['specta', { current: '2.0.0-rc.26', latest: '2.0.0-rc.28' }],
    ])
  })
})

describe('directCrates', () => {
  it('names every dependency table, platform ones and renames included', () => {
    const crates = directCrates({
      dependencies: { serde: '1', yaml: { package: 'serde-saphyr' } },
      'dev-dependencies': { tempfile: '3' },
      'build-dependencies': { 'tauri-build': '2' },
      target: {
        'cfg(target_os = "macos")': { dependencies: { objc2: '0.6' } },
      },
    })
    expect([...crates].sort()).toEqual([
      'objc2',
      'serde',
      'serde-saphyr',
      'tauri-build',
      'tempfile',
    ])
  })
})

describe('formatRows', () => {
  it('shows the in-range and latest versions only when newer, and marks majors', () => {
    expect(
      formatRows([
        { name: 'vite', current: '8.3.8', update: '8.4.1', latest: '8.4.1' },
        {
          name: 'jsdom',
          current: '30.1.3',
          update: '30.1.3',
          latest: '31.0.1',
        },
      ])
    ).toBe(
      [
        '  package  current     in range    latest',
        '  vite     8.3.8       8.4.1',
        '  jsdom    30.1.3                  31.0.1      major',
      ].join('\n')
    )
  })
})

describe('rangeDifferences', () => {
  it('lists packages whose ranges differ, with the sites asking for each', () => {
    expect(
      rangeDifferences([
        { name: 'demo', dependencies: { astro: '^7.4.13', react: '^19.3.1' } },
        { name: 'dummy', dependencies: { astro: '^7.4.13' } },
        { name: 'version-astro-7', dependencies: { astro: '^7.4.14' } },
      ])
    ).toEqual(['astro  ^7.4.13 (demo, dummy)  ^7.4.14 (version-astro-7)'])
  })
})

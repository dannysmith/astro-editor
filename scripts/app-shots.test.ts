import { PNG } from 'pngjs'
import { describe, expect, it } from 'vitest'
import {
  contactSheets,
  frameCrop,
  frameWindow,
  selectShots,
  shotFileName,
  SHOTS,
  shrinkOntoSheet,
} from './app-shots'

function solidPng(width: number, height: number, alpha = 255) {
  const png = new PNG({ width, height })
  png.data.fill(200)
  for (let i = 3; i < png.data.length; i += 4) png.data[i] = alpha
  return PNG.sync.write(png)
}

describe('shotFileName', () => {
  it('marks only the dark one', () => {
    expect(shotFileName('git-tab', 'light')).toBe('git-tab.screenshot.png')
    expect(shotFileName('git-tab', 'dark')).toBe('git-tab.screenshot.dark.png')
  })
})

describe('shrinkOntoSheet', () => {
  it('shrinks by the factor', () => {
    const out = shrinkOntoSheet(PNG.sync.read(solidPng(30, 13)), 3)
    expect([out.width, out.height]).toEqual([10, 4])
    expect(out.data[0]).toBe(200)
  })

  it('lays transparent pixels on the sheet background', () => {
    const out = shrinkOntoSheet(PNG.sync.read(solidPng(3, 3, 0)), 3)
    expect([...out.data]).toEqual([212, 212, 212, 255])
  })
})

describe('contactSheets', () => {
  const row = {
    label: 'a-shot',
    images: [solidPng(300, 300), solidPng(300, 300)],
  }

  it('puts a row of images side by side with padding', () => {
    const [sheet] = contactSheets([row])
    const png = PNG.sync.read(sheet!)
    expect(png.width).toBe(40 + 100 + 24 + 100 + 40)
  })

  it('starts another sheet rather than pass the height limit', () => {
    expect(contactSheets([row, row, row], { maxHeight: 400 })).toHaveLength(2)
  })
})

describe('frameWindow', () => {
  const framed = PNG.sync.read(frameWindow(solidPng(200, 120)))
  const alpha = (x: number, y: number) =>
    framed.data[(y * framed.width + x) * 4 + 3]

  it('adds the native capture margins', () => {
    expect(framed.width).toBe(292)
    expect(framed.height).toBe(212)
  })

  it('keeps the window opaque and rounds its corners', () => {
    expect(alpha(146, 100)).toBe(255)
    expect(alpha(46, 38)).toBeLessThan(40)
  })

  it('casts the shadow downwards', () => {
    expect(alpha(146, 160)).toBeGreaterThan(alpha(146, 35)!)
    expect(alpha(0, 0)).toBe(0)
  })
})

describe('frameCrop', () => {
  const pixel = (theme: 'light' | 'dark', x: number, y: number) => {
    const png = PNG.sync.read(frameCrop(solidPng(100, 60), theme))
    const i = (y * png.width + x) * 4
    return { grey: png.data[i]!, alpha: png.data[i + 3]! }
  }

  it('mounts the shot on a mat with rounded corners', () => {
    const framed = PNG.sync.read(frameCrop(solidPng(100, 60), 'light'))
    expect([framed.width, framed.height]).toEqual([156, 116])
    expect(pixel('light', 0, 0).alpha).toBe(0)
    expect(pixel('light', 78, 58)).toEqual({ grey: 200, alpha: 255 })
  })

  it('tints the mat translucently, darker in light and lighter in dark', () => {
    for (const theme of ['light', 'dark'] as const) {
      const { alpha } = pixel(theme, 78, 14)
      expect(alpha).toBeGreaterThan(0)
      expect(alpha).toBeLessThan(64)
    }
    expect(pixel('light', 78, 14).grey).toBeLessThan(32)
    expect(pixel('dark', 78, 14).grey).toBe(255)
  })
})

describe('selectShots', () => {
  it('returns every shot without names', () => {
    expect(selectShots([])).toBe(SHOTS)
  })

  it('rejects an unknown name', () => {
    expect(() => selectShots(['nope'])).toThrow('no shot called "nope"')
  })
})

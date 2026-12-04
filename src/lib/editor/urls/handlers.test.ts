import { describe, it, expect, vi } from 'vitest'
import { openPath } from '@tauri-apps/plugin-opener'
import { makeEditor } from '@/test/editor'
import { handleUrlClick } from './handlers'

vi.mock('@tauri-apps/plugin-opener', () => ({ openPath: vi.fn() }))

/**
 * Clicks a view of `markup` where its `|` is, or outside the text if it has
 * none. jsdom can't lay out a view to find the position from coordinates
 */
const click = (markup: string, altKey: boolean) => {
  const view = makeEditor(markup.replaceAll('|', ''))
  vi.spyOn(view, 'posAtCoords').mockReturnValue(
    markup.includes('|') ? markup.indexOf('|') : null
  )
  return handleUrlClick(view, { altKey, clientX: 0, clientY: 0 } as MouseEvent)
}

describe('handleUrlClick', () => {
  it.each([
    ['Visit https://exa|mple.com today', true, 'https://example.com'],
    ['Visit |https://example.com today', true, 'https://example.com'],
    ['Visit https://example.com| today', true, 'https://example.com'],
    [
      'Visit https://example.com and https://git|hub.com',
      true,
      'https://github.com',
    ],
    [
      'Line 1\nSee [docs](https://exa|mple.com/docs).',
      true,
      'https://example.com/docs',
    ],
    ['Vis|it https://example.com today', true, null],
    ['Visit https://example.com today', true, null],
    ['Visit https://exa|mple.com today', false, null],
  ])('%j with alt %s opens %s', async (markup, altKey, opened) => {
    vi.mocked(openPath).mockResolvedValue()

    expect(await click(markup, altKey)).toBe(opened !== null)
    expect(vi.mocked(openPath).mock.calls).toEqual(
      opened === null ? [] : [[opened]]
    )
  })

  it('leaves the click to the editor when the URL fails to open', async () => {
    vi.mocked(openPath).mockRejectedValue(new Error('No browser'))

    expect(await click('Visit https://exa|mple.com today', true)).toBe(false)
  })
})

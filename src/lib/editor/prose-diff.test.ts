import { describe, expect, it } from 'vitest'
import { type DiffPart, proseDiff } from './prose-diff'

describe('the prose diff', () => {
  /** The texts a diff goes between, put back together from its parts */
  const sides = (parts: DiffPart[]) => [
    parts.map(p => (p.type === 'added' ? '' : p.text)).join(''),
    parts.map(p => (p.type === 'removed' ? '' : p.text)).join(''),
  ]

  it('keeps every word when the texts have more distinct lines than it can tell apart', () => {
    const lines = (word: string) =>
      Array.from({ length: 70_000 }, (_, i) => `${word} ${i}\n`).join('')
    const before = lines('old')
    const after = lines('new')
    expect(sides(proseDiff(before, after))).toEqual([before, after])
  })

  it('tells apart runs that would join into the same text', () => {
    expect(sides(proseDiff('a', 'b\0c'))).toEqual(['a', 'b\0c'])
    expect(sides(proseDiff('a\0b', 'c'))).toEqual(['a\0b', 'c'])
  })
})

import { describe, it, expect } from 'vitest'
import nlp from 'compromise'
import {
  isExcludedContent,
  isRangeBeingEdited,
  buildExclusionSet,
  getMatchRanges,
  isValidRange,
  processPosType,
} from './pos-matching'
import { POS_CONFIGS } from './constants'
import type {
  CompromiseDocument,
  CompromiseMatch,
  CompromiseMatches,
  PosConfig,
} from './types'

/**
 * A stand-in for a Compromise document, matching each tag to the words given,
 * for the filtering rules. `processPosType` is also tested on real Compromise
 */
function fakeDoc(
  matchesByTag: Record<
    string,
    Array<{ text: string; offset?: { start: number; length: number } }>
  >
): CompromiseDocument {
  return {
    match: (tag: string): CompromiseMatches => {
      const items = matchesByTag[tag] ?? []
      return {
        length: items.length,
        forEach: (callback: (match: CompromiseMatch) => void) => {
          for (const item of items) {
            callback({ text: () => item.text, offset: item.offset })
          }
        },
      }
    },
  }
}

const config = (settingKey: PosConfig['settingKey']) =>
  POS_CONFIGS.find(c => c.settingKey === settingKey)!

describe('isExcludedContent', () => {
  // `«…»` is the range checked
  it.each([
    ['Hello\n```\n«code» here\n```\nWorld', true],
    ['«```»\ncode\n```', true],
    ['Hello\n```\ncode\n```\n«World»', false],
    ['Hello `«code»` World', true],
    ['Hello «`»code` World', true],
    ['«Hello» `code` World', false],
    ['---\n«title»: Test\n---\nContent here', true],
    ['---\ntitle: Test\n---\n«Content» here', false],
    ['Hello\n---\n«title»: Test\n---', false],
    ['Click [«here»](https://example.com) to continue', true],
    ['Click [here](«https://example.com») to continue', true],
    ['«Click» [here](https://example.com) to continue', false],
    ['Just a «plain» sentence.', false],
  ])('%j: %s', (markup, expected) => {
    const from = markup.indexOf('«')
    const to = markup.indexOf('»') - 1
    const text = markup.replace(/[«»]/g, '')

    expect(isExcludedContent(text, from, to)).toBe(expected)
  })
})

describe('isRangeBeingEdited', () => {
  // The range 5–10 is left alone while the cursor is within two of it
  it.each([
    [-1, false],
    [2, false],
    [3, true],
    [5, true],
    [7, true],
    [10, true],
    [12, true],
    [13, false],
  ])('cursor at %i: %s', (cursor, expected) => {
    expect(isRangeBeingEdited(5, 10, cursor)).toBe(expected)
  })
})

describe('buildExclusionSet', () => {
  it("holds every tag's words in lowercase, skipping empty ones", () => {
    const doc = fakeDoc({
      '#Auxiliary': [{ text: 'Is' }, { text: '' }],
      '#Modal': [{ text: 'can' }],
    })

    expect(buildExclusionSet(doc, ['#Auxiliary', '#Modal'])).toEqual(
      new Set(['is', 'can'])
    )
  })
})

describe('getMatchRanges', () => {
  it('uses the offsets a match has', () => {
    const doc = fakeDoc({
      '#Noun': [{ text: 'cat', offset: { start: 4, length: 3 } }],
    })

    expect(getMatchRanges(doc, '#Noun', 'The cat ran.', new Set())).toEqual([
      { from: 4, to: 7, text: 'cat' },
    ])
  })

  it('finds every whole-word occurrence of a match without offsets', () => {
    const doc = fakeDoc({ '#Noun': [{ text: 'cat' }, { text: 'test+case' }] })
    const text = 'The cat saw a test+case and another cat, not a catalogue.'

    expect(getMatchRanges(doc, '#Noun', text, new Set())).toEqual([
      { from: 4, to: 7, text: 'cat' },
      { from: 36, to: 39, text: 'cat' },
      { from: 14, to: 23, text: 'test+case' },
    ])
  })

  it('skips excluded, empty and blank matches', () => {
    const doc = fakeDoc({
      '#Noun': [
        { text: 'He', offset: { start: 0, length: 2 } },
        { text: '', offset: { start: 0, length: 0 } },
        { text: '   ', offset: { start: 0, length: 3 } },
        { text: 'cat', offset: { start: 9, length: 3 } },
      ],
    })

    expect(
      getMatchRanges(doc, '#Noun', 'He has a cat.', new Set(['he']))
    ).toEqual([{ from: 9, to: 12, text: 'cat' }])
  })
})

describe('isValidRange', () => {
  it.each([
    ['a range in the text', 0, 5, [], true],
    ['a range starting before the text', -1, 5, [], false],
    ['a range ending after the text', 0, 20, [], false],
    ['an empty range', 5, 5, [], false],
    ['a range already highlighted', 0, 5, ['0-5'], false],
  ])('%s: %s', (_, from, to, processed, expected) => {
    const range = { from, to, text: 'Hello' }

    expect(isValidRange(range, 'Hello World', -1, new Set(processed))).toBe(
      expected
    )
  })
})

describe('processPosType', () => {
  it('highlights nouns but not pronouns, as Compromise tags them', () => {
    const text = 'He saw a big cat. The cat ran.'

    expect(
      processPosType(nlp(text), text, config('nouns'), -1, new Set())
    ).toEqual([
      { from: 13, to: 16, text: 'cat' },
      { from: 22, to: 25, text: 'cat' },
    ])
  })

  it('highlights verbs but not modals, as Compromise tags them', () => {
    const text = 'She can run.'

    expect(
      processPosType(nlp(text), text, config('verbs'), -1, new Set())
    ).toEqual([{ from: 8, to: 11, text: 'run' }])
  })

  it('leaves out words in code and words being edited', () => {
    const doc = fakeDoc({
      '#Noun': [
        { text: 'variable', offset: { start: 11, length: 8 } },
        { text: 'text', offset: { start: 30, length: 4 } },
        { text: 'cat', offset: { start: 39, length: 3 } },
      ],
    })
    const text = 'Some text `variable` and more text and a cat.'

    expect(processPosType(doc, text, config('nouns'), 40, new Set())).toEqual([
      { from: 30, to: 34, text: 'text' },
    ])
  })

  it('highlights a range once across parts of speech', () => {
    const doc = fakeDoc({
      '#Noun': [{ text: 'cat', offset: { start: 4, length: 3 } }],
      '#Adjective': [{ text: 'cat', offset: { start: 4, length: 3 } }],
    })
    const processed = new Set<string>()

    processPosType(doc, 'The cat ran.', config('nouns'), -1, processed)

    expect(
      processPosType(doc, 'The cat ran.', config('adjectives'), -1, processed)
    ).toEqual([])
  })
})

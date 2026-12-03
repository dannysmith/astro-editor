import { describe, it, expect } from 'vitest'
import nlp from 'compromise'
import {
  isExcludedContent,
  isRangeBeingEdited,
  getMatchRanges,
  isValidRange,
  processPosType,
} from './pos-matching'
import { POS_CONFIGS } from './constants'
import type { PosConfig } from './types'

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

describe('getMatchRanges', () => {
  it('tags each occurrence of a word by its own sentence', () => {
    const text = 'I run every day. The run was long.'
    const doc = nlp(text)

    expect(getMatchRanges(doc, config('verbs'))).toEqual([
      { from: 2, to: 5, text: 'run' },
      { from: 25, to: 28, text: 'was' },
    ])
    // "I" is a pronoun
    expect(getMatchRanges(doc, config('nouns'))).toEqual([
      { from: 12, to: 15, text: 'day' },
      { from: 21, to: 24, text: 'run' },
    ])
  })

  it('leaves the punctuation around a word out of its range', () => {
    const text = 'The “café” had cats.'

    expect(getMatchRanges(nlp(text), config('nouns'))).toEqual([
      { from: 5, to: 9, text: 'café' },
      { from: 15, to: 19, text: 'cats' },
    ])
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
  it('highlights nouns but not pronouns', () => {
    const text = 'He saw a big cat. The cat ran.'

    expect(
      processPosType(nlp(text), text, config('nouns'), -1, new Set())
    ).toEqual([
      { from: 13, to: 16, text: 'cat' },
      { from: 22, to: 25, text: 'cat' },
    ])
  })

  it('highlights verbs but not modals', () => {
    const text = 'She can run.'

    expect(
      processPosType(nlp(text), text, config('verbs'), -1, new Set())
    ).toEqual([{ from: 8, to: 11, text: 'run' }])
  })

  it('leaves out words in code and the word being edited', () => {
    const text = 'Some text `variable` and more text and a cat.'

    expect(
      processPosType(nlp(text), text, config('nouns'), 42, new Set())
    ).toEqual([
      { from: 5, to: 9, text: 'text' },
      { from: 30, to: 34, text: 'text' },
    ])
  })

  it('highlights a range once across parts of speech', () => {
    const text = 'The cat ran.'
    const processed = new Set<string>()

    processPosType(nlp(text), text, config('nouns'), -1, processed)

    expect(processed).toEqual(new Set(['4-7']))
    expect(
      processPosType(nlp(text), text, config('nouns'), -1, processed)
    ).toEqual([])
  })
})

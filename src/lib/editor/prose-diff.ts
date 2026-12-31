import { ChangeSet } from '@codemirror/state'
import DiffMatchPatch from 'diff-match-patch'

/** A stretch of the diff: text in both, only in `before`, or only in `after` */
export interface DiffPart {
  type: 'same' | 'removed' | 'added'
  text: string
}

const lineDiff = new DiffMatchPatch()
// Thousands of lines changed at once would freeze the window for seconds. Past
// this, what's left comes out as one changed run
lineDiff.Diff_Timeout = 0.2

const wordDiffer = new DiffMatchPatch()
// A long rewritten paragraph can take dmp a second to diff minimally, and a
// change on disk can arrive while the writer types. Past this it settles for
// a coarser diff, which may mark a few unchanged words in a heavily rewritten
// paragraph
wordDiffer.Diff_Timeout = 0.05

// Lines and line breaks, for the paragraph pass
const LINE = /[^\n]+|\n/g
// Words (with apostrophes and hyphens), or one other character. Spaces are
// one each, so a space typed next to a change never joins one in it
const WORD = /[\p{L}\p{N}’'_-]+|[^\p{L}\p{N}’'_-]/gu

/** The most distinct tokens one diff can tell apart: one per UTF-16 unit */
const MAX_TOKENS = 0xffff

/**
 * Diffs two texts token by token: each distinct token becomes one character
 * so diff-match-patch compares whole tokens rather than letters. Texts with
 * more distinct tokens than that come out as one change.
 */
function tokenDiff(
  dmp: DiffMatchPatch,
  before: string,
  after: string,
  pattern: RegExp,
  cleanup: boolean
): DiffPart[] {
  const tokens: string[] = []
  const ids = new Map<string, string>()
  const encode = (text: string) =>
    (text.match(pattern) ?? [])
      .map(token => {
        let id = ids.get(token)
        if (id === undefined) {
          id = String.fromCharCode(tokens.length + 1)
          ids.set(token, id)
          tokens.push(token)
        }
        return id
      })
      .join('')

  const encodedBefore = encode(before)
  const encodedAfter = encode(after)
  if (tokens.length > MAX_TOKENS) {
    return [
      { type: 'removed' as const, text: before },
      { type: 'added' as const, text: after },
    ].filter(part => part.text)
  }
  const diffs = dmp.diff_main(encodedBefore, encodedAfter, false)
  if (cleanup) dmp.diff_cleanupSemantic(diffs)
  return diffs.map(([op, encoded]) => ({
    type: op === 0 ? 'same' : op < 0 ? 'removed' : 'added',
    text: encoded
      .split('')
      .map(c => tokens[c.charCodeAt(0) - 1])
      .join(''),
  }))
}

/**
 * Diffs two texts word by word, then merges small equalities with semantic
 * cleanup, so a rewritten sentence reads as one replacement rather than
 * dozens of fragments, while a fixed typo stays one word
 */
const wordDiff = (before: string, after: string) =>
  tokenDiff(wordDiffer, before, after, WORD, true)

/**
 * Diffs prose: lines (paragraphs) first, then word by word within each run of
 * changed lines. Diffing words across the whole text lets semantic cleanup
 * swallow an unchanged paragraph between two edits. Line breaks are tokens of
 * their own, so a last line that gained a line break still matches.
 */
export function proseDiff(before: string, after: string): DiffPart[] {
  const parts: DiffPart[] = []
  let removed = ''
  let added = ''
  const flush = () => {
    if (removed && added) parts.push(...wordDiff(removed, added))
    else if (removed) parts.push({ type: 'removed', text: removed })
    else if (added) parts.push({ type: 'added', text: added })
    removed = added = ''
  }
  for (const part of tokenDiff(lineDiff, before, after, LINE, false)) {
    if (part.type === 'removed') removed += part.text
    else if (part.type === 'added') added += part.text
    else {
      flush()
      parts.push(part)
    }
  }
  flush()
  return parts
}

/**
 * The changes that turn `before` into `after` where only whitespace differs,
 * as when a formatter tidies a file, or null if any word does. `proseDiff` can
 * line up blank lines rather than the paragraphs between them, and take an
 * untouched paragraph as moved
 */
function whitespaceChanges(before: string, after: string): ChangeSet | null {
  // Whitespace at even places, words at odd ones
  const old = before.split(/(\S+)/)
  const now = after.split(/(\S+)/)
  if (old.length !== now.length) return null
  const specs: { from: number; to: number; insert: string }[] = []
  let pos = 0
  for (const [i, text] of old.entries()) {
    const insert = now[i]!
    if (text !== insert) {
      if (i % 2) return null
      specs.push({ from: pos, to: pos + text.length, insert })
    }
    pos += text.length
  }
  return ChangeSet.of(specs, before.length)
}

/**
 * The changes that turn `before` into `after`, word by word, as CodeMirror
 * changes. Each run of the diff is one replacement, so where two sets of
 * changes replaced the same words, mapping one over the other keeps them in
 * order
 */
export function proseChanges(before: string, after: string): ChangeSet {
  const whitespace = whitespaceChanges(before, after)
  if (whitespace) return whitespace
  const specs: { from: number; to: number; insert: string }[] = []
  let pos = 0
  let run: (typeof specs)[number] | null = null
  for (const { type, text } of proseDiff(before, after)) {
    if (type === 'same') {
      run = null
      pos += text.length
      continue
    }
    if (!run) specs.push((run = { from: pos, to: pos, insert: '' }))
    if (type === 'added') run.insert += text
    else run.to = pos += text.length
  }
  return ChangeSet.of(specs, before.length)
}

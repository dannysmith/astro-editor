import DiffMatchPatch from 'diff-match-patch'

/** A stretch of the diff: text in both, only in `before`, or only in `after` */
export interface DiffPart {
  type: 'same' | 'removed' | 'added'
  text: string
}

/** A character that's part of a word, as the word diff splits them */
export const WORD_CHAR = /[\p{L}\p{N}’'_-]/u

const lineDiff = new DiffMatchPatch()
lineDiff.Diff_Timeout = 0

const wordDiffer = new DiffMatchPatch()
// A long rewritten paragraph can take dmp a second to diff minimally, and the
// diff runs as the writer types. Past this it settles for a coarser diff,
// which may mark a few unchanged words in a heavily rewritten paragraph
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
 * The word diffs of recent runs of changed lines. Typing changes one run, so
 * the rest of a heavily changed document comes from here
 */
const runDiffs = new Map<string, Map<string, DiffPart[]>>()
let cachedRuns = 0

/**
 * Diffs two texts word by word, then merges small equalities with semantic
 * cleanup, so a rewritten sentence reads as one replacement rather than
 * dozens of fragments, while a fixed typo stays one word
 */
function wordDiff(before: string, after: string): DiffPart[] {
  const cached = runDiffs.get(before)?.get(after)
  if (cached) return cached
  const parts = tokenDiff(wordDiffer, before, after, WORD, true)
  if (cachedRuns > 200) {
    runDiffs.clear()
    cachedRuns = 0
  }
  const afters = runDiffs.get(before) ?? new Map<string, DiffPart[]>()
  runDiffs.set(before, afters.set(after, parts))
  cachedRuns++
  return parts
}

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

/**
 * Pure functions for POS matching and filtering.
 * These functions have no side effects and are easily testable.
 */

import type { CompromiseDocument, MatchRange, PosConfig } from './types'
import { warn as logWarn } from '@tauri-apps/plugin-log'

/**
 * Check if a position is within a code block or frontmatter
 */
export function isExcludedContent(
  text: string,
  from: number,
  to: number
): boolean {
  // Check if inside fenced code block (```...```)
  const fencedCodeBlocks = text.matchAll(/```[\s\S]*?```/g)
  for (const match of fencedCodeBlocks) {
    if (
      match.index !== undefined &&
      from >= match.index &&
      to <= match.index + match[0].length
    ) {
      return true
    }
  }

  // Check if inside inline code (`...`)
  const inlineCodeBlocks = text.matchAll(/`[^`\n]+`/g)
  for (const match of inlineCodeBlocks) {
    if (
      match.index !== undefined &&
      from >= match.index &&
      to <= match.index + match[0].length
    ) {
      return true
    }
  }

  // Check if inside frontmatter (---...---)
  const frontmatterMatch = text.match(/^---[\s\S]*?---/)
  if (frontmatterMatch && from < frontmatterMatch[0].length) {
    return true
  }

  // Check if inside link syntax [text](url)
  const linkMatches = text.matchAll(/\[([^\]]+)\]\([^)]+\)/g)
  for (const match of linkMatches) {
    if (
      match.index !== undefined &&
      from >= match.index &&
      to <= match.index + match[0].length
    ) {
      return true
    }
  }

  return false
}

/**
 * Check if a decoration range overlaps with the cursor position or nearby area.
 * This prevents decorations from interfering with active editing.
 */
export function isRangeBeingEdited(
  from: number,
  to: number,
  cursorPosition: number
): boolean {
  if (cursorPosition === -1) return false

  // Exclude decorations that contain the cursor or are very close to it
  // This prevents interference when editing within or near decorated words
  const buffer = 2 // Small buffer around cursor
  return (
    (cursorPosition >= from - buffer && cursorPosition <= to + buffer) ||
    (from <= cursorPosition && to >= cursorPosition)
  )
}

/** A word as Compromise's `json({ offset: true })` gives it */
interface CompromiseTerm {
  /** The word without the punctuation around it */
  text: string
  /** Where the word starts in the text, and its length */
  offset: { start: number; length: number }
}

/**
 * The words Compromise tags as `config`'s part of speech, other than those
 * also tagged with one of its exclusions, each where it is in the text. A
 * word is tagged in its sentence, so "run" can be a verb in one place and a
 * noun in the next. Positions come only from `json`: a match has no offset
 */
export function getMatchRanges(
  doc: CompromiseDocument,
  config: PosConfig
): MatchRange[] {
  const matches = (config.exclusionTags ?? []).reduce(
    (view, tag) => view.not(tag),
    doc.match(config.tag)
  )
  const json = matches.json({ offset: true }) as Array<{
    terms: CompromiseTerm[]
  }>

  return json.flatMap(match =>
    match.terms
      .filter(term => term.text.trim() !== '')
      .map(({ text, offset }) => ({
        from: offset.start,
        to: offset.start + offset.length,
        text,
      }))
  )
}

/**
 * Check if a range is valid for decoration creation.
 */
export function isValidRange(
  range: MatchRange,
  text: string,
  cursorPosition: number,
  processedRanges: Set<string>
): boolean {
  const { from, to } = range
  const rangeKey = `${from}-${to}`

  // Check bounds
  if (from < 0 || to > text.length || from >= to) {
    return false
  }

  // Check for duplicate
  if (processedRanges.has(rangeKey)) {
    return false
  }

  // Check for excluded content
  if (isExcludedContent(text, from, to)) {
    return false
  }

  // Check for cursor proximity
  if (isRangeBeingEdited(from, to, cursorPosition)) {
    return false
  }

  return true
}

/**
 * Process matches for a single POS type and return valid ranges.
 * This is the main orchestration function for POS matching.
 */
export function processPosType(
  doc: CompromiseDocument,
  text: string,
  config: PosConfig,
  cursorPosition: number,
  processedRanges: Set<string>
): MatchRange[] {
  const ranges = getMatchRanges(doc, config)

  // Filter to valid ranges and mark as processed
  const validRanges: MatchRange[] = []
  for (const range of ranges) {
    if (isValidRange(range, text, cursorPosition, processedRanges)) {
      validRanges.push(range)
      processedRanges.add(`${range.from}-${range.to}`)
    } else if (
      import.meta.env.DEV &&
      (range.from < 0 || range.to > text.length || range.from >= range.to)
    ) {
      void logWarn(
        `[CopyeditMode] Invalid range detected: ${JSON.stringify({ from: range.from, to: range.to, matchText: range.text })}`
      )
    }
  }

  return validRanges
}

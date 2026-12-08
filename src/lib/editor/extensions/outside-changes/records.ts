/**
 * What's kept for every entry the writer opens, so outside changes survive a
 * restart, and a change made while AE was closed or the entry wasn't open
 * shows when it opens: the text on disk as the editor last had it, and while
 * there are changes not yet accepted, the accepted text and the writer's own
 * spans.
 *
 * They're in localStorage, which WebKit caps at about 5 MB for everything the
 * app keeps there, so records keep to a budget, dropping the oldest first.
 */

import { warn } from '@tauri-apps/plugin-log'
import type { KeptChange, Span } from './state'

export interface EntryRecord {
  /** The text on disk, as the editor last had it */
  doc: string
  /** The accepted text, or null when there are no changes to accept */
  accepted: string | null
  /** The changes in `doc`, so they open as they were rather than diffed */
  changes?: KeptChange[]
  mine: Span[]
}

interface StoredRecord {
  doc: string
  accepted?: string
  changes?: KeptChange[]
  mine?: Span[]
  /** When it was written, to drop the oldest first */
  at: number
}

const PREFIX = 'outside-changes:'

/** The most characters all records may take, leaving room for the rest */
const BUDGET = 1_000_000

const storedKeys = () =>
  Object.keys(localStorage).filter(key => key.startsWith(PREFIX))

function parse(item: string): StoredRecord | null {
  try {
    const stored = JSON.parse(item) as Partial<StoredRecord>
    const valid =
      typeof stored.doc === 'string' &&
      typeof stored.at === 'number' &&
      (stored.accepted === undefined || typeof stored.accepted === 'string') &&
      (stored.mine === undefined || Array.isArray(stored.mine)) &&
      (stored.changes === undefined || Array.isArray(stored.changes))
    return valid ? (stored as StoredRecord) : null
  } catch {
    return null
  }
}

/** Drops the oldest records until `size` more characters fit the budget */
function makeRoom(key: string, size: number) {
  const others = storedKeys()
    .filter(other => other !== key)
    .map(other => ({ key: other, item: localStorage.getItem(other) ?? '' }))
  let total = others.reduce((sum, { item }) => sum + item.length, size)
  if (total <= BUDGET) return
  const byAge = others
    .map(other => ({ ...other, at: parse(other.item)?.at ?? 0 }))
    .sort((a, b) => a.at - b.at)
  for (const { key: oldest, item } of byAge) {
    if (total <= BUDGET) break
    localStorage.removeItem(oldest)
    total -= item.length
  }
}

function write(key: string, record: StoredRecord) {
  const item = JSON.stringify(record)
  makeRoom(key, item.length)
  try {
    localStorage.setItem(key, item)
  } catch (error) {
    void warn(`Outside changes: couldn't keep ${key}: ${String(error)}`)
  }
}

/** Keeps an entry's record */
export function storeRecord(
  path: string,
  { doc, accepted, changes, mine }: EntryRecord
) {
  write(
    PREFIX + path,
    accepted === null
      ? { doc, at: Date.now() }
      : { doc, accepted, changes, mine, at: Date.now() }
  )
}

/** An entry's record, if any. One that can't be read is dropped */
export function storedRecord(path: string): EntryRecord | null {
  const item = localStorage.getItem(PREFIX + path)
  if (item === null) return null
  const stored = parse(item)
  if (!stored) {
    localStorage.removeItem(PREFIX + path)
    return null
  }
  return {
    doc: stored.doc,
    accepted: stored.accepted ?? null,
    changes: stored.changes,
    mine: stored.mine ?? [],
  }
}

/** Moves an entry's record when AE renames it */
export function moveRecord(from: string, to: string) {
  const item = localStorage.getItem(PREFIX + from)
  if (item === null) return
  localStorage.removeItem(PREFIX + from)
  localStorage.setItem(PREFIX + to, item)
}

/** Forgets an entry's record, when AE deletes or creates its file */
export function forgetRecord(path: string) {
  localStorage.removeItem(PREFIX + path)
}

/** Forgets every entry's record */
export function forgetRecords() {
  for (const key of storedKeys()) localStorage.removeItem(key)
}

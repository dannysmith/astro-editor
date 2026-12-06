/**
 * What's kept for every entry the writer opens, so outside changes survive a
 * restart, and a change made while AE was closed or the entry wasn't open
 * shows when it opens: the text on disk as the editor last had it, and while
 * there are changes not yet accepted, the accepted text and the writer's own
 * spans.
 *
 * They're in localStorage, which WebKit caps at about 5 MB for everything the
 * app keeps there, so the oldest records go when it's full.
 */

import { warn } from '@tauri-apps/plugin-log'
import type { Accepted, Span } from './state'

interface StoredRecord {
  /** The text on disk, as the editor last had it */
  doc: string
  /** The accepted text, while there are changes not yet accepted */
  accepted?: string
  mine?: Span[]
  /** When it was written, to drop the oldest first */
  at: number
}

const PREFIX = 'outside-changes:'

const storedKeys = () =>
  Object.keys(localStorage).filter(key => key.startsWith(PREFIX))

/** The record under `key`. One that can’t be read is dropped */
function read(key: string): StoredRecord | null {
  const item = localStorage.getItem(key)
  if (item === null) return null
  try {
    const stored = JSON.parse(item) as Partial<StoredRecord>
    if (typeof stored.doc === 'string' && typeof stored.at === 'number') {
      return stored as StoredRecord
    }
  } catch {
    // Dropped below, like a record of the wrong shape
  }
  localStorage.removeItem(key)
  return null
}

function write(key: string, record: StoredRecord) {
  const item = JSON.stringify(record)
  try {
    localStorage.setItem(key, item)
  } catch {
    // Full: drop the older half of the records and try again
    const byAge = storedKeys()
      .map(key => ({ key, at: read(key)?.at ?? 0 }))
      .sort((a, b) => a.at - b.at)
    for (const { key } of byAge.slice(0, Math.ceil(byAge.length / 2))) {
      localStorage.removeItem(key)
    }
    try {
      localStorage.setItem(key, item)
    } catch (error) {
      void warn(`Outside changes: couldn't keep ${key}: ${String(error)}`)
    }
  }
}

/** Keeps an entry's text on disk and its accepted text */
export function storeRecord(
  path: string,
  doc: string,
  { accepted, mine }: Accepted
) {
  write(
    PREFIX + path,
    accepted === null
      ? { doc, at: Date.now() }
      : { doc, accepted, mine, at: Date.now() }
  )
}

/** The text and accepted text kept for an entry, if any */
export function storedRecord(
  path: string
): { doc: string; accepted: Accepted } | null {
  const stored = read(PREFIX + path)
  if (!stored) return null
  return {
    doc: stored.doc,
    accepted: { accepted: stored.accepted ?? null, mine: stored.mine ?? [] },
  }
}

/** Moves an entry's record when AE renames it */
export function moveRecord(from: string, to: string) {
  const stored = read(PREFIX + from)
  if (!stored) return
  localStorage.removeItem(PREFIX + from)
  write(PREFIX + to, stored)
}

/** Forgets every entry's record */
export function forgetRecords() {
  for (const key of storedKeys()) localStorage.removeItem(key)
}

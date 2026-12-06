/**
 * What's kept for every entry the writer opens, so a review survives a
 * restart, and a change made while AE was closed or the entry wasn't open
 * shows when it opens: the text on disk as the editor last had it, and while
 * a review is pending, the reviewed text and the writer's own spans.
 *
 * They're in localStorage, which WebKit caps at about 5 MB for everything the
 * app keeps there, so the oldest records go when it's full.
 */

import { warn } from '@tauri-apps/plugin-log'
import type { Review, Span } from './state'

interface StoredReview {
  /** The text on disk, as the editor last had it */
  doc: string
  /** The reviewed text, while a review is pending */
  baseline?: string
  mine?: Span[]
  /** When it was written, to drop the oldest first */
  at: number
}

const PREFIX = 'outside-changes:'

const storedKeys = () =>
  Object.keys(localStorage).filter(key => key.startsWith(PREFIX))

/** The record under `key`. One that can’t be read is dropped */
function read(key: string): StoredReview | null {
  const item = localStorage.getItem(key)
  if (item === null) return null
  try {
    const stored = JSON.parse(item) as Partial<StoredReview>
    if (typeof stored.doc === 'string' && typeof stored.at === 'number') {
      return stored as StoredReview
    }
  } catch {
    // Dropped below, like a record of the wrong shape
  }
  localStorage.removeItem(key)
  return null
}

/** Drops the older half of the records */
function dropOldest() {
  const byAge = storedKeys()
    .map(key => ({ key, at: read(key)?.at ?? 0 }))
    .sort((a, b) => a.at - b.at)
  for (const { key } of byAge.slice(0, Math.ceil(byAge.length / 2))) {
    localStorage.removeItem(key)
  }
}

/** Keeps an entry's text on disk and its review */
export function storeReview(path: string, doc: string, review: Review) {
  const stored: StoredReview =
    review.baseline === null
      ? { doc, at: Date.now() }
      : { doc, baseline: review.baseline, mine: review.mine, at: Date.now() }
  const item = JSON.stringify(stored)
  try {
    localStorage.setItem(PREFIX + path, item)
  } catch {
    dropOldest()
    try {
      localStorage.setItem(PREFIX + path, item)
    } catch (error) {
      void warn(`Outside changes: couldn't keep ${path}: ${String(error)}`)
    }
  }
}

/** The text and review kept for an entry, if any */
export function storedReview(
  path: string
): { doc: string; review: Review } | null {
  const stored = read(PREFIX + path)
  if (!stored) return null
  return {
    doc: stored.doc,
    review: { baseline: stored.baseline ?? null, mine: stored.mine ?? [] },
  }
}

/** Forgets every entry's review and the text kept with it */
export function forgetReviews() {
  for (const key of storedKeys()) localStorage.removeItem(key)
}

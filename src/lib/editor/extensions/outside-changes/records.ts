/**
 * What's kept for every entry the writer opens, so outside changes survive a
 * restart, and a change made while AE was closed or the entry wasn't open
 * shows when it opens: the text on disk as the editor last had it, and while
 * there are changes not yet accepted, the accepted text, the changes and
 * the writer's own spans.
 *
 * They're kept in app data through Rust (`src-tauri/src/outside_changes.rs`),
 * one file per entry, keyed by the project and the entry's path within it.
 * Reading one is a round trip, so an entry's record is read as it opens
 * (`fetchRecord`), which is nearly always done before its text has loaded;
 * records read or written are kept here too, so reading one again is
 * immediate. Writes go in the order they're made. A record that can't be
 * kept is logged, not shown: losing one loses only the marks.
 */

import { warn } from '@tauri-apps/plugin-log'
import { commands, type EntryRecord } from '@/lib/bindings'
import { useProjectStore } from '@/store/projectStore'

export type { EntryRecord }

/** Records read or written, by absolute path. Null when an entry has none */
const known = new Map<string, EntryRecord | null>()
const reading = new Map<string, Promise<EntryRecord | null>>()

/** The open project's id, and `path` relative to it, if it's in it */
function where(path: string) {
  const { currentProjectId, projectPath } = useProjectStore.getState()
  if (!currentProjectId || !projectPath) return null
  const root = projectPath.endsWith('/') ? projectPath : `${projectPath}/`
  if (!path.startsWith(root)) return null
  return { project: currentProjectId, path: path.slice(root.length) }
}

/** Changes when every record is forgotten, so a read under way then is dropped */
let generation = 0

let writing: Promise<unknown> = Promise.resolve()

type Result = { status: 'ok' } | { status: 'error'; error: string }

/** Runs `write` after the writes before it, logging a failure */
function queue(what: string, write: () => Promise<Result>) {
  writing = writing.then(write).then(result => {
    if (result.status === 'error') {
      void warn(`Outside changes: couldn't ${what}: ${result.error}`)
    }
  })
}

/**
 * Reads an entry's record, unless it has been already: as the entry opens,
 * so it's there by the time its text loads
 */
export function fetchRecord(path: string): Promise<EntryRecord | null> {
  if (known.has(path)) return Promise.resolve(known.get(path) ?? null)
  const under = reading.get(path)
  if (under) return under
  const at = where(path)
  if (!at) return Promise.resolve(null)
  const started = generation
  const read = writing
    .then(() => commands.readOutsideChanges(at.project, at.path))
    .then(result => {
      reading.delete(path)
      if (started !== generation) return null
      // A write since the read started holds a newer record
      if (!known.has(path)) {
        known.set(path, result.status === 'ok' ? result.data : null)
      }
      return known.get(path) ?? null
    })
  reading.set(path, read)
  return read
}

/**
 * An entry's record, if it has been read: undefined while it's being read
 * (see `fetchRecord`), null if there's none
 */
export function readRecord(path: string): EntryRecord | null | undefined {
  return known.get(path)
}

/** Keeps an entry's record */
export function storeRecord(path: string, record: EntryRecord) {
  known.set(path, record)
  const at = where(path)
  if (!at) return
  queue('keep a record', () =>
    commands.keepOutsideChanges(at.project, at.path, record)
  )
}

/**
 * Moves an entry's record when AE renames it. A failure is logged and
 * leaves the rename alone
 */
export function moveRecord(from: string, to: string) {
  const record = known.get(from)
  known.delete(from)
  if (record !== undefined) known.set(to, record)
  const source = where(from)
  const target = where(to)
  if (!source || !target) return
  queue('move a record', () =>
    commands.moveOutsideChanges(source.project, source.path, target.path)
  )
}

/** Forgets an entry's record, when AE deletes or creates its file */
export function forgetRecord(path: string) {
  known.set(path, null)
  const at = where(path)
  if (!at) return
  queue('forget a record', () =>
    commands.forgetOutsideChanges(at.project, at.path)
  )
}

/** Forgets every entry's record, in every project */
export async function forgetRecords() {
  generation++
  known.clear()
  queue('forget the records', () => commands.forgetAllOutsideChanges())
  await writing
}

/**
 * Forgets the open project's records of entries whose files are gone, and
 * old ones with nothing to accept
 */
export function pruneRecords() {
  const { currentProjectId, projectPath } = useProjectStore.getState()
  if (!currentProjectId || !projectPath) return
  queue('prune the records', () =>
    commands.pruneOutsideChanges(currentProjectId, projectPath)
  )
}

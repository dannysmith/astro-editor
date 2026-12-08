/**
 * The Outside Changes switch: a global setting, switched in the Copyedit
 * panel and in Preferences. The extension follows it (see index.ts).
 */

import type { GlobalSettings } from '@/lib/bindings'
import { useProjectStore } from '@/store/projectStore'
import { forgetRecords } from './records'

export function readOutsideChanges(settings: GlobalSettings | null): boolean {
  return settings?.general.outsideChanges ?? false
}

/** Whether outside changes are on now, for code outside React */
export function outsideChangesOn(): boolean {
  return readOutsideChanges(useProjectStore.getState().globalSettings)
}

/**
 * Switches outside changes on or off. Off, once that's saved, AE forgets
 * every entry's record, which would otherwise be out of date when switched
 * back on and mark the writer's own edits as outside changes. A save that
 * fails switches it back on, and the records stay.
 */
export async function setOutsideChanges(on: boolean) {
  await useProjectStore
    .getState()
    .updateGlobalSettings({ general: { outsideChanges: on } })
  if (!on && !outsideChangesOn()) await forgetRecords()
}

/**
 * The Outside Changes switch: a global setting, switched in the Copyedit
 * panel and in Preferences. The extension follows it (see index.ts).
 */

import type { GlobalSettings } from '@/lib/bindings'
import { useProjectStore } from '@/store/projectStore'
import { forgetReviews } from './records'

export function readOutsideChanges(settings: GlobalSettings | null): boolean {
  return settings?.general.outsideChanges ?? false
}

/** Whether outside changes are on now, for code outside React */
export function outsideChangesOn(): boolean {
  return readOutsideChanges(useProjectStore.getState().globalSettings)
}

/**
 * Switches outside changes on or off. Off, AE forgets every entry's review
 * and the text it kept, which would otherwise be out of date when switched
 * back on and mark the writer's own edits as outside changes.
 */
export function setOutsideChanges(on: boolean) {
  if (!on) forgetReviews()
  void useProjectStore
    .getState()
    .updateGlobalSettings({ general: { outsideChanges: on } })
}

import { useEffect } from 'react'
import { events } from '@/lib/bindings'
import { answerQuitRequest } from '../lib/quit'

/** Saves unsaved edits whenever the app is asked to quit, then quits. */
export function useSaveOnQuit() {
  useEffect(() => {
    const unlisten = events.quitRequested.listen(() => {
      void answerQuitRequest()
    })
    return () => {
      void unlisten.then(fn => fn())
    }
  }, [])
}

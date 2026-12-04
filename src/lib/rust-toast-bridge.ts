import { error as logError } from '@tauri-apps/plugin-log'
import { events } from '@/lib/bindings'
import { toast } from './toast'

/**
 * Shows the toasts Rust sends (`send_toast_notification` in
 * `commands/project.rs`). Call once during app initialization; resolves to
 * the function that stops listening.
 */
export const initializeRustToastBridge = async () => {
  try {
    return await events.rustToast.listen(event => {
      const { kind, message, description } = event.payload
      toast[kind](message, { description: description ?? undefined })
    })
  } catch (error) {
    void logError(`Failed to initialize Rust toast bridge: ${String(error)}`)
    return () => {} // Return empty cleanup function
  }
}

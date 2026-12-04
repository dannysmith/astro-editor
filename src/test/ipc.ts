/**
 * The fake Rust side for tests. `setup.ts` installs it before every test with
 * Tauri's `mockIPC`, so the real bindings and the real event API run, and only
 * the IPC underneath is faked. Every command a test hasn't stubbed fails it.
 *
 * ```ts
 * const save = vi.fn(() => '---\ntitle: A\n---')
 * mockCommands({ saveMarkdownContent: save, readFile: () => commandError('No such file') })
 * expect(save).toHaveBeenCalledWith('/site/a.md', …)
 * ```
 *
 * Rust's events go through Tauri's own fake: `events.fileChanged.emit(payload)`
 * from `@/lib/bindings` reaches the app's listeners.
 */
import { mockIPC } from '@tauri-apps/api/mocks'
import type { commands } from '@/lib/bindings'

type Commands = typeof commands
type Returned<K extends keyof Commands> = Awaited<ReturnType<Commands[K]>>
type Ok<K extends keyof Commands> = Extract<Returned<K>, { status: 'ok' }>

/** What the Rust command returns when it succeeds */
type Data<K extends keyof Commands> = [Ok<K>] extends [never]
  ? Returned<K>
  : Ok<K>['data']

/**
 * Stand-ins for commands, named as in `commands` and given the binding's
 * arguments in order. They return what the Rust command returns, or fail with
 * `commandError`
 */
export type CommandHandlers = {
  [K in keyof Commands]?: (
    ...args: Parameters<Commands[K]>
  ) => Data<K> | Promise<Data<K>>
}

type Handler = (...args: unknown[]) => unknown

const handlers = new Map<string, Handler>()
const unstubbed: string[] = []

/** `saveMarkdownContent` is invoked as `save_markdown_content` */
const commandName = (name: string) =>
  name.replace(/[A-Z]/g, letter => `_${letter.toLowerCase()}`)

/** Answers these commands for the rest of the test, replacing earlier stubs */
export function mockCommands(stubs: CommandHandlers) {
  for (const [name, handler] of Object.entries(stubs)) {
    handlers.set(commandName(name), handler as Handler)
  }
}

/** Fails a command as Rust does: the error arrives as its message */
export function commandError(message: string): Promise<never> {
  // oxlint-disable-next-line prefer-promise-reject-errors -- Rust's errors are strings
  return Promise.reject(message)
}

/** Called by `setup.ts` before each test */
export function installIpc() {
  handlers.clear()
  unstubbed.length = 0
  mockIPC(
    (cmd, payload) => {
      if (cmd.startsWith('plugin:log|')) return null
      const handler = handlers.get(cmd)
      if (!handler) {
        unstubbed.push(cmd)
        throw new Error(`No stub for the "${cmd}" command`)
      }
      // The bindings pass their arguments as an object in parameter order
      const args: unknown[] = Object.values(payload ?? {})
      return handler(...args)
    },
    { shouldMockEvents: true }
  )
}

/**
 * Called by `setup.ts` after each test. App code often catches a failed
 * command, so a missing stub is reported here as well as where it happened
 */
export function checkIpc() {
  if (unstubbed.length > 0) {
    const names = [...new Set(unstubbed)].join(', ')
    throw new Error(`The test invoked commands it didn't stub: ${names}`)
  }
}

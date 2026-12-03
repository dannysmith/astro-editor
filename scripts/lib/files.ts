import { stat } from 'node:fs/promises'
import path from 'node:path'

/** This checkout's root */
export const root = path.join(import.meta.dirname, '../..')

/** Whether a file or folder exists */
export const exists = (p: string) =>
  stat(p).then(
    () => true,
    () => false
  )

/**
 * Runs a command attached to the terminal, so its output shows and it can ask
 * for input (GPG's passphrase, say), and throws if it fails
 */
export function run(
  cmd: string[],
  cwd: string,
  env?: Record<string, string | undefined>
) {
  console.log(`$ ${cmd.join(' ')}  (in ${cwd})`)
  const result = Bun.spawnSync(cmd, {
    cwd,
    env,
    stdin: 'inherit',
    stdout: 'inherit',
    stderr: 'inherit',
  })
  if (!result.success) throw new Error(`${cmd.join(' ')} failed in ${cwd}`)
}

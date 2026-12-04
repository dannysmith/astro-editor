// Where a dev app keeps its data and logs, as Tauri resolves its app data and
// log folders. The dev tooling runs on macOS, and on Linux in the container
// `bun run linux` starts.
import { homedir } from 'node:os'
import path from 'node:path'

const linux = process.platform === 'linux'

/** The app's data folder: settings, the project registry, the bridge file */
export function appDataDir(identifier: string) {
  if (!linux) {
    return path.join(homedir(), 'Library/Application Support', identifier)
  }
  const dataHome =
    process.env.XDG_DATA_HOME || path.join(homedir(), '.local/share')
  return path.join(dataHome, identifier)
}

/** The app's log folder, which `tauri:dev` also writes its output to */
export function appLogDir(identifier: string) {
  return linux
    ? path.join(appDataDir(identifier), 'logs')
    : path.join(homedir(), 'Library/Logs', identifier)
}

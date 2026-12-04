// Talks to the running dev app through its debug-only agent bridge
// (src-tauri/src/agent_bridge), and to the `window.__agentBridge` API it calls
// in the webview (src/lib/agent-bridge).
import { homedir } from 'node:os'
import path from 'node:path'
import { devIdentity } from '../lib/dev-slot'

type BridgeInfo = { port: number; token: string; pid: number }
export type WindowInfo = {
  width: number
  height: number
  scale: number
  theme: string
}
export type AppState = { project: string | null; file: { path: string } | null }

// Long enough for openProject, which waits for collections to load
const API_TIMEOUT_MS = 30_000

// The bridge writes its port and token to the dev app's data dir on startup.
// The dev identity (from this checkout's dev slot) decides which app that is.
let bridge: BridgeInfo | undefined
async function bridgeInfo(): Promise<BridgeInfo> {
  if (bridge) return bridge
  const { identifier, root: checkoutRoot } = await devIdentity()
  const file = Bun.file(
    path.join(
      homedir(),
      'Library/Application Support',
      identifier,
      'agent-bridge.json'
    )
  )
  if (!(await file.exists())) {
    throw new Error(
      `the dev app isn't running. Start it with \`bun run tauri:dev\` in ${checkoutRoot}`
    )
  }
  bridge = (await file.json()) as BridgeInfo
  return bridge
}

/** Whether a process is alive. EPERM means it exists but belongs to someone else. */
function isRunning(pid: number) {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}

/** Calls one of the bridge's routes */
export async function call<T>(
  method: 'GET' | 'POST',
  route: string,
  body?: unknown
): Promise<T> {
  const { port, token, pid } = await bridgeInfo()
  let response: Response
  try {
    const init: RequestInit = {
      method,
      headers: {
        'x-agent-bridge-token': token,
        'content-type': 'application/json',
      },
    }
    if (body !== undefined) init.body = JSON.stringify(body)
    response = await fetch(`http://127.0.0.1:${port}${route}`, init)
  } catch {
    throw new Error(
      isRunning(pid)
        ? `can't reach the bridge on port ${port}. Is \`bun run tauri:dev\` still running?`
        : "the dev app isn't running (it stopped without cleaning up). Start it with `bun run tauri:dev`"
    )
  }
  const result = (await response.json()) as {
    ok: boolean
    value?: T
    error?: string
  }
  if (!result.ok) throw new Error(result.error ?? `HTTP ${response.status}`)
  return result.value as T
}

/**
 * A JavaScript literal for `value`. JSON is valid JS except for a few characters
 * that can end a script or a line, so those are escaped.
 */
export function jsLiteral(value: unknown): string {
  return JSON.stringify(value).replace(
    /[<>/\u2028\u2029]/g,
    c => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`
  )
}

/**
 * Calls a `window.__agentBridge` method in the webview, inside `withFrames` so
 * that UI waiting on animation frames still works while the window is hidden.
 */
export function callApi<T = unknown>(
  method: string,
  ...methodArgs: unknown[]
): Promise<T> {
  const js =
    `if (!window.__agentBridge) throw new Error("window.__agentBridge isn't installed. Is the app's page loaded?")\n` +
    `return await window.__agentBridge.withFrames(() => window.__agentBridge.${method}(...${jsLiteral(methodArgs)}))`
  return call<T>('POST', '/eval', { js, timeoutMs: API_TIMEOUT_MS })
}

/**
 * Loads a dev-server page (`{ url: '/styleguide.html' }`) or reloads the current
 * one, then waits for the new page's API. The old page is marked first, so a
 * page without the mark is the new one.
 */
export async function navigate(target: { url: string } | { reload: true }) {
  await call('POST', '/eval', { js: 'window.__agentBridgeReloading = true' })
  await call('POST', '/window', target)
  const deadline = Date.now() + 15_000
  while (Date.now() < deadline) {
    await Bun.sleep(200)
    const fresh = await call<boolean>('POST', '/eval', {
      js: 'return Boolean(window.__agentBridge) && !window.__agentBridgeReloading',
    }).catch(() => false)
    if (fresh) {
      await callApi('idle')
      return
    }
  }
  throw new Error("the page didn't load within 15s")
}

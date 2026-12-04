import '@testing-library/jest-dom/vitest'
import { clearMocks } from '@tauri-apps/api/mocks'
import { afterEach, beforeEach, vi } from 'vitest'
import type { StateCreator } from 'zustand'
import { queryClient } from '@/lib/query-client'
import { checkIpc, installIpc } from './ipc'

const storeResets = vi.hoisted(() => new Set<() => void>())

// Every Zustand store goes back to its initial state after each test
vi.mock('zustand', async importOriginal => {
  const zustand = await importOriginal<typeof import('zustand')>()
  const resettable = (initializer: StateCreator<object>) => {
    const store = zustand.create(initializer)
    const initial = store.getInitialState()
    storeResets.add(() => store.setState(initial, true))
    return store
  }
  // `create<T>()(initializer)` calls it once without an initializer
  const create = (initializer?: StateCreator<object>) =>
    initializer ? resettable(initializer) : resettable
  return { ...zustand, create }
})

beforeEach(() => {
  installIpc()
})

afterEach(() => {
  for (const reset of storeResets) reset()
  queryClient.clear()
  clearMocks()
  checkIpc()
})

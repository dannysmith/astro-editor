import { describe, it, expect, afterEach, vi } from 'vitest'
import { useUpdateStore } from './updateStore'

describe('updateStore', () => {
  afterEach(() => {
    localStorage.clear()
  })

  it.each([
    { downloaded: 500, total: 1000, percent: 50 },
    { downloaded: 333, total: 1000, percent: 33 },
    { downloaded: 100, total: 0, percent: 0 },
  ])(
    'shows $downloaded of $total bytes as $percent%',
    ({ downloaded, total, percent }) => {
      useUpdateStore.getState().setProgress(downloaded, total)

      expect(useUpdateStore.getState().downloadProgress).toBe(percent)
    }
  )

  it('closes the dialog when a version is skipped', () => {
    useUpdateStore.setState({ dialogOpen: true })

    useUpdateStore.getState().skipVersion('1.0.9')

    expect(useUpdateStore.getState().dialogOpen).toBe(false)
  })

  it('remembers the last skipped version after a relaunch', async () => {
    useUpdateStore.getState().skipVersion('1.0.9')
    useUpdateStore.getState().skipVersion('1.1.0')

    // A fresh copy of the module is a fresh store, as at launch
    vi.resetModules()
    const relaunched = await import('./updateStore')

    expect(relaunched.useUpdateStore.getState().skippedVersion).toBe('1.1.0')
  })
})

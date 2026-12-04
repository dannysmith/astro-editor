import { beforeEach, describe, expect, it } from 'vitest'
import { screen } from '@testing-library/react'
import { useContentLinkerStore } from '../../store/contentLinkerStore'
import { useProjectStore } from '../../store/projectStore'
import { makeCollection, makeFileEntry, makeScan } from '../../test/fixtures'
import { mockCommands } from '../../test/ipc'
import { renderWithProviders } from '../../test/test-utils'
import { ContentLinkerDialog } from './ContentLinkerDialog'

const notes = makeCollection({ name: 'notes' })
notes.settings.titleField = { value: 'name', source: 'set' }

const note = makeFileEntry('notes/on-walking', {
  frontmatter: { name: 'On walking' },
})

// cmdk measures its list and scrolls to the selected item, which jsdom can't
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
}
Element.prototype.scrollIntoView = () => {}

describe('ContentLinkerDialog', () => {
  beforeEach(() => {
    mockCommands({
      scanProject: () => makeScan([notes]),
      scanCollectionFilesRecursive: () => [note],
    })
    useProjectStore.setState({ projectPath: '/site' })
    useContentLinkerStore.setState({ isOpen: true })
  })

  it("lists files by their collection's title field", async () => {
    renderWithProviders(<ContentLinkerDialog />)

    expect(await screen.findByText('On walking')).toBeInTheDocument()
  })
})

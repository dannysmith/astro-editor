import { describe, it, expect, beforeEach, vi } from 'vitest'
import { screen, fireEvent } from '@testing-library/react'
import { FrontmatterPanel } from './FrontmatterPanel'
import { useEditorStore } from '../../store/editorStore'
import { useProjectStore } from '../../store/projectStore'
import { renderWithProviders } from '../../test/test-utils'
import {
  makeCollection,
  makeFileEntry,
  makeGlobalSettings,
  makeScan,
} from '../../test/fixtures'
import { mockCommands } from '../../test/ipc'

const file = makeFileEntry('posts/first')

/** The project's scan, with a `posts` collection whose schema has these fields */
const withSchema = (fields: object[]) => {
  const posts = makeCollection({
    name: 'posts',
    completeSchema: JSON.stringify({ collectionName: 'posts', fields }),
  })
  mockCommands({ scanProject: () => makeScan([posts]) })
}

describe('FrontmatterPanel', () => {
  beforeEach(() => {
    useProjectStore.setState({ projectPath: '/site' })
    withSchema([])
  })

  it('asks for a file when none is open', () => {
    renderWithProviders(<FrontmatterPanel />)

    expect(
      screen.getByText('Select a file to edit its frontmatter.')
    ).toBeInTheDocument()
  })

  it('says so when the file has no fields', async () => {
    useEditorStore.setState({ currentFile: file, isLoaded: true })
    renderWithProviders(<FrontmatterPanel />)

    expect(
      await screen.findByText('No frontmatter fields found.')
    ).toBeInTheDocument()
  })

  it('shows every schema field, marking required ones, whether or not the file sets it', async () => {
    withSchema([
      { name: 'title', label: 'Title', fieldType: 'string', required: true },
      {
        name: 'description',
        label: 'Description',
        fieldType: 'string',
        required: false,
      },
      { name: 'draft', label: 'Draft', fieldType: 'boolean', required: false },
    ])
    useEditorStore.setState({
      currentFile: file,
      isLoaded: true,
      frontmatter: { title: 'First' },
    })
    renderWithProviders(<FrontmatterPanel />)

    expect(
      await screen.findByRole('switch', { name: 'Draft' })
    ).not.toBeChecked()
    expect(screen.getByLabelText(/^Title/)).toHaveValue('First')
    expect(screen.getByLabelText('Description')).toHaveValue('')
    expect(screen.getAllByText('(required)')).toHaveLength(1)
  })

  it('writes an edit to a nested field into the frontmatter', async () => {
    withSchema([
      {
        name: 'author.name',
        label: 'Name',
        fieldType: 'string',
        required: false,
        isNested: true,
        parentPath: 'author',
      },
    ])
    useEditorStore.setState({
      currentFile: file,
      isLoaded: true,
      frontmatter: { title: 'First' },
    })
    renderWithProviders(<FrontmatterPanel />)

    fireEvent.change(await screen.findByLabelText('Name'), {
      target: { value: 'Ada' },
    })

    expect(useEditorStore.getState().frontmatter).toEqual({
      title: 'First',
      author: { name: 'Ada' },
    })
  })

  it('keeps showing the last file’s values while the next one loads', async () => {
    useEditorStore.setState({
      currentFile: makeFileEntry('posts/second'),
      isLoaded: false,
      heldFrontmatter: {
        values: { title: 'First' },
        path: file.path,
        collection: 'posts',
      },
    })
    renderWithProviders(<FrontmatterPanel />)

    expect(await screen.findByDisplayValue('First')).toBeInTheDocument()
  })

  it('says a file that failed to load couldn’t be opened', () => {
    useEditorStore.setState({
      currentFile: file,
      loadError: 'No such file',
      frontmatter: { title: 'First' },
    })
    renderWithProviders(<FrontmatterPanel />)

    expect(
      screen.getByText('This file couldn’t be opened.')
    ).toBeInTheDocument()
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
  })

  it('shows why the frontmatter couldn’t be read instead of its fields, with a way to open the file in the IDE', () => {
    const openPathInIde = vi.fn(() => '')
    mockCommands({ openPathInIde })
    useProjectStore.setState({
      globalSettings: makeGlobalSettings({ ideCommand: 'code' }),
    })
    useEditorStore.setState({
      currentFile: file,
      isLoaded: true,
      frontmatterError: 'bad indentation at line 2',
    })
    renderWithProviders(<FrontmatterPanel />)

    expect(
      screen.getByText('Couldn’t read this file’s frontmatter')
    ).toBeInTheDocument()
    expect(screen.getByText('bad indentation at line 2')).toBeInTheDocument()
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Open in IDE' }))
    expect(openPathInIde).toHaveBeenCalledWith('code', file.path)
  })
})

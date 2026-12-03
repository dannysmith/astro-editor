import { describe, it, expect } from 'vitest'
import { screen, fireEvent } from '@testing-library/react'
import { ArrayField } from './ArrayField'
import { useEditorStore } from '../../../store/editorStore'
import { renderWithProviders } from '../../../test/test-utils'
import { FieldType, type SchemaField } from '../../../lib/schema'

const stored = () => useEditorStore.getState().frontmatter.tags

const numbers: SchemaField = {
  name: 'tags',
  label: 'Tags',
  type: FieldType.Array,
  subType: FieldType.Number,
  required: false,
}

const renderList = (value: unknown, field?: SchemaField) => {
  useEditorStore.setState({ isLoaded: true, frontmatter: { tags: value } })
  renderWithProviders(<ArrayField name="tags" label="Tags" field={field} />)
}

const tags = () =>
  screen
    .queryAllByRole('button', { name: /^Remove .* tag$/ })
    .map(button => button.getAttribute('aria-label'))

const type = (text: string) => {
  const input = screen.getByLabelText('Tags')
  fireEvent.change(input, { target: { value: text } })
  fireEvent.keyDown(input, { key: 'Enter' })
}

describe('ArrayField', () => {
  it('shows each string as a tag, repeats included', () => {
    renderList(['react', 'react', 'vite'])

    expect(tags()).toEqual([
      'Remove react tag',
      'Remove react tag',
      'Remove vite tag',
    ])
  })

  it('shows no tags for a list holding values other than strings', () => {
    renderList(['react', 123])

    expect(tags()).toEqual([])
  })

  it.each([
    ['typescript', ['react', 'typescript']],
    ['  typescript  ', ['react', 'typescript']],
    ['   ', ['react']],
  ])('adds %j on Enter as %j', (text, list) => {
    renderList(['react'])

    type(text)

    expect(stored()).toEqual(list)
  })

  it('removes a tag', () => {
    renderList(['react', 'typescript', 'vite'])

    fireEvent.click(screen.getByLabelText('Remove typescript tag'))

    expect(stored()).toEqual(['react', 'vite'])
  })

  it('removes the field when the last tag is removed', () => {
    renderList(['react'])

    fireEvent.click(screen.getByLabelText('Remove react tag'))

    expect(useEditorStore.getState().frontmatter).toEqual({})
  })

  describe('a list of numbers', () => {
    it('shows its numbers as tags', () => {
      renderList([1, 2.5], numbers)

      expect(tags()).toEqual(['Remove 1 tag', 'Remove 2.5 tag'])
    })

    it.each([
      ['3', [1, 2, 3]],
      ['abc', [1, 2]],
    ])('writes %j as %j', (text, list) => {
      renderList([1, 2], numbers)

      type(text)

      expect(stored()).toEqual(list)
    })
  })
})

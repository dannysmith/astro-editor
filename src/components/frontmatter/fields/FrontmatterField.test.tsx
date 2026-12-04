import { describe, it, expect, beforeEach } from 'vitest'
import { act, screen } from '@testing-library/react'
import { FrontmatterField } from './FrontmatterField'
import { useEditorStore } from '../../../store/editorStore'
import { useProjectStore } from '../../../store/projectStore'
import { renderWithProviders } from '../../../test/test-utils'
import { makeCollection, makeFileEntry, makeScan } from '../../../test/fixtures'
import { mockCommands } from '../../../test/ipc'
import type { FieldControl } from '../../../lib/field-control'
import { FieldType, type SchemaField } from '../../../lib/schema'

const typed = (
  type: FieldType,
  extra: Partial<SchemaField> = {}
): SchemaField => ({
  name: 'thing',
  label: 'Thing',
  type,
  required: false,
  ...extra,
})

const textbox = () => screen.getByRole('textbox')

// Which control each field gets is `fieldControl`'s table in
// `lib/field-control.test.ts`. These check each control renders the right
// component, and what `FrontmatterField` adds to the choice
describe('FrontmatterField', () => {
  const combobox = (text: string) => () =>
    expect(screen.getByRole('combobox')).toHaveTextContent(text)
  const inputType = (type: string) => () =>
    expect(textbox()).toHaveProperty('type', type)

  // Each control, a field that gets it (named `thing` unless `name` says
  // otherwise), and a check that the component is that control's
  it.each<{
    control: FieldControl
    name?: string
    field?: SchemaField
    value?: unknown
    check: () => void
  }>([
    {
      control: 'boolean',
      field: typed(FieldType.Boolean),
      check: () => screen.getByRole('switch'),
    },
    {
      control: 'number',
      field: typed(FieldType.Number),
      check: () => screen.getByRole('spinbutton'),
    },
    {
      control: 'date',
      field: typed(FieldType.Date),
      check: () => screen.getByText('Select date...'),
    },
    {
      control: 'enum',
      field: typed(FieldType.Enum, { enumValues: ['a'] }),
      check: combobox('(None)'),
    },
    {
      control: 'options',
      field: typed(FieldType.Array, {
        subType: FieldType.Enum,
        enumValues: ['a', 'b'],
      }),
      value: ['b', 'a'],
      check: combobox('b, a'),
    },
    {
      control: 'reference',
      field: typed(FieldType.Reference, { reference: 'authors' }),
      check: combobox('Select thing...'),
    },
    {
      control: 'references',
      field: typed(FieldType.Array, {
        subType: FieldType.Reference,
        subReference: 'authors',
      }),
      check: combobox('Select thing...'),
    },
    {
      control: 'image',
      field: typed(FieldType.Image),
      check: () => screen.getByText('Select Image'),
    },
    {
      control: 'images',
      field: typed(FieldType.Array, { subType: FieldType.Image }),
      value: ['a.png'],
      check: () => screen.getByText('Add Image'),
    },
    {
      control: 'json',
      field: typed(FieldType.Object),
      value: { a: 1 },
      check: () => screen.getByText('Edit as JSON'),
    },
    {
      control: 'list',
      field: typed(FieldType.Array),
      check: () =>
        expect(screen.getByPlaceholderText('Enter thing...')).toHaveRole(
          'combobox'
        ),
    },
    {
      control: 'email',
      field: typed(FieldType.Email),
      check: inputType('email'),
    },
    { control: 'url', field: typed(FieldType.URL), check: inputType('url') },
    {
      control: 'title',
      name: 'title',
      value: 'A',
      check: () => {
        inputType('textarea')()
        screen.getByLabelText('Copy as slug')
      },
    },
    {
      control: 'description',
      name: 'description',
      value: 'A',
      check: () => {
        inputType('textarea')()
        expect(screen.queryByLabelText('Copy as slug')).not.toBeInTheDocument()
      },
    },
    { control: 'text', value: 'A', check: inputType('text') },
  ])(
    'renders the $control control',
    ({ name = 'thing', field, value, check }) => {
      useEditorStore.setState({ frontmatter: { [name]: value } })
      renderWithProviders(
        <FrontmatterField name={name} label="Thing" field={field} />
      )

      check()
    }
  )

  it("gives the collection's own title field the title control", async () => {
    const notes = makeCollection({ name: 'notes' })
    notes.settings.titleField = { value: 'heading', source: 'set' }
    mockCommands({ scanProject: () => makeScan([notes]) })
    useProjectStore.setState({ projectPath: '/site' })
    useEditorStore.setState({ frontmatter: { heading: 'Hello' } })

    renderWithProviders(
      <FrontmatterField name="heading" label="Heading" collectionName="notes" />
    )

    expect(await screen.findByLabelText('Copy as slug')).toBeInTheDocument()
  })

  it.each([
    [FieldType.String, 'textbox', 'Subtitle'],
    [FieldType.Number, 'spinbutton', 'Subtitle'],
    [FieldType.Boolean, 'switch', 'Subtitle'],
    [FieldType.Array, 'combobox', 'Subtitle'],
    [FieldType.Date, 'button', 'Subtitle Select date...'],
    [FieldType.Enum, 'combobox', 'Subtitle'],
  ])('names the %s field control after its label', (type, role, name) => {
    const field = typed(type, { enumValues: ['a', 'b'] })

    renderWithProviders(
      <FrontmatterField name="subtitle" label="Subtitle" field={field} />
    )

    expect(screen.getByRole(role, { name })).toBeInTheDocument()
  })

  describe('values the schema does not type', () => {
    const file = makeFileEntry('posts/one')

    beforeEach(() => {
      useEditorStore.setState({
        currentFile: file,
        frontmatter: { seo: { title: 'Hello' } },
      })
    })

    it('edits an object with no schema as JSON', () => {
      renderWithProviders(<FrontmatterField name="seo" label="Seo" />)

      expect(screen.getByText('Edit as JSON')).toBeInTheDocument()
      expect(textbox()).toHaveValue(JSON.stringify({ title: 'Hello' }, null, 2))
    })

    it('edits an object of unknown schema type as JSON', () => {
      renderWithProviders(
        <FrontmatterField
          name="seo"
          label="Seo"
          field={typed(FieldType.Unknown)}
        />
      )

      expect(screen.getByText('Edit as JSON')).toBeInTheDocument()
    })

    it('stays JSON within a file when the value is cleared', () => {
      renderWithProviders(<FrontmatterField name="seo" label="Seo" />)

      act(() => useEditorStore.setState({ frontmatter: {} }))

      expect(screen.getByText('Edit as JSON')).toBeInTheDocument()
    })

    it('edits a list that does not fit its type as JSON, while the file is shown', () => {
      const strings = typed(FieldType.Array, { subType: FieldType.String })
      useEditorStore.setState({ frontmatter: { tags: ['react', 123] } })
      renderWithProviders(
        <FrontmatterField name="tags" label="Tags" field={strings} />
      )

      expect(textbox()).toHaveValue(JSON.stringify(['react', 123], null, 2))

      // Fixed in the JSON, it stays JSON while the writer is editing it
      act(() => useEditorStore.setState({ frontmatter: { tags: ['react'] } }))
      expect(screen.getByText('Edit as JSON')).toBeInTheDocument()

      act(() =>
        useEditorStore.setState({
          currentFile: makeFileEntry('posts/two'),
          frontmatter: { tags: ['react'] },
        })
      )
      expect(screen.queryByText('Edit as JSON')).not.toBeInTheDocument()

      // Back in the first file, the fixed list gets the tag input
      act(() =>
        useEditorStore.setState({
          currentFile: file,
          frontmatter: { tags: ['react'] },
        })
      )
      expect(screen.queryByText('Edit as JSON')).not.toBeInTheDocument()
    })

    it('goes back to text for a plain value in another file', () => {
      renderWithProviders(<FrontmatterField name="seo" label="Seo" />)

      act(() =>
        useEditorStore.setState({
          currentFile: makeFileEntry('posts/two'),
          frontmatter: { seo: 'Plain' },
        })
      )

      expect(screen.queryByText('Edit as JSON')).not.toBeInTheDocument()
      expect(textbox()).toHaveValue('Plain')
    })
  })
})

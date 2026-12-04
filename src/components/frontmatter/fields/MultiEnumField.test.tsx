import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MultiEnumField } from './MultiEnumField'
import { FieldType, type SchemaField } from '../../../lib/schema'
import { useEditorStore } from '../../../store/editorStore'

const options = ['road', 'gravel', 'mountain']
const kinds: SchemaField = {
  name: 'kinds',
  label: 'Kinds',
  type: FieldType.Array,
  subType: FieldType.Enum,
  required: false,
  enumValues: options,
}

const renderKinds = (value: unknown) => {
  useEditorStore.setState({ isLoaded: true, frontmatter: { kinds: value } })
  render(
    <MultiEnumField
      name="kinds"
      label="Kinds"
      options={options}
      field={kinds}
    />
  )
  return userEvent.setup()
}

const saved = () => useEditorStore.getState().frontmatter.kinds

describe('MultiEnumField', () => {
  it("saves what's picked in the schema's order", async () => {
    const user = renderKinds(['mountain'])
    await user.click(screen.getByRole('combobox'))
    await user.click(await screen.findByRole('option', { name: 'road' }))

    expect(saved()).toEqual(['road', 'mountain'])
  })

  it('removes the field once nothing is picked', async () => {
    const user = renderKinds(['road'])
    await user.click(screen.getByRole('combobox'))
    await user.click(await screen.findByRole('option', { name: 'road' }))

    expect(saved()).toBeUndefined()
  })

  it("keeps a value the file has that isn't an option", async () => {
    const user = renderKinds(['tandem'])
    expect(screen.getByRole('combobox')).toHaveTextContent('tandem')
    await user.click(screen.getByRole('combobox'))
    await user.click(await screen.findByRole('option', { name: 'gravel' }))

    expect(saved()).toEqual(['gravel', 'tandem'])
  })
})

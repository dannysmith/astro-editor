import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { EnumField } from './EnumField'
import { FieldType, type SchemaField } from '../../../lib/schema'
import { useEditorStore } from '../../../store/editorStore'

const priority: SchemaField = {
  name: 'priority',
  label: 'Priority',
  type: FieldType.Enum,
  subType: FieldType.Number,
  required: false,
  enumValues: ['1', '2', '3'],
}

describe('EnumField', () => {
  it('shows and saves numbers in a dropdown of numbers', async () => {
    useEditorStore.setState({ isLoaded: true, frontmatter: { priority: 2 } })
    render(
      <EnumField
        name="priority"
        label="Priority"
        options={['1', '2', '3']}
        field={priority}
      />
    )
    const dropdown = screen.getByRole('combobox')
    expect(dropdown).toHaveTextContent('2')

    const user = userEvent.setup()
    await user.click(dropdown)
    await user.click(await screen.findByRole('option', { name: '3' }))

    expect(useEditorStore.getState().frontmatter.priority).toBe(3)
  })
})

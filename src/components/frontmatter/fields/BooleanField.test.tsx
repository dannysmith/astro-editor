import { describe, it, expect, beforeEach } from 'vitest'
import { screen, fireEvent } from '@testing-library/react'
import { BooleanField } from './BooleanField'
import { useEditorStore } from '../../../store/editorStore'
import { renderWithProviders } from '../../../test/test-utils'
import { FieldType, type SchemaField } from '../../../lib/schema'

const draft: SchemaField = {
  name: 'draft',
  label: 'Draft',
  type: FieldType.Boolean,
  required: false,
}

// Which values turn the switch on is `switchIsOn`'s table in `../utils.test.ts`
describe('BooleanField', () => {
  beforeEach(() => {
    useEditorStore.setState({ isLoaded: true })
  })

  it.each([
    [false, true],
    [true, false],
  ])('writes %s as %s when toggled', (value, toggled) => {
    useEditorStore.setState({ frontmatter: { draft: value } })
    renderWithProviders(
      <BooleanField name="draft" label="Draft" field={draft} />
    )

    fireEvent.click(screen.getByRole('switch'))

    expect(useEditorStore.getState().frontmatter).toEqual({ draft: toggled })
  })

  it("shows the schema's default for an unset field, and writes false when toggled off", () => {
    useEditorStore.setState({ frontmatter: {} })
    renderWithProviders(
      <BooleanField
        name="draft"
        label="Draft"
        field={{ ...draft, default: 'true' }}
      />
    )

    const toggle = screen.getByRole('switch')
    expect(toggle).toBeChecked()
    fireEvent.click(toggle)

    expect(useEditorStore.getState().frontmatter).toEqual({ draft: false })
  })
})

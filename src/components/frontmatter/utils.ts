import type { Tag } from '../ui/tag-input'
import { booleanDefault, type SchemaField } from '../../lib/schema'

/**
 * Helper function to convert Tag objects back to string arrays
 */
export const tagsToStringArray = (tags: Tag[]): string[] =>
  tags.map(tag => tag.text)

/**
 * Whether a frontmatter field or component prop gets a button for the system
 * emoji palette: it's named `emoji`, and the app is on macOS, the only
 * platform that can open the palette from code
 */
export const showsEmojiButton = (name: string, platform?: string): boolean =>
  platform === 'macos' && name.split('.').at(-1) === 'emoji'

/**
 * Whether a boolean field's switch is on: the file's value (`true`, or the
 * text "true") when it sets one, otherwise the schema's default
 */
export const switchIsOn = (
  value: unknown,
  field: SchemaField | undefined
): boolean => {
  if (value === undefined || value === null || value === '') {
    return booleanDefault(field)
  }
  return value === true || value === 'true'
}

/**
 * Helper function to safely convert frontmatter values to strings
 */
export const valueToString = (value: unknown): string => {
  if (value == null) return ''
  if (typeof value === 'string') return value
  if (typeof value === 'number') return String(value)
  if (typeof value === 'boolean') return String(value)
  if (Array.isArray(value)) return value.join(',')
  return ''
}

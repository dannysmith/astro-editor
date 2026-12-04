/**
 * File sorting utilities for sidebar file lists
 */

import type { FileEntry } from '@/types'
import { CompleteSchema, FieldType } from '../schema'
import { parseIsoDate } from '../dates'

/**
 * Maps semantic field purposes to actual frontmatter field names.
 * Allows collections to use custom field names while maintaining consistent behavior.
 *
 * @property publishedDate - Field name(s) containing the publish date (checked in order if array)
 * @property title - Field name for the display title
 * @property description - Field name for the description/summary
 * @property draft - Field name for the draft status boolean
 */
export type FieldMappings = {
  publishedDate: string | string[]
  title: string
  description: string
  draft: string
}

/**
 * Represents a sorting option available for a collection's file list.
 *
 * @property id - Unique identifier for this sort option (e.g., 'title', 'date-publishedDate')
 * @property label - Human-readable label shown in the UI
 * @property type - Sort algorithm: 'default' (date with fallback), 'alpha', 'date', or 'numeric'
 * @property field - Frontmatter field name to sort by, or null for built-in sorts (filename, modified)
 */
export interface SortOption {
  id: string
  label: string
  type: 'default' | 'alpha' | 'date' | 'numeric'
  field: string | null
}

/**
 * Current sort configuration for a file list.
 *
 * @property mode - The active sort option id (matches SortOption.id)
 * @property direction - Sort direction: 'asc' for ascending, 'desc' for descending
 */
export interface SortConfig {
  mode: string
  direction: 'asc' | 'desc'
}

/**
 * Get published date from frontmatter
 *
 * Tries each mapped field in order: one when the collection's schema has a date
 * field, or the conventional names when there's no schema.
 *
 * @param frontmatter - File frontmatter object
 * @param publishedDateField - Field name(s) to check for published date
 * @returns Date object (local midnight for ISO dates) if found and valid, null otherwise
 */
export function getPublishedDate(
  frontmatter: Record<string, unknown>,
  publishedDateField: string | string[]
): Date | null {
  const dateFields = Array.isArray(publishedDateField)
    ? publishedDateField
    : [publishedDateField]

  for (const field of dateFields) {
    const value = frontmatter[field]
    if (value) {
      // ISO dates keep the date as written (like the date picker), because
      // `new Date('2024-01-15')` is UTC midnight: the previous day west of UTC
      const date =
        (typeof value === 'string' && parseIsoDate(value)) ||
        new Date(value as string)
      if (!isNaN(date.getTime())) {
        return date
      }
    }
  }
  return null
}

/**
 * Get display title from file, falling back to filename (without extension)
 */
export function getTitle(file: FileEntry, titleField: string): string {
  if (
    file.frontmatter?.[titleField] &&
    typeof file.frontmatter[titleField] === 'string'
  ) {
    return file.frontmatter[titleField]
  }

  const filename = file.name || file.path.split('/').pop() || 'Untitled'
  return filename.replace(/\.(md|mdx)$/, '')
}

/**
 * Sort files by published date with alphabetical fallback.
 *
 * Sorting order:
 * 1. Undated files at top, sorted alphabetically by title (falling back to filename)
 * 2. Dated files below, sorted newest first
 * 3. Same-date files use alphabetical tiebreaker
 *
 * @param files - Array of file entries to sort
 * @param mappings - Frontmatter field mappings (contains publishedDate and title fields)
 * @returns New sorted array (does not mutate original)
 */
export function sortFilesByPublishedDate(
  files: FileEntry[],
  mappings: FieldMappings | null
): FileEntry[] {
  const titleField = mappings?.title || 'title'
  const publishedDateField = mappings?.publishedDate || 'publishedDate'

  return [...files].sort((a, b) => {
    const dateA = getPublishedDate(a.frontmatter || {}, publishedDateField)
    const dateB = getPublishedDate(b.frontmatter || {}, publishedDateField)

    // Undated files go to top, sorted alphabetically among themselves
    if (!dateA && !dateB) {
      return getTitle(a, titleField).localeCompare(getTitle(b, titleField))
    }
    if (!dateA) return -1
    if (!dateB) return 1

    // Dated files: newest first, alphabetical tiebreaker
    const dateDiff = dateB.getTime() - dateA.getTime()
    if (dateDiff !== 0) return dateDiff
    return getTitle(a, titleField).localeCompare(getTitle(b, titleField))
  })
}

/**
 * A file's position for the Order sort: its `order`, or Starlight's
 * `sidebar.order`, which orders the pages in its docs' sidebar
 */
function getOrder(frontmatter: Record<string, unknown> | null): number | null {
  if (typeof frontmatter?.order === 'number') return frontmatter.order
  const sidebar = frontmatter?.sidebar
  if (
    sidebar &&
    typeof sidebar === 'object' &&
    'order' in sidebar &&
    typeof sidebar.order === 'number'
  ) {
    return sidebar.order
  }
  return null
}

/** By file name, with numbers in them compared as numbers, so `2-…` comes before `10-…` */
const byFileName = (a: FileEntry, b: FileEntry) =>
  a.name.localeCompare(b.name, undefined, { numeric: true })

/**
 * Convert camelCase or simple strings to Title Case with spaces
 * Examples: "publishedDate" → "Published Date", "title" → "Title"
 */
function toTitleCase(str: string): string {
  // Insert space before uppercase letters, then capitalize first letter
  const spaced = str.replace(/([A-Z])/g, ' $1').trim()
  return spaced.charAt(0).toUpperCase() + spaced.slice(1)
}

/**
 * Generate sort options based on the collection's schema
 * Returns dynamic options including date fields from schema
 */
export function getSortOptionsForCollection(
  schema: CompleteSchema | null
): SortOption[] {
  const options: SortOption[] = [
    { id: 'default', label: 'Default', type: 'default', field: null },
    { id: 'title', label: 'Title', type: 'alpha', field: null }, // Uses mappings.title
    { id: 'filename', label: 'Filename', type: 'alpha', field: null },
  ]

  if (schema) {
    // Add date fields from schema
    for (const field of schema.fields) {
      if (field.type === FieldType.Date) {
        options.push({
          id: `date-${field.name}`,
          label: toTitleCase(field.name),
          type: 'date',
          field: field.name,
        })
      }
    }

    // An Order sort, if the schema has a numeric order field. Its `field`
    // names `sidebar.order` whenever the schema has one, since that's what
    // makes Order a collection's default sort (`default_sort` in Rust)
    const orderField = ['sidebar.order', 'order'].find(name =>
      schema.fields.some(
        f =>
          f.name === name &&
          (f.type === FieldType.Number || f.type === FieldType.Integer)
      )
    )
    if (orderField) {
      options.push({
        id: 'order',
        label: 'Order',
        type: 'numeric',
        field: orderField,
      })
    }
  }

  // Always add last modified
  options.push({
    id: 'modified',
    label: 'Last Modified',
    type: 'date',
    field: null,
  })

  return options
}

/**
 * Sort files by the given configuration
 *
 * @param files - Array of file entries to sort
 * @param config - Sort configuration (mode and direction)
 * @param mappings - Frontmatter field mappings
 * @param defaultSort - The collection's default sort setting, which the
 *   `default` mode uses when it's set
 * @returns New sorted array (does not mutate original)
 */
export function sortFiles(
  files: FileEntry[],
  config: SortConfig,
  mappings: FieldMappings | null,
  defaultSort: SortConfig | null = null
): FileEntry[] {
  if (config.mode === 'default') {
    return defaultSort && defaultSort.mode !== 'default'
      ? sortFiles(files, defaultSort, mappings)
      : sortFilesByPublishedDate(files, mappings)
  }

  const titleField = mappings?.title || 'title'

  return [...files].sort((a, b) => {
    let valueA: unknown
    let valueB: unknown

    // Extract values based on mode
    switch (config.mode) {
      case 'filename':
        valueA = a.name
        valueB = b.name
        break
      case 'title':
        valueA = a.frontmatter?.[titleField]
        valueB = b.frontmatter?.[titleField]
        break
      case 'modified':
        valueA = a.last_modified
        valueB = b.last_modified
        break
      case 'order':
        valueA = getOrder(a.frontmatter)
        valueB = getOrder(b.frontmatter)
        // Ties and files without one go by file name, so numbered file names
        // come out in order too. Starlight's sidebar compares names as plain
        // text instead, so `10-…` can come before `2-…` there
        if (valueA === valueB) return byFileName(a, b)
        break
      default:
        // Date field from frontmatter (mode = "date-{field}")
        if (config.mode.startsWith('date-')) {
          const field = config.mode.replace('date-', '')
          valueA = a.frontmatter?.[field]
          valueB = b.frontmatter?.[field]
        }
    }

    // Handle missing values - go to BOTTOM (opposite of Default mode)
    if (valueA == null && valueB == null) return 0
    if (valueA == null) return 1 // a goes to bottom
    if (valueB == null) return -1 // b goes to bottom

    // Compare based on type
    let comparison: number
    if (typeof valueA === 'number' && typeof valueB === 'number') {
      comparison = valueA - valueB
    } else if (config.mode.startsWith('date-') || config.mode === 'modified') {
      const timeA = new Date(valueA as string | number).getTime()
      const timeB = new Date(valueB as string | number).getTime()
      // Handle invalid dates (NaN) - treat as missing, push to bottom
      if (isNaN(timeA) && isNaN(timeB)) return 0
      if (isNaN(timeA)) return 1
      if (isNaN(timeB)) return -1
      comparison = timeA - timeB
    } else {
      // For string comparisons, ensure we have strings
      const strA = typeof valueA === 'string' ? valueA : ''
      const strB = typeof valueB === 'string' ? valueB : ''
      comparison = strA.localeCompare(strB)
    }

    return config.direction === 'desc' ? -comparison : comparison
  })
}

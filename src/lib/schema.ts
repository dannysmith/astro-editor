import { error as logError } from '@tauri-apps/plugin-log'
import type { FrontmatterSchema } from '@/types'

// Complete schema from Rust backend
export interface CompleteSchema {
  collectionName: string
  fields: SchemaField[]
}

export interface SchemaField {
  // Identity
  name: string // Field name (or flattened: "seo.title")
  label: string // Human-readable label

  // Type
  type: FieldType
  subType?: FieldType // For arrays

  // Validation
  required: boolean
  /**
   * The optional object this field is required in, e.g. "cover" for
   * "cover.alt": it's only required once that object has a value. `required`
   * is false for such a field
   */
  requiredWith?: string
  constraints?: FieldConstraints

  // UI Metadata
  description?: string // From .describe()
  default?: unknown // Default value from schema

  // Type-specific
  enumValues?: string[] // For enum fields

  // References
  reference?: string // Referenced collection name (for single reference)
  subReference?: string // Referenced collection name (for array of references)

  // Nested Objects, flattened into dot paths
  isNested?: boolean // Is this field nested under a parent?
  parentPath?: string // Parent path, e.g. "author" for "author.name"
}

export interface FieldConstraints {
  min?: number
  max?: number
  /** `min` itself isn't allowed (`z.number().gt(min)`) */
  minExclusive?: boolean
  /** `max` itself isn't allowed (`z.number().lt(max)`) */
  maxExclusive?: boolean
  minLength?: number
  maxLength?: number
  /** How many items an array takes */
  minItems?: number
  maxItems?: number
  pattern?: string
  format?: 'email' | 'uri' | 'date-time' | 'date'
}

export enum FieldType {
  String = 'string',
  Number = 'number',
  Integer = 'integer',
  Boolean = 'boolean',
  Date = 'date',
  Email = 'email',
  URL = 'url',
  Image = 'image',
  Array = 'array',
  Enum = 'enum',
  Reference = 'reference',
  // Objects without fixed fields (records, discriminated unions), edited as
  // JSON. Objects with fixed fields are flattened into a field each instead
  Object = 'object',
  Unknown = 'unknown',
}

// Type for raw schema from Rust backend
interface RawCompleteSchema {
  collectionName: string
  fields: Array<{
    name: string
    label: string
    fieldType: string
    subType?: string
    required: boolean
    requiredWith?: string
    constraints?: FieldConstraints
    description?: string
    default?: unknown
    enumValues?: string[]
    referenceCollection?: string
    arrayReferenceCollection?: string
    isNested?: boolean
    parentPath?: string
  }>
}

/**
 * Deserialize complete schema from Rust backend
 */
export function deserializeCompleteSchema(
  schemaJson: string
): CompleteSchema | null {
  try {
    const parsed = JSON.parse(schemaJson) as RawCompleteSchema

    // Validate required fields
    if (
      !parsed.collectionName ||
      typeof parsed.collectionName !== 'string' ||
      parsed.collectionName.trim() === ''
    ) {
      void logError(
        'Failed to deserialize complete schema: collectionName is required and must be a non-empty string'
      )
      return null
    }

    if (!Array.isArray(parsed.fields)) {
      void logError(
        'Failed to deserialize complete schema: fields must be an array'
      )
      return null
    }

    // Map Rust field types to FieldType enum
    const fields = parsed.fields.map(field => ({
      name: field.name,
      label: field.label,
      type: fieldTypeFromString(field.fieldType),
      subType: field.subType ? fieldTypeFromString(field.subType) : undefined,
      required: field.required,
      requiredWith: field.requiredWith,
      constraints: field.constraints,
      description: field.description,
      default: field.default,
      enumValues: field.enumValues,
      reference: field.referenceCollection,
      subReference: field.arrayReferenceCollection,
      isNested: field.isNested,
      parentPath: field.parentPath,
    }))

    return {
      collectionName: parsed.collectionName,
      fields,
    }
  } catch (error) {
    void logError(`Failed to deserialize complete schema: ${String(error)}`)
    return null
  }
}

function fieldTypeFromString(typeStr: string): FieldType {
  const typeMap: Record<string, FieldType> = {
    string: FieldType.String,
    number: FieldType.Number,
    integer: FieldType.Integer,
    boolean: FieldType.Boolean,
    date: FieldType.Date,
    email: FieldType.Email,
    url: FieldType.URL,
    image: FieldType.Image,
    array: FieldType.Array,
    enum: FieldType.Enum,
    reference: FieldType.Reference,
    object: FieldType.Object,
    unknown: FieldType.Unknown,
  }
  return typeMap[typeStr] || FieldType.Unknown
}

/**
 * What a boolean field's switch shows when the file doesn't set it: the
 * schema's default (older schemas give it as text, "true"), otherwise off.
 */
export function booleanDefault(field: SchemaField | undefined): boolean {
  if (field?.default === undefined) return false
  if (field.default === 'true') return true
  if (field.default === 'false') return false
  return Boolean(field.default)
}

/**
 * What Rust needs to know about a collection's schema to write frontmatter:
 * its fields in order, and which hold dates, which are written unquoted so
 * Astro reads them as dates. Empty without a schema.
 */
export function frontmatterSchema(fields: SchemaField[]): FrontmatterSchema {
  return {
    fields: fields.map(f => f.name),
    dateFields: fields
      .filter(
        f =>
          f.type === FieldType.Date ||
          (f.type === FieldType.Array && f.subType === FieldType.Date)
      )
      .map(f => f.name),
  }
}

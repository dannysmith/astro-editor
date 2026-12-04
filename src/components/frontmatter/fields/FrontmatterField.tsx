import React from 'react'
import { shownFilePath, useEditorStore } from '../../../store/editorStore'
import { useFieldMappings } from '../../../hooks/settings'
import { useFrontmatterValue } from '../../../hooks/useFrontmatterValue'
import { fieldControl } from '../../../lib/field-control'
import type { SchemaField } from '../../../lib/schema'
import { StringField } from './StringField'
import { TextareaField } from './TextareaField'
import { NumberField } from './NumberField'
import { BooleanField } from './BooleanField'
import { DateField } from './DateField'
import { EnumField } from './EnumField'
import { MultiEnumField } from './MultiEnumField'
import { ArrayField } from './ArrayField'
import { ReferenceField } from './ReferenceField'
import { JsonField } from './JsonField'
import { ImageField } from './ImageField'
import { ImageArrayField } from './ImageArrayField'

interface FrontmatterFieldProps {
  name: string
  label: string
  field?: SchemaField
  collectionName?: string
}

/** One frontmatter field, with the control `fieldControl` picks for it */
export const FrontmatterField: React.FC<FrontmatterFieldProps> = ({
  name,
  label,
  field,
  collectionName,
}) => {
  const [fieldValue] = useFrontmatterValue(name)
  const filePath = useEditorStore(shownFilePath)
  const mappings = useFieldMappings(collectionName)
  const props = { name, label, field }
  const control = fieldControl(name, field, fieldValue, mappings)

  // A value the schema doesn't type, or a list that doesn't fit its type, is
  // JSON because of what it holds. Once it has been in a file it stays JSON
  // while that file is shown, so clearing or fixing it doesn't swap the
  // control (and lose focus) mid-edit
  const [jsonFile, setJsonFile] = React.useState<string | null | undefined>(
    undefined
  )
  const isJsonForItsValue =
    control === 'json' &&
    fieldControl(name, field, undefined, mappings) !== 'json'
  if (isJsonForItsValue && jsonFile !== filePath) setJsonFile(filePath)
  else if (jsonFile !== undefined && jsonFile !== filePath)
    setJsonFile(undefined)

  switch (jsonFile === filePath ? 'json' : control) {
    case 'boolean':
      return <BooleanField {...props} />
    case 'number':
      return <NumberField {...props} />
    case 'date':
      return (
        <DateField
          {...props}
          isPublishedDate={[mappings.publishedDate].flat().includes(name)}
        />
      )
    case 'enum':
      return <EnumField {...props} options={field?.enumValues ?? []} />
    case 'options':
      return <MultiEnumField {...props} options={field?.enumValues ?? []} />
    case 'references':
    case 'reference':
      return <ReferenceField {...props} />
    case 'images':
      return <ImageArrayField {...props} />
    case 'json':
      return <JsonField {...props} />
    case 'list':
      return <ArrayField {...props} />
    case 'image':
      return <ImageField {...props} />
    case 'email':
      return <StringField {...props} type="email" />
    case 'url':
      return <StringField {...props} type="url" />
    case 'title':
      return (
        <TextareaField
          {...props}
          className="text-lg font-bold text-heading"
          minRows={1}
          maxRows={3}
          isTitle
        />
      )
    case 'description':
      return <TextareaField {...props} minRows={3} maxRows={16} />
    case 'text':
      return <StringField {...props} />
  }
}

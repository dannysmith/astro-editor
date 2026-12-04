import React from 'react'
import { useFrontmatterValue } from '../../../hooks/useFrontmatterValue'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../ui/select'
import { FieldWrapper } from './FieldWrapper'
import type { FieldControlProps } from './types'

interface MultiEnumFieldProps extends FieldControlProps {
  options: string[]
}

/** A list of string options (`z.array(z.enum([...]))`): a dropdown you pick several from */
export const MultiEnumField: React.FC<MultiEnumFieldProps> = ({
  name,
  label,
  options,
  field,
}) => {
  const [value, setValue] = useFrontmatterValue(name)
  const labelId = `${React.useId()}-label`
  // `fieldControl` only picks this for a list of strings
  const selected = Array.isArray(value) ? (value as string[]) : []

  return (
    <FieldWrapper label={label} field={field} value={value} labelId={labelId}>
      <Select
        multiple
        value={selected}
        onValueChange={next => {
          // Options in the schema's order, then any the file has that aren't options
          const picked = [
            ...options.filter(option => next.includes(option)),
            ...next.filter(item => !options.includes(item)),
          ]
          setValue(picked.length > 0 ? picked : undefined)
        }}
      >
        <SelectTrigger aria-labelledby={labelId} className="w-full">
          <SelectValue>
            {(picked: string[]) =>
              picked.length > 0 ? (
                picked.join(', ')
              ) : (
                <span className="text-muted-foreground">
                  Select {label.toLowerCase()}...
                </span>
              )
            }
          </SelectValue>
        </SelectTrigger>
        <SelectContent>
          {options.map(option => (
            <SelectItem key={option} value={option}>
              {option}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </FieldWrapper>
  )
}

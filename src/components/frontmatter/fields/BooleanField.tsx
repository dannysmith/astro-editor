import React from 'react'
import { useFrontmatterValue } from '../../../hooks/useFrontmatterValue'
import { Switch } from '../../ui/switch'
import { FieldWrapper } from './FieldWrapper'
import type { FieldControlProps } from './types'
import { switchIsOn } from '../utils'

export const BooleanField: React.FC<FieldControlProps> = ({
  name,
  label,
  field,
}) => {
  const [value, setValue] = useFrontmatterValue(name)
  const id = React.useId()

  return (
    <FieldWrapper
      label={label}
      field={field}
      value={value}
      htmlFor={id}
      layout="horizontal"
      // The switch itself shows the default
      hideDefaultValue
    >
      <Switch
        id={id}
        checked={switchIsOn(value, field)}
        onCheckedChange={checked => setValue(checked)}
      />
    </FieldWrapper>
  )
}

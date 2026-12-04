// A dated note added to an article after it was published
import type { ReactNode } from 'react'

interface Props {
  date: Date
  children: ReactNode
}

export default function UpdateNote({ date, children }: Props) {
  const formatted = date.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  })
  return (
    <aside className="update-note">
      <strong>Update, {formatted}:</strong> {children}
    </aside>
  )
}

import { describe, it, expect, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { mockCommands } from '@/test/ipc'
import { CopySlugButton } from './CopySlugButton'

describe('CopySlugButton', () => {
  it('copies the title as a slug and says so', async () => {
    const copyTextToClipboard = vi.fn(() => null)
    mockCommands({ copyTextToClipboard })
    render(<CopySlugButton text="Getting Started" />)

    fireEvent.click(screen.getByRole('button', { name: 'Copy as slug' }))

    await waitFor(() => expect(screen.getByTitle('Copied')).toBeInTheDocument())
    expect(copyTextToClipboard).toHaveBeenCalledWith('getting-started')
  })

  it('renders nothing when the slug would be empty', () => {
    const { container } = render(<CopySlugButton text="!!!" />)

    expect(container).toBeEmptyDOMElement()
  })
})

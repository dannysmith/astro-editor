import { describe, it, expect } from 'vitest'
import { codeLanguage } from './codeLanguages'

describe('codeLanguage', () => {
  it.each([
    ['python', 'Python'],
    ['js', 'JavaScript'],
    ['astro', 'Astro'],
    // Only file extensions in language-data
    ['py', 'Python'],
    ['rs', 'Rust'],
    ['kt', 'Kotlin'],
    ['md', 'Markdown'],
  ])('reads %s as %s', (code, name) => {
    expect(codeLanguage(code)?.name).toBe(name)
  })

  it.each(['1', 'b', 'text', 'plaintext', 'nonsense'])(
    'finds no language for %s',
    code => {
      expect(codeLanguage(code)).toBeNull()
    }
  )
})

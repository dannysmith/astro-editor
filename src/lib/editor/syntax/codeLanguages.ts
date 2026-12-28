import { LanguageDescription } from '@codemirror/language'
import { languages } from '@codemirror/language-data'

/**
 * Languages for fenced code blocks. Each loads lazily the first time a block
 * uses it. language-data has no Astro or Svelte grammar. Astro gets TSX, which
 * covers its frontmatter script and its `{expressions}`; Svelte gets HTML.
 */
const codeLanguages = [
  ...languages,
  LanguageDescription.of({
    name: 'Astro',
    alias: ['astro'],
    load: () =>
      import('@codemirror/lang-javascript').then(m =>
        m.javascript({ jsx: true, typescript: true })
      ),
  }),
  LanguageDescription.of({
    name: 'Svelte',
    alias: ['svelte'],
    load: () => import('@codemirror/lang-html').then(m => m.html()),
  }),
  LanguageDescription.of({
    name: 'MDX',
    alias: ['mdx'],
    load: () => import('@codemirror/lang-markdown').then(m => m.markdown()),
  }),
]

/**
 * The language for a fence's code (```js, ```python…): by name, or else by
 * file extension, which is where language-data has most short codes, like
 * `py` and `rs`. One-character extensions are left out, since they're obscure
 * languages: `1` is Troff and `b` is Brainfuck.
 */
export function codeLanguage(code: string): LanguageDescription | null {
  // Both would match LaTeX, by its `text` extension and the "tex" in the name
  if (code === 'text' || code === 'plaintext') return null
  return (
    LanguageDescription.matchLanguageName(codeLanguages, code) ??
    (code.length > 1
      ? LanguageDescription.matchFilename(codeLanguages, `code.${code}`)
      : null)
  )
}

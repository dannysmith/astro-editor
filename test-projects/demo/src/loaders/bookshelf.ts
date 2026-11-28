// Stands in for a loader that fetches books from a reading tracker's API. The
// entries come from code rather than files, so there's nothing for an editor
// to open.
import type { Loader } from 'astro/loaders'

const books = [
  { id: 'a-philosophy-of-software-design', title: 'A Philosophy of Software Design', author: 'John Ousterhout', status: 'finished', rating: 5, finishedAt: '2025-09-14' },
  { id: 'the-design-of-everyday-things', title: 'The Design of Everyday Things', author: 'Don Norman', status: 'finished', rating: 4, finishedAt: '2025-06-02' },
  { id: 'shape-up', title: 'Shape Up', author: 'Ryan Singer', status: 'finished', rating: 4, finishedAt: '2025-03-21' },
  { id: 'tidy-first', title: 'Tidy First?', author: 'Kent Beck', status: 'reading' },
  { id: 'the-art-of-doing-science-and-engineering', title: 'The Art of Doing Science and Engineering', author: 'Richard Hamming', status: 'want-to-read' },
  { id: 'working-in-public', title: 'Working in Public', author: 'Nadia Eghbal', status: 'want-to-read' },
]

export function bookshelf(): Loader {
  return {
    name: 'bookshelf',
    load: async ({ store, parseData, generateDigest }) => {
      store.clear()
      for (const { id, ...book } of books) {
        const data = await parseData({ id, data: book })
        store.set({ id, data, digest: generateDigest(book) })
      }
    },
  }
}

// Stands in for a loader that fetches the "want to read" shelf from a reading
// app's API. The entries come from code rather than files, so there's nothing
// for an editor to open.
import type { Loader } from 'astro/loaders'

const shelf = [
  { id: 'the-overstory', title: 'The Overstory', author: 'Richard Powers', addedAt: '2026-09-02', recommendedBy: 'Jordan' },
  { id: 'station-eleven', title: 'Station Eleven', author: 'Emily St. John Mandel', addedAt: '2026-08-14' },
  { id: 'four-thousand-weeks', title: 'Four Thousand Weeks', author: 'Oliver Burkeman', addedAt: '2026-07-21', recommendedBy: 'My sister' },
  { id: 'the-salt-path', title: 'The Salt Path', author: 'Raynor Winn', addedAt: '2026-06-30' },
  { id: 'kitchen-confidential', title: 'Kitchen Confidential', author: 'Anthony Bourdain', addedAt: '2026-05-11' },
]

export function wishlist(): Loader {
  return {
    name: 'wishlist',
    load: async ({ store, parseData, generateDigest }) => {
      store.clear()
      for (const { id, ...book } of shelf) {
        const data = await parseData({ id, data: book })
        store.set({ id, data, digest: generateDigest(book) })
      }
    },
  }
}

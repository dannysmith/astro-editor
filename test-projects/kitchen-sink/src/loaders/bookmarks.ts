// Stands in for a loader that fetches links from a bookmarking service's API.
// The entries come from code rather than files, so there's nothing for an
// editor to open.
import type { Loader } from 'astro/loaders'

const links = [
  { id: 'sheldon-brown', title: "Sheldon Brown's bicycle technical info", url: 'https://www.sheldonbrown.com/', note: 'Still the best reference for old parts' },
  { id: 'park-tool-repair-help', title: 'Park Tool repair help', url: 'https://www.parktool.com/en-us/blog/repair-help' },
  { id: 'bike-kitchen-network', title: 'Community bike workshops near you', url: 'https://example.com/bike-kitchens', note: 'A made-up directory' },
]

export function bookmarks(): Loader {
  return {
    name: 'bookmarks',
    load: async ({ store, parseData, generateDigest }) => {
      store.clear()
      for (const { id, ...link } of links) {
        const data = await parseData({ id, data: link })
        store.set({ id, data, digest: generateDigest(link) })
      }
    },
  }
}

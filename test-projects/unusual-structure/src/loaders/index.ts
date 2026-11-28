// Custom loaders, under names Astro Editor doesn't know, so it can't read
// where their files are from the content config
import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { glob, type Loader } from 'astro/loaders'

/**
 * Markdown and MDX files in a folder. It wraps `glob()`, so Astro's data store
 * records each entry's file, and AE finds them there
 */
export function markdownFolder(base: string): Loader {
  return { ...glob({ pattern: '**/*.{md,mdx}', base }), name: 'markdown-folder' }
}

/**
 * Markdown files in a folder, read by the loader itself. Like many custom
 * loaders, it stores entries without their file paths, so AE can't find them
 * in the config or the data store, and the folder has to be chosen by hand
 */
export function unrecordedFolder(base: string): Loader {
  return {
    name: 'unrecorded-folder',
    load: async ({ store, parseData, renderMarkdown, generateDigest }) => {
      store.clear()
      for (const name of await readdir(base)) {
        if (!name.endsWith('.md')) continue
        const markdown = await readFile(path.join(base, name), 'utf8')
        const rendered = await renderMarkdown(markdown)
        const id = name.replace(/\.md$/, '')
        const data = await parseData({ id, data: rendered.metadata?.frontmatter ?? {} })
        store.set({ id, data, rendered, digest: generateDigest(markdown) })
      }
    },
  }
}

/** Stands in for a loader that fetches from an API: no files, and here no entries */
export function bookmarksApi(url: string): Loader {
  return {
    name: 'bookmarks-api',
    load: async ({ store }) => {
      void url
      store.clear()
    },
  }
}

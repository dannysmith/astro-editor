// Collections laid out in the ways Astro Editor has to read from the loaders
// rather than assume `src/content/<name>`, and fields it can't guess.
// See README.md for what each one checks.
import { defineCollection, reference } from 'astro:content'
import { file, glob } from 'astro/loaders'
import { z } from 'astro/zod'
import { bookmarksApi, markdownFolder, unrecordedFolder } from './loaders'

// Content outside src/content, dated file names, an unusual draft field
const posts = defineCollection({
  loader: glob({ pattern: '**/[^_]*.md', base: './src/posts' }),
  schema: z.object({
    title: z.string(),
    pubDate: z.coerce.date(),
    unpublished: z.boolean().default(false),
    author: reference('authors').optional(),
  }),
})

// A base relative to this file, and a pattern that leaves files out
const notes = defineCollection({
  loader: glob({
    pattern: ['**/*.md', '!**/README.md', '!archive/**'],
    base: new URL('./notes', import.meta.url),
  }),
  schema: z.object({
    title: z.string(),
    date: z.coerce.date().optional(),
  }),
})

// The pattern's fixed prefix picks one folder of a shared base, and only MDX
const guides = defineCollection({
  loader: glob({ pattern: 'guides/**/*.mdx', base: './content' }),
  schema: z.object({ title: z.string(), order: z.number() }),
})

// A folder per entry, with images beside each
const projects = defineCollection({
  loader: glob({ pattern: '**/index.md', base: './content/projects' }),
  schema: ({ image }) =>
    z.object({
      title: z.string(),
      status: z.enum(['active', 'done']),
      cover: image().optional(),
    }),
})

// No field AE can guess, title-only file names, top-level files only
const journal = defineCollection({
  loader: glob({ pattern: '*.md', base: './src/content/journal' }),
  schema: z.object({
    name: z.string(),
    summary: z.string().optional(),
    created: z.coerce.date(),
    updated: z.coerce.date().optional(),
    hidden: z.boolean().default(false),
    tags: z.array(z.string()).optional(),
  }),
})

// A custom loader on a folder outside src, which AE finds in the data store
const talks = defineCollection({
  loader: markdownFolder('./talks'),
  schema: z.object({ title: z.string(), date: z.coerce.date(), event: z.string() }),
})

// A custom loader that doesn't record file paths: choose its folder by hand
const scrapbook = defineCollection({
  loader: unrecordedFolder('./writing/scrapbook'),
  schema: z.object({ title: z.string() }),
})

// A loader AE can't read, with no entries, so it looks in src/content/feed
const feed = defineCollection({
  loader: async () => [],
  schema: z.object({ title: z.string() }),
})

// Entries from an API, so there are no files for AE to edit
const bookmarks = defineCollection({
  loader: bookmarksApi('https://example.com/bookmarks.json'),
  schema: z.object({ title: z.string(), url: z.url() }),
})

const authors = defineCollection({
  loader: file('./src/data/authors.json'),
  schema: z.object({ id: z.string(), name: z.string() }),
})

const links = defineCollection({
  loader: glob({ pattern: '*.yaml', base: './src/data/links' }),
  schema: z.object({ title: z.string(), url: z.url() }),
})

export const collections = {
  posts,
  'field-notes': notes,
  guides,
  projects,
  journal,
  talks,
  scrapbook,
  feed,
  bookmarks,
  authors,
  links,
}

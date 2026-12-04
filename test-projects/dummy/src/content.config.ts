import { defineCollection, reference } from 'astro:content'
import { file, glob } from 'astro/loaders'
import { z } from 'astro/zod'
import { bookshelf } from './loaders/bookshelf'

// Long-form writing
const articles = defineCollection({
  loader: glob({ pattern: '**/[^_]*.{md,mdx}', base: './src/content/articles' }),
  schema: ({ image }) =>
    z.object({
      title: z.string().max(90),
      slug: z.string().optional().describe('Custom URL slug (defaults to the file name)'),
      draft: z.boolean().default(false),
      description: z.string().max(160).optional().describe('For listings and search results'),
      pubDate: z.coerce.date(),
      updatedDate: z.coerce.date().optional(),
      cover: z
        .object({
          image: image(),
          alt: z.string().max(200).describe('Describes the image for people who can’t see it'),
        })
        .optional(),
      tags: z.array(z.string()).max(5).optional(),
      featured: z.boolean().default(false).describe('Show on the home page'),
      toc: z.boolean().default(false).describe('Show a table of contents'),
      author: reference('authors').optional().describe('Defaults to Danny'),
      series: reference('series').optional(),
      relatedArticles: z.array(reference('articles')).max(3).optional(),
      platform: z
        .enum(['medium', 'external'])
        .optional()
        .describe('For articles published elsewhere'),
      redirectURL: z.url().optional().describe('Where an article published elsewhere lives'),
    }),
})

// Short notes, often about someone else's work
const notes = defineCollection({
  loader: glob({ pattern: '**/[^_]*.{md,mdx}', base: './src/content/notes' }),
  schema: z.object({
    title: z.string().max(80),
    draft: z.boolean().default(false),
    description: z.string().max(160).optional(),
    pubDate: z.coerce.date().optional(),
    emoji: z.string().max(4).optional().describe("Shown as the note's icon"),
    sourceURL: z.url().optional().describe('The page this note is about'),
    rating: z
      .number()
      .int()
      .min(1)
      .max(5)
      .optional()
      .describe('How strongly I recommend the thing a link post is about, out of 5'),
    tags: z.array(z.string()).max(5).optional(),
  }),
})

// Things I've made and am making
const projects = defineCollection({
  loader: glob({ pattern: '**/[^_]*.{md,mdx}', base: './src/content/projects' }),
  schema: ({ image }) =>
    z.object({
      title: z.string().max(40),
      draft: z.boolean().default(false),
      byline: z.string().max(80).describe('One sentence on what it is'),
      stage: z
        .enum(['active-development', 'actively-maintained', 'finished', 'paused', 'archived'])
        .describe('Am I still working on it?'),
      audience: z
        .enum(['public', 'public-with-dragons', 'personal-only'])
        .describe("Who's it for, and can others use it?"),
      kind: z.enum(['proper', 'toy', 'experiment']).optional().describe('How seriously to take it'),
      icon: image().optional().describe('Square icon'),
      image: image().optional().describe('Main screenshot'),
      website: z.url().optional(),
      github: z.url().optional(),
      featured: z.boolean().default(false),
      startDate: z.coerce.date().optional(),
    }),
})

// Books from a reading tracker's API, so there are no files to edit
const reading = defineCollection({
  loader: bookshelf(),
  schema: z.object({
    title: z.string(),
    author: z.string(),
    status: z.enum(['reading', 'finished', 'want-to-read']),
    rating: z.number().int().min(1).max(5).optional(),
    finishedAt: z.coerce.date().optional(),
  }),
})

const authors = defineCollection({
  loader: file('./src/content/authors.json'),
  schema: z.object({
    id: z.string(),
    name: z.string(),
    bio: z.string().optional(),
    website: z.url().optional(),
  }),
})

// Article series, for the "part of a series" box
const series = defineCollection({
  loader: file('./src/content/series.json'),
  schema: z.object({
    id: z.string(),
    name: z.string(),
    intro: z.string().optional(),
  }),
})

export const collections = { articles, notes, projects, reading, authors, series }

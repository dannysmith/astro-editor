import { defineCollection, reference } from 'astro:content'
import { docsLoader, i18nLoader } from '@astrojs/starlight/loaders'
import { docsSchema, i18nSchema } from '@astrojs/starlight/schema'
import { file, glob } from 'astro/loaders'
import { z } from 'astro/zod'

export const collections = {
  // Starlight's docs, with two fields of our own added to its schema
  docs: defineCollection({
    loader: docsLoader(),
    schema: docsSchema({
      extend: z.object({
        status: z
          .enum(['stable', 'beta', 'deprecated'])
          .optional()
          .describe('Shown as a badge beside the title'),
        since: z.string().optional().describe('The Tideline version this arrived in, like 1.2'),
      }),
    }),
  }),

  // Starlight's own UI strings, changed for French in src/content/i18n/fr.json
  i18n: defineCollection({ loader: i18nLoader(), schema: i18nSchema() }),

  // An ordinary collection beside Starlight's, with its own pages
  blog: defineCollection({
    loader: glob({ pattern: '**/[^_]*.{md,mdx}', base: './src/content/blog' }),
    schema: ({ image }) =>
      z.object({
        title: z.string().max(80),
        description: z.string().max(160),
        pubDate: z.coerce.date(),
        draft: z.boolean().default(false),
        author: reference('authors'),
        tags: z.array(z.string()).optional(),
        cover: image().optional(),
      }),
  }),

  authors: defineCollection({
    loader: file('./src/content/authors.json'),
    schema: z.object({
      id: z.string(),
      name: z.string(),
      github: z.string().optional(),
    }),
  }),
}

import { defineCollection, reference } from 'astro:content'
import { file, glob } from 'astro/loaders'
import { z } from 'astro/zod'

// Kept the same in every version-astro-* project, so their generated .astro/
// files can be compared. Only what every supported Astro accepts: Zod 3 on
// Astro 5 and Zod 4 from Astro 6 (so `z.string().url()`, not `z.url()`)
const blog = defineCollection({
  loader: glob({ base: './src/content/blog', pattern: '**/[^_]*.{md,mdx}' }),
  schema: ({ image }) =>
    z.object({
      title: z.string().max(80),
      description: z.string().max(160).optional(),
      pubDate: z.coerce.date(),
      updatedDate: z.coerce.date().optional(),
      draft: z.boolean().default(false),
      heroImage: image().optional(),
      category: z.enum(['news', 'guides']).default('news'),
      tags: z.array(z.string()).optional(),
      author: reference('authors'),
      related: z.array(reference('blog')).optional(),
      seo: z.object({ title: z.string().optional(), noindex: z.boolean().optional() }).optional(),
      canonicalURL: z.string().url().nullable().optional(),
      rating: z.number().int().min(1).max(5).nullish(),
    }),
})

const authors = defineCollection({
  loader: file('./src/content/authors.json'),
  schema: z.object({ id: z.string(), name: z.string() }),
})

export const collections = { blog, authors }

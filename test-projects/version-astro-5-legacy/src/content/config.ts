import { defineCollection, reference, z } from 'astro:content'

// The format before Astro 5's content layer: collections are folders in
// src/content, with a `type` and no loader. Astro 5 still accepts it; Astro 6
// doesn't. The schema is the one the other version-astro-* projects use
const blog = defineCollection({
  type: 'content',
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

// A data collection: one JSON file per entry, named by its id
const authors = defineCollection({
  type: 'data',
  schema: z.object({ name: z.string() }),
})

export const collections = { blog, authors }

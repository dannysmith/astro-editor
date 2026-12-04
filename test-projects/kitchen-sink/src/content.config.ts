import { defineCollection, reference } from 'astro:content'
import { file, glob } from 'astro/loaders'
import { z } from 'astro/zod'
import { bookmarks } from './loaders/bookmarks'

// Every glob skips files starting with `_`, as Astro sites usually do. Files
// that would fail Astro's validation on purpose are named that way, so the
// site still builds; AE shows them with "Show files Astro skips" on.
const entries = (folder: string) =>
  glob({ pattern: '**/[^_]*.{md,mdx}', base: `./src/content/${folder}` })

// The workshop's blog: realistic posts, plus the Markdown and MDX test pieces
const articles = defineCollection({
  loader: entries('articles'),
  schema: ({ image }) =>
    z.object({
      title: z.string().min(3).max(90),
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
      author: reference('authors').optional(),
      relatedArticles: z.array(reference('articles')).max(3).optional(),
    }),
})

// Short notes, in subfolders, with the cases that sort awkwardly
const notes = defineCollection({
  loader: entries('notes'),
  schema: z.object({
    title: z.string().max(80),
    draft: z.boolean().default(false),
    pubDate: z.coerce.date().optional(),
    emoji: z.string().max(4).optional().describe("Shown as the note's icon"),
    sourceURL: z.url().optional().describe('The page this note is about'),
    rating: z.number().int().min(1).max(5).optional(),
    tags: z.array(z.string()).optional(),
  }),
})

// One schema with every kind of field and control AE has
const allFieldTypes = defineCollection({
  loader: entries('all-field-types'),
  schema: ({ image }) =>
    z.object({
      // Strings
      title: z.string().min(3).max(80).describe('Required, with a minimum and maximum length'),
      subtitle: z.string().optional(),
      summary: z.string().max(300).optional(),
      website: z.url().optional(),
      contactEmail: z.email().optional(),

      // Enums and literal unions
      status: z
        .enum(['idea', 'in-progress', 'done'])
        .default('idea')
        .describe('Where the work has got to'),
      difficulty: z.union([z.literal('easy'), z.literal('medium'), z.literal('hard')]).optional(),
      priority: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional(),
      services: z.array(z.enum(['repair', 'fitting', 'servicing'])).optional(),

      // Numbers
      price: z.number().min(0).max(1000).optional().describe('In pounds, up to 1000'),
      rating: z.number().int().min(1).max(5).optional(),
      weightKg: z.number().gt(0).lt(50).optional().describe('More than 0 and less than 50'),

      // Booleans and dates
      draft: z.boolean().default(false),
      featured: z.boolean().optional(),
      pubDate: z.coerce.date(),
      eventDate: z.coerce.date().optional(),

      // Images
      cover: image().optional(),
      gallery: z.array(image()).optional(),

      // Arrays
      tags: z.array(z.string()).max(6).optional(),
      measurements: z.array(z.number()).optional(),

      // References, to a JSON collection and to a content collection
      author: reference('authors').optional(),
      contributors: z.array(reference('authors')).optional(),
      relatedArticles: z.array(reference('articles')).max(3).optional(),

      // Nullable and nullish
      reviewStatus: z.enum(['pending', 'approved', 'rejected']).nullish(),
      keywords: z.array(z.string()).nullish(),
      scores: z.array(z.number()).nullish(),
      pinned: z.boolean().nullish(),
      replacedBy: z.string().nullable().optional(),
      sponsor: z.object({ name: z.string(), url: z.url().optional() }).nullish(),

      // Zod 4 shapes: tuples, discriminated unions and records
      coordinates: z.tuple([z.number(), z.number()]).optional(),
      embed: z
        .discriminatedUnion('kind', [
          z.object({ kind: z.literal('video'), url: z.url() }),
          z.object({ kind: z.literal('quote'), text: z.string() }),
        ])
        .optional(),
      extra: z.record(z.string(), z.string()).optional(),

      // Nested objects, three levels deep, with images and arrays inside
      location: z
        .object({
          name: z.string().describe('Required once there is a location'),
          address: z
            .object({
              street: z.string().optional(),
              city: z.string().optional(),
              postcode: z.string().max(8).optional(),
            })
            .optional(),
          openingHours: z.array(z.string()).optional(),
        })
        .optional(),
      coverImage: z
        .object({
          image: image().optional(),
          alt: z.string().max(200).optional(),
        })
        .optional(),
      workshop: z
        .object({
          name: z.string(),
          tools: z.array(z.string()).optional(),
          photos: z.array(image()).optional(),
          schedule: z
            .object({
              day: z.enum(['monday', 'wednesday', 'saturday']),
              opens: z.string().optional(),
              closes: z.string().optional(),
            })
            .optional(),
        })
        .optional(),
    }),
})

// YAML written in unusual ways. Everything is optional, so a file with empty
// frontmatter or none at all is still valid
const yamlQuirks = defineCollection({
  loader: entries('yaml-quirks'),
  schema: z.object({
    title: z.string().optional(),
    description: z.string().optional(),
    pubDate: z.coerce.date().optional(),
    draft: z.boolean().default(false),
    tags: z.array(z.string()).optional(),
  }),
})

// The workshop's projects, in a folder that isn't named after the collection.
// No date, so they sort by title, and an `order` field for the Order sort
const projects = defineCollection({
  loader: entries('work'),
  schema: ({ image }) =>
    z.object({
      title: z.string().max(60),
      order: z.number().int().optional(),
      status: z.enum(['running', 'planned', 'finished']),
      summary: z.string().max(160).optional(),
      image: image().optional(),
      website: z.url().optional(),
    }),
})

// Hundreds of short dated entries, for scrolling and filtering a big list
const logbook = defineCollection({
  loader: entries('logbook'),
  schema: z.object({
    title: z.string(),
    pubDate: z.coerce.date(),
    kind: z.enum(['repair', 'sale', 'donation', 'session']),
    minutes: z.number().int().optional(),
  }),
})

// No schema: AE reads the fields from the files themselves
const schemaless = defineCollection({
  loader: entries('schemaless'),
})

// A JSON data collection, referenced from articles and allFieldTypes
const authors = defineCollection({
  loader: file('./src/content/authors.json'),
  schema: z.object({
    id: z.string(),
    name: z.string(),
    role: z.string().optional(),
    bio: z.string().optional(),
  }),
})

// Entries from code rather than files, so AE lists it under Other Collections
const links = defineCollection({
  loader: bookmarks(),
  schema: z.object({
    title: z.string(),
    url: z.url(),
    note: z.string().optional(),
  }),
})

export const collections = {
  articles,
  notes,
  allFieldTypes,
  yamlQuirks,
  projects,
  logbook,
  schemaless,
  authors,
  links,
}

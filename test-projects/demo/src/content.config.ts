import { defineCollection, reference } from 'astro:content'
import { file, glob } from 'astro/loaders'
import { z } from 'astro/zod'
import { wishlist } from './loaders/wishlist'

// Longer pieces, in a folder for each topic
const articles = defineCollection({
  loader: glob({ pattern: '**/[^_]*.{md,mdx}', base: './src/content/articles' }),
  schema: ({ image }) =>
    z.object({
      title: z.string().min(3).max(100).describe('The headline, as it appears in lists'),
      slug: z.string().min(3).max(50).optional().describe('Custom URL (defaults to the file name)'),
      draft: z.boolean().default(false),
      description: z
        .string()
        .max(200)
        .optional()
        .describe('A sentence or two for lists and search results'),
      pubDate: z.coerce.date(),
      updatedDate: z.coerce.date().optional(),
      cover: z
        .object({
          image: image(),
          alt: z.string().max(200).describe('Describes the photo for people who can’t see it'),
        })
        .optional(),
      tags: z.array(z.string()).max(6).optional(),
      featured: z.boolean().default(false).describe('Show on the home page'),
      author: reference('authors').optional().describe('Defaults to Alex'),
      relatedArticles: z.array(reference('articles')).max(3).optional(),
    }),
})

// Shorter things: links, recipes, quotes and passing thoughts
const notes = defineCollection({
  loader: glob({ pattern: '**/[^_]*.{md,mdx}', base: './src/content/notes' }),
  schema: ({ image }) =>
    z.object({
      title: z.string().min(1).max(100).describe('The title of the note'),
      slug: z.string().optional(),
      draft: z.boolean().default(false),
      description: z.string().max(200).optional(),
      pubDate: z.coerce.date(),
      emoji: z.string().optional().describe('Shown next to the title'),
      sourceURL: z.url().optional().describe('The page, episode or video this note is about'),
      tags: z.array(z.string()).optional(),
      metadata: z
        .object({
          category: z.string().describe('Category for organizing notes'),
          priority: z.number().min(1).max(5).optional().describe('Priority level from 1-5'),
          deadline: z.coerce.date().optional(),
        })
        .optional(),
      coverImage: z
        .object({
          image: image().optional(),
          alt: z.string().max(200).optional(),
        })
        .optional(),
    }),
})

// Book reviews. The draft and date fields have their own names, so the
// project's settings map them
const books = defineCollection({
  loader: glob({ pattern: '**/[^_]*.{md,mdx}', base: './src/content/books' }),
  schema: ({ image }) =>
    z.object({
      title: z.string().min(1).max(200).describe('Title of the book'),
      author: z.string().describe('Book author name'),
      isbn: z.string().optional().describe('ISBN-13 number'),
      cover: image().optional().describe('Book cover image'),
      format: z.enum(['hardcover', 'paperback', 'ebook', 'audiobook']).default('paperback'),
      publicationYear: z.number().min(1800).max(2030).optional(),
      rating: z.number().min(1).max(5).describe('Rating out of 5 stars'),
      dateRead: z.coerce.date().optional().describe('Date finished reading'),
      tags: z.array(z.string()).optional().describe('Genres or themes'),
      draftBookReview: z.boolean().default(false).describe('Hide the review until it’s finished'),
      reviewer: reference('authors').optional(),
    }),
})

// Books I'd like to read, from my reading app's API, so there are no files to edit
const wantToRead = defineCollection({
  loader: wishlist(),
  schema: z.object({
    title: z.string(),
    author: z.string(),
    addedAt: z.coerce.date(),
    recommendedBy: z.string().optional(),
  }),
})

const authors = defineCollection({
  loader: file('./src/content/authors.json'),
  schema: z.object({
    id: z.string(),
    name: z.string(),
    email: z.email(),
    bio: z.string().optional(),
    website: z.url().optional(),
  }),
})

export const collections = { articles, notes, books, wantToRead, authors }

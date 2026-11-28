// Helpers shared by the pages
import { getCollection } from 'astro:content'

/** Drafts show in `astro dev` but never in a build */
const isPublished = (draft: boolean) => import.meta.env.DEV || !draft

/** Published articles, newest first */
export async function getArticles() {
  const articles = await getCollection('articles', ({ data }) => isPublished(data.draft))
  return articles.sort((a, b) => b.data.pubDate.valueOf() - a.data.pubDate.valueOf())
}

/** Published notes, newest first */
export async function getNotes() {
  const notes = await getCollection('notes', ({ data }) => isPublished(data.draft))
  return notes.sort((a, b) => b.data.pubDate.valueOf() - a.data.pubDate.valueOf())
}

/** Published book reviews, most recently read first */
export async function getBooks() {
  const books = await getCollection('books', ({ data }) => isPublished(data.draftBookReview))
  return books.sort((a, b) => (b.data.dateRead?.valueOf() ?? 0) - (a.data.dateRead?.valueOf() ?? 0))
}

export const formatDate = (date: Date) =>
  date.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })

export const stars = (rating: number) => '★'.repeat(rating) + '☆'.repeat(5 - rating)

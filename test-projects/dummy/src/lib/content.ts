// Helpers shared by the pages
import { getCollection } from 'astro:content'

/** Drafts show in `astro dev` but never in a build */
export const isPublished = ({ data }: { data: { draft: boolean } }) =>
  import.meta.env.DEV || !data.draft

/** Published articles, newest first */
export async function getArticles() {
  const articles = await getCollection('articles', isPublished)
  return articles.sort((a, b) => b.data.pubDate.valueOf() - a.data.pubDate.valueOf())
}

/** Published notes, newest first, with undated ones last */
export async function getNotes() {
  const notes = await getCollection('notes', isPublished)
  return notes.sort(
    (a, b) => (b.data.pubDate?.valueOf() ?? 0) - (a.data.pubDate?.valueOf() ?? 0)
  )
}

export const formatDate = (date: Date) =>
  date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })

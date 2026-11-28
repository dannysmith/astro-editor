---
title: "Building a reading tracker, part 1: the data"
description: Deciding what to store about a book, and why it's all going in one JSON file.
pubDate: 2025-08-05
tags: [projects, data]
series: reading-tracker
relatedArticles: [2025-08-19-building-a-reading-tracker-part-2]
---

I've tracked my reading in apps, spreadsheets and the back page of a notebook. The closest I got to happy was [BookHive](https://bookhive.buzz), which keeps your books on the [AT Protocol](https://en.wikipedia.org/wiki/AT_Protocol):

![BookHive's page for a book, with my rating and review](../../assets/articles/2025-08-05-bookhive.png)

But none of them lasted, because each one wanted more from me than I wanted to give. This series is about building a small tracker that asks for almost nothing.

## What I actually want to know

Before writing any code I wrote down the questions I ask myself about my reading:

1. What am I reading right now?
2. What did I finish this year, and did I like it?
3. What's next?

That's it. No page counts, no reading speed, no streaks.

## The shape of a book

Those three questions need surprisingly little data:

```ts
type Book = {
  id: string
  title: string
  author: string
  status: 'reading' | 'finished' | 'want-to-read'
  rating?: 1 | 2 | 3 | 4 | 5
  finishedAt?: string // YYYY-MM-DD
}
```

## Where it lives

A database would be *overkill*. Everything goes in one JSON file in a git repository, so I get history and backups for free, and the books show up on this site's [reading page](/reading/) at build time.

Next time: a tiny interface for adding books without opening the JSON file.

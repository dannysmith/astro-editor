---
title: Why I moved my blog to Astro
draft: false
description: After ten years and four static site generators, the one that finally made my site feel like mine again.
pubDate: 2024-03-12
cover:
  image: ../../assets/articles/2024-03-12-new-homepage.png
  alt: The home page of the rebuilt site, with recent articles and notes
tags: [astro, writing, meta]
featured: true
relatedArticles: [2025-04-30-how-this-blog-is-made]
---

This site has lived on [Jekyll](https://en.wikipedia.org/wiki/Jekyll_(software)), Middleman, Gatsby and a short, regrettable spell on a hosted platform. Each move started with excitement and ended with me avoiding the codebase, because changing anything meant relearning how it fitted together.

The move to [Astro](https://astro.build) is the first one where that hasn't happened, a year on. Here's why I think it stuck.

## Content is just files

Every article is a Markdown file in a folder. Astro's *content collections* give each folder a schema, so a typo in a date or a missing title fails the build instead of quietly publishing something broken. That one feature has saved me from myself more times than I'd like to admit.

It also means I can write anywhere. These days that's mostly [Astro Editor](/projects/#astro-editor), which I ended up building because of this move.

## It ships HTML

By default an Astro page sends **no JavaScript at all**. When I want something interactive (a poll, a demo) I add it to that one component and the rest of the page stays static. My old Gatsby site sent 300KB of JavaScript to render a paragraph of text.

## Components when I want them

Most of what I write is plain Markdown. When I need a callout, a figure with a caption or an embedded video, [MDX](https://mdxjs.com) lets me drop a component in the middle of the prose. And the components can be Astro, React, Svelte or Vue, so I can reuse things I've already built elsewhere. [How this blog is made](/articles/2025-04-30-how-this-blog-is-made/) has the details.

## What I miss

Honestly, not much. Hot reload is a little slower than it was in a tiny Jekyll site, and I had to rewrite my RSS feed. Both were afternoon jobs.

If you're thinking about moving, my advice is the same as for any migration: move the content first, *exactly as it is*, and redesign later. You'll want to change everything at once. Don't.

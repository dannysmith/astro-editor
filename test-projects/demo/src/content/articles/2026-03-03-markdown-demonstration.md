---
title: Markdown demonstration
description: Every kind of link and image this site supports, in one place, so I can check they all still work.
pubDate: 2026-03-03
tags: [meta, markdown]
---

Whenever I change how this site renders Markdown, something small breaks: a reference link stops resolving, or an image in an odd place goes missing. This page has one of everything, so a quick look here after a change tells me whether I've broken anything. It isn't very interesting to read, but you're welcome to.

## Links

An inline link to [Wikipedia's article on hypertext](https://en.wikipedia.org/wiki/Hypertext), and one with a title: [Tim Berners-Lee](https://en.wikipedia.org/wiki/Tim_Berners-Lee "The inventor of the World Wide Web").

Reference-style links keep long URLs out of the way of the text: the [Markdown syntax guide][syntax] and the [CommonMark spec][commonmark]. The same reference can be [used twice][syntax].

Bare URLs become links too: https://en.wikipedia.org/wiki/Markdown, and so do ones in angle brackets: <https://commonmark.org>. An email address: <hello@example.com>.

Links to the rest of this site:

- an article: [How this blog is made](/articles/2025-04-30-how-this-blog-is-made/)
- a note: [Defaults matter more than settings](/notes/2025-01-20-defaults-matter/)
- a project: [Taskdn](/projects/#taskdn)
- a heading on this page: [jump to Images](#images)

Links can have **[bold text](https://en.wikipedia.org/wiki/Emphasis_(typography))**, *[italic text](https://en.wikipedia.org/wiki/Italic_type)* or [`code`](https://en.wikipedia.org/wiki/Source_code) inside them.

## Images

A remote image, from another site:

![My avatar, from danny.is](https://danny.is/avatar.jpg)

An image in the same folder as this file:

![The command palette, filtering commands as I type](./2026-03-03-command-palette.png)

An image in the assets folder, by a path from the project root:

![A hot air balloon over green fields](/src/assets/articles/2025-02-14-hot-air-balloon.jpg)

An HTML image, with a width:

<img src="https://danny.is/avatar.jpg" alt="My avatar again, smaller" width="120" />

An image in the middle of a sentence ![a tiny avatar](https://danny.is/avatar.jpg) like that, and an image that's also a link:

[![My avatar, linking to my site](https://danny.is/avatar.jpg)](https://danny.is)

Image paths written out as text, which shouldn't turn into images: https://danny.is/avatar.jpg and `../../assets/articles/2024-06-04-styleguide.jpg`.

[syntax]: https://daringfireball.net/projects/markdown/syntax "John Gruber's original syntax guide"
[commonmark]: https://spec.commonmark.org/

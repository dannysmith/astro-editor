---
title: Links and images of every kind
description: Every way a link or an image can be written, and every image format and shape.
pubDate: 2025-07-15
tags: [markdown, images, links]
---

> Good for testing: the image preview (hold ⌥ and hover a path), ⌘-clicking links, pasting a URL over selected text, and how links and images are highlighted.

Every way this site writes a link or an image, in one file. The images are labelled with their own name, size and format, so a preview shows which file it found.

## Links

An inline link to [the Park Tool repair guides](https://www.parktool.com/en-us/blog/repair-help), and one with a title: [Sheldon Brown](https://www.sheldonbrown.com/ "Bicycle technical information").

Reference-style links keep long URLs out of the way: the [CommonMark spec][commonmark] and the [Markdown syntax guide][syntax], which can be [used twice][syntax].

Bare URLs become links too: https://en.wikipedia.org/wiki/Bicycle, and so do ones in angle brackets: <https://commonmark.org>. An email address: <hello@example.com>.

Links to the rest of this site:

- an article: [Fixing a puncture](/articles/2026-11-20-fixing-a-puncture/)
- an entry in another collection: [Every field filled in](/allFieldTypes/everything-filled/)
- a heading on this page: [jump to Images](#images)

Links with **[bold](https://en.wikipedia.org/wiki/Emphasis_(typography))**, *[italic](https://en.wikipedia.org/wiki/Italic_type)* or [`code`](https://en.wikipedia.org/wiki/Source_code) inside them.

## Images

Relative to this file, from the assets folder, in each format and shape:

![A wide JPG](../../assets/articles/2026-11-20-tyre-levers.jpg)

![A PNG](../../assets/articles/2026-03-20-open-day.png)

![A tall portrait JPG](../../assets/articles/2026-01-09-portrait.jpg)

![A square PNG](../../assets/articles/2026-01-09-square.png)

![A tiny 48 pixel PNG](../../assets/articles/2026-01-09-tiny.png)

![A huge 4800 by 3200 JPG](../../assets/articles/2026-01-09-huge.jpg)

![An SVG](../../assets/articles/2026-01-09-diagram.svg)

![A GIF](../../assets/articles/2026-01-09-spoke-pattern.gif)

![An AVIF](../../assets/articles/2026-01-09-saddle.avif)

An image in the same folder as this file:

![An image beside the file](./2025-07-15-beside-the-file.png)

An image by a path from the project root, and one from `public/`:

![The same open day image, from the project root](/src/assets/articles/2026-03-20-open-day.png)

![The workshop front, from public](/images/workshop-front.jpg)

A remote image, and a remote image that doesn't exist:

![An avatar from another site](https://danny.is/avatar.jpg)

![A remote image that fails to load](https://example.com/no-such-image.jpg)

An HTML image, with a width:

<img src="https://danny.is/avatar.jpg" alt="The avatar again, smaller" width="120" />

An image in the middle of a sentence ![a tiny bike](../../assets/articles/2026-01-09-tiny.png) like that, and an image that's also a link:

[![The square image, as a link](../../assets/articles/2026-01-09-square.png)](https://example.com)

Image paths written as text, which shouldn't become images: https://danny.is/avatar.jpg and `../../assets/articles/2026-01-09-square.png`.

[syntax]: https://daringfireball.net/projects/markdown/syntax "John Gruber's original syntax guide"
[commonmark]: https://spec.commonmark.org/

---
title: All the Markdown syntax
description: Every piece of Markdown syntax in one file, including the GitHub additions.
pubDate: 2025-06-01
tags: [markdown]
---

> Good for testing: syntax highlighting of every Markdown construct, the formatting shortcuts (⌘B, ⌘I, ⌘K), heading navigation with `#` in the command palette, and how each construct reads in focus mode.

A paragraph with **bold**, *italic*, ***bold italic***, __bold with underscores__, _italic with underscores_, ~~strikethrough~~, `inline code` and a [link](https://example.com). A line ending in two spaces  
breaks here, and a line ending in a backslash\
breaks here.

# Heading 1

## Heading 2

### Heading 3

#### Heading 4

##### Heading 5

###### Heading 6

Setext headings, underlined instead of marked:

Setext heading 1
================

Setext heading 2
----------------

## Lists

- An unordered list item
- Another, with **bold** in it
  - A nested item
    - Nested again
- Back to the top level

* Asterisks make lists too
+ And so do plus signs

1. An ordered list
2. Its second item
   1. A nested ordered item
   2. Another
3. Its third item

7. A list that starts at seven
8. Then eight

- [ ] A task to do
- [x] A task that's done
- [ ] A task with `code` and a [link](https://example.com)

A list item with more than one paragraph:

1. The first paragraph of the item.

   The second paragraph, indented to line up with the first.

2. The next item.

## Blockquotes

> A blockquote with **formatting** and a [link](https://example.com).
>
> A second paragraph in the same quote.
>
> > A quote inside a quote.

> - A list in a quote
> - Another item

## Code

Inline `code`, and code with a backtick inside: `` a ` b ``.

```js
// A fenced code block with a language
const greeting = 'Hello, workshop'
console.log(greeting)
```

~~~
A fenced block with tildes and no language
~~~

    An indented code block,
    four spaces in.

## Tables

| Tool | Used for | Cost |
| :--- | :---: | ---: |
| Tyre levers | Punctures | £3 |
| Chain checker | Chain wear | £8 |
| Truing stand | Wheels | £120 |

## Other things

A horizontal rule:

---

A footnote reference[^1] and another with a name[^tools].

An HTML element: <kbd>⌘</kbd> + <kbd>K</kbd>, and a block of HTML:

<details>
<summary>A details element</summary>

Markdown inside HTML, which needs blank lines around it.

</details>

Escaped characters that would otherwise be syntax: \*not italic\*, \# not a heading, \[not a link\](nowhere).

An autolink, <https://example.com>, and typographic characters: "quotes", 'apostrophes', an ellipsis... and a dash -- like that.

[^1]: The first footnote.
[^tools]: A named footnote, which renders with a number.

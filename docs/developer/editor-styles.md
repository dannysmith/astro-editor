# Editor typography and colours

The design spec for the markdown editor's writing surface, and only that. The `--editor-color-*` tokens in `src/App.css` implement its colours (converted to oklch and written with `light-dark()`), and `src/components/editor/Editor.css` its typography. If the two ever differ, the code is what ships; change both together.

## Colour palette

### Common colours

```css
--color-caret: rgba(0, 195, 255, 1); /* --editor-color-carat in App.css */
```

### Light mode colours

```css
--color-background: rgba(247, 247, 247, 1);
--color-text: rgba(25, 25, 25, 1);
--color-mdtag: rgba(179, 181, 176, 1);
--color-underline: rgba(214, 212, 209, 1);
--color-brown: rgba(165, 101, 27, 1);
--color-red: rgba(201, 72, 37, 1);
--color-pink: rgba(177, 79, 159, 1);
--color-blue: rgba(53, 118, 182, 1);
--color-green: rgba(66, 131, 44, 1);
--color-codeblock-background: rgba(238, 238, 238, 1);
--color-selectedtext-background: rgba(185, 234, 250, 1);

--color-highlight-background: rgba(252, 236, 147, 1);
--color-highlight-underline: rgba(255, 215, 0, 1);
--color-highlight-text: var(--color-text);
```

### Dark mode colours

```css
--color-background: rgba(26, 26, 26, 1);
--color-text: rgba(204, 204, 204, 1);
--color-mdtag: rgba(122, 122, 120, 1);
--color-underline: rgba(84, 84, 82, 1);
--color-brown: rgba(192, 148, 86, 1);
--color-red: rgba(216, 133, 107, 1);
--color-pink: rgba(186, 142, 177, 1);
--color-blue: rgba(124, 159, 192, 1);
--color-green: rgba(131, 165, 115, 1);
--color-codeblock-background: rgba(37, 37, 37, 1);
--color-selectedtext-background: rgba(20, 68, 84, 1);

--color-highlight-background: rgba(68, 59, 15, 1);
--color-highlight-underline: rgba(214, 176, 0, 1);
--color-highlight-text: rgba(220, 206, 157, 1);
```

## Typography

- **Font:** iA Writer Duo Variable, and its italic for italic text and its marks
- **Weight:** 490 (480 in dark mode); 700 for headings, bold text and their marks
- **Letter spacing:** 0 (0.005em in dark mode)

## Sizes and measure by editor width

The editor pane's width picks the font size and how wide the text runs. Font sizes are at the default editor font size preference, 18px, and scale with it.

| Editor pane width | Font size | Line height | Side margins | Content width |
| --- | --- | --- | --- | --- |
| Under 440px | 16.5px | 1.609 (26.65px) | 24px | Fluid, at most 60ch |
| 440–874px | 18px | 1.742 (31.36px) | 24px | Fluid, at most 60ch |
| 875–1249px | 18px | 1.742 (31.36px) | Auto | 705px |
| 1250–1659px | 21px | 1.721 (36.14px) | Auto | 800px |
| 1660px and over | 24px | 1.7916 (43px) | Auto | 980px |

## Markdown syntax colours

- **Text:** `--color-text` on `--color-background`, for all Markdown not coloured below.
- **Links and images:** the `[]`, `()`, `![]` and `<>` marks, link text and URLs are `--color-mdtag`; URLs are underlined in `--color-underline`.
- **Footnotes:** the `[^]:` marks are `--color-mdtag`.
- **Lists:** checklist `- [ ]`, bullet `-` or `*` and ordered `1.` markers are `--color-mdtag`.
- **Code:** inline code and fenced blocks have a `--color-codeblock-background` background, with backticks in `--color-mdtag`. Code inside a fenced block is `--color-text`, except in the block holding the cursor, which is highlighted in its language with the `--editor-color-code-*` tokens. They default to this palette, and stay quiet: keywords, functions, properties and numbers are `--color-blue`, types `--color-pink`, strings `--color-green`, tags `--color-red`, attributes and decorators `--color-brown`, comments `--color-mdtag`, and the rest `--color-text`.
- **Caret and selection:** `--color-caret`, and `--color-selectedtext-background` behind selected text.

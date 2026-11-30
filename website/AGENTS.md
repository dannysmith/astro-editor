# Claude / AI Agent Instructions for Astro Editor Website

## CRITICAL: Package Manager

**Always use `bun`, never `pnpm` or `npm`, when working in `website/`.** This project is fully independent of the root Astro Editor project. It has its own `bun.lock` and `node_modules/`.

## Project Overview

Public-facing documentation website for Astro Editor, built with Astro + Starlight.

## Stack

- **Framework**: Astro 7.x with Starlight 0.42.x
- **Theme**: starlight-theme-flexoki (blue accent)
- **Plugins**: starlight-llms-txt, starlight-kbd
- **Package Manager**: bun (separate install from the root project)
- **Analytics**: Simple Analytics (privacy-first, no cookies)

## Directory Structure

```
website/
├── astro.config.mjs          # Starlight configuration
├── src/
│   ├── assets/                # Images, logos (processed by Astro)
│   ├── components/
│   │   ├── Footer.astro       # Custom footer (Starlight override)
│   │   ├── AEDemo.astro       # Animated "typing" editor demo (see Components)
│   │   ├── Screenshot.astro   # App screenshot with dark version, caption and zoom
│   │   └── aedemo/            # AEDemo internals (highlighter + animator)
│   ├── content/
│   │   └── docs/              # Documentation content (.mdx files)
│   │       ├── privacy.mdx
│   │       ├── getting-started.mdx
│   │       └── releases/      # Release notes
│   ├── layouts/
│   │   └── Layout.astro       # Standalone layout (non-Starlight pages)
│   ├── pages/
│   │   ├── index.astro        # Homepage (standalone, not Starlight)
│   │   └── releases/
│   │       └── index.astro    # Releases list (StarlightPage)
│   └── content.config.ts      # Content collection schema
├── public/                    # Static assets (copied as-is to dist/)
│                              # The favicons, src/assets/icon.png and og-image.png are generated: see below
└── video/                     # Homepage intro video source (see video/README.md)
```

## Commands

```bash
bun run dev          # Start dev server
bun run build        # Production build
bun run preview      # Preview production build
bun run check        # Type check + lint + format check + tests
bun run test         # Tests for the Markdown plugin (Node's test runner)
bun run lint         # ESLint
bun run format       # Prettier format
bun run video        # Re-render the homepage intro video (see video/README.md)
bun run video:clips  # Render the square social clips from it
```

## Generated images

Don't edit these by hand:

- **The icon:** `public/favicon.png`, `favicon.ico`, `apple-touch-icon.png` and `src/assets/icon.png` are written by `bun run generate-icons` in the repo root, from the originals in `../icons/` (see its README). `src/assets/icon.png` is the 3D version; the site's header, footer and logo, the OG image, the README header and the intro video all use it.
- **The OG image and README header:** `public/og-image.png` and `../docs/assets/header*.png` are composed from screenshots and the icon by `scripts/compose-images.mjs` (see its header comment). Re-run it after the icon or those screenshots change.

## Intro Video

The homepage video (`public/astro-editor-intro.mp4`) is built from source in `video/`: a web page, split by chapter, rendered frame by frame with Playwright and ffmpeg, plus a synthesised soundtrack. Read `video/README.md` before changing it. Don't edit the MP4 or its poster (`src/assets/intro-video-poster.jpg`) by hand; regenerate them with `bun run video`.

## Content Conventions

- All docs in `src/content/docs/` as `.mdx` files
- Frontmatter requires `title` and `description`
- Release pages also have a `date` field
- File naming: kebab-case

## Components

Custom components live in `src/components/`.

### Auto-imported components

These components are **auto-imported into every `.mdx` file** via `astro-auto-import` (configured in `astro.config.mjs`). Use them directly — **do not** add an `import` statement for them, as a manual import collides with the injected one and breaks the build:

- `AEDemo` (custom, from `src/components/`)
- `Kbd` (from `starlight-kbd/components`)
- `LinkCard`, `Aside`, `FileTree`, `LinkButton`, `Steps`, `Tabs`, `TabItem` (from `@astrojs/starlight/components`)

Any other component (e.g. Starlight's `Card` / `CardGrid`) still needs a manual import. To add a component to the auto-import list, edit the `AutoImport` config in `astro.config.mjs` and update this section to match.

### AEDemo — animated editor demo

`AEDemo` renders a faux Astro Editor pane that types markdown out and styles it exactly as the app does (dimmed syntax marks, iA Writer font, editor colours). Prefer it over recording GIFs when showing off markdown or editor behaviour.

```mdx
Inline: <AEDemo inline code="This is **bold text** here" />

<AEDemo code={`# A heading

Some **bold** and *italic* text, plus \`inline code\`.

- a list item
`} />
```

- `code` (required) — the markdown to type. Use a template literal with `\n` for multi-line block examples.
- `inline` (optional) — render inline (flows in a sentence) instead of as a block pane.
- `speed` (optional) — milliseconds per character (default 48).
- `animate` (optional) — `loop` (default) types out, holds, and repeats; `once` types out a single time then stops; `none` shows the finished state with no animation.
- Supports CommonMark: headings, bold, italic, inline code, links/images, lists, blockquotes, fenced code blocks, horizontal rules. It does **not** support GFM (tables, task lists, strikethrough) — neither does the app (see issue #266). Don't write demos using those.
- Honours `prefers-reduced-motion` and server-renders a styled final state, so it degrades gracefully without JS. The iA Writer fonts it relies on live in `public/fonts/`.

### Screenshot — app screenshots

In docs, write a screenshot as a Markdown image on its own line, with a file name ending `.screenshot.png` (or `.jpg`). The title becomes the caption, and a `.screenshot.dark.png` beside it is used in the dark theme:

```mdx
![Required, descriptive alt text](../../../assets/git-tab.screenshot.png 'Optional caption.')
```

`src/plugins/screenshot-images.ts` turns it into `src/components/Screenshot.astro`, which readers can click to see full size. The images carry their own window shadow or mat and are 2x captures, so they're shown unframed at no more than half their pixel width. Images inside a sentence, linked images and ordinary file names are left as Markdown images. Use the component directly (import it from `@components/Screenshot.astro`) on pages that aren't Markdown, or to show a shot at another size with `width`, such as two shots at the same scale.

## Starlight Components

Prefer Starlight's built-in components over hand-rolled markup. Most are auto-imported (see [Auto-imported components](#auto-imported-components)) — use them where they fit:

- **`Steps`** — numbered, sequential instructions (install → open → write).
- **`Aside`** (`note` / `tip` / `caution` / `danger`) — callouts. Don't put backticks in the `title` attribute; it renders as plain text.
- **`FileTree`** — directory/file structure diagrams.
- **`Tabs` / `TabItem`** — alternative paths, e.g. per-OS instructions.
- **`LinkButton`** — prominent download/CTA links. The built-in icon set is small (~19 icons, no OS logos); `cloud-download` suits downloads.
- **`Card` / `CardGrid` / `LinkCard`** — feature grids and "next steps" navigation. Only `LinkCard` is auto-imported; `Card` / `CardGrid` need a manual import.

Always give images real, descriptive alt text (never the placeholder "alt text"). Internal links use absolute, trailing-slash paths (e.g. `/preferences/`).

## Documentation Structure

The sidebar is manually defined in `astro.config.mjs` using explicit `slug` entries. Sections are organised into directories under `src/content/docs/`.

- **Main docs** are grouped by topic directory (e.g. `getting-started/`, `editor/`, `file-management/`, `frontmatter/`). Most sections have an `overview.mdx` as their first page.
- **Single top-level pages** live at the docs root: `getting-started.mdx` (Quick Start), `preferences.mdx`, and `privacy.mdx`.
- **Reference section** (`reference/`) is for technical reference — keyboard shortcuts, the command list, the settings reference, the URL scheme, YAML handling, troubleshooting, etc. These document *what* things do, not how to use them.
- **Releases** (`releases/`) are generated from GitHub releases by the `scripts/generate-release-pages.ts` script (run manually, e.g. `npx tsx scripts/generate-release-pages.ts [--all] [--dry-run]`). The releases index page at `src/pages/releases/index.astro` lists them sorted by date. Don't create release pages by hand.

## Writing Style

- Active voice, second person, present tense
- No time estimates
- Reach for the components above (Starlight's and our own) rather than hand-rolled markup — see [Components](#components) and [Starlight Components](#starlight-components)

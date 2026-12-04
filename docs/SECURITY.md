# Security policy

## Reporting a vulnerability

Please don't open a public issue. Report it privately through [GitHub's private vulnerability reporting](https://github.com/dannysmith/astro-editor/security/advisories/new), with what you found, how to reproduce it and what it could affect. I'll reply there as soon as I can.

Only the latest release gets security fixes.

## What the app sends

Astro Editor reads and writes files on your computer and never sends your content anywhere. It checks GitHub for updates, and release builds send an anonymous install ID; the [privacy page](https://astroeditor.danny.is/privacy/) says exactly what.

## For contributors

The Rust commands are the boundary for file access: they check paths before reading or writing. See "Security boundaries" in `docs/developer/architecture-guide.md`, and the [Tauri security guide](https://v2.tauri.app/security/).

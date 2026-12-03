# Test data

Everything the automated tests read. Changing anything here can fail them, so each folder's README says which tests use it and how to regenerate snapshots.

- `frontmatter/`: real and handwritten frontmatter, for reading frontmatter as Astro does and writing it back unchanged
- `mdx-imports/`: real and handwritten MDX import blocks, and tiny sites for each way sites write imports
- `mdx-components/`: real MDX components from open source sites, and a handwritten set covering each prop kind, for the component builder's prop reading
- `images/`: `photo.heic`, for the HEIC conversion tests. They're `#[ignore]`d, since sandboxes block macOS's HEVC decoder. CI runs them; to run them on a Mac, use `cargo test heic -- --ignored` in `src-tauri`
- `project-scan/`: an Astro site with ordinary collections and every loader shape AE can't read from the content config, with Astro's generated schemas and data store committed, for what AE reads from a project. `scan.txt` is a snapshot of it

The Astro sites for using the app by hand are in `test-projects/`. No automated test reads those.

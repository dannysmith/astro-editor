# MDX Component Builder

The component builder (Cmd+/ in an MDX file) lists a project's MDX components and shows a form with a field for each prop, then inserts the tag with every value written in MDX syntax. This doc covers how props are read and why.

The components come from the project's MDX components folders (`mdxComponentsDirectories`, a list, since sites often keep components in more than one folder, like `src/components/mdx` and `src/components/docs`), plus Starlight's built-in ones in Starlight projects. A component found through two folders, one inside the other, is listed once.

## Reading props without running the project

Props are read statically in Rust (`src-tauri/src/mdx_components/`) with swc. There's no type checker: none is embeddable in Rust, and bundling one (or running the project's own toolchain) would tie the app to each project's setup. Instead, `prop_types.rs` resolves what a form needs:

- local interfaces, type aliases and string enums, `(typeof LIST)[number]` and `keyof typeof OBJ`
- intersections and `extends` of local interfaces; anything inherited from types it can't see (`HTMLAttributes<'a'>`) is skipped, which is what writers want
- relative imports, followed into sibling `.ts` and `.d.ts` files inside the project. tsconfig aliases (`@/types`) and packages aren't followed
- defaults from destructuring (`const { a = 'x' } = Astro.props`, React parameters, Vue `withDefaults`, Svelte `$props()`), and JSDoc on props

Each prop gets a `PropKind`, which decides its field. Anything unresolved is `unknown` and gets a text field, inserted as a string. A component whose code won't parse is still listed, with no props.

Each framework finds its props differently (`mod.rs`): `interface Props` / `type Props` in Astro frontmatter, the typed first parameter (or `FC<Props>`) of a React component, `defineProps` in Vue's `<script setup>` (typed or runtime), and `export let` or `$props()` in Svelte. A `children` prop means the component takes a slot; it isn't a field.

## Inserting

`src/lib/editor/snippet-builder.ts` turns the form's values into a CodeMirror snippet; its comments cover the MDX syntax, escaping and tab stops. A component with a slot template, or any slotted component inserted on an empty line, goes in as a block: its content on a line of its own, with the blank lines around it that MDX needs to render markdown inside it.

## Adding the import

With the experimental project setting `addComponentImports` on, the builder also adds the `import` a component needs to the file's hidden import block. Off by default: a site using astro-auto-import breaks if a component is also imported by hand, and the setting shows a reminder when `package.json` lists it.

`componentBuilderStore` asks the `plan_component_import` command for a plan, sending the import block and the body as the editor holds them, and Rust works it out without saving (`src-tauri/src/mdx_esm/plan.rs`). The plan shown in the form is only a preview: `insert()` plans again against the file as it is at that moment, so an Insert before the first plan arrives, or a block that changed on disk while the builder was open, can't give a missing or stale import.

- **Nothing is added if the name is already bound anywhere in the file:** imported, including further down the body (docs sites do this a lot), or declared like an inline `export const Callout`. Two bindings of one name break the build, and if the existing one is something else (Starlight's `Card` where the project has its own), the writer's import wins.
- **The path copies another file's import where it can,** looking at the collection's files and then the other collections' (the collections' parent folder, unless that's the project root), reading each file only until one imports the name, without parsing its YAML. This is how a site's aliases and barrels carry over without reading tsconfig. A relative path is only copied from the same folder, a relative or root path only if it leads to the component (or its folder, a barrel), and imports from Astro's modules (`astro:assets`) or the project's `package.json` packages never, since those are different components with the same name. Otherwise it's a relative path with the extension, as Astro's docs write it.
- **Edits splice text into the block** (`edit.rs`), so the writer's formatting, comments and blank lines survive. `added` is worked out at the end by comparing the block's statements before and after.
- **There's no plan** (`null`) for a component whose name isn't a capitalised identifier (`my-callout.astro` would give an invalid import, and MDX reads a lowercase tag as HTML), or when the setting is off.
- **React components can be named exports.** The scanner records `named_export`; Astro, Vue and Svelte components are always default exports, and Starlight's are named.

**Picks.** A picked image or entry goes in as the name the plan imports or loads it as (`cover={heroImage}`), or as its path or id when there's no plan (`withPicks` in `snippet-builder.ts`). Names avoid every name the file binds and the names Astro defines in MDX files (`RESERVED_WORDS` in `plan.rs`), and an image or entry the file already has keeps its name.

**Image props** get a picker (`ImagePropField`) when `canImportImages` holds: the setting is on and the collection's assets directory isn't in `public/`, whose files Vite serves as they are rather than importing them (anywhere else in the project imports and builds, including outside `src/`). Otherwise they keep a text field for a name the writer imports themselves. The picked file goes through `processFileToAssets`, like the frontmatter's image fields, and Rust refuses an image in `public/` or outside the project, which drops the pick with a toast.

**Collection-entry props** get a picker (`EntryPropField`) when the setting is on, listing the collection's entries with `useCollectionEntriesQuery`, which the frontmatter's reference fields share, and falling back to the text field when the collection can't be listed. Values are Astro's entry ids (`astroEntryId` in `src/lib/entry-id.ts`), not the app's `FileEntry.id`, which is `<collection>/<path>`. Rust adds `import { getEntry } from 'astro:content'` (joining an existing `astro:content` import) and `export const firstArticle = await getEntry('articles', 'first-article')` at the end of the block. `getEntry` reads Astro's data store rather than importing the other entry's module, so an entry can load one from its own collection without a cycle. Saving refreshes the entry list when the frontmatter changed, since a `slug` is an id.

The editor's own drop handler and `FileUploadButton` both use `isDropWithinElement`, which ignores drops on something covering the target (`document.elementFromPoint`), so a drop on the builder's picker doesn't also insert a markdown image into the editor behind the dialog.

`test-data/mdx-imports/sites/` has a small site for each way sites write imports, with cases in `cases.toml` that `cases_in_test_sites` runs. Add a case there for anything found in the wild. The corpus snapshot (`test-data/mdx-imports/files/blocks.txt`) records each real file's hidden block and the imports further down that count as already imported. To check that added imports work, insert components in `temp-test-projects/kitchen-sink` or a copy of `test/starlight-minimal`, then run `bun run build` there (run `bun install` first in the Starlight copy). Kitchen-sink renders every entry (`src/pages/[collection]/[...id].astro`), so a missing or wrong import fails the build, and `articles/2026-01-09-every-component.mdx` shows each way a site writes the imports.

## Starlight's components

In projects whose `package.json` depends on `@astrojs/starlight`, the builder adds Starlight's built-in components. They aren't read from the project's `node_modules`: the package layout has changed between versions, and some props (Badge's come from a Zod schema) need a real type checker.

Instead `scripts/starlight-components/generate.ts` reads them at our build time with TypeScript 6's compiler API and writes `src-tauri/src/mdx_components/starlight-components.json`, which the app bundles. `scripts/starlight-components/overrides.ts` adds what types can't say: descriptions, the content inserted inside `Tabs`, `Steps` and friends, value order, and props to hide.

The script also writes Starlight's general icons to `src/components/component-builder/starlight-icons.json`, so the lists for Starlight's icon props show each icon beside its name. The `seti:` file icons are left out.

To update for a new Starlight release, run `bun scripts/starlight-components/generate.ts latest` and commit both JSON files. With no argument it regenerates for the version already in the JSON. It fails if Starlight adds, removes or changes a component the overrides describe, so changes get looked at rather than shipped blind.

## Testing against real components

- `test-data/mdx-components/handwritten/` has a component for each prop kind and framework pattern, and `reads_handwritten_components` asserts what's read from them. `test-projects/kitchen-sink/src/components/mdx/` has a smaller set in a real project, a starting point for each prop kind and two components each in React, Svelte and Vue. Its every-component article uses them all, so the project's build checks them, and it has the MDX, React, Vue and Svelte integrations.
- `test-data/mdx-components/` also holds real components from open source sites (see its README). `cargo test --lib dump_all_fixtures -- --ignored --nocapture` in `src-tauri` prints what each reads as; use it when changing the parser.

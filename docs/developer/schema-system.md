# Schema system

The frontmatter form is built from each collection's schema. Rust reads two sources, merges them into one `SchemaDefinition` per collection (`src-tauri/src/schema_merger.rs`), and sends it to the frontend as JSON. The frontend only deserialises it (`src/lib/schema.ts`); it never parses schemas itself.

## Two sources

- **The JSON schema is the source of truth.** `astro sync` (and `astro dev`) writes `.astro/collections/<name>.schema.json` for each collection. Types, constraints, descriptions, defaults, enum values and required fields all come from there.
- **The Zod config only adds `image()` and `reference()`.** Astro generates the JSON by calling the schema function with `image: () => z.string()`, so image fields come out as plain strings. `reference('authors')` comes out as a union of IDs and `{id, collection}` objects with the collection name gone. The Zod parser (`src-tauri/src/parser.rs`) finds those two helpers in the collection's `schema` source, which `content_config` reads from the config, and nothing else, and `enhance_schema_from_zod` applies them: image fields become `image`, references get their target collection. A schema imported from another file can't be read, so it still counts as a schema (its status is `notGenerated` until `astro sync` runs), but its image and reference fields are plain strings.
- **Config lookup and loaders** are in `project-scan.md`. Data collections (`file()` and the like) are in the scan, so Project Settings can show their schemas, but not the sidebar.
- **Changes reload the form.** A change to the content config or a schema rescans the project (what the watcher watches is in `project-scan.md`). If the schema folder doesn't exist yet when watching starts (before a project's first `astro sync`), the watcher's event loop checks for it each time it wakes, then watches it and reloads the schemas (`watch_new_schemas_dir` in `watcher.rs`).

To support a new Astro helper, the touch points are `find_helper_calls` in `parser.rs`, `enhance_schema_from_zod` in `schema_merger.rs`, and the routing in `fieldControl` (`src/lib/field-control.ts`), which picks each field's control for the form and the project settings' schema view.

## The Zod-only fallback

If the JSON schema is missing or fails to parse, `create_complete_schema` falls back to the Zod parser's output alone, and the collection's `schemaStatus` says which (`notGenerated` when the config has a schema but there's no JSON for it, or `unreadable`, with the error in `schemaError`). That output only contains the `image()` and `reference()` fields, all optional. The form then shows those fields plus whatever keys the file already has, without types, required markers, descriptions or defaults. If the config has no helpers, there's no schema to show at all and the form shows only the file's keys; the status is still `notGenerated` if the config defines a schema, and `none` only if it doesn't.

**This is the likeliest cause of "my fields don't show up" or "this field has the wrong type".** The usual reasons:

- the project has never run `astro sync`, so `.astro/collections/` doesn't exist;
- Astro's generator threw for that collection, in which case it logs a warning and writes no file;
- the JSON contains a shape our serde types can't read (see Known Gaps). One unreadable field fails the whole collection.

A missing file is logged at debug level only. A parse failure logs `[Schema] Failed to parse JSON schema` as a warning.

## Helper paths must match JSON field names

`parse_field` flattens nested objects into dot paths (`coverImage.image`), keeping `parentPath` so the form can rebuild the nesting (`frontmatterTree` in `lib/frontmatter-tree.ts`). The Zod parser builds the same dotted path for each helper by walking back through the braces, and the merge matches on the exact name. A mismatch fails silently: the field stays a plain string, or a reference with no target.

Arrays are never flattened. A helper directly inside `z.array(...)` is recorded against the array field itself, so `tags: z.array(reference('tags'))` enhances `tags`. A helper inside an object inside an array (`gallery: z.array(z.object({ src: image() }))`) gets the path `gallery.src`, which matches no field, so arrays of objects get no image or reference handling.

The parser pattern-matches helper calls rather than parsing Zod structure on purpose. The header comment in `parser.rs` says why; don't replace it with a structural parser. Its brace matching counts characters naively, so braces inside strings in the config can confuse it (comments are stripped first).

## Nullable fields

`.nullable()` and `.nullish()` produce a union with `null`, in one of two forms. Which one you get depends on the installed **Zod** version, not the Astro version:

- **Zod 4.4 and earlier:** `anyOf: [{ "type": "number" }, { "type": "null" }]`.
- **Zod 4.5 and later:** a nullable bare primitive collapses to `"type": ["number", "null"]`. Anything with more than a bare `type` (enums, arrays, `.int()`, constrained strings, objects) still uses `anyOf`.

`non_null_type` handles the type-array form, and `handle_anyof_type` unwraps nullable primitives, arrays and enums. Getting this wrong corrupts data: anything the parser doesn't recognise becomes a string field, and editing a string field writes a string back into the frontmatter, so a nullable number would be saved as text.

## Schema formats by Astro version

Both are supported, and `parse_json_schema` tries them in this order:

- **Astro 5 (Zod 3):** JSON Schema draft-07, with the collection wrapped as `{ "$ref": "#/definitions/<name>", "definitions": { … } }`. Dates are a three-way `anyOf` of `date-time`, `date` and `unix-time` formats.
- **Astro 6 and 7 (Zod 4):** draft 2020-12 with a flat root: `type`, `properties` and `required` at the top level. Dates are `{ "type": "string", "format": "date-time" }`.
- **A `file()` collection** (a data collection, read from one JSON or YAML file): its file can hold the entries as an array or as an object keyed by id, so the root is `{ "anyOf": [{ "type": "array", "items": <entry> }, { "type": "object", "additionalProperties": <entry> }] }`. The entry schema is taken from `items`. Data collections' schemas are only shown in Project Settings; nothing edits them.

Don't drop the Astro 5 path while the website lists Astro 5 as supported. `reads_astro_5_schemas` covers it.

## What Astro generates

Astro 6 and 7 generate each schema in `generateJSONSchema` (`astro/dist/content/types-generator.js`) with:

```js
z.toJSONSchema(schema, {
  io: 'input',
  unrepresentable: 'any',
  override: /* every z.date(), including z.coerce.date(), becomes { type: 'string', format: 'date-time' } */,
})
```

What follows from that:

- **`io: 'input'` describes what the file may contain, not what Astro outputs.** Fields with `.default()` aren't in `required` (Rust also marks any field with a default as not required; a field required inside an optional, nullable or defaulted object gets `requiredWith`, the path of the deepest such object, and the form only treats it as required once that object has a value), and transforms and refinements leave no trace, so the form's validation is looser than Astro's.
- **Images** are `{ "type": "string" }` because of the `image: () => z.string()` stub.
- **References** are an `anyOf` of `{ "type": "number" }` (Astro 6.4.8 and 7 have it; Astro 5 doesn't), `{ "type": "string" }`, `{ id, collection }` and `{ slug, collection }`. `is_reference_field` detects them by the object branch.
- **`$schema`:** Astro adds an optional `$schema` property (6.4.8 and 7 both do) to object schemas so editors can validate data files. `parse_entry_schema` skips it.

To see current output, read `.astro/collections/` in any of the `test-projects/` sites (regenerating them is in `testing.md`). The `version-astro-*` projects have the same schemas (the legacy one in the older config format), so diffing theirs shows what changed between Astro majors. The Rust tests in `schema_merger.rs` hold samples of each shape the parser handles, and the `allFieldTypes` collection in `test-projects/kitchen-sink` has one field of each.

## How other shapes become fields

- **Objects with fixed fields are flattened** into a field each (`sponsor.name`), nullable ones too.
- **Arrays of images** (`z.array(image())`, an array with `subType: image` once the Zod config is applied) get an image picker per image (`ImageArrayField`). Arrays of references whose collection the Zod parser didn't find fall through to JSON.
- **Objects without fixed fields are edited as JSON:** records (`additionalProperties`) and `z.discriminatedUnion` (`oneOf`) are `object` fields, and tuples (`prefixItems` with `items: false`) are arrays of `unknown`.
- **Literals:** an `enum`, or an `anyOf` of `const` (`z.union([z.literal('a'), z.literal('b')])`), is a dropdown when the values are all strings or all numbers. A dropdown of numbers has the sub-type `number`, so it saves the value as a number rather than the string the dropdown holds. A mix is a text input. In an array, string options keep their values (an array with the sub-type `enum`, a dropdown you pick several from), and number options are just numbers, for the tag input.
- **Nullable fields** (`anyOf: [T, null]`, or Zod 4.5+'s `type: [T, "null"]`) take the type and constraints of `T`.
- **Number bounds:** `exclusiveMinimum` stays exclusive for decimals (shown as "> 0") and becomes `min + 1` for integers. `z.number().int()` adds the safe integer range as bounds, which are dropped.
- **Unknown fields don't fail the collection.** serde ignores keywords it doesn't know, so a new shape usually falls back to a text input. One that doesn't fit the types in `JsonSchemaProperty` fails the whole collection's JSON parse and drops it to the Zod-only form, so test new shapes against real output.

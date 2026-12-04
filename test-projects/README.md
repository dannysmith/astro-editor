# Test projects

Astro sites for using Astro Editor by hand: for Danny's regression checks, for agents driving the dev app, and for demos. Each one is a real site that runs with `astro dev` and builds, and its README says what it's for.

Don't open these in the app; edit them only to change the project. Each has a gitignored copy in `temp-test-projects/`, which is the one to open in the dev app and change freely (see [Copies](#copies)).

No automated test reads anything here, so these can change whenever it's useful. What the tests read is in `test-data/`.

Every favicon but `demo`'s is an indigo tile with a white glyph, so test projects stand out in the project list. They're PNG in `dummy`, ICO in `unusual-structure` and SVG in the rest, for trying how AE reads a project's icon; to try a project with none, delete it from a copy.

| Project                     | For                                                                                    |
| --------------------------- | -------------------------------------------------------------------------------------- |
| `dummy`                     | A realistic site for Danny's regression checks and general use                         |
| `demo`                      | Screenshots, videos and live demos: realistic, happy path only                         |
| `kitchen-sink`              | Agents: every field, control and awkward case. See its `AGENTS.md`                    |
| `starlight`                 | A Starlight docs site with a blog                                                      |
| `unusual-structure`         | Collections AE has to find from the content config, and settings to try              |
| `version-astro-5`, `version-astro-6` | Older Astro majors, frozen: never upgrade them                                |
| `version-astro-7`           | The same site on the current Astro major                                               |
| `version-astro-5-legacy`    | The same site in the collection format before Astro 5's content layer, frozen         |
| `version-starlight-astro-5` | An older Starlight, frozen                                                             |

## Copies

```bash
bun run test-projects reset [name...]   # replace copies in temp-test-projects/ with fresh ones (all by default)
bun run test-projects missing           # copy only projects without a copy (bun run setup runs this)
bun run test-projects external <name>   # a copy outside the checkout, as a git repo, for the Git tab
```

Each copy is installed and synced, so it opens in AE and runs like a real site. `bun run app open-project` opens kitchen-sink's; open any other with `bun run app open-project temp-test-projects/<name>`.

External copies go in `temp-external-test-projects-for-astro-editor/`, next to the main checkout. Every worktree shares them, so remaking one replaces it for every session. `docs/developer/git.md` says what each project's external copy shows.

After changing a project's content config, run `bun install` and `bun run astro sync` in the project here, and commit the regenerated `.astro/`. `bun run deps update-sites` updates every project's dependencies together and regenerates the same files, except the frozen ones (`FROZEN_PROJECTS` in `scripts/lib/test-projects.ts`), which are never updated.

## Project settings

Project settings live in AE's app data, not in the project, so they survive a reset but not a new machine, and a new worktree's dev app starts with none. Each project's README lists the settings it's meant to be used with. To set them without clicking through Project Settings, open the project and pass them to the agent bridge, for example:

```bash
bun run app eval "window.__agentBridge.setProjectSettings({ project: { addComponentImports: true }, collections: { articles: { fileNamePattern: '{YYYY-MM-DD}-{slug}' } } })"
```

It changes only the settings it names, in the open project. The names are the fields of `ProjectSettings` and `CollectionSettings` in `src/lib/bindings.ts`.

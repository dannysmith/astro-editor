# Test projects

Astro sites for using Astro Editor by hand: for Danny's regression checks, for agents driving the dev app, and for demos. Each one is a real site that runs with `astro dev` and builds, and its README says what it's for.

Don't open or edit these directly. Each has a gitignored copy in `temp-test-projects/`, which is the one to open in the dev app and change freely; resetting it brings back the original.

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

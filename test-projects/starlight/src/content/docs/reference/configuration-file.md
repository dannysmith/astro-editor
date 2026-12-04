---
title: Configuration file
description: Every setting in config.toml.
lastUpdated: 2026-10-01
editUrl: false
since: '1.2'
---

Tideline reads `~/.config/tideline/config.toml`. Every setting is optional.

| Setting | Values | Default | What it does |
| --- | --- | --- | --- |
| `home` | A harbour code | none | The harbour `tideline tide` uses when you don't name one |
| `units` | `metres`, `feet` | `metres` | Units for heights |
| `clock` | `24h`, `12h` | `24h` | How times are written |
| `data_dir` | A folder | `~/.config/tideline/data` | Where downloaded predictions go |
| `colour` | `auto`, `always`, `never` | `auto` | Colour in the terminal |

## An example

```toml
home = "falmouth"
units = "feet"
clock = "12h"
colour = "never"
```

## Environment variables

`TIDELINE_HOME` overrides `home`, and `NO_COLOR` turns colour off, as it does for most command-line tools.

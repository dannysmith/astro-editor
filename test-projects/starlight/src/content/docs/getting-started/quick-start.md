---
title: Quick start
description: Your first tide times in under a minute.
sidebar:
  order: 2
  label: Quick start
---

Once Tideline is [installed](/getting-started/installation/), ask it for today's tides at any harbour by name:

```sh
tideline tide whitby
```

It prints the high and low waters for the day, in local time, with their heights above chart datum:

```text
Whitby, 1 December 2026
  High  05:12  5.4 m
  Low   11:31  0.9 m
  High  17:40  5.1 m
  Low   23:52  1.2 m
```

For another day, add a date. For a week, add `--days 7`:

```sh
tideline tide whitby 2026-12-24
tideline tide whitby --days 7
```

Don't know the harbour's name? Search for it:

```sh
tideline harbours search "st ives"
```

Next, [set a home harbour](/getting-started/configuration/) so you can leave the name out.

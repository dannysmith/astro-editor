---
title: Command line
description: Every Tideline command and option.
tableOfContents:
  minHeadingLevel: 2
  maxHeadingLevel: 4
status: stable
---

Tideline's commands, in the order you're likely to need them. Every command takes `--help`, and every command that prints data takes `--json`.

## tideline tide

Prints the high and low waters at a harbour.

```sh
tideline tide [harbour] [date] [options]
```

### Arguments

#### harbour

The harbour's name or code, as `tideline harbours search` lists them. Leave it out to use your home harbour.

#### date

A date as `YYYY-MM-DD`, or `today`, `tomorrow` or a weekday name. Defaults to today.

### Options

#### --days

How many days to print, from 1 to 31. Defaults to 1.

#### --json

Prints JSON instead of a table. See [Scripting with Tideline](/guides/03-scripting-with-tideline/).

#### --units

`metres` or `feet`, overriding the configuration file.

### Examples

```sh
tideline tide
tideline tide whitby tomorrow
tideline tide avonmouth 2026-12-24 --days 3
```

## tideline harbours

Lists and searches the harbours Tideline knows.

### harbours list

Lists every harbour, grouped by region.

#### --region

Lists one region only: `south-west`, `south-east`, `north-east`, `north-west`, `scotland` or `wales`.

### harbours search

Finds harbours whose name contains the search text, ignoring case and accents.

#### --standard-only

Leaves out secondary ports.

## tideline config

Reads and changes the configuration file.

### config get

Prints one setting, or every setting with no name.

### config set

Changes one setting, creating the file if it doesn't exist yet.

### config path

Prints where the configuration file is.

## tideline update

Downloads the tidal predictions for the next twelve months.

### Options

#### --year

Downloads a particular year instead.

#### --force

Downloads again even if the data is up to date.

## Exit codes

### 0

It worked.

### 1

Something went wrong; the message says what.

### 2

The harbour wasn't found. Try `tideline harbours search`.

### 3

There's no data for that date. Run `tideline update`.

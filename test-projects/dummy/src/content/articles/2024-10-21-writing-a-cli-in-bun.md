---
title: Writing a small CLI in Bun
slug: bun-cli
description: A command-line tool in one TypeScript file, with no build step, no dependencies and a single binary at the end.
pubDate: 2024-10-21
tags: [bun, typescript, tools]
---

I keep a folder of little scripts for chores: renaming screenshots, tidying my notes, checking links on this site. (The rest of my setup is in [The tools I use](/articles/2025-02-14-the-tools-i-use/).) They started as shell scripts and gradually became hard to change. [Bun](https://bun.sh) turned out to be the *nicest* way I've found to replace them: TypeScript, no build step, and `bun build --compile` at the end if I want a single binary.

Here's the shape of one, a tool that finds broken links in a folder of Markdown files.

## Setting up

```bash
mkdir linkcheck && cd linkcheck
bun init -y
```

That's the whole setup. `bun init` writes a `package.json`, a `tsconfig.json` and an `index.ts`.

```json
{
  "name": "linkcheck",
  "type": "module",
  "bin": { "linkcheck": "./index.ts" },
  "devDependencies": { "@types/bun": "latest" }
}
```

## Reading arguments

Node's `util.parseArgs` works in Bun and covers everything a small tool needs:

```ts
import { parseArgs } from 'node:util'

const { values, positionals } = parseArgs({
  args: Bun.argv.slice(2),
  options: {
    external: { type: 'boolean', default: false },
    help: { type: 'boolean', short: 'h' },
  },
  allowPositionals: true,
})

if (values.help || positionals.length === 0) {
  console.log('Usage: linkcheck <folder> [--external]')
  process.exit(0)
}
```

## Finding the files

`Bun.Glob` scans a folder without a dependency:

```ts
const glob = new Bun.Glob('**/*.{md,mdx}')
const files = await Array.fromAsync(glob.scan({ cwd: positionals[0], absolute: true }))
```

## Checking each link

A [regular expression](https://en.wikipedia.org/wiki/Regular_expression) is good enough for Markdown links in my own writing. For anyone else's, use a real parser.

```ts
const LINK = /\[[^\]]*\]\(([^)\s]+)\)/g

type Problem = { file: string; url: string; status: number | string }

async function check(file: string): Promise<Problem[]> {
  const text = await Bun.file(file).text()
  const urls = [...text.matchAll(LINK)].map(match => match[1])
  const problems: Problem[] = []

  for (const url of urls) {
    if (url.startsWith('http') && !values.external) continue
    const status = url.startsWith('http') ? await statusOf(url) : await localStatus(file, url)
    if (status !== 200) problems.push({ file, url, status })
  }
  return problems
}
```

`fetch` is built in, and a `HEAD` request is enough to see whether a page exists:

```ts
async function statusOf(url: string): Promise<number | string> {
  try {
    const response = await fetch(url, { method: 'HEAD', redirect: 'follow' })
    return response.status
  } catch (error) {
    return (error as Error).message
  }
}
```

## Running it

```bash
$ bun index.ts ~/sites/blog/src/content --external
src/content/articles/2019-04-02-remote-retros.md
  404  https://example.com/old-retro-template
src/content/notes/2021-08-15-tools.md
  ENOTFOUND  https://a-site-that-no-longer-exists.dev

2 broken links in 214 files
```

## Making it a binary

```bash
bun build ./index.ts --compile --outfile linkcheck
mv linkcheck ~/.local/bin/
```

The binary is big (it carries the Bun runtime with it) but it starts instantly and needs nothing installed. For a tool I'll run a few times a week, that trade is fine.

## What I'd change for a bigger tool

```diff
- const LINK = /\[[^\]]*\]\(([^)\s]+)\)/g
+ import { fromMarkdown } from 'mdast-util-from-markdown'
+ import { visit } from 'unist-util-visit'
```

A real Markdown parser, concurrency for the network checks, and a config file. But I've had this one for a year and haven't needed any of them yet.

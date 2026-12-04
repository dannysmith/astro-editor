---
title: Scripting with Tideline
description: Use Tideline's JSON output in shell scripts, prompts and status bars.
sidebar:
  badge:
    text: New
    variant: success
since: '1.4'
---

Every command takes `--json`, which prints the same information as JSON for your own scripts.

```sh
tideline tide falmouth --json
```

```json
{
  "harbour": "falmouth",
  "date": "2026-12-01",
  "events": [
    { "type": "high", "time": "05:41", "height": 5.1 },
    { "type": "low", "time": "11:58", "height": 0.7 }
  ]
}
```

## The next high water in your prompt

With `jq`, the next event is one line:

```sh
tideline tide --json | jq -r '.events[0] | "\(.type) water \(.time)"'
```

## A status bar item

A small script for a status bar that runs it every few minutes:

```bash
#!/bin/sh
# Prints "↑ 17:40" or "↓ 23:52": which way the tide is going, and when it turns
next=$(tideline tide --json | jq -r '.events[0]')
type=$(echo "$next" | jq -r .type)
time=$(echo "$next" | jq -r .time)
[ "$type" = high ] && echo "↑ $time" || echo "↓ $time"
```

## In TypeScript

```ts
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

type TideEvent = { type: 'high' | 'low'; time: string; height: number }

export async function nextTide(harbour: string): Promise<TideEvent> {
  const { stdout } = await promisify(execFile)('tideline', ['tide', harbour, '--json'])
  return JSON.parse(stdout).events[0]
}
```

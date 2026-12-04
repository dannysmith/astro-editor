---
title: How we built our booking system
description: The small web app our volunteers wrote to hand out repair slots, and what we learned building it on a shoestring.
pubDate: 2026-09-12
tags:
  - behind-the-scenes
  - code
author: jess-mcleod
---

> Good for testing: fenced code blocks in many languages, a block with no language, an indented code block, inline code.

For years, booking a repair slot meant phoning Priya, who wrote your name on a whiteboard. It worked until it didn't: the whiteboard got wiped, Priya went on holiday, and one Saturday eleven people turned up for six benches. So a few of us who write software for a living spent the spring building something small. This post is for anyone curious about how it works, or thinking of doing the same for their own workshop.

## Keeping it small

We set ourselves one rule: nothing that needs a server we have to babysit. The whole thing is a static site, a few serverless functions and a SQLite database. Each Saturday has a fixed number of slots, and each slot is either free or taken.

A slot looks like this in TypeScript:

```typescript
export type SlotLevel = 'beginner' | 'improver'

export interface Slot {
  id: string
  startsAt: Date
  bench: number
  level: SlotLevel
  bookedBy?: string
}

export function isFree(slot: Slot): boolean {
  return slot.bookedBy === undefined
}
```

The `isFree` check looks almost too simple to bother with, but it's called from four places, and having one definition saved us from a bug where cancelled bookings showed as taken.

## Sessions as data

Rather than hard-coding the timetable, each term's sessions live in a YAML file that Priya can edit on GitHub without touching any code:

```yaml
term: autumn-2026
benches: 6
sessions:
  - date: 2026-09-19
    level: beginner
    slotsPerBench: 2
  - date: 2026-09-26
    level: improver
    slotsPerBench: 2
```

A build step turns that into the JSON the booking page reads:

```json
{
  "term": "autumn-2026",
  "slots": [
    { "id": "2026-09-19-b1-1", "bench": 1, "level": "beginner" },
    { "id": "2026-09-19-b1-2", "bench": 1, "level": "beginner" }
  ]
}
```

## The database

Bookings themselves go in SQLite. There's one table that matters, and the unique constraint is what stops double bookings:

```sql
CREATE TABLE bookings (
  slot_id    TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  email      TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

SELECT slot_id, name
FROM bookings
WHERE slot_id LIKE '2026-09-19-%'
ORDER BY slot_id;
```

If two people press "Book" on the same slot at the same moment, the second `INSERT` fails and that person sees a friendly message instead. We tested this by having six volunteers press the button at once in the kitchen. Low-tech, but convincing.

## Deploying

Deploys run from a single script, so anyone on the rota can push a fix:

```bash
#!/usr/bin/env bash
set -euo pipefail

bun install
bun run build
sqlite3 data/bookings.db < schema.sql
rsync -av dist/ workshop@our-host:/srv/booking/
```

When something goes wrong, the error emails look like this, which is enough to tell us which slot and which step failed:

```
[booking] 2026-09-19T09:58:12Z insert failed
  slot: 2026-09-19-b3-1
  reason: UNIQUE constraint failed: bookings.slot_id
```

## The page itself

The booking page is plain HTML with a sprinkle of JavaScript. Each slot is a button, and taken slots are disabled:

```html
<ul class="slots">
  <li>
    <button class="slot" data-slot="2026-09-19-b1-1">10:00, bench 1</button>
  </li>
  <li>
    <button class="slot" data-slot="2026-09-19-b1-2" disabled>11:00, bench 1 (taken)</button>
  </li>
</ul>
```

And the styles are short enough to read in one go. We wanted big targets for people booking on their phones at the bus stop:

```css
.slot {
  display: block;
  inline-size: 100%;
  padding: 1rem;
  font-size: 1.125rem;
  border-radius: 0.5rem;
}

.slot:disabled {
  opacity: 0.5;
  text-decoration: line-through;
}
```

## The old whiteboard rules

We kept one thing from the whiteboard days: the rules Priya used to write in the corner. They now live in the footer of every confirmation email, exactly as she wrote them:

    One slot per person per week.
    Cancel by Friday if you can't come.
    Bring the bike, not just the wheel.

## What we'd do differently

Honestly, not much. If we started again we'd add a waiting list from day one, because people kept asking for it. And we'd write the cancellation link before the booking form, not after, since cancellations turned out to be half the traffic.

The code is open source, and we're happy to help another workshop set up their own copy. Ask for Jess at any Saturday session.

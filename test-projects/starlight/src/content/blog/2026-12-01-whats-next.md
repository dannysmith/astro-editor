---
title: What's next for Tideline
description: A rough plan for the next few releases, from faster start-up to tidal streams.
pubDate: 2026-12-01
draft: true
author: morwenna
---

With 1.4 out and settling in, it seems a good moment to share where Tideline is heading. None of this is a promise, and the order may change, but it's what I'm thinking about.

## 1.5: polish

The next release is a quiet one. Start-up should be noticeably faster, because Tideline will stop reading the whole year's data to print one day. When the downloaded predictions are about to run out, it'll say so a few weeks ahead rather than failing on the day.

## Secondary ports out of beta

Thanks to everyone who has reported a harbour that looked off. Once we've checked the differences for every region against observed tides, secondary ports will lose their beta label. Scotland and Wales are next on the list.

## Tidal streams

The most requested feature by far is tidal streams: which way the water is flowing, and how fast, at headlands and in channels. It's a bigger job than tides, because streams come from different data and need a different kind of output. I'd like to start on it in the new year, and I'd welcome help from anyone who sails or paddles through tidal gates regularly.

## Things we won't do

Tideline will stay a small, offline command-line tool. A web dashboard or an app would be lovely, and the JSON output is there so someone can build one, but they're not for this project.

As ever, ideas and issues are welcome on GitHub.

---
title: ":has() is the selector I always wanted"
emoji: 🎯
pubDate: 2026-02-14
tags: [css]
---

For years the answer to "can I style a parent based on its child?" was no. Now it's [`:has()`](https://developer.mozilla.org/en-US/docs/Web/CSS/:has):

```css
/* A card with an image gets a different layout */
.card:has(img) {
  display: grid;
  grid-template-columns: 8rem 1fr;
}
```

I've deleted **three** bits of JavaScript this month that only existed to add a class to a parent.

---
title: Every field filled in
subtitle: One value for every kind of field the schema has
summary: Strings, enums, numbers, booleans, dates, images, arrays, references, nullable fields, Zod 4 shapes and nested objects, all with values.
website: https://example.com/workshop
contactEmail: hello@example.com
status: in-progress
difficulty: medium
priority: 2
services:
  - repair
  - servicing
price: 45.5
rating: 4
weightKg: 12.3
draft: false
featured: true
pubDate: 2026-11-02
eventDate: 2026-12-06T10:30:00
cover: ../../assets/all-field-types/cover.png
gallery:
  - ../../assets/all-field-types/gallery-1.jpg
  - ../../assets/all-field-types/gallery-2.png
  - ../../assets/all-field-types/gallery-3.gif
tags:
  - wheels
  - brakes
  - beginners
measurements:
  - 622
  - 28.5
  - 3
author: priya-shah
contributors:
  - tom-okafor
  - jess-mcleod
relatedArticles:
  - 2026-11-20-fixing-a-puncture
  - why-we-repair
reviewStatus: approved
keywords:
  - repair
  - community
scores:
  - 7
  - 9.5
pinned: true
replacedBy: newer-guide
sponsor:
  name: Spokes & Co
  url: https://example.com/spokes
coordinates:
  - 51.4613
  - -0.1156
embed:
  kind: video
  url: https://example.com/videos/truing-a-wheel
extra:
  room: Back workshop
  parking: Two racks by the gate
location:
  name: The Old Bus Garage
  address:
    street: 12 Station Road
    city: Brixton
    postcode: SW9 8PR
  openingHours:
    - Wednesday 6pm to 9pm
    - Saturday 10am to 4pm
coverImage:
  image: ../../assets/all-field-types/nested-cover.jpg
  alt: A bicycle drawn in white on a pink background
workshop:
  name: Saturday drop-in
  tools:
    - Truing stand
    - Chain checker
    - Cable cutters
  photos:
    - ../../assets/all-field-types/workshop.avif
    - ../../assets/all-field-types/gallery-1.jpg
  schedule:
    day: saturday
    opens: '10:00'
    closes: '16:00'
---

Every field in the `allFieldTypes` schema has a value here, including the nested objects three levels down, the image arrays and the references. Good for testing how each control shows a value, and for editing one and checking what's written back to the file.

The schema is in `src/content.config.ts`. Fields are grouped there by kind, in the order the frontmatter panel shows them.

## What to look at

- The `gallery` and `workshop.photos` image arrays, which show a thumbnail for each image.
- `coordinates`, a tuple, and `extra`, a record, which AE edits as JSON.
- `embed`, a discriminated union.
- `location.address`, an object inside an object.

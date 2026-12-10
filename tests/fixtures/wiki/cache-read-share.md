---
title: Cache read share
slug: cache-read-share
summary: A small function that computes which part of a request's input came from the prompt cache.
kind: code
ring: 1
category: Claude API
aliases: []
related: [prompt-caching]
sources:
  - title: Create a Message (usage object)
    url: https://platform.claude.com/docs/en/api/messages/create
    read: 2026-12-10
updated: 2026-12-09
---
## Code

```js
function cacheReadShare(usage) {
  const read = usage.cache_read_input_tokens ?? 0;
  return read / (usage.input_tokens + read);
}
```

The usage object has three input figures.[^1]

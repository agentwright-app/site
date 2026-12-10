---
title: Tokens
slug: tokens
summary: Tokens are the units in which a language model reads and writes text, and in which input, output and cache use are counted and billed.
kind: term
ring: 3
category: Fundamentals
aliases: [token]
related: [prompt-caching, tokenizer]
sources:
  - title: Token counting
    url: https://platform.claude.com/docs/en/build-with-claude/token-counting
    read: 2026-12-09
updated: 2026-12-08
---
## Overview

A token is a piece of text, often part of a word.[^1] A prompt cache read is counted in tokens too; see [[tokenizer]].

## Counting

Every request reports its usage. A long system prompt costs many tokens.

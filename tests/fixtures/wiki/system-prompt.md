---
title: System prompt
slug: system-prompt
summary: The system prompt is the instruction text sent before the conversation in a request to a language model.
kind: term
ring: 2
category: AI agents
aliases: [system message]
related: [prompt-caching, agent-loop]
sources: []
updated: 2026-12-05
---
## Overview

The system prompt sets the model's role. Keeping it identical makes prompt caching work, and its length is measured in tokens.

## Placement

It comes after the tools and before the messages.

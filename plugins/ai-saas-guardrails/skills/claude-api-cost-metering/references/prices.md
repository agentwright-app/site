# Claude API list prices, checked 2026-12-03

Source: https://platform.claude.com/docs/en/about-claude/pricing (first-party Claude API, USD,
global routing). These numbers are a dated snapshot, not an authority. Before you seed them,
tell the user to compare them with that page and record the date they checked in the `source`
column. Amazon Bedrock and Google Vertex AI set their own prices; use their pages for those.

## Per million tokens

| Model id | Input | Output | Cache write 5 min | Cache write 1 h | Cache read |
|---|---|---|---|---|---|
| `claude-fable-5-2` | $8 | $40 | $10 | $16 | $0.20 |
| `claude-opus-5-5` | $4 | $20 | $5 | $8 | $0.20 |
| `claude-sonnet-5-5` | $2 | $10 | $2.50 | $4 | $0.10 |
| `claude-haiku-5-5`, prompt up to 100,000 tokens | $0.10 | $0.50 | $0.125 | $0.20 | $0.01 |
| `claude-haiku-5-5`, prompt over 100,000 tokens | $0.50 | $2.50 | $0.625 | $1 | $0.05 |

The pricing page lists more models (older Opus, Sonnet and Haiku versions, Fable 5.1, Mythos).
Add a row for every model the app can call, from the page, before the app calls it.

## Rules that the table alone does not show

- **Cache reads are not always 10% of input.** On the date above: Opus 5.5 and Sonnet 5.5 read
  at 0.05x, Fable 5.2 at 0.025x, most other models at 0.1x. Store the cache-read price per row;
  never derive it from the input price.
- **Cache writes:** 5-minute TTL = 1.25x input, 1-hour TTL = 2x input. `usage.cache_creation`
  splits written tokens by TTL (`ephemeral_5m_input_tokens`, `ephemeral_1h_input_tokens`).
- **Long prompts (Claude Haiku 5.5 only, on the date above):** when the prompt is over 100,000
  tokens, counting uncached input + cache reads + cache writes, the whole request pays the
  higher row, output included. Each request is priced on its own. Other current models bill the
  full 1M context at the standard rates.
- **Batch API:** 50% off input and output. It stacks with the caching multipliers. The
  `fallbacks` parameter and fast mode are not available on batches.
- **US-only inference** (`inference_geo: "us"`, Claude 4.6 and later on the first-party API):
  1.1x on every token category.
- **Fast mode** (`speed: "fast"`) has its own, higher price list (Opus 5.5: $8 input / $40 output
  per MTok on the date above), and caching multipliers apply on top. Price it as a separate row
  (for example model key `claude-opus-5-5:fast`) built from the page; `usage.speed` says which
  speed ran.
- **Web search:** $10 per 1,000 searches plus the tokens of the results; count from
  `usage.server_tool_use.web_search_requests`. A failed search is not billed. Web fetch has no
  per-call fee, only tokens.
- **Code execution** is free alongside web search/fetch; otherwise billed per container-hour
  after a monthly free allowance. Tool definitions and the tool-use system prompt are ordinary
  input tokens and already appear in `input_tokens`.
- **New tokenizer:** Claude 4.7 and later produce about 30% more tokens for the same text than
  earlier models. Never reuse token estimates across model generations.

## Seed rows (micro-dollars per million tokens)

```sql
INSERT INTO model_prices (id, model, effective_from, input_per_mtok, output_per_mtok,
  cache_write_5m_per_mtok, cache_write_1h_per_mtok, cache_read_per_mtok,
  long_threshold_tokens, long_input_per_mtok, long_output_per_mtok,
  long_cache_write_5m_per_mtok, long_cache_write_1h_per_mtok, long_cache_read_per_mtok,
  web_search_per_request, source) VALUES
('claude-fable-5-2@2026-12-03',  'claude-fable-5-2',  '2026-12-03T00:00:00Z', 8000000, 40000000, 10000000, 16000000, 200000, NULL, NULL, NULL, NULL, NULL, NULL, 10000, 'platform.claude.com/docs/en/about-claude/pricing, checked 2026-12-03'),
('claude-opus-5-5@2026-12-03',   'claude-opus-5-5',   '2026-12-03T00:00:00Z', 4000000, 20000000,  5000000,  8000000, 200000, NULL, NULL, NULL, NULL, NULL, NULL, 10000, 'platform.claude.com/docs/en/about-claude/pricing, checked 2026-12-03'),
('claude-sonnet-5-5@2026-12-03', 'claude-sonnet-5-5', '2026-12-03T00:00:00Z', 2000000, 10000000,  2500000,  4000000, 100000, NULL, NULL, NULL, NULL, NULL, NULL, 10000, 'platform.claude.com/docs/en/about-claude/pricing, checked 2026-12-03'),
('claude-haiku-5-5@2026-12-03',  'claude-haiku-5-5',  '2026-12-03T00:00:00Z',  100000,   500000,   125000,   200000,  10000, 100000, 500000, 2500000, 625000, 1000000, 50000, 10000, 'platform.claude.com/docs/en/about-claude/pricing, checked 2026-12-03')
ON CONFLICT (id) DO NOTHING;
```

Replace the date in `id`, `effective_from` and `source` with the date the user checked the page.

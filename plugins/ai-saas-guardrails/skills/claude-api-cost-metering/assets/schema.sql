-- Per-user Claude API metering for Postgres 13+.
-- Money is integer micro-dollars (bigint). Rates are micro-dollars per million tokens.
-- Adapt table and column names to the project; keep the constraints.

-- 1. Versioned, append-only price table. A price change is a new row, never an UPDATE.
CREATE TABLE model_prices (
  id                     text PRIMARY KEY,           -- 'claude-sonnet-5-5@2026-11-01'
  model                  text NOT NULL,              -- as reported in response.model
  effective_from         timestamptz NOT NULL,
  input_per_mtok         bigint NOT NULL CHECK (input_per_mtok >= 0),
  output_per_mtok        bigint NOT NULL CHECK (output_per_mtok >= 0),
  cache_write_5m_per_mtok bigint NOT NULL CHECK (cache_write_5m_per_mtok >= 0),
  cache_write_1h_per_mtok bigint NOT NULL CHECK (cache_write_1h_per_mtok >= 0),
  cache_read_per_mtok    bigint NOT NULL CHECK (cache_read_per_mtok >= 0),
  -- Long-prompt tier (NULL when the model has none). Applies to the whole request.
  long_threshold_tokens  integer,
  long_input_per_mtok    bigint,
  long_output_per_mtok   bigint,
  long_cache_write_5m_per_mtok bigint,
  long_cache_write_1h_per_mtok bigint,
  long_cache_read_per_mtok bigint,
  web_search_per_request bigint,                     -- micro-dollars per search, NULL if unused
  source                 text NOT NULL,              -- pricing page URL + date it was checked
  UNIQUE (model, effective_from)
);

-- 2. One row per billed API response (every turn of an agent loop is its own row).
CREATE TABLE usage_events (
  id                    bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id               uuid NOT NULL,               -- REFERENCES users(id)
  api_message_id        text NOT NULL,               -- response.id ('msg_...'): makes recording idempotent
  model                 text NOT NULL,
  price_id              text NOT NULL REFERENCES model_prices(id),
  price_tier            text NOT NULL DEFAULT 'standard',  -- 'standard' | 'long_prompt'
  batch                 boolean NOT NULL DEFAULT false,
  input_tokens          integer NOT NULL,
  output_tokens         integer NOT NULL,
  cache_read_tokens     integer NOT NULL DEFAULT 0,
  cache_write_5m_tokens integer NOT NULL DEFAULT 0,
  cache_write_1h_tokens integer NOT NULL DEFAULT 0,
  web_search_requests   integer NOT NULL DEFAULT 0,
  cost_micro_usd        bigint NOT NULL CHECK (cost_micro_usd >= 0),
  created_at            timestamptz NOT NULL DEFAULT now(),
  UNIQUE (api_message_id)
);
CREATE INDEX usage_events_user_created_idx ON usage_events (user_id, created_at);

-- 3. The budget lives on the plan, in dollars (as micro-dollars), not in tokens.
CREATE TABLE plans (
  id                       text PRIMARY KEY,         -- 'free' | 'pro' | ...
  monthly_budget_micro_usd bigint NOT NULL CHECK (monthly_budget_micro_usd >= 0)
);

-- 4. Holds for requests in flight, so parallel requests cannot all pass the same check.
CREATE TABLE spend_reservations (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          uuid NOT NULL,
  amount_micro_usd bigint NOT NULL CHECK (amount_micro_usd >= 0),
  expires_at       timestamptz NOT NULL               -- longer than the longest request
);
CREATE INDEX spend_reservations_user_idx ON spend_reservations (user_id, expires_at);

-- Reserve the worst-case cost of the NEXT request before calling the model.
-- Returns the reservation id, or NULL when it would exceed the budget.
-- The advisory lock serialises one user's concurrent checks for a few milliseconds;
-- other users are not affected. Month boundaries are UTC here; change if needed.
CREATE FUNCTION reserve_spend(p_user uuid, p_amount bigint, p_budget bigint,
                              p_ttl interval DEFAULT interval '15 minutes')
RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE
  used bigint;
  rid  uuid;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(p_user::text, 0));
  SELECT
    coalesce((SELECT sum(cost_micro_usd) FROM usage_events
              WHERE user_id = p_user
                AND created_at >= date_trunc('month', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'), 0)
  + coalesce((SELECT sum(amount_micro_usd) FROM spend_reservations
              WHERE user_id = p_user AND expires_at > now()), 0)
  INTO used;
  IF used + p_amount > p_budget THEN
    RETURN NULL;
  END IF;
  INSERT INTO spend_reservations (user_id, amount_micro_usd, expires_at)
  VALUES (p_user, p_amount, now() + p_ttl)
  RETURNING id INTO rid;
  RETURN rid;
END $$;

-- After the response: write the real cost and drop the hold in ONE transaction.
-- Safe to call twice for the same api_message_id (the second call changes nothing).
CREATE FUNCTION settle_spend(p_reservation uuid, p_user uuid, p_message_id text, p_model text,
                             p_price_id text, p_tier text, p_batch boolean,
                             p_input integer, p_output integer, p_cache_read integer,
                             p_cache_write_5m integer, p_cache_write_1h integer,
                             p_web_search integer, p_cost bigint)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO usage_events (user_id, api_message_id, model, price_id, price_tier, batch,
                            input_tokens, output_tokens, cache_read_tokens,
                            cache_write_5m_tokens, cache_write_1h_tokens,
                            web_search_requests, cost_micro_usd)
  VALUES (p_user, p_message_id, p_model, p_price_id, p_tier, p_batch,
          p_input, p_output, p_cache_read, p_cache_write_5m, p_cache_write_1h,
          p_web_search, p_cost)
  ON CONFLICT (api_message_id) DO NOTHING;
  DELETE FROM spend_reservations WHERE id = p_reservation AND user_id = p_user;
END $$;

-- Release a hold without recording usage (the request failed before anything was billed).
CREATE FUNCTION release_spend(p_reservation uuid, p_user uuid)
RETURNS void LANGUAGE sql AS $$
  DELETE FROM spend_reservations WHERE id = p_reservation AND user_id = p_user;
$$;

-- Call reserve_spend, settle_spend and release_spend each in its OWN short transaction
-- (autocommit is fine). Never hold a transaction open across the model call: the advisory
-- lock would then block every other request of that user until the call finishes.
-- Expired holds stop counting on their own; delete them from time to time:
--   DELETE FROM spend_reservations WHERE expires_at < now() - interval '1 day';

-- Re-price stored rows from their own price rows (reconciliation, or checking app code).
-- To correct history on purpose, add a fixed price row, then UPDATE cost_micro_usd and price_id
-- in a reviewed transaction; never edit the old price row.
-- SELECT u.id, u.cost_micro_usd AS stored,
--   round((  u.input_tokens          * CASE WHEN u.price_tier = 'long_prompt' THEN p.long_input_per_mtok          ELSE p.input_per_mtok END
--          + u.output_tokens         * CASE WHEN u.price_tier = 'long_prompt' THEN p.long_output_per_mtok         ELSE p.output_per_mtok END
--          + u.cache_read_tokens     * CASE WHEN u.price_tier = 'long_prompt' THEN p.long_cache_read_per_mtok     ELSE p.cache_read_per_mtok END
--          + u.cache_write_5m_tokens * CASE WHEN u.price_tier = 'long_prompt' THEN p.long_cache_write_5m_per_mtok ELSE p.cache_write_5m_per_mtok END
--          + u.cache_write_1h_tokens * CASE WHEN u.price_tier = 'long_prompt' THEN p.long_cache_write_1h_per_mtok ELSE p.cache_write_1h_per_mtok END
--         )::numeric / CASE WHEN u.batch THEN 2000000 ELSE 1000000 END)
--   + u.web_search_requests * coalesce(p.web_search_per_request, 0) AS repriced
-- FROM usage_events u JOIN model_prices p ON p.id = u.price_id;
-- (Add the 1.1x factor if the app stores US-only inference rows; this schema does not.)

-- Month-to-date spend for one user (the usage page and the cap use the same number).
-- SELECT coalesce(sum(cost_micro_usd), 0) FROM usage_events
--  WHERE user_id = $1 AND created_at >= date_trunc('month', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC';

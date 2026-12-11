# Wiki entries: how to write one

The wiki (`/wiki/`) is a neutral encyclopedia of coding terms, in the style of Wikipedia or Namuwiki.
It is written for readers who will never buy the kit: no sales copy, no "we", no Buy button.
`scripts/lib/wiki.mjs` builds it; `npm run build:blog` runs it. This file is not an entry (the build
skips `README.md` and files whose name starts with `_`).

## Files

- `content/wiki/<slug>.md`: one entry. The file name must equal `slug`.
- `content/wiki/figures/<name>.svg`: figures, inlined into the page (see "Figures").

## Front matter (the contract)

```yaml
---
title: Prompt caching
slug: prompt-caching
summary: One or two sentences, plain text, the definition.
kind: term            # term | code
ring: 1               # 1 = Claude agents & SaaS, 2 = AI agent development, 3 = general coding
category: Claude API  # one category name
aliases: [prompt cache, cached prompt]   # other strings that auto-link to this entry
related: [tool-use, tokens]              # slugs; may name entries that do not exist yet
figure: prompt-caching-prefix.svg        # optional: the info-box figure
figure_caption: A cache entry covers the request from the start up to a breakpoint.
sources:
  - title: Prompt caching - Claude Docs
    url: https://...
    read: 2026-12-10
updated: 2026-12-10
publish: 2026-12-17   # optional: the entry opens on this day (Korea time); see "Dated release"
---
```

The build fails (with every problem named) when:

- `title`, `slug`, `summary`, `kind`, `ring`, `category` or `updated` is missing;
- `slug` is not lowercase letters, digits and single hyphens, or differs from the file name;
- `kind` is not `term`/`code`, or `ring` is not `1`/`2`/`3`;
- `publish`, `updated` or a source's `read` is not `YYYY-MM-DD`;
- `updated` or a source's `read` is after today (Korea time), or, for an entry that is not open yet,
  after its `publish` date;
- a source has no `title` or no `http(s)://` `url`;
- a citation `[^n]` has no n-th source;
- two entries share a slug, or one title/alias belongs to two entries;
- `figure` is set without `figure_caption`, or a figure is broken (see "Figures").

Values may be quoted (`"..."`) when they contain `: ` or ` #`. `summary` is plain text: it is the
lead paragraph, the description in the structured data and the text on "Related entries" cards. The
meta description is the summary cut to at most 155 characters (at the end of a sentence when one ends
late enough, otherwise at a word, with "…"), so put the definition in the first 155 characters.

## Dated release (`publish`)

Entries are written ahead and open one per day without a deploy, exactly like blog posts:

- Give the entry `publish: YYYY-MM-DD` (Korea time, the same day rule as a post's `date`) and set
  `updated` to the same day. Commit it; the weekly `npm run deploy` uploads it.
- Until that day the entry does not exist for the site: no page (404), not on the wiki home, the
  category pages, A–Z, "Recently changed" or the entry count, not in `/wiki/search.json` or the
  sitemap, not an auto-link target and not in anyone's "What links here". `[[slug]]` and `related`
  pointing at it show "not written yet". A category whose entries are all unopened does not exist.
- On its day it appears everywhere at once, and the pages that link to it change with it.
- How: the build writes today's wiki to `dist/wiki/` and the whole wiki as it will look on each future
  `publish` date to `dist/_asof/<date>/wiki/` (with the sitemap of that day); `functions/_middleware.ts`
  serves `/wiki/…` from the newest snapshot dated on or before today and answers 404 for an entry whose
  day has not come. There is no limit on how far ahead; each scheduled day adds one copy of the wiki
  (about 1 MB and one file per page) to the upload.
- Entries without `publish` are open as soon as they are deployed. An edit to an open entry goes live
  with the next deploy, not on a date.
- The sitemap date of an entry is the later of `updated` and `publish`; so is "Last updated" on the
  page and "Recently changed".
- `node scripts/wiki-wanted.mjs --schedule` lists the entries that are not open yet, by date.
  `node scripts/wiki-wanted.mjs` counts them as written, so it does not propose them again.
- `BLOG_PREVIEW=1 npm run build:blog` opens every entry (local preview only, never deploy with it);
  `BLOG_TODAY=YYYY-MM-DD` builds the site as of another day.

`ring: 1` entries get one muted line at the very bottom pointing to the kit; ring 2 and 3 entries
get nothing. Write the body the same way for every ring.

## Body

Markdown with `##` sections (they are numbered and listed in "Contents" automatically; do not
number them yourself). `###` subsections are fine. Tables use GFM pipes. Code blocks use fences
with a language (` ```ts `); on phones long lines scroll inside the block, so do not hard-wrap code.

Do not write the definition again as the first paragraph: the `summary` is printed as the lead.
Do not add "Related entries", "What links here" or "Sources" sections: the build adds them.

### Links between entries

- `[[slug]]` links to an entry and shows its title; `[[slug|shown text]]` shows your text.
- A `[[slug]]` whose entry does not exist yet (or is not open yet) is shown as plain text with a
  dotted underline ("not written yet"); a missing one is counted by `node scripts/wiki-wanted.mjs`.
- Auto-links: the first time another entry's title or one of its aliases appears in body prose,
  it becomes a link (case-insensitive, whole words, the longest name wins). Never inside code,
  headings, links or figures, never to the page itself, and never twice to the same entry. So you
  rarely need `[[...]]` for entries that exist; use it for entries you want written.

### Citations

`[^1]` refers to the first item of `sources`, `[^2]` to the second, and so on. It renders as a
superscript `[1]` linking to the numbered Sources list. Put it after the punctuation it supports:
`...the full input price.[^1]`. You do not write footnote definitions (`[^1]: ...`); a
definition line in the body fails the build, as does `[^5]` with four sources.

### Figures

The owner wants plenty of visualisation: aim for one figure per entry at least, a flow or
sequence diagram wherever something happens in steps.

```markdown
![Requests in order: tools, system, messages; the cache covers them up to the breakpoint](figure:prompt-caching-prefix.svg "A cache entry covers the request up to a breakpoint.")
```

- `figure:<name>.svg` names a file in `content/wiki/figures/`. The SVG is **inlined** into the page
  (no `<img>`), inside `<figure>` with the caption as `<figcaption>`.
- **Alt text and caption are both required** (the build fails without either). The alt text says
  what the figure shows for someone who cannot see it; the caption is the one-line point.
- Put the figure on a line of its own (its own paragraph).
- The info-box figure (`figure:` in the front matter) uses the SVG's own `<title>` as alt text
  (required there) and `figure_caption` as caption. The info box is 256 px wide inside, so design
  it **256 wide** (`viewBox="0 0 256 ..."`).

#### Size and legibility

- Always give a `viewBox`. Leave out `width` and `height` (the build sets them from the viewBox).
- One viewBox unit is one CSS pixel at full size. A body figure is shown at its viewBox width
  but never wider than the text column (720 px), and scales down to fit narrower screens.
- **Body figures: design at 640 wide or less.** On a phone (about 358 px of column) a figure
  shrinks at most to 75 % of its size; a figure wider than about 480 then scrolls sideways
  inside its own box (the page never does). A figure 360 wide or less never shrinks on a phone:
  prefer tall, narrow layouts (top-to-bottom flows) when that reads as well.
- Text: `t` is 14, `t-sm` 12. Do not go below 12. With the 75 % limit, 12 is still 9 px on a phone.

#### No fixed colours: the palette

Figures follow light and dark mode, so **never write a colour** (`#hex`, `rgb()`, `black`, `white`...).
The build fails on a fixed colour in `fill`/`stroke`. Use these classes (several per element are
fine: `class="box"`, `class="t t-sm t-mid"`):

| Class | What it does |
|---|---|
| `fg` | fill: text colour (ink) |
| `muted` | fill: muted grey (secondary text, small marks) |
| `accent` | fill: the accent amber, darkened for text contrast (highlighted text, dots) |
| `fill-soft` | fill: card colour (white in light, near-black in dark) |
| `fill-bg` | fill: page background |
| `fill-accent` | fill: accent at low strength (a highlighted region) |
| `fill-ink` | fill: text colour, for solid shapes |
| `no-fill` | fill: none |
| `stroke` | stroke: soft edge (grey), 1.5 wide |
| `stroke-strong` | stroke: text colour, 1.5 wide |
| `stroke-accent` | stroke: accent amber, 2 wide |
| `dashed` | stroke-dasharray 4 3 (add to a stroke class) |
| `box` | shorthand for `fill-soft stroke` (the standard box) |
| `box-accent` | shorthand for `fill-accent stroke-accent` (the highlighted box) |
| `line` | `no-fill stroke` (a plain connector) |
| `arrow` | a `line` with an arrowhead at its end |
| `arrow-accent` | an accent connector with an accent arrowhead |
| `arrow-both` | a `line` with arrowheads at both ends |
| `t` | text, 14, ink, Inter |
| `t-sm` | text, 12, muted |
| `t-b` | bold (600) |
| `t-code` | monospace (JetBrains Mono), 13 |
| `t-mid` / `t-end` | text-anchor middle / end (start is the default) |

`currentColor` is allowed and is the text colour. `fill="none"` is allowed. The CSS variables
`var(--ink)`, `var(--muted)`, `var(--accent)`, `var(--line)`, `var(--card)`, `var(--bg)` and
`var(--link)` are allowed in `fill`/`stroke` attributes too, but prefer the classes.

Arrowheads come from the page (`arrow`, `arrow-accent`, `arrow-both`); do not define your own
`<marker>`. Arrowheads sit at the end of the path, so end the path a couple of units before the box.

#### What the build removes (sanitising)

Only drawing elements survive: `svg g defs title desc rect circle ellipse line polyline polygon path
text tspan use clipPath`. Everything else (`script`, `style`, `foreignObject`, `image`, `a`,
animation...) is removed with its content, as are `on*` event attributes, `style` attributes and any
reference that is not to an id inside the same file (`href="#id"`, `url(#id)`). The build prints a
warning for every removal: fix the file so the warning goes. Ids are prefixed per figure, so two
figures on one page may use the same ids.

#### Worked example (copy this)

A three-step flow, left to right, 560 × 120. Save as `content/wiki/figures/example-flow.svg`:

```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 560 120">
  <title>A request goes from the app to the API and the reply comes back with usage figures</title>
  <!-- three boxes -->
  <rect class="box" x="1" y="30" width="140" height="56" rx="8"/>
  <rect class="box-accent" x="210" y="30" width="140" height="56" rx="8"/>
  <rect class="box" x="419" y="30" width="140" height="56" rx="8"/>
  <text class="t t-b t-mid" x="71" y="55">Your app</text>
  <text class="t t-sm t-mid" x="71" y="73">builds the request</text>
  <text class="t t-b t-mid" x="280" y="55">Messages API</text>
  <text class="t t-code t-mid" x="280" y="73">POST /v1/messages</text>
  <text class="t t-b t-mid" x="489" y="55">Reply</text>
  <text class="t t-sm t-mid" x="489" y="73">content + usage</text>
  <!-- connectors: end 3 units before the next box -->
  <path class="arrow" d="M141 58 H206"/>
  <path class="arrow-accent" d="M350 58 H415"/>
  <text class="t t-sm t-mid" x="174" y="50">send</text>
  <text class="t t-sm t-mid" x="383" y="50">answer</text>
  <!-- a bracket over the first two boxes -->
  <path class="line dashed" d="M1 20 V12 H350 V20"/>
  <text class="t t-sm t-mid" x="175" y="8">one round trip</text>
</svg>
```

#### Flow diagram skeleton (top to bottom, phone friendly, 320 wide)

```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 300">
  <title>DESCRIBE THE FLOW IN ONE SENTENCE</title>
  <rect class="box" x="60" y="1" width="200" height="48" rx="8"/>
  <text class="t t-b t-mid" x="160" y="30">Step one</text>
  <path class="arrow" d="M160 49 V82"/>
  <!-- a decision: a diamond -->
  <polygon class="box-accent" points="160,86 250,126 160,166 70,126"/>
  <text class="t t-mid" x="160" y="131">Condition?</text>
  <path class="arrow" d="M160 166 V200"/>
  <text class="t t-sm" x="166" y="188">yes</text>
  <path class="arrow" d="M250 126 H300 V20 H264"/>
  <text class="t t-sm" x="258" y="118">no</text>
  <rect class="box" x="60" y="204" width="200" height="48" rx="8"/>
  <text class="t t-b t-mid" x="160" y="233">Step two</text>
  <text class="t t-sm t-mid" x="160" y="285">a short note under the flow</text>
</svg>
```

#### Sequence diagram skeleton (two or three participants, 560 wide)

```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 560 280">
  <title>DESCRIBE THE EXCHANGE IN ONE SENTENCE</title>
  <!-- participants -->
  <rect class="box" x="20" y="1" width="120" height="36" rx="6"/>
  <rect class="box" x="220" y="1" width="120" height="36" rx="6"/>
  <rect class="box" x="420" y="1" width="120" height="36" rx="6"/>
  <text class="t t-b t-mid" x="80" y="24">Client</text>
  <text class="t t-b t-mid" x="280" y="24">Server</text>
  <text class="t t-b t-mid" x="480" y="24">Tool</text>
  <!-- lifelines -->
  <path class="line dashed" d="M80 37 V275 M280 37 V275 M480 37 V275"/>
  <!-- messages: label above the arrow; replies use a dashed arrow -->
  <text class="t t-sm t-mid" x="180" y="72">1. request</text>
  <path class="arrow" d="M80 80 H276"/>
  <text class="t t-sm t-mid" x="380" y="122">2. call</text>
  <path class="arrow-accent" d="M280 130 H476"/>
  <text class="t t-sm t-mid" x="380" y="172">3. result</text>
  <path class="arrow dashed" d="M480 180 H284"/>
  <text class="t t-sm t-mid" x="180" y="222">4. response</text>
  <path class="arrow dashed" d="M280 230 H84"/>
  <!-- an activation bar on the server -->
  <rect class="fill-accent" x="275" y="80" width="10" height="150"/>
</svg>
```

Check a figure in both themes before you commit: build (`npm run build:blog`), open the entry, and
switch the system to dark mode.

## Language

Entries are English. A Korean version will later live in `content/wiki-ko/<slug>.md` with the same
slug and render to `/ko/wiki/<slug>/`; the English page then shows a `한국어` link and both pages get
hreflang pairs. Nothing to do for that now.

## Edits from readers

Each page has "Suggest an edit", which opens this file on GitHub. Suggestions may be used freely by
the site. The text stays © Agentwright; it may be quoted with a link back (no CC licence).

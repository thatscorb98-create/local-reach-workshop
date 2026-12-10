# Progress

Newest stage on top. One line per older stage. The full text of stages 1 to 6 is
in `PROGRESS-ARCHIVE.md`.

## Stage 8 — a finder that works with no paid key

- **The map source has several endpoints now.** `scripts/lib/osm.ts` tries
  `overpass-api.de`, `overpass.private.coffee`, `overpass.kumi.systems` and
  `overpass.nchc.org.tw` in that order. A 502, a 504, a timeout, an HTML error
  page or an empty answer moves to the next endpoint; the first one is retried
  once after a 12 second wait, and an endpoint that answers with a ban is skipped
  for the rest of the run.
- **Each city is a 3 by 3 grid of small boxes.** The town box comes from
  Nominatim once and is cached in `data/city-boxes.json`. Every box answer is
  cached in `data/osm-cache/<box>.json`, so a repeat run never asks for the same
  box again (`0 boxes asked, N from cache`).
- **A second keyless source: Photon** (`scripts/lib/photon.ts`). A plain GET per
  search term inside the city box returns real businesses, and every feature
  carries its town name, so the same city check applies. Phone and website are
  read once from `api.openstreetmap.org` and cached in `data/osm-tag-cache/`.
  This replaced the plan for a directory listing page: Yellow Pages, Cylex,
  Chamber of Commerce and Brownbook all answer **403** to this machine.
- **One clear short line when the day is short**, with the reason, and the leads
  found are kept: `Short of the daily target: 5 of 20 new leads. Reason: 102
  search results named another city; map boxes failed (...)`.
- **Every map and directory lead keeps its source URL** (`openstreetmap.org/...`)
  and its website stays **unknown** when the record gives none.
- **Calls:** a map lead with a phone and no website scored 19 and never reached a
  call. The website signal now counts a record with no website as 0.8 of a gap,
  and the weights are website 36, Google 10, unanswered 8, social 10, contact 12,
  offer fit 18, distance 6. That lead now scores **52**, and the plan accepts a
  call from the cool band (50) up. The call list still caps at 20.
- **`npm run test:mail`** sends one real message to the owner (`-- --to`
  override) and refuses any address that is on a lead. No key is present in this
  workspace, so nothing was sent and the command prints exactly which names are
  missing.
- Docs: `README.md` and `ARCHITECTURE.md` now describe the US-only market, the 20
  lead target, both map sources and the call queue from 50. `src/lib/channels.ts`
  was pushed with its stage 7 edits.
- Rule tests: 24 groups, all pass, in the build.

### The real run on 2026-12-10

`npm run find:leads -- --limit 10`

- Bing answered 10 searches / 102 results; **102 rejected, reason "not in this
  city"** (Bing ignored the query city).
- Overpass: every endpoint failed (`overpass-api.de` timeout,
  `overpass.private.coffee` returned a web page). 0 leads, 0 boxes cached.
- **Photon: 5 new leads** (Cleveland 3, Lakewood 2), each with the map page as
  its source URL.
- Result: **5 of the 20 target**, with the short line printed. File total 54
  leads (49 Overpass from stage 7 + 5 Photon).

`npm run enrich -- --limit 30 --force`

- 48 pages fetched, 7 pages failed, **11 verified emails**, 12 contact forms,
  15 social pages, 26 phones, 19 leads with no email found.

`npm run send:batch -- --dry-run`

- Plan: **20 call, 11 form, 4 email, 3 social** (was `0 call` before the weight
  fix). 4 emails queued from 4 email rows, warm-up allows 5, 1 held by the
  strict check (154 words, limit under 150).
- The file now holds 54 leads, 12 verified emails, 13 forms, 49 phones, and 15
  leads with a phone and no website at all.

### Weak points after stage 8

- Overpass bans this machine by IP, so the box grid and the cache are in place
  but do not deliver here yet. All leads today came from Photon.
- Photon gives a name, a street and a town; only the records that carry a phone
  or a website become leads. One city yields about 3 to 5.
- Bing ignores the city in the query. The city rule is right, so those results
  are rejected.
- No sender key in this workspace, so no email has been sent, test or real.

## Stage 7 — United States only, dollars only, 20 leads a day, demo link on

US market only (Ohio first), every price in USD with a guard, a 20-lead daily
target with Cleveland suburb patterns, the demo link switched on, the repeated
price fixed, and `PROGRESS.md` split from `PROGRESS-ARCHIVE.md`.

## Stage 6 — a search layer with no paid key, and an observation from facts

Provider failover (ddg → tavily → bing), a city check on every result, one
observation taken only from stored facts, and the plan and email queue made the
same thing. 22 rule groups.

## Stage 5 — channels re-ranked, proof, replies, the nightly and weekly numbers

Call, form, email, social order; the no-email hook; the money model in the copy;
the demo sentence behind a guard; reply capture and drafts; a nightly summary and
a weekly report. 19 rule groups.

## Stage 4 — email trust, name quality, forms and calls first class

Only an address on the business own site is verified; news titles become signals;
contact form and social page stored; warm-up uses verified addresses only.

## Stage 3 — lead quality, enrichment, markets, the fixed call sheet, profiles

One real business per result; a free enricher with cache; markets with local
prices; the fixed 20-call sheet with swaps and ticks; the lead profile; profit
first; learning; warm-up; one rules file with a validator.

## Stage 2 — the first real build

Tavily finder, scoring, offers, previews, calls, CSV import, the strict email
check, AgentMail with Resend and SMTP fallbacks, and the Supabase schema.

## Stage 1 — the desk, with no sample data

Honest empty states, real settings, and the first end-to-end path from a found
business to a checked email.

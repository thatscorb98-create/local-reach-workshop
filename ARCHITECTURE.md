# Architecture

## Data flow

```
config/leads.json + config/rules.json
        │  one market: United States, Ohio first; 20 new leads a day;
        │  EU cold-email denylist skipped
        ▼
scripts/find-leads.ts ── scripts/lib/search.ts ──► scripts/lib/leadQuality.ts
        │   providers in config order: ddg (html + lite), tavily (key only),
        │   bing. One request at a time, 1.5-2 s gap, 3 tries, hard stop on a
        │   block. Every result keeps the provider that found it.
        │                                   one business only: no listicles,
        │                                   chains, franchises, directories,
        │                                   lead-gen or generic page names
        ▼
   top-up when the day is short (both keyless):
     scripts/lib/osm.ts → Overpass endpoints in order (502, 504, timeout,
        empty answer → next; first retried after a wait), city cut into a
        3 x 3 grid, every box cached in data/osm-cache/
     scripts/lib/photon.ts → Photon GET per term in the city box (town name on
        every feature), phone and website read once from the public OSM API,
        cached in data/photon-cache/ and data/osm-tag-cache/
        ▼
leads (own domain / listing / phone, source URLs, country + currency)
        │
        ▼
scripts/enrich-leads.ts ── robots.txt, /, /contact, /about ──► facts
        │   email, phone, address, hours, viewport, HTTPS, form, © year
        │   pages[{url,status,fetchedAt}] + data/enrich-cache.json (24 h)
        ▼
public/data/leads.json  or  Supabase public.leads
        │
        ├──► site: leadSource → App state → scoreLead → UI
        │
        ▼
src/lib/scoring.ts     score, best offer, USD price and floor
src/lib/economics.ts   expected profit, cost per lead
src/lib/callsheet.ts   fixed 20, fills, swaps, ticks, queue from 50
src/lib/warmup.ts      5 → 50 ramp, bounce hold, weekday floor
        │
        ▼
scripts/run-batch.ts   profit order, warm-up cap, strict check, delay
        │                     │
        │                     └── AgentMail (default) / Resend / SMTP
        ▼
data/send-log.jsonl + Supabase public.emails (tokens, cost, offer, styles)
        │
        ▼
lead: contactedAt, lastSentAt, followUps
        │
        ▼
scripts/sync-inbox.ts  reply + flags + draft, bounces, opt-outs (sends nothing)
        │
        ▼
scripts/learn.ts  buckets → 30 sends → promote winner → config/experiments.json

scripts/test-mail.ts  one real test message to the owner, never to a lead
scripts/report.ts  leads + send log + manual log + customers → reports/weekly.md
scripts/nightly-summary.ts  the same numbers for one day
```

## One rule engine, two callers

`src/lib/scoring.ts`, `emails.ts`, `batches.ts` and `callsheet.ts` hold the
scoring, drafts, eligibility and sheet rules. The browser imports them directly.
`scripts/run-batch.ts` imports the same files through `tsx`, and
`scripts/find-leads.ts` / `enrich-leads.ts` import `src/lib/rules.ts` and the
quality filter, so the scheduler and the site cannot disagree.

## The two keyless map sources

Search results on this machine do not respect the city (Bing returns another
city, DuckDuckGo blocks with HTTP 202), so the finder keeps the city rule and
tops the day up from open map data instead of lowering the bar.

| Module | Source | Endpoints | Cache |
| --- | --- | --- | --- |
| `scripts/lib/osm.ts` | Overpass (OpenStreetMap) | `overpass-api.de`, `overpass.private.coffee`, `overpass.kumi.systems`, `overpass.nchc.org.tw`, in that order | `data/osm-cache/<box>.json` (never asked twice), `data/city-boxes.json` |
| `scripts/lib/photon.ts` | Photon (open map search) + OSM API for tags | `photon.komoot.io`, `api.openstreetmap.org/api/0.6` | `data/photon-cache/<city>-<term>.json`, `data/osm-tag-cache/<type>-<id>.json` |

Both keep the same city check: a record that names a town must name the market
town. Both keep the map page as the lead's source URL, and both leave the
website **unknown** when the record has none. Neither invents a lead.

## Rules and config

| File | Holds |
| --- | --- |
| `config/rules.json` | lead-quality patterns and chain list, call sheet (20 slots, queue at 50), search providers, enrichment, economics, market rotation + denylist, learning, sender limits |
| `config/limits.json` | warm-up ramp, daily caps |
| `config/leads.json` | one US market (Ohio first, then the Great Lakes states, then the rest), cities, categories, search patterns, directory hosts, 20 leads a day |
| `config/scoring.json` | weights, presets, scales, bands, thresholds |
| `config/offers.json` | offers, prices in USD, floor share, rule order |
| `config/email.json` | sender, opt-out, templates, strict check, follow-up wait |
| `config/experiments.json` | active winners and the learning log |

`src/lib/rules.ts` exports the typed configs, pricing helpers and
`configIssues()`. It checks pairs such as the hot band vs the call-sheet
threshold, warm band vs fallback threshold, the call queue vs the cool band,
sheet size vs daily call batch, the two daily email caps, the two follow-up
waits, the warm-up top vs the daily cap, and market codes vs the denylist. A
conflict throws `ConfigConflictError` with both settings; the app shows a stop
page with both names and values. `assertConfig()` runs at the start of every
script. `scripts/rules-test.ts` runs in the build.

## Where the keys live

| Key | Where | Reaches the browser? |
| --- | --- | --- |
| `TAVILY_API_KEY` | `.env`, finder only, optional | no |
| `AGENTMAIL_API_KEY`, `AGENTMAIL_INBOX_ID` | `.env`, sender and local API | no |
| `RESEND_API_KEY`, `SMTP_*` | `.env`, sender only | no |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | `.env`, scripts only | no |
| `SUPABASE_URL`, `SUPABASE_ANON_KEY` | build env | yes, by design; anon is SELECT-only |

`.env` is git-ignored. The public site is a static build with no sender. The
local `scripts/serve.mjs` adds `/api/sender-status` and `/api/send` and keeps
keys on the server. The map sources need no key at all.

## Storage

- Browser: `localStorage` key `lrw.state.v2` — leads, weights, notes, builds,
  send records, call ticks, call log, daily sheets (slots + events).
- Local mode: `public/data/leads.json`, `data/send-log.jsonl`,
  `data/enrich-cache.json`, `data/osm-cache/`, `data/photon-cache/`.
- Supabase mode: `leads` and `emails` for scripts; the site reads `leads` with
  the anon key. Notes, previews and the sheet log remain local.

## Sheet state machine

```
build day sheet
  ├─ fills: every 80+ phone lead, then 65–79 best first, max 20
  ├─ queue: phone leads with 50–64 wait for a slot
  ├─ swap: a queued lead ≥ lowest + 10 takes that slot (logged, both scores)
  └─ tick: done/not done with a note (logged, slots unchanged)

next day → new sheet; previous sheets stay in local state
```

## Email state machine

```
new ──first sent──► contacted (sends=1)
                         │  4 days, no reply
                         ▼
                    follow-up sent (sends=2, stop forever)
any state ──reply──► replied (stop)
any state ──bounce──► bounced (stop)
any state ──stop / do-not-contact──► opted_out (stop)
```

## Files

```
src/lib/rules.ts         typed config, pricing, conflict validator
src/lib/markets.ts       US day plan: Ohio first, 4 query patterns per city
src/lib/geo.ts           the one US guard (market and lead)
src/lib/scoring.ts       score, best offer, ranked offers, USD price
src/lib/economics.ts     expected profit, cost per lead
src/lib/channels.ts      email trust, channel order (call/form/email/social), day plan
src/lib/replies.ts       reply flags (price, call) and a short draft answer
src/lib/report.ts        weekly table and markdown for reports/weekly.md
src/lib/callsheet.ts     fixed sheet, fills, swaps, ticks, queue from 50
src/lib/callprofile.ts   profile script, background, objections
src/lib/warmup.ts        ramp, bounce hold, weekday floor
src/lib/experiments.ts   send buckets, 30-send learning, before/after log
scripts/lib/leadQuality.ts  real-business filter and dedupe
scripts/lib/enrich.ts       robots check, plain fetch, HTML extraction
scripts/lib/osm.ts          Overpass: endpoint failover, 3 x 3 boxes, disk cache
scripts/lib/photon.ts       Photon search + OSM tags, second keyless source
scripts/find-leads.ts       search + map top-up -> filter -> merge -> save
scripts/enrich-leads.ts     site fetch -> facts -> pages -> cache
scripts/run-batch.ts        cron sender
scripts/test-mail.ts        one real test message, never to a lead
scripts/learn.ts            weekly learner
scripts/rules-test.ts       one lead through every rule (build gate)
supabase/schema.sql         tables, RLS, anon SELECT, stage 3 columns
```

# Architecture

## Data flow

```
config/leads.json + config/rules.json
        │  markets rotate by day, 3 a day, denylist skipped
        ▼
scripts/find-leads.ts ── Tavily /search ──► scripts/lib/leadQuality.ts
        │                                   one business only: no listicles,
        │                                   chains, franchises, directories,
        │                                   lead-gen or generic page names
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
src/lib/scoring.ts     score, best offer, local price and floor
src/lib/economics.ts   expected profit, cost per lead
src/lib/channels.ts    email trust, channel order, day plan
src/lib/callsheet.ts   fixed 20, fills, swaps, ticks, queue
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

scripts/report.ts  leads + send log + manual log + customers → reports/weekly.md
scripts/nightly-summary.ts  the same numbers for one day
```

## One rule engine, two callers

`src/lib/scoring.ts`, `emails.ts`, `batches.ts` and `callsheet.ts` hold the
scoring, drafts, eligibility and sheet rules. The browser imports them directly.
`scripts/run-batch.ts` imports the same files through `tsx`, and
`scripts/find-leads.ts` / `enrich-leads.ts` import `src/lib/rules.ts` and the
quality filter, so the scheduler and the site cannot disagree.

## Rules and config

| File | Holds |
| --- | --- |
| `config/rules.json` | lead-quality patterns and chain list, channel order, money model, demo site, call sheet, enrichment, economics, market rotation + denylist, learning, sender limits |
| `config/limits.json` | warm-up ramp, daily caps |
| `config/leads.json` | markets (country, currency, cities), categories, search phrases, directory hosts |
| `config/scoring.json` | weights, presets, scales, bands, thresholds |
| `config/offers.json` | offers, prices for USD/CAD/GBP/EUR/AUD/NZD, floor share, rule order |
| `config/email.json` | sender, opt-out, templates, reply lines, strict check, follow-up wait |
| `config/experiments.json` | active winners and the learning log |

`src/lib/rules.ts` exports the typed configs, pricing helpers and
`configIssues()`. It checks pairs such as the hot band vs the call-sheet
threshold, warm band vs fallback threshold, sheet size vs daily call batch, the
two daily email caps, the two follow-up waits, the warm-up top vs the daily cap,
market codes vs the denylist, a price + symbol for every currency, the channel
order and the monthly minimum. A conflict throws `ConfigConflictError` with both
settings; the app shows a stop page with both names and values. `assertConfig()`
runs at the start of every script. `scripts/rules-test.ts` runs in the build.

## Where the keys live

| Key | Where | Reaches the browser? |
| --- | --- | --- |
| `TAVILY_API_KEY` | `.env`, finder only | no |
| `AGENTMAIL_API_KEY`, `AGENTMAIL_INBOX_ID` | `.env`, sender and local API | no |
| `RESEND_API_KEY`, `SMTP_*` | `.env`, sender only | no |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | `.env`, scripts only | no |
| `SUPABASE_URL`, `SUPABASE_ANON_KEY` | build env | yes, by design; anon is SELECT-only |

`.env` is git-ignored. The public site is a static build with no sender. The
local `scripts/serve.mjs` adds `/api/sender-status` and `/api/send` and keeps
keys on the server.

## Storage

- Browser: `localStorage` key `lrw.state.v2` — leads, weights, notes, builds,
  send records, call ticks, call log, form log, daily sheets (slots + events).
- Local mode: `public/data/leads.json`, `data/send-log.jsonl`,
  `data/manual-sends.jsonl`, `data/enrich-cache.json`, `reports/weekly.md`.
- Supabase mode: `leads` and `emails` for scripts; the site reads `leads` with
  the anon key. Notes, previews and the sheet log remain local.

## Sheet state machine

```
build day sheet
  ├─ fills: every 80+ phone lead, then 65–79 best first, max 20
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
src/lib/markets.ts       day plan: 3 markets, rotating cities and categories
src/lib/scoring.ts       score, best offer, ranked offers, local price
src/lib/economics.ts     expected profit, cost per lead
src/lib/channels.ts      email trust, channel order (call/form/email/social), day plan
src/lib/replies.ts       reply flags (price, call) and a short draft answer
src/lib/report.ts        weekly table and markdown for reports/weekly.md
src/lib/callsheet.ts     fixed sheet, fills, swaps, ticks, queue
src/lib/callprofile.ts   profile script, background, objections
src/lib/warmup.ts        ramp, bounce hold, weekday floor
src/lib/experiments.ts   send buckets, 30-send learning, before/after log
scripts/lib/leadQuality.ts  real-business filter and dedupe
scripts/lib/enrich.ts       robots check, plain fetch, HTML extraction
scripts/find-leads.ts       search -> filter -> merge -> save
scripts/enrich-leads.ts     site fetch -> facts -> pages -> cache
scripts/run-batch.ts        cron sender
scripts/sync-inbox.ts       replies -> flags -> draft, bounces, opt-outs
scripts/report.ts           weekly table -> reports/weekly.md
scripts/nightly-summary.ts  one day, same numbers
scripts/learn.ts            weekly learner
scripts/rules-test.ts       one lead through every rule (build gate)
supabase/schema.sql         tables, RLS, anon SELECT, stage 4 columns
```

# Progress

Updated: stage 3, 2026-12-10.

## Done

### Stage 3 (this round)

- **A. Lead quality.** The finder keeps only one real business per result. It
  rejects listicles and roundups ("4 Independent …", "24/7 Emergency …"),
  directory and aggregator hosts, national chains, franchises with more than
  five locations, lead-gen pages, generic page names ("About Us"), names that
  start with a number, contain "best/top/near me" or a question, and comma area
  lists. A lead needs its own domain, its own listing page or a phone. Dedupe is
  hard on name + city, own domain and phone. Rejections are counted by reason.
- **B. Enrichment.** `npm run enrich` reads each lead's own site: robots.txt
  first, then `/`, `/contact`, `/about` (10 s timeout, plain fetch). It pulls
  email, phone, address, hours, mobile viewport, HTTPS, contact form and
  copyright year, records every page (URL, status, fetchedAt) and marks
  "no email found" when nothing is found. Site health feeds the existing website
  signal. Cache: `data/enrich-cache.json`, 24 h per domain. Daily order:
  find → enrich → send (`npm run daily`).
- **C. Markets.** `config/leads.json` is a list of markets (US starting with
  Ohio, then the rest; Canada; UK; Ireland; Australia; New Zealand) with cities,
  currency and locale. Three markets rotate per day. A country denylist (Germany
  and similar) skips places where cold email without consent is illegal. Leads
  carry country and currency, and offers are priced in USD/CAD/GBP/EUR/AUD/NZD.
  Emails use the local price and the strict check enforces it.
- **D. Fixed 20-call sheet.** Max 20. Entries need a phone and 80+, then 65–79
  best first; a short sheet says so. Only a tick or a 10-point swap changes a
  slot. Every fill, swap and tick is logged in one line under the sheet. Extra
  call-ready leads wait on `#/calls/queue` with their scores.
- **E. Lead profile.** `#/lead/<id>` shows facts with a source link each,
  background (reviews, opening year, nearby competitors, oddities), the full
  score with reasons, all offers ranked with list price and floor, the script
  (opening, three questions, price line, two objections), email history, the call
  log with outcome/note/next step, and the preview builder. Call leads open it.
- **F. Money first.** The dashboard ranks by expected profit (P(contact) ×
  P(reply) × P(close) × deal value − cost) and shows expected profit, revenue,
  cost per lead and profit per lead. 50+ need is only the gate. Every send stores
  model tokens (0, template writer), cost, variant, subject/opening style.
- **G. Learning.** `npm run learn` buckets sends by category, country, offer,
  variant, weekday, hour, subject style and opening style; needs 30 sends per
  value; promotes the winner, retires the worst, logs before/after. The Today
  page has the "What changed and why" panel. Prices and floors never change.
- **H. Warm-up.** `config/limits.json`: 5 sends a day for 3 days, +5 every 3
  days to 50; a bounce or complaint drops 10 and pauses 3 days; once warm a
  weekday keeps at least 10. The Emails page shows the stage and remaining sends;
  `send:batch` respects the cap.
- **I. One place for rules.** All rules live in `config/rules.json` plus the
  existing config files. `src/lib/rules.ts` validates on start and stops with
  both conflicting settings printed. `scripts/rules-test.ts` pushes one lead
  through every rule and runs inside `npm run build`.
- Supabase: `supabase/schema.sql` gains country, currency, pages, enrichment,
  no-email flag, email tokens/cost/variant/styles/outcome and call next step.
- Docs: this file, `ARCHITECTURE.md`, rewritten `README.md`.

### Stage 2 and stage 1 (kept)

- No sample data anywhere; honest empty states.
- Tavily finder, scoring engine, offer rules, previews, calls, CSV import, strict
  email check.
- AgentMail default sender, Resend/SMTP fallbacks.
- Sender: top 50, strict check, delay, send log, one follow-up after 4 days,
  never a third email, never replied/bounced/opted-out/do-not-contact.
- Supabase 7 tables, RLS, anon read-only.

## Verified in this round

- `npm run build` passes: TypeScript, all 11 rule-test groups, Vite build.
- Finder `--dry-run`: 30 searches across three markets, local currency per
  market, no denied country.
- Enricher ran on a real public page: fetched robots + page, recorded status and
  fetch time, set the site to not-mobile, wrote no email, and a second run used
  the cache with zero fetches.
- Phone width 390 px checked on Today, Calls, Queue, Emails and Lead profile:
  no page overflow, no console errors.
- Call sheet: 20 slots from 29 leads, 2 waiting in the queue, tick written to the
  log with time and score.
- Rule test: listicle/chain/directory rejection, dedupe, currency pricing, strict
  check in USD and GBP, one follow-up, 20-slot sheet and 10-point swap, warm-up
  ramp/hold, profit, learning with 30 sends.

## Blocked / not tested

- No real Tavily key in this build, so `find:leads` has not been run live this
  round. The attached stage 2 file was used to find the quality problems; the
  new filter was tested on named cases.
- No AgentMail key, so no real send and no real `sync:inbox`. The strict check
  was tested with fixtures in USD and GBP.
- No Supabase project here: the schema was written, not applied.
- The learning loop has no real sends yet, so no bucket is ready. The panel says
  so honestly.

## Next

1. Add keys to `.env`: `TAVILY_API_KEY`, `AGENTMAIL_API_KEY`,
   `AGENTMAIL_INBOX_ID`, `MAIL_FROM_EMAIL`; Supabase values if used.
2. Set `limits.warmup.startDate` to the first send day.
3. Add a postal address to the signature (US commercial email rule).
4. Run `npm run find:leads`, check the kept leads, then `npm run enrich`.
5. Enable the cron lines from the README (daily + weekly learn).

## Config files

| File | Controls |
| --- | --- |
| `config/rules.json` | lead quality, call sheet, enrichment, economics, markets + denylist, learning, sender |
| `config/limits.json` | warm-up ramp, daily caps |
| `config/leads.json` | markets, cities, categories, search phrases, directory hosts |
| `config/scoring.json` | weights, presets, scales, bands, thresholds |
| `config/offers.json` | offers, six-currency prices, floor percentage, rule order |
| `config/email.json` | sender, opt-out, templates, strict check, follow-up wait |
| `config/experiments.json` | active winners and the change log written by `npm run learn` |

## Commands

```bash
npm install
npm run dev
npm run build            # typecheck + rule test + build
npm run test:rules

npm run find:leads
npm run find:leads -- --dry-run
npm run enrich
npm run enrich -- --limit 20
npm run daily            # find -> enrich -> send
npm run send:batch
npm run send:batch -- --dry-run
npm run learn            # weekly
npm run sync:inbox
npm run mark -- --lead "Name" --do-not-contact
npm run send             # local site + send API
```

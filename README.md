# Local Reach Workshop — daily lead desk

A lead desk for Corbin Sullivan at Local Reach Workshop. It sells to **United
States businesses only**, in US dollars. It finds real local businesses with a
keyless provider layer (DuckDuckGo, then Tavily only when a key is set, then
Bing), tops the day up from two open map sources (Overpass and Photon), enriches
each business from its own website, scores it, ranks the day by expected profit,
sends one checked email through AgentMail, follows up once, runs a fixed 20-call
sheet, and keeps a profile for every lead.

There is **no sample data**. If nothing is loaded the pages say "No leads loaded
yet" and show how to load real leads. The app never falls back to invented rows.

## Commands

| Command | What it does |
| --- | --- |
| `npm install` | install dependencies |
| `npm run dev` | site at http://localhost:3001 |
| `npm run build` | typecheck, run the rule test, build `dist/` |
| `npm run find:leads` | search layer (ddg → tavily → bing) + Overpass + Photon → real-business filter → leads file / Supabase |
| `npm run enrich` | read each lead's own website for email, phone, hours, site health |
| `npm run send:batch` | warm-up-limited batch: top profit, strict check, delay, send log, follow-up |
| `npm run test:mail` | one real test message through the sender (`-- --to you@example.com`), never to a lead |
| `npm run daily` | find → enrich → send (the cron entry point) |
| `npm run learn` | weekly: promote the best bucket after 30 sends, log before/after |
| `npm run sync:inbox` | replies, bounces and opt-outs from AgentMail |
| `npm run summary` | tonight: sent by channel, replies, call asks, dollars quoted |
| `npm run report` | weekly table → `reports/weekly.md` |
| `npm run mark -- --lead "Name" --do-not-contact` | hold one lead by hand |
| `npm run test:rules` | push one lead through every rule and assert the outcome |
| `npm run send` | build, then serve locally with the send API |

## Environment

Copy `.env.example` to `.env`. Never commit `.env`.

| Variable | Used by | Purpose |
| --- | --- | --- |
| `AGENTMAIL_API_KEY` | sender | AgentMail API key |
| `AGENTMAIL_INBOX_ID` | sender | inbox address AgentMail sends from |
| `MAIL_FROM_EMAIL` / `MAIL_FROM_NAME` / `MAIL_REPLY_TO` | sender | visible from and reply-to |
| `RESEND_API_KEY` | sender | fallback when AgentMail is not set |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASS` | sender | second fallback |
| `TAVILY_API_KEY` | `find:leads` | optional search provider; ddg, bing and the map sources need no key |
| `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` | scripts | server-side reads and writes |
| `SUPABASE_URL` / `SUPABASE_ANON_KEY` | browser build | read-only leads (`VITE_` prefix also works) |
| `BATCH_LIMIT` / `BATCH_DELAY_SECONDS` | `send:batch` | optional overrides |

No key is needed to build, open the site, or find leads. Supabase is optional;
without it the scripts use `public/data/leads.json` and `data/send-log.jsonl`.

## 1. Find real leads

```bash
npm run find:leads
npm run find:leads -- --dry-run     # show the day's searches, no network
npm run find:leads -- --limit 12
```

**United States only.** `config/leads.json` lists one market with the states in
priority order: Ohio first (Cleveland and its suburbs, then the other Ohio
cities), then the Great Lakes states, then the rest. The day plan asks for **20
new US leads**, uses four query patterns per city (city and state, city, "near",
"near me") and never searches the same city twice in one run. Countries where
cold email needs prior consent stay on the denylist and are never searched.

When search comes up short the finder tops up from two open map sources, both
keyless:

- **Overpass** (OpenStreetMap): several endpoints are tried in order; a 502, a
  504, a timeout or an empty answer moves to the next one, and the first is
  retried after a wait. Each city is cut into a 3 by 3 grid of small boxes, and
  every box answer is cached in `data/osm-cache/`, so a repeat run never asks
  for the same box again.
- **Photon** (open map search): a plain GET per search term inside the city box.
  Each feature carries its town name, so the same city check applies; the phone
  and website are then read once from the public OpenStreetMap API and cached in
  `data/osm-tag-cache/`.

A result becomes a lead only when it is clearly one business:

- the title is not a listicle, roundup, "best X", guide or directory page;
- the name does not start with a number, contain "best", "top", "near me", a
  question, or a comma list of areas;
- the business is not a national chain or a franchise with more than five
  locations;
- the URL is not a directory or aggregator host, and the page is not lead-gen;
- it has its own domain, its own listing page, or a phone;
- for map records, the town on the record matches the market town.

Every lead keeps its source URLs and `fetchedAt`, and a map or directory lead
keeps the map page it came from. Unknown fields stay empty. A map record with no
website keeps **website unknown**; it never says "no website". No phone, email,
rating or review count is ever invented. Dedupe is hard on name + city, own
domain and phone. Re-running merges facts and never touches outreach state.

If a run still cannot reach 20, it prints one line with the reason (for example
"102 search results named another city; map boxes failed") and keeps what it
found. It never fills the gap with a made-up lead.

News and launch titles ("… opens", "… launches", "now open") are not leads.
The named business and the article URL go to `data/signals.json`, and the next
run searches that name. A title that is only a category plus a place ("Car Repair
Adelaide") is rejected.

## 2. Enrich contacts for free

```bash
npm run enrich
npm run enrich -- --limit 20
```

For each lead with its own site, the enricher:

- checks `robots.txt`, then fetches `/`, `/contact` and `/about` (10 second
  timeout, plain fetch, no browser);
- reads the contact form (URL and field names), the Facebook or Instagram link,
  phone numbers, address, opening hours, mobile viewport, HTTPS and the copyright
  year;
- reads an email only from the business's own page, including obfuscated text
  (`name [at] domain`) and Cloudflare-protected addresses;
- verifies every email: the domain must match the site, contain the business
  name, or be a personal mailbox printed on that site. Directory, booking,
  review, web-builder and known bad domains are rejected. The lead stores the
  status, the reason and the source page. Unverified addresses stay for review
  and never enter a send queue;
- records every page with URL, status and fetch time, so the profile shows where
  each fact came from;
- writes only what the page shows. If no verified email is found, the lead says
  "no email, call instead";
- caches each domain in `data/enrich-cache.json` for 24 hours, so a re-run costs
  nothing and no domain is fetched twice in a day.

Channels rank call 100 → form 90 → email 80 → social 60 (in
`config/rules.json`). The best one shows on the card and the profile, and the
day's plan fills each lead's best channel and prints counts ("20 call, 11 form,
4 email, 3 social"). The profile has a short form message to copy, links to the
form and social page, and a manual send log. Nothing is submitted automatically.

When a lead has no email, no form and a site that was read, the copy says: "I
could not find an email address on your site. That is one of the things I fix."
The line never appears for a lead that has an address on the page.

Site health sets the existing website signal: page does not load → broken, no
mobile viewport → not mobile, old copyright or dated markup → outdated.

## 3. Send

The sender interface tries **AgentMail** first (key and inbox present), then
**Resend**, then **SMTP**.

```bash
npm run send:batch
npm run send:batch -- --dry-run
npm run test:mail -- --to thatscorb98@gmail.com   # one real test message
```

Each run takes the top leads by expected profit, checks every draft with the
strict check, sends one at a time with a delay, and writes the send log. A send
marks a lead contacted only when the provider returned success.

`npm run test:mail` sends one plain test message to the owner's own address. It
refuses any address that appears on a lead.

Follow-ups: one, 4 days after the first email with no reply. Never a third email.
Replied, bounced, opted-out and do-not-contact leads never enter a batch.

Warm-up (`config/limits.json`): 5 sends a day for 3 days, +5 every 3 days up to
50. A bounce or complaint drops the step by 10 and pauses for 3 days. Once warm,
a weekday keeps at least 10 sends. The Emails page shows the current stage, and
the start date is set to 2026-12-10.

Only a lead with a **verified** email enters the sender. When fewer verified
addresses exist than the day allows, it sends what it has and shows the
shortfall. The bar does not drop.

The signature includes the postal address from `config/rules.json`:
Corbin Sullivan, Local Reach Workshop, thatscorb98@gmail.com, 1223 Argonne Rd,
South Euclid, OH 44121.

The copy offers one thing at one price — the $349 website is the door price —
then the monthly option as the next step, with a three month minimum. A draft
with a second offer price, or a monthly service without the minimum, fails the
strict check.

Each trade group has one demo in `config/rules.json` → `demoSites.groups`. All
eight groups have one:

| Group | Trades | Demo |
| --- | --- | --- |
| food | restaurants, cafes, bakeries | https://sparrow-and-salt-spec-build-blsyq5.freebuff.site |
| personal | salons, barbers, nail bars | https://halcyon-hair-studio-spec-build-caa49p.freebuff.site |
| health | dentists, clinics, physio | https://brightwater-dental-spec-build-czrf3m.freebuff.site |
| pet | pet care, groomers, vets | https://four-paws-claws-spec-build-zp9xuk.freebuff.site |
| fitness | gyms, martial arts, boxing | https://foundry-strength-spec-build-luo9ci.freebuff.site |
| auto | auto repair, tyres | https://ridgewood-auto-tire-spec-build-i300dy.freebuff.site |
| home | plumbing, HVAC, home services | https://fleet-street-plumbing-spec-build-3ikfi3.freebuff.site |
| retail | shops, hardware, florists | https://voss-hardware-spec-build-gvmmz6.freebuff.site |

A lead gets the demo of its own group only, never another group's. All demos are
off while `placeholder` is true, and a demo is never called the lead's site.

Replies: `npm run sync:inbox` saves each reply on the lead, flags a price or a
call ask, and drafts a short answer in Corbin's voice. It sends nothing. The
profile shows the draft with a copy button.

## 4. The fixed call sheet

The Calls page holds **20 maximum, never 21**. A lead enters with a phone and a
score of 80 or more. If fewer than 20 qualify, leads with 65–79 and a phone fill
the places, best first, and the page says the sheet is short. Leads with a phone
and a score of 50–64 wait on the Queue page.

A map lead with a phone and no website scores 52 (`config/scoring.json`), so it
reaches that queue. The website weight is 36 of 100 for that reason, and a record
with no website counts 0.8 of a full gap.

Only two things change a slot:

1. you tick a call off with a note;
2. a queued lead scores at least 10 points above the lowest lead on the sheet.
   It takes that slot, and the swap is logged with both scores and the reason.

Every fill, swap and tick is one line in the log under the sheet. Extra
call-ready leads wait on the Queue page with their scores.

Tapping a call lead opens its full profile on one page: business facts with a
source link each, background (category, area, reviews, opening year, nearby
competitors, oddities), the full score and reasons, every offer ranked with list
price and floor, the call script (opening, three questions, price line, two
objections with answers), email history, the call log (outcome, note, next step)
and the preview builder.

## 5. Money first

The day is ranked by expected profit, not need:

```
P(contact) × P(reply) × P(close) × deal value (list price + usual upsell)
− cost to reach
```

A need score of 50 or more is only the gate. The model, costs and gate live in
`config/rules.json` → `economics`. The dashboard shows expected profit,
recorded revenue, cost per lead and profit per lead. Every email stores its
model tokens (0 — the writer is a template engine, not a language model), its
cost, variant, subject style and opening style.

## 6. One changer at a time

`npm run learn` (weekly) looks at sends by category, country, offer, variant,
weekday, hour, subject style and opening style. A value needs **30 sends** before
it can win. The best reply rate is promoted, the worst retired, and the change is
logged with before/after numbers. The Today page shows the panel
"What changed and why". It never changes a price or a price floor.

## 7. Supabase (24/7 data)

1. Run `supabase/schema.sql` in the Supabase SQL editor. Run it again after an
   upgrade: the stage 3 columns are added with `if not exists`.
2. Add `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` for the scripts, and
   `SUPABASE_ANON_KEY` for the build.
3. Build and deploy. The site reads `leads` with the anon key.

Tables: `leads`, `emails`, `calls`, `customers`, `invoices`, `expenses`, `events`.
RLS is on everywhere; the anon key has SELECT only. No key is committed.

## 8. One place for the rules

- `config/rules.json`: lead quality, call sheet (20 slots, queue at 50), search
  providers, enrichment, economics, markets, learning, sender limits.
- `config/limits.json`: daily caps and the warm-up ramp.
- `config/leads.json`: the US market, Ohio first, cities, categories, search
  patterns, directory hosts, 20 leads a day.
- `config/scoring.json`: score weights, bands, thresholds.
- `config/offers.json`: offers, prices in USD, floor percentage.
- `config/email.json`: sender, opt-out, templates, strict check, follow-up wait.

The app validates the config on start. If two values conflict, it stops and
prints both settings (name and value) instead of guessing. The same check runs
in the scripts and in `npm run build` through `scripts/rules-test.ts`, which
pushes one lead through every rule and asserts the outcome.

**Every price is in US dollars.** An email draft that names any other currency
is held by the strict check, and the build fails if a template or a draft
carries one.

## 9. Cron

```cron
55 8 * * 1-5 cd /srv/local-reach-workshop && /usr/bin/npm run sync:inbox >> data/cron.log 2>&1
0  9 * * 1-5 cd /srv/local-reach-workshop && /usr/bin/npm run daily >> data/cron.log 2>&1
0 10 * * 1   cd /srv/local-reach-workshop && /usr/bin/npm run learn >> data/cron.log 2>&1
```

`daily` is find → enrich → send. The batch is safe to run twice: a lead that was
just emailed is not eligible again until the follow-up date, and never after two
emails.

## 10. Pages

| Page | What it does |
| --- | --- |
| **Today** | Profit-ranked day, warm-up stage, expected profit, revenue, cost, profit per lead, "What changed and why". |
| **Leads** | Search, filters, CSV import, score, outreach state, source links, full profile. |
| **Emails** | Warm-up stage, drafts and due follow-ups, held list, cost and profit per lead, send controls. |
| **Calls** | The fixed 20, ticks, swaps log, queue link, full script per lead. |
| **Lead profile** | Facts with sources, background, score, ranked offers, script, email history, call log, preview. |
| **Scoring** | Every weight, presets, live ranking preview, export. |
| **How it works** | The score, offer rules, email check and data rules. |

Previews: `#/preview/<leadId>/<buildId>` with copy link, print / PDF, save HTML
and a ready client message.

## 11. Numbers

```bash
npm run summary    # tonight, one screen
npm run report     # last 7 days -> reports/weekly.md
npm run report -- --days 30
```

The table holds leads, new leads, verified emails, forms, phones, social pages,
sent by channel, replies, replies asking for a call, dollars quoted and dollars
closed. Email sends come from `data/send-log.jsonl`. Form, social and call sends
come from `data/manual-sends.jsonl`: the lead profile's "Copy log lines" button
makes those lines. Dollars closed come from `data/customers.json`. A missing
source reads 0 and the notes say which source is missing. No number is guessed.

## 12. Cold-mail rules

- One email per business, two at most, second only after four days with no reply.
- Say something true from the listing or the page.
- Name one price, in US dollars, once. No hype, no deadlines.
- One ask: a short call.
- Keep the opt-out line exact. A stop request means do not contact, forever.
- US commercial email asks for a physical postal address. Add yours to the
  signature in `config/email.json` before real sending.

## Not included

No sign-in, payments, analytics or tracking. No email is sent by a build, page
load or test.

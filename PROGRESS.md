# Progress

Updated: stage 7, 2026-12-10.

## Stage 7 (this round)

- **United States only.** The search markets are one market, the United States:
  Ohio first (Cleveland and the cities around it), then the Great Lakes states,
  then the rest. Ireland, Australia, New Zealand, Canada and the United Kingdom
  are gone from `config/leads.json`; the EU cold-email denylist stays in
  `config/rules.json` and no denied country can become a market. `src/lib/geo.ts`
  holds the one guard, and the finder skips any plan that is not US.
- **Dollars only.** Every price in every draft is USD with a dollar sign:
  `$349`, `$99`, `$199`, `$149`. The per-currency price table still exists for the
  other screens, but the copy and the scoring always use USD. The strict check now
  fails a draft that names another currency (A$, CA$, NZ$, €, £, or a currency
  code), and a rule-test group fails if any offer or template produces one.
- **20 new US leads a day.** `config/leads.json` sets `minLeadsPerRun` to 20 and
  raises `maxQueriesPerRun` to 48. Each city gets four query patterns: trade plus
  city and state, trade plus city, trade near the city, and a "near me" form.
  The Ohio city list adds Euclid, Lakewood, Parma, Garfield Heights, Maple
  Heights, Cleveland Heights, Shaker Heights, Warrensville Heights, Bedford,
  Brook Park and Middleburg Heights. The city rule stays, and dedupe stays hard
  on name + city, own domain and phone.
- **Open map top-up.** The search providers get blocked on a shared machine (see
  below), so the finder now tops the day up from OpenStreetMap (Overpass, no key)
  when search comes up short: real businesses with a name, a phone and often a
  website, one request per city, spaced. A shop with no website tag keeps an
  unknown website, never "no website". In this workspace the top-up filled 49
  Cleveland leads from one map request.
- **Demo link on.** `config/rules.json` → `demoSite` now points at
  `https://four-paws-claws-spec-build-zp9xuk.freebuff.site` with
  `placeholder: false`, and the category list gains "Pet care" and "Pet
  grooming". That site was built for a Cleveland groomer, so the sentence stays
  "here is one we built for a Cleveland business" and is never called the lead's
  own site. A lead in another trade gets no link.
- **Copy fix.** The design templates said "It starts at $149 starting price",
  which wrote the price twice. Every template now writes the price once, for
  example "It is $349, one time." and "It is $149, one time." The review pass
  also dropped "A full pass is $99 one time for a full pass".
- **Two new rule-test groups.** One fails when any draft carries a non-USD
  currency. One fails when a search market, a plan or a lead is outside the US.
  The rule test has 24 groups.

## Older stages

### Stage 6
The finder stopped needing a paid key: a provider layer (DuckDuckGo, Tavily with
a key, Bing) with serial requests and a hard stop on a block, one observation
built from stored page facts, and a plan whose email count is the batch queue.

### Stage 5
Channels re-ranked call → form → email → social, the no-email hook, the one
price plus one monthly next step, the guarded demo link, replies with a draft,
the nightly summary and the weekly report.

### Stage 4
Email trust (own domain, name or a personal mailbox on the site), news titles
saved as signals, real contact forms and social pages, site health, and the
warm-up that takes only verified addresses.

### Stage 3
Lead quality filters, free enrichment with a 24-hour cache, rotating markets, the
fixed 20-call sheet with swaps, the full lead profile, expected profit first, the
learning loop, warm-up, one rule engine and the Supabase schema.

### Stage 2 and 1
No sample data anywhere, the original finder with a key, scoring and offer rules,
previews, calls, CSV import, the strict email check, AgentMail with Resend and
SMTP fallbacks, one follow-up, and seven Supabase tables with anon read-only.

Full detail for every older stage lives in `PROGRESS-ARCHIVE.md`.

## Still weak / blocked

- No email has been sent. There is no AgentMail key here, so every batch so far
  is a dry run.
- DuckDuckGo answers this machine with a challenge page (HTTP 202). Bing answers,
  but on this machine it returned businesses from another city (Petaluma, CA for
  a Cleveland query), so the city rule rejected them and the map top-up filled
  the day. From a normal address a search provider should carry the day.
- The Tavily key on this machine is rejected (401). That provider is covered by
  code and an empty-key test only.
- The lead pool scores low (19 to 38), under the 50 need gate and the 65 call bar,
  so the plan has no calls yet. Map leads arrive with a phone but often no
  website, so the email pool stays small until the enricher reads more sites.
- The demo site was built for a Cleveland groomer, so it fits pet businesses.
  A bakery or an auto shop gets no demo link until a fitting build exists.
- The reply draft always answers with the website offer and its price. A reply
  about another offer needs the price corrected by hand before sending.
- Form, social and call sends live in the browser log until the lines are pasted
  into `data/manual-sends.jsonl`; the lead profile copies them.

## Next

1. Add `AGENTMAIL_API_KEY` and `AGENTMAIL_INBOX_ID` to `.env`, then run
   `npm run send:batch` on real leads.
2. Run `npm run find:leads` twice a day: the queries rotate, so the second run
   adds different businesses. `npm run find:osm` adds map businesses alone.
3. Run `npm run enrich -- --force` after each finder run to refresh verified
   emails, forms and pages.
4. Work calls and forms before email: call the good phone leads, send the form
   message, and keep email as the smallest pool.
5. Run `npm run summary` each night and `npm run report` each Monday, and paste
   the manual send lines into `data/manual-sends.jsonl`.

## Config files

| File | Controls |
| --- | --- |
| `config/rules.json` | lead quality, search providers, call sheet, enrichment, economics, markets + denylist, demo site, learning, sender |
| `config/limits.json` | warm-up ramp, daily caps |
| `config/leads.json` | markets (United States), regions, cities, categories, query patterns, daily target, directory hosts |
| `config/scoring.json` | weights, presets, scales, bands, thresholds |
| `config/offers.json` | offers, prices, floor percentage, rule order |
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
npm run find:osm         # open map only
npm run enrich
npm run enrich -- --limit 20 --force
npm run daily            # find -> enrich -> send
npm run summary
npm run report
npm run send:batch
npm run send:batch -- --dry-run
npm run learn
npm run sync:inbox
npm run mark -- --lead "Name" --do-not-contact
npm run send             # local site + send API
```

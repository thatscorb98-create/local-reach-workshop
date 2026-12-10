# Progress

Updated: stage 5, 2026-12-10.

## Done

### Stage 5 (this round)

- **Channels re-ranked.** `config/rules.json` → `channels.order`: call 100,
  form 90, email 80, social 60. `dailyPlan()` fills the day round-robin from
  the best channel each lead really has, and prints the plan as counts ("4
  form, 3 call, 2 email"). The Today page and `send:batch` show it.
- **No-email hook.** `noEmailHook()` returns the sentence "I could not find an
  email address on your site. That is one of the things I fix." only when the
  lead has no address, no form, and a site that was actually read. It is a
  `{{noEmail}}` token in every template and in the form message. The strict
  check fails a draft that claims no address for a lead that has one.
- **Money model in the copy.** One thing at one price, then the monthly option
  as the next step: "If you want ongoing work after that, the monthly option is
  social media at $199 a month, with a three month minimum." A monthly offer
  itself says "This is a monthly service, with a three month minimum." $349
  stays the door price. Prices and floors are unchanged. The strict check fails
  a draft with a second offer price or a missing three month minimum.
- **Proof by default.** `config/rules.json` → `demoSite` holds the URL, the
  sentence and the category list. `demoSentence()` returns it only when the URL
  is real (the placeholder flag is off), the category fits, and the URL is not
  the lead's own domain. The copy says "Here is one we built for a Cleveland
  business" and never calls it their site. One link at most; the strict check
  fails any other link.
- **Replies.** `npm run sync:inbox` (now TypeScript) saves every reply on the
  lead with sender, subject, text, time and two flags: asked for a price, asked
  for a call. It drafts a short answer in Corbin's voice (no hype, no emoji,
  one question) and sends nothing. The lead profile shows the replies, the
  flags, the draft with a copy button and a "mark answered" button.
- **Nightly summary.** `npm run summary` prints sent by channel (email, form,
  social, call), replies, replies asking for a call, and dollars quoted, then
  lists the reply drafts waiting for him.
- **Weekly report.** `npm run report` writes `reports/weekly.md`: leads, new
  leads, verified emails, forms, phones, social pages, sent by channel,
  replies, calls asked, dollars quoted, dollars closed. Email sends come from
  `data/send-log.jsonl`; form, social and call sends from
  `data/manual-sends.jsonl`, which the profile copies for him. Customers come
  from `data/customers.json`. A missing source reads 0 and says so.
- Rule tests: 19 groups. New groups cover the channel order and plan counts,
  the no-email hook (both directions), the $349 door price with the three month
  minimum, the demo guard, and reply flags plus the report table.

### Stage 4

- **Email trust.** Every address the enricher finds is checked against the
  business. It is verified only when the page is on the business's own site and
  the email domain matches that site, contains the business name, or is a
  personal mailbox (Gmail, Outlook and similar) printed on that site. Directory,
  booking, review, web-builder and named bad domains are rejected. The lead
  stores `emailStatus`, the reason and the source page. Unverified addresses are
  kept for review but never enter a send queue. Emails are no longer taken from
  search snippets, which is where the directory addresses came from.
- **Name and source quality.** News and launch titles are rejected (`opens`,
  `launch`, `announces`, `now open`, `ribbon`, `celebrates`, `expansion`, `new
  store`, `acqui…`). The named business and article URL go to `data/signals.json`;
  the next finder run searches the name, and only the business's own page can
  become a lead. Titles that are only category words plus a place ("Car Repair
  Adelaide", "Black Hair Salon Cleveland, Ohio") are rejected. Test cases cover
  each pattern.
- **Calls and forms first class.** The enricher records a real contact form (URL
  and field names) and the Facebook or Instagram page linked from the site.
  Channels rank call → email → form → social, and the best one shows on the card
  and profile. The profile has a short form message with a copy button, an open
  form link, an open social link, and a manual send log. Nothing is submitted
  automatically.
- **Honest last resort.** The enricher decodes obfuscated addresses (`name [at]
  domain`, Cloudflare `data-cfemail`) only on the business's own page, then runs
  the same trust check. If nothing passes, the email stays empty and the lead
  says "No email. Call instead." No `info@` is invented.
- **Warm-up uses trusted emails only.** `send:batch` and the Emails page take
  only verified addresses. When fewer are ready than the step allows, they send
  what exists and print the shortfall. The bar never drops.
- **Real settings.** Signature: Corbin Sullivan, Local Reach Workshop,
  thatscorb98@gmail.com, 1223 Argonne Rd, South Euclid, OH 44121. Warm-up start:
  2026-12-10. The config validator stops if the signature address is empty.
- Schema gains `email_status`, `email_reason`, `email_source`, `contact_form`,
  `social_page` and a `signals` table.

### Stage 3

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

- `npm run build` passes: TypeScript, all 19 rule-test groups, Vite build.
- `npm run report` writes `reports/weekly.md` and prints the same table.
- `npm run summary` prints the nightly counts by channel and the reply asks.
- `npm run enrich -- --limit 25 --force` runs and prints its own summary:
  domains fetched, verified emails, unverified, forms, social pages, phones and
  no-email count. This workspace has no leads, so every count read 0 here.
- New test groups cover the channel order and the plan counts, the no-email
  hook in both directions, the $349 door price with the three month minimum,
  the demo link guard, and reply flags plus the weekly table.
- Older groups still cover news/generic rejection, email trust and the
  warm-up start date.
- Extraction fixture: a Cloudflare-obfuscated address, a form with name/email/
  message fields, and an Instagram link were all read from one page; a bad
  `info@weddingrule.co` was extracted and then rejected by the trust check.
- Finder `--dry-run`: 30 searches across three markets.
- `configIssues()` returns no issues with the new signature and start date.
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

## Still weak / blocked

- `research/competition-notes.md` is not in this workspace. The two facts used
  (about 30% of agencies publish prices; the monthly is where a small agency
  earns) come from the stage 5 brief, not from the file.
- This workspace has no leads, so every number in `reports/weekly.md` is 0. The
  report and the summary read real records when the leads file is present.
- The demo link is off on purpose: `demoSite.placeholder` is true. Set a real
  URL and set `placeholder` to false to turn it on. Until then no email carries
  a demo link.
- Form, social and call sends live in the browser log. `reports/weekly.md`
  counts them only after the lines are pasted into `data/manual-sends.jsonl`;
  the lead profile has a "Copy log lines" button for that.
- The reply draft always answers with the website offer and its price, then the
  monthly option. A reply about a different offer gets that price corrected by
  hand before sending.
- The 262-lead file is not in this workspace, so the trust rules were not run
  over its 7 emails. Re-run `npm run enrich -- --force` on that file.
- No Tavily key here, so the live finder and the signal search loop were not
  run. Rejections and signal extraction are covered by tests only.
- No AgentMail key, so no send happened. The verified-only pool and the
  shortfall message are tested with fixtures.

## Blocked / not tested (stage 3 notes)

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
2. Run `npm run find:leads`, then `npm run enrich -- --force` on the existing
   262 to re-check the 7 emails and refresh forms and social pages.
3. Work the channel list: calls first, then forms and social. Email stays the
   smallest pool on purpose.
4. Put a real demo URL in `config/rules.json` → `demoSite` and set
   `placeholder` to false.
5. Run `npm run summary` each night, `npm run report` each Monday, and paste the
   manual send lines into `data/manual-sends.jsonl`.

## Config files

| File | Controls |
| --- | --- |
| `config/rules.json` | lead quality, channel order, money model, demo site, call sheet, enrichment, economics, markets + denylist, learning, sender |
| `config/limits.json` | warm-up ramp, daily caps |
| `config/leads.json` | markets, cities, categories, search phrases, directory hosts |
| `config/scoring.json` | weights, presets, scales, bands, thresholds |
| `config/offers.json` | offers, six-currency prices, floor percentage, rule order |
| `config/email.json` | sender, opt-out, templates, reply lines, strict check, follow-up wait |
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
npm run summary          # tonight: sent by channel, replies, asks, dollars
npm run report           # weekly table -> reports/weekly.md
npm run send:batch
npm run send:batch -- --dry-run
npm run learn            # weekly
npm run sync:inbox
npm run mark -- --lead "Name" --do-not-contact
npm run send             # local site + send API
```

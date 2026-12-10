# Progress archive — stages 1 to 6

The full notes for stages 6, 5, 4, 3, 2 and 1, moved out of `PROGRESS.md` at
stage 7 so the live file stays small. Stage 7 is at the top of `PROGRESS.md`.

## Stage 6

- **No paid search key needed.** `scripts/lib/search.ts` is a provider layer with
  three providers in this order: `ddg` (DuckDuckGo HTML, then its lite page),
  `tavily` (only when `TAVILY_API_KEY` is set and valid), `bing` (HTML, last
  no-key fallback). The order, the User-Agent, the 1.5 to 2 second gap, 20
  results a page, three tries with backoff and the hard stop on a block all live
  in `config/rules.json` → `search`. One request runs at a time. A provider that
  returns nothing or blocks us hands over to the next; a blocked provider gets
  no more requests in that run. Every result and every kept lead records the
  provider that found it (`sources[].provider`), and the run prints
  `Found by: ddg 4 searches/40 results · bing 4 searches/40 results`.
  If every provider fails the finder prints a plain message and writes nothing.
- **Two filters added for the new result pages.** A result must name its market
  city (title, URL or snippet), so a Las Vegas hotel cannot land in Hamilton.
  Directory hosts found this way (bark.com, whatclinic.com, locallyirish.ie,
  dentistireland.ie) were added, and titles decode HTML entities. Listicles,
  chains, franchises, news titles and category-only titles are still rejected.
- **Observation from stored facts.** `src/lib/observation.ts` builds one
  observation in this order: no website found, no email on the site, site not on
  https, old copyright year (with the year), no mobile viewport, no contact form
  where the site lists a phone, a page that failed (with its status), unanswered
  Google reviews. It reads only `website`, `enrichment`, `pages`, the no-email
  hook and `google`. A clean lead is held, and the hold names every check that
  ran: `No factual observation found. Checked: …`. The lead card shows the
  observation used (`Why: No contact form`), with the full sentence on hover.
  The no-email hook is used once: as the observation or as the `{{noEmail}}`
  line, never both.
- **Plan and queue are one thing.** `dailyPlan()` now stops calls at the fixed
  call sheet (20) and lets a lead spill to its next channel; a call is only
  planned when the lead scores at least the call sheet warm bar (65).
  `planFor()` in `src/lib/batches.ts` applies the same email eligibility, and
  `emailQueue()` is exactly the plan's email rows. `send:batch` prints the plan
  counts and then `4 email(s) queued from 4 email row(s) in the plan`.
- **Dry run prints the whole email** (to, subject, body) for every queued
  message, so a batch can be read before anything is sent.
- Rule tests: 22 groups. New groups cover the provider parsers (ddg, ddg lite,
  Bing link unwrapping), the observation order and the hold message, and the
  plan/queue equality (calls stop at 20, unverified is in neither).

## Stage 5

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

## Stage 4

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

## Stage 3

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
  (opening, three questions, price line, two objections with answers), email
  history, the call log with outcome/note/next step, and the preview builder.
  Call leads open it.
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

## Stage 2 and stage 1 (kept)

- No sample data anywhere; honest empty states.
- Tavily finder, scoring engine, offer rules, previews, calls, CSV import, strict
  email check.
- AgentMail default sender, Resend/SMTP fallbacks.
- Sender: top 50, strict check, delay, send log, one follow-up after 4 days,
  never a third email, never replied/bounced/opted-out/do-not-contact.
- Supabase 7 tables, RLS, anon read-only.

## Verified in stage 6

- `npm run build` passed: TypeScript, 22 rule-test groups, Vite build.
- `npm run find:leads -- --limit 8` with no `TAVILY_API_KEY`: 8 searches, 10
  real leads kept, `Found by: bing 8 searches/77 results`, ddg blocked and
  dropped for the run.
- `npm run find:leads -- --limit 1 --provider tavily` with no key prints
  `tavily: skipped (no TAVILY_API_KEY)` and `No business facts were kept, so
  the leads file was not changed`; the file hash is unchanged.
- `npm run enrich -- --limit 20 --force`: 17 pages, 6 verified emails, 2 forms,
  6 social pages, 1 failed page, 4 leads with no email found.
- `npm run send:batch -- --dry-run`: plan `4 email, 2 form, 1 social`, 4 email
  rows in the plan, 4 queued, 3 complete emails printed, 1 held for a subject
  over 70 characters.
- `npm run report` writes `reports/weekly.md` and prints the same table.
- `npm run summary` prints the nightly counts by channel and the reply asks.
- Extraction fixture: a Cloudflare-obfuscated address, a form with name/email/
  message fields, and an Instagram link were all read from one page; a bad
  `info@weddingrule.co` was extracted and then rejected by the trust check.
- Finder `--dry-run`: 30 searches across three markets.
- `configIssues()` returns no issues with the new signature and start date.
- Enricher ran on a real public page: fetched robots + page, recorded status and
  fetch time, set the site to not-mobile, wrote no email, and a second run used
  the cache with zero fetches.
- Phone width 390 px checked on Today, Calls, Queue, Emails and Lead profile:
  no page overflow, no console errors.
- Call sheet: 20 slots from 29 leads, 2 waiting in the queue, tick written to the
  log with time and score.

## Blocked at stage 6

- No AgentMail key, so no send happened. The verified-only pool and the
  shortfall message are tested with fixtures.
- No Supabase project here: the schema was written, not applied.
- The learning loop has no real sends yet, so no bucket is ready. The panel says
  so honestly.
- `research/competition-notes.md` is not in this workspace. The two facts used
  (about 30% of agencies publish prices; the monthly is where a small agency
  earns) come from the stage 5 brief, not from the file.
- The reply draft always answered with the website offer and its price. A reply
  about a different offer gets that price corrected by hand before sending.

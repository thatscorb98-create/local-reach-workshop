# Progress

Updated: stage 11, 2026-12-10.

## Stage 11 (this round)

- **The full desk wears the new design.** The dashboard now has its own wide
  area at `#/app/leads`, `#/app/sheet`, `#/app/emails` and `#/app/scoring`.
  "Open the desk" on Today goes to `#/app/leads`, and the bottom bar lists all
  four, so nothing in the dashboard reaches the old pages any more.
- **One frame.** `src/dash/Desk.tsx` gives every desk page the same title
  block, a rail of desk sections (a row of pills on a phone, a sticky column
  from 900 px) and the panel column. The panels use the same glass, radius,
  spacing and type scale as Today. `src/dash/desk.css` adds only that frame.
- **Real rows only.** Leads: business, score, trade, area, status and website
  state, best score first. Call sheet: today's queue in order with the phone,
  the area, the reason and the first line from the call script. Emails: the
  send log with the business, the subject, the status and the date; the
  business comes from `lrw_leads` by `lead_id`, and the read falls back to the
  older columns when a project's table does not have them, so the Today
  numbers cannot break. Scoring: weights and bands from
  `config/scoring.json`, floors from `config/rules.json`, all read at load.
- **Read only.** The desk shows the tables and writes nothing new. The owner
  sign-in gate and the signed-out banner are unchanged, and no phone number or
  address sits in `public/data`.
- **The old pages stay on disk** (`src/pages/*`) for reference, but no link in
  the dashboard points at them.
- **Rule test group 41** renders all four screens from a data object and checks
  the routes, the lead rows, the sheet line, the email rows, and every band and
  weight from the config.

## Stage 10

- **The call list tops itself up.** `npm run topup:leads` counts the callable
  pool: leads with a phone, status `new`, a score at or above the call sheet
  floor, clean of the junk gate, and not already on today's 20 lead sheet. If
  the pool is above 20 it prints one line and stops in under a second, changing
  nothing. At 20 or below it runs the finder in city chunks until 80 new
  callable leads are on file, or until 4 minutes have passed, then prints how
  many it added and the new pool size.
- **Finder as a function.** The finder body moved to `scripts/lib/finder.ts`.
  `scripts/find-leads.ts` is now the command over it, and the top-up calls the
  same code directly. No shell call, and no second copy of the rules.
- **The numbers are config.** `config/rules.json` gains a `topup` block:
  `belowPool` 20, `addLeads` 80, `maxMinutes` 4. `src/lib/rules.ts` checks they
  are positive whole numbers and a window of 1 to 4 minutes, so a bad value
  stops the build. The call sheet stays at 20, and scoring, email and the
  dashboard are unchanged.
- **The daily run tops up too.** `npm run daily` now ends with `topup:leads`,
  so the 08:10 run refills the pool.
- **Rule test group 40.** The pool is real callable leads, a pool above 20 adds
  nothing, a pool at 20 fills to 80, the clock stops the run, and a bad config
  value fails validation.
- Checked here: the pool is 101 of 330 leads, so the command printed
  "Call pool is 101, above 20. Nothing to do." in 0.5 s and wrote nothing.

## Stage 9

- **A real dashboard, not cards of numbers.** The phone home at `#/app/today` is
  a deep near-black page with a soft blue-violet nebula behind the top, a faint
  fine grid and very low contrast stars that never move. Panels are translucent
  and blurred with a 1 px light top edge, 20 to 24 px radius and a real depth
  shadow. One cool accent family (blue to violet) plus one warm accent for
  money. Numbers use tabular digits.
- **Three KPI tiles.** Money won this week (`lrw_deals`, stage won), emails this
  week (`lrw_emails`) and replies (`lrw_replies`), each with the change against
  the week before as an arrow plus a number, so the change never relies on
  colour alone.
- **A 14 day chart.** Emails sent per day as a smooth area chart with a soft
  fill, a thin baseline, a dot on the last point and the value on tap. Drawn as
  inline SVG; there is no chart library.
- **A funnel.** Leads, contacted, calls, quoted, won, as bars whose widths are
  the real counts and the count at the end of each bar.
- **A money panel.** Won against quoted for the last four weeks as two thin bars
  per week, and the win rate as one number (won deals out of closed deals). When
  no deal exists in the four weeks the panel says so.
- **A call sheet panel.** The top three rows by score from the same 20 lead call
  sheet, with the business, the score and the reason; each row opens the lead
  page.
- **Motion once.** Panels fade and rise with a short stagger, the chart line
  draws in, the bars grow in, and the KPI numbers count up once. A phone with
  prefers-reduced-motion gets the final state with no animation.
- **The command box stays** where it was and now uses the same glass style.
- **One skin for every page.** `src/dash/theme.css` restyles the header, the tab
  bar, the buttons, inputs, banners and cards on the calls, replies, money and
  lead pages too. Routes, the command box behaviour, the `lrw_` table names,
  prices, scoring, the finder and the sender are unchanged.
- Live checks at 380 px as the owner: Today and Calls screenshots, a chart tap,
  a command through the box, reduced motion, page weight 136 KB, first paint
  0.96 s on this test machine, and 60 fps during a 2.5 second scroll with no
  frame over 20 ms.

## Stage 8

- **One command box.** The phone dashboard carries one text box, fixed above the
  tab bar, on every `#/app` page. The owner types plain English, presses Enter,
  and one short line under the box says what happened. It is a form, so the
  phone keyboard's Go key submits it too.
- **The commands are data.** `config/commands.json` holds every command: its
  name, its title, the words that trigger it, the fields it reads and the action
  it runs. `src/lib/dash/commands.ts` only walks that file. The actions are
  `log_call`, `log_deal`, `answer_numbers`, `list_leads` and `mark_lead`.
- **Call and deal logging.** A call sentence writes `lrw_calls` and sets the
  lead to `contacted`. A deal sentence writes `lrw_deals` in cents with stage
  quoted, won or lost, and changes the stage when that business already has a
  deal. `the 349 deal is won` finds the deal by its amount.
- **Numbers and lists.** Money, leads and emails are read from `lrw_deals`,
  `lrw_leads` and `lrw_emails` and answered in one line. A list question reads
  `lrw_leads` and answers with up to five names and scores.
- **Marking.** `mark X done`, `skip X` and `do not contact X` write the lead
  status. Done and skipped leads leave the call queue.
- **Names.** The business search is case-insensitive, contains, best match. Two
  leads at the same rank show both names and ask which one; nothing is written
  until the owner answers.
- **Help.** A sentence the file does not know answers with one line that names
  every command, built from the titles in the file.
- **Rule test group 39.** It parses every example sentence, proves a new command
  added to the JSON runs with no code change, and checks the name search and the
  ambiguity answer.

## Stage 7

- **United States only.** The search markets are one market, the United States:
  Ohio first (Cleveland and the cities around it), then the Great Lakes states,
  then the rest. Ireland, Australia, New Zealand, Canada and the United Kingdom
  are gone from `config/leads.json`; the EU cold-email denylist stays in
  `config/rules.json` and no denied country can become a market.
- **Dollars only.** Every price in every draft is USD with a dollar sign:
  `$349`, `$99`, `$199`, `$149`. The local-currency table still prices the offers,
  but the copy never uses it. The strict check now fails a draft that names
  another currency (A$, CA$, NZ$, €, £, or a currency code), and a rule-test
  group fails if any offer or template produces one.
- **20 new US leads a day.** `config/leads.json` sets `minLeadsPerRun` to 20 and
  raises `maxQueriesPerRun`. Each city gets more query patterns: trade plus
  city and state, trade plus suburb, trade near the city, and a "near me" form.
  The Ohio city list adds Euclid, Lakewood, Parma, Garfield Heights, Maple
  Heights, Cleveland Heights, Shaker Heights, Warrensville Heights, Bedford,
  Brook Park and Middleburg Heights. The city rule stays, and dedupe stays hard
  on name + city, own domain and phone.
- **Demo link on.** `config/rules.json` → `demoSite` now points at
  `https://four-paws-claws-spec-build-zp9xuk.freebuff.site` with
  `placeholder: false`, and the category list gains "Pet care" and "Pet
  grooming". That site was built for a Cleveland groomer, so the sentence stays
  "here is one we built for a Cleveland business" and is never called the lead's
  own site. A lead in another trade gets no link.
- **Copy fix.** The design templates said "It starts at $149 starting price",
  which wrote the price twice. Every template now writes the price once, for
  example "It is $349, one time." and "It is $149, one time." Every offer
  template and the follow-up were checked for the same fault.
- **Two new rule-test groups.** One fails when any draft carries a non-USD
  currency. One fails when a search market is outside the United States.
- The rule test gains these two groups on top of the 22 from stage 6, and
  `npm run build` runs the whole set.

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

Full detail lives in `PROGRESS-ARCHIVE.md` (stages 6, 5 and 4) and
`PROGRESS-ARCHIVE-2.md` (stages 3, 2 and 1 plus the old notes sections).

## Still weak / blocked

- No email has been sent. There is no AgentMail key here, so every batch so far
  is a dry run.
- DuckDuckGo answers this machine with a challenge page (HTTP 202), so Bing
  carries most live searches. The pool stays thin until more runs add to it, and
  the city rule rejects a lot of Bing results that name another place.
- Leads found so far score low (19 to 38 in the last pool), under the 50 need
  gate and the 65 call bar, so the plan has no calls. That is the data, not a
  plan error.
- The Tavily key on this machine is rejected (401). That provider is covered by
  code and an empty-key test only.
- Every trade group now has its own demo: food, personal, health, pet,
  fitness, auto, home and retail. A lead still gets only its own group's demo.
- The reply draft always answers with the website offer and its price. A reply
  about another offer needs the price corrected by hand before sending.
- Form, social and call sends live in the browser log until the lines are pasted
  into `data/manual-sends.jsonl`; the lead profile copies them.
- The dashboard shows real zeros: no deal is logged, so money and win rate read
  $0 and 0%, and the money chart has no bars. That is the data, not the design.
- The win rate counts won deals out of won plus lost deals, so it stays 0% until
  a deal is marked won or lost.

## Next

1. Add `AGENTMAIL_API_KEY` and `AGENTMAIL_INBOX_ID` to `.env`, then run
   `npm run send:batch` on real leads.
2. Run `npm run find:leads` twice a day (morning and after lunch): the queries
   rotate, so the second run adds different businesses.
3. Run `npm run enrich -- --force` after each finder run to refresh verified
   emails, forms and pages.
4. Work calls and forms before email: call the good phone leads, send the form
   message, and keep email as the smallest pool.
5. Run `npm run summary` each night and `npm run report` each Monday, and paste
   the manual send lines into `data/manual-sends.jsonl`.

## Config files

| File | Controls |
| --- | --- |
| `config/rules.json` | lead quality, search providers, call sheet, top-up, enrichment, economics, markets + denylist, demo site, learning, sender |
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
npm run topup:leads      # refill the call pool when it reaches 20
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

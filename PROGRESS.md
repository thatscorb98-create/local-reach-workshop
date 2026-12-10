# Progress

Newest stage on top. One line per older stage. The full text of stages 1 to 6 is
in `PROGRESS-ARCHIVE.md`.

## Stage 9 — real volume from sources that respect the city

- **The sender works end to end.** The owner supplied the AgentMail key and inbox
  in `.env` (gitignored, never committed). `npm run test:mail -- --to
  thatscorb98@gmail.com` sent one message and the provider returned a message id.
- **Nominatim business search** (`scripts/lib/nominatim.ts`): one GET per category
  term inside the town box, with `bounded=1`, `extratags=1` and a proper
  User-Agent, one request a second at most. 26 terms live in
  `config/sources.json`. Every answer is cached in `data/nominatim-cache/`.
  It reads `category` (not `class`), so streets and buildings are dropped and
  only shops, amenities, crafts and offices become leads.
- **One directory source** (`scripts/lib/directory.ts`): bbb.org, then
  chamberofcommerce.com, then yellowpages.com, page by page, plain HTML, JSON-LD
  first then microdata cards. A provider that blocks the machine is dropped for
  the run and named in one line. **All three answer 403 to this machine**, so the
  line printed and the map sources carried the day.
- **Bing must prove the city.** A result is kept only when its title or snippet
  names the market town or a Cleveland-area town (13 aliases in
  `config/sources.json`). A URL alone no longer counts, and the rule was not
  loosened.
- **One city at a time:** for each town, Overpass, then Photon, then Nominatim,
  then the directory, until 20 new leads are kept or the sources are exhausted,
  then the next town. The run prints kept per source and rejected per reason.

### The real run on 2026-12-10

`npm run find:leads -- --limit 20`

- **25 new US leads, target 20 met.** Kept per source: **Overpass 12 · Nominatim
  13** (Photon 0 new — all its records were already in the file) · directory 0.
- Bing answered 20 searches / 204 results: **204 rejected, "not in this city
  (title or snippet)"**.
- Directory: `bbb 403, chamber 403, yellowpages 403` — dropped for the run.
- Nominatim: Cleveland 13 new from 7 new requests and 3 cached answers.
- File now holds **79 leads**: OpenStreetMap 61, Nominatim 13, Photon 5. All 79
  keep a source URL, 0 are outside the US, 69 have a phone, 16 a verified email,
  16 a contact form, and 25 have a phone and no website at all.

`npm run enrich -- --limit 40 --force`

- 15 verified emails, 15 contact forms, 20 social pages, 34 phones, 25 leads with
  no email found.

`npm run send:batch -- --dry-run`

- Plan: **20 call, 13 form, 6 email, 4 social**. 5 emails queued from 6 email
  rows, warm-up allows 5, 3 held by the strict check (too long: 150 and 154
  words). Sender: agentmail from Corbin Sullivan
  <localreachworkshop@agentmail.to>.
- Nothing was sent to a lead. The owner still has to approve the first live
  batch.

### Weak points after stage 9

- Overpass still bans this machine by IP. It answered 12 leads today, then one
  box failed and the rest were skipped.
- Nominatim gives a phone far more often than a website, so most new leads are
  call leads, not email leads. That fits the 20-call sheet.
- The three directory pages block this machine. A run on a normal network may get
  past them; nothing was loosened to work around it.
- Two of the six email drafts were held only for length. They stay held until
  the copy is shortened in `config/email.json`.

## Stage 8 — a finder that works with no paid key

The map source got four Overpass endpoints with failover, a 3 by 3 grid of city
boxes and a disk cache; Photon became the second keyless source; a map lead with
a phone and no website went from 19 to 52 so it reaches the call queue.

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

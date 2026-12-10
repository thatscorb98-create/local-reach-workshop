# Local Reach Workshop — daily lead desk

A lead desk for Corbin Sullivan at Local Reach Workshop, Cleveland. It finds
real local businesses with Tavily, scores them, writes one personal email per
lead, sends the day's batch through AgentMail, follows up once, runs 20 call
scripts a day and builds branded client previews.

There is **no sample data**. If nothing is loaded the pages say "No leads loaded
yet" and show how to load real leads. The app never falls back to invented rows.

## Commands

| Command | What it does |
| --- | --- |
| `npm install` | install dependencies |
| `npm run dev` | site at http://localhost:3001 |
| `npm run build` | `tsc --noEmit && vite build` into `dist/` |
| `npm run find:leads` | Tavily search → `public/data/leads.json` (or Supabase) |
| `npm run send:batch` | today's batch: top 50, strict check, delay, send log, one follow-up |
| `npm run send:batch -- --dry-run` | print the batch, send nothing |
| `npm run sync:inbox` | record replies, bounces and opt-outs from AgentMail |
| `npm run mark -- --lead "Name" --do-not-contact` | hold one lead out by hand |
| `npm run send` | build, then serve locally with the send API |

## Environment

Copy `.env.example` to `.env`. Never commit `.env`.

| Variable | Used by | Purpose |
| --- | --- | --- |
| `TAVILY_API_KEY` | `find:leads` | web search |
| `AGENTMAIL_API_KEY` | sender | AgentMail API key |
| `AGENTMAIL_INBOX_ID` | sender | inbox address AgentMail sends from |
| `MAIL_FROM_EMAIL` / `MAIL_FROM_NAME` / `MAIL_REPLY_TO` | sender | visible from and reply-to |
| `RESEND_API_KEY` | sender | fallback when AgentMail is not set |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASS` | sender | second fallback |
| `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` | scripts | server-side reads and writes |
| `SUPABASE_URL` / `SUPABASE_ANON_KEY` | browser build | read-only leads (`VITE_` prefix also works) |
| `BATCH_LIMIT` / `BATCH_DELAY_SECONDS` | `send:batch` | optional overrides |

No key is needed to build or open the site. Sending and finding need their own
keys. Supabase is optional; without it the scripts use `public/data/leads.json`
and `data/send-log.jsonl`.

## 1. Find real leads

```bash
npm run find:leads
# node scripts/find-leads.mjs --dry-run   list the plan, no network
# node scripts/find-leads.mjs --limit 5   run five searches
```

The finder runs rotations of Cleveland searches for the categories that fit
the offers: restaurants, cafes, barbers, salons, gyms, auto repair, plumbers,
dentists, cleaning, landscaping, tattoo, pet care, bakeries and contractors.
The queries target weak web presence, new openings and thin review counts. The
list lives in `config/leads.json`; the daily rotation covers every category over
a few runs.

Rules:

- Only facts from the Tavily result: business name (from the result title),
  category, area, website if shown, phone, email, rating, review count,
  unanswered count and the source URL and title.
- Numbers are read only from the sentence that mentions the business name.
- A field that is not in the result stays empty. No phone, email, rating or
  review count is ever invented.
- Every lead stores `sources` and `fetchedAt`; the detail view shows them under
  "Where this came from".
- Dedupe is by business name plus area. Re-running merges facts, adds new
  sources, and never touches send state.
- Output: `public/data/leads.json`, or the `leads` table when
  `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are set.
- Unrelated directory links (Yelp, Facebook, news) are not treated as the
  business's own site; that stays "unknown" instead of a guess.

The site loads Supabase when `SUPABASE_URL` and `SUPABASE_ANON_KEY` (or the
`VITE_`-prefixed names) were set at build time. Otherwise it reads
`data/leads.json` next to the build. The service role key never reaches the
browser: only the two read-only names are exposed.

## 2. Send: AgentMail default

The sender interface tries **AgentMail** first (key and inbox present), then
**Resend**, then **SMTP**. All three send the same checked drafts.

```bash
npm run send:batch
```

For each run it takes the top 50 uncontacted graded leads that have a usable
email, builds the draft from that lead's facts, runs the full strict check, and
sends one at a time with a delay (30 seconds by default). Results go to
`data/send-log.jsonl`, and to the Supabase `emails` table when configured. A
send only marks the lead contacted when the provider returned success.

Follow-ups:

- If a first email went out 4 days ago and there is no reply, one short
  follow-up is due. It goes out on the next run.
- After the follow-up, the lead is never emailed again: two emails per business,
  maximum.
- Replied, bounced, opted-out and do-not-contact leads never enter a batch. The
  scheduler and the browser use the same eligibility function.
- `npm run sync:inbox` reads the AgentMail inbox, matches senders against lead
  emails, and records replies, bounces and stop requests.
- By hand: `npm run mark -- --lead "Joe's Deli" --replied` (or `--bounced`,
  `--do-not-contact`, `--new`).

The browser can also send: `npm run send` builds and serves the site with
`/api/send`. That path has its own guard and the same daily cap. The public
static site has no sender, so its Send button stays disabled.

### Scheduled daily sender

Run from cron or any scheduler on a host that has the repo and `.env`:

```cron
55 8 * * 1-5 cd /srv/local-reach-workshop && /usr/bin/npm run sync:inbox >> data/cron.log 2>&1
0  9 * * 1-5 cd /srv/local-reach-workshop && /usr/bin/npm run find:leads >> data/cron.log 2>&1
15 9 * * 1-5 cd /srv/local-reach-workshop && /usr/bin/npm run send:batch >> data/cron.log 2>&1
```

The batch is safe to run more than once a day: a lead that was just emailed is
not eligible again until the follow-up date, and never after two emails.

## 3. Supabase (24/7 data)

1. Run `supabase/schema.sql` in the Supabase SQL editor.
2. Add to `.env`:
   - `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` for the scripts.
   - `SUPABASE_ANON_KEY` for the browser build (`VITE_SUPABASE_ANON_KEY` also works).
3. Build and deploy. The site reads the `leads` table with the anon key.

Tables: `leads`, `emails`, `calls`, `customers`, `invoices`, `expenses`,
`events`. RLS is on everywhere; the anon key has SELECT only. Writes use the
service role key, which stays on the server. No key is committed to this repo.

The site reads its own copy of notes, builds and weights from browser storage;
lead facts and send state come from Supabase when it is configured.

## 4. The pages

| Page | What it does |
| --- | --- |
| **Today** | The day's leads, email and call counts, and one line that says what to do next. Honest empty state. |
| **Leads** | Search, filters, sorts, CSV import, full score breakdown, outreach state, source links. |
| **Emails** | Today's drafts and due follow-ups, held list with reasons, copy, CSV export, send controls. |
| **Calls** | Today's 20 leads with phones, each with a script built from its own facts. |
| **Scoring** | Every weight, presets, live ranking preview, export JSON. |
| **How it works** | The score, offer rules, email check and data rules, read from config. |

Previews: `#/preview/<leadId>/<buildId>` with copy link, print / PDF, save HTML
and a ready client message. Also recorded on the lead.

## 5. The strict check

Every draft must pass all of this before it can send, in the browser and in the
scheduler:

1. Business name in the first two lines.
2. One observation from that lead's own data, which still matches.
3. The offer equals the rule's pick; the price equals that offer's price.
4. Exact sender name, business and email.
5. Exact opt-out line.
6. Subject under 70 characters, not all caps, at most one exclamation mark.
7. No banned hype words (see `config/email.json`).
8. Body under 150 words.
9. Exactly one question.

A failed draft is held with its reasons. There is no override.

## 6. Cold-mail rules

- One email per business, two at most, second only after four days with no reply.
- Say something true taken from the listing or search result.
- Name one price. No hype, no deadlines, no "guaranteed".
- One ask: a short call.
- Keep the opt-out line exact. A stop request means do not contact, forever.
- US commercial email asks for a physical postal address in the message. Add
  yours to the signature in `config/email.json` before real sending.

## 7. CSV import

On **Leads**, choose **Import CSV**. Only the business name is required. Map
columns once; the app guesses from the header names. Rows merge by business name
or phone. Imported leads are marked `csv`, have no source URL, and empty fields
score as missing, not good. The file is read in the browser.

## 8. Weights and offers

- `config/scoring.json`: weights, presets, signal scales, bands, thresholds.
- `config/offers.json`: offers, prices, rule order. First match wins.
- `config/email.json`: sender, opt-out, caps, follow-up wait, banned words,
  templates.
- `config/leads.json`: finder area, categories, queries, directory hosts.

## 9. Project map

```
config/                scoring, offers, email, lead search settings
public/data/leads.json the real leads (empty until the finder runs)
scripts/
  find-leads.mjs       Tavily search -> facts only -> leads.json/Supabase
  run-batch.ts         cron sender, uses src/lib for score/check
  sync-inbox.mjs       AgentMail replies, bounces, opt-outs
  mark.mjs             hold or reset one lead by hand
  serve.mjs            local static server + send API
  lib/                 env, mailer, lead storage, row mapping
supabase/schema.sql    tables, RLS, anon read-only
src/
  lib/scoring.ts       score and offer rule
  lib/emails.ts        draft, observation, strict check
  lib/batches.ts       eligibility, daily queue, follow-up timing
  lib/leadSource.ts    Supabase -> file -> empty
  lib/supabase.ts      read-only browser client
  lib/store.ts         browser state
  pages/  components/
```

`PROGRESS.md` says what is done, next and blocked. `ARCHITECTURE.md` shows the
data flow and where each key goes.

## Not included

No sign-in, payments, analytics or tracking. No email is sent by a build, page
load or test.

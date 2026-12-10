# Local Reach Workshop — daily lead desk

A static lead desk for Corbin Sullivan at Local Reach Workshop, Cleveland.
It scores local businesses, writes one personal email per lead, runs 20 call
scripts a day, and builds branded client previews.

No sign-in. No database. No paid service needed to run. Everything you type and
import stays in the browser you use.

## The pages

| Page | What it does |
| --- | --- |
| **Today** | The day's 50 leads, 50 emails, 20 calls, sent counts, and one line that says what to do next. |
| **Leads** | Card list with search, filters (offer, need, score band, email, phone, neighbourhood, distance) and sorts (score, reviews, distance). Open a card for the full score breakdown, the offer rule and contact details. |
| **Emails** | One email per lead, 50 a day max, copy one or all, CSV export, a held list with reasons, regenerate per email, and the send controls. |
| **Calls** | Today's 20 leads, each with its own script, phone link, copy script, done tick, note and progress. |
| **Scoring** | Every weight in one place, three presets, a live ranking preview, export as JSON. |
| **How it works** | The score, offers, email checks and data rules, read from the same config files. |

Each built deliverable has its own page at `#/preview/<leadId>/<buildId>` with a
copy link, a print / PDF button, a save-HTML button and a ready client message.
It is also recorded on the lead, with the date.

## Run it

```bash
npm install
npm run dev        # http://localhost:3001
```

Build the static site:

```bash
npm run build      # dist/
npm run preview
```

The build is plain static files. It works on a static host such as
freebuff.site, Cloudflare Pages or Netlify. Hash routes need no server rewrite.

## Sending email: what actually works where

The deployed site is static. It has no server process, so a browser call from
the deployed URL would expose the API key, and there is nothing on the host to
hide it. So sending is done by a small local sender, `scripts/serve.mjs`. It
serves the same build and adds two routes:

- `GET /api/sender-status` — which provider is ready, the from address, the cap.
- `POST /api/send` — one email, with an independent check, a daily cap, a
  duplicate guard and a 5-second minimum gap.

The app talks to those routes. On the public static site the routes do not
exist, so the Send button is disabled and the page says what is missing.

### Set up Resend (default)

1. Make a free Resend account: <https://resend.com>.
2. Add a domain you own and verify it, or start in test mode.
   **Test mode only sends from `onboarding@resend.dev` to your own account
   address.** To email real businesses, verify a domain, then set
   `MAIL_FROM_EMAIL` to an address on that domain.
3. Copy `.env.example` to `.env` and fill it:

   ```bash
   RESEND_API_KEY=re_...
   MAIL_FROM_EMAIL=corbin@yourdomain.com
   MAIL_FROM_NAME=Corbin Sullivan
   MAIL_REPLY_TO=thatscorb98@gmail.com
   ```

4. Run the sender, which builds first:

   ```bash
   npm run send
   ```

5. Open <http://127.0.0.1:4173>, go to **Emails**, press **Send today's N**.

The sender shows `resend` and the from address when the key is loaded. With no
key, the app shows the command and the missing variable names, and the button
stays disabled. Keep the page open while the batch runs; it sends one at a time
with a delay (30 seconds by default).

### Or plain SMTP

Leave `RESEND_API_KEY` empty and set `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`,
`SMTP_PASS`, plus `MAIL_FROM_EMAIL`. The same `npm run send` uses SMTP through
nodemailer.

### Safety in the sender

- Hard cap: 50 sends per day, counted by date in `data/send-log.jsonl`.
- Never sends to an address that already got mail today.
- Refuses any body without the exact opt-out line or sender signature, with
  banned words, over 150 words, more than one question, a long or all-caps
  subject, or too many exclamation marks.
- The full per-lead check (business name, observation, offer rule, price,
  excluded statuses) runs in the app before an email can enter the queue.
- Nothing is sent by the build, the tests, or page load.

## Emails and the strict check

Each draft is generated from `config/email.json`: two templates per offer,
filled with the lead's own facts. The email page shows the facts used.

Before an email can send, every line must pass:

1. The business name is in the first two lines.
2. One observation comes from that lead's own data, and it still matches:
   site status, unanswered review count, last social post, photos or rating.
3. The offer equals the rule's pick, and the price is the price for that offer.
4. The sender name, business and email are exact.
5. The opt-out line is exact.
6. Subject is not all caps, is under 70 characters, and the subject plus body
   has at most one exclamation mark.
7. No banned hype words: `free money`, `guaranteed`, `act now`, `limited time`,
   `urgent`, `100%`, `cheapest`, `best in the world`.
8. Body is under 150 words.
9. Exactly one question (one clear ask).

A failed email is held with its reasons. **Regenerate** changes the template
variant for that lead only. Held emails cannot be sent. Missing email, already
contacted, and opted-out leads never enter a batch.

## Cold-mail rules, in plain words

- Write to a business, not a person you have not met. One email per business.
- Say something true about that business. The app takes it from the listing data.
- Name one price. Do not hint at a different one.
- No hype, no deadlines, no "guaranteed". The check blocks a short list; keep the
  same tone in anything you write by hand.
- One ask: a short call. Nothing else.
- Keep the opt-out line exactly as it is. If they say stop, mark **Do not
  contact**. The app then keeps them out of every batch.
- Do not buy a list and blast it. This tool works on a small, local set.
- US commercial email rules also ask for a physical postal address in the
  message. The sender details here do not include one. Add your business address
  to the signature in `config/email.json` before real sending.

## Daily batch

- Email batch: the top 50 leads with an email, by the current weights, minus
  leads already emailed on an earlier day, contacted, or opted out.
- Calls: the top 20 leads with a phone that no email has touched.
- Sent counts are kept per date. After 50 sends the rest wait for tomorrow.
- A lead emailed on any earlier day is never emailed again.

## CSV upload

On **Leads**, choose **Import CSV**. Any spreadsheet export with a header row
works.

- Only the business name is required.
- Map each column once. The app guesses from the header names.
- Rows merge by business name (or phone). Your notes, builds, pipeline status and
  score history stay on the matched lead.
- Imported leads are marked `csv`. Empty fields score as missing, not as good.
- No key, no upload. The file is read in the browser and saved in local storage.

## Change the weights

Either edit `config/scoring.json` (the source for the score, presets and the How
it works page), or use **Scoring** in the app.

- The page saves your numbers in the browser and uses them everywhere.
- Weights do not need to total 100; points are scaled to the total.
- Presets: **Balanced**, **Websites first**, **Reviews first**.
- **Export JSON** saves the current weights with the base and max distance.
- **Reset** returns to Balanced.

Offer rules and prices live in `config/offers.json`. The rules run in order:
website, reviews, social, design. The first match wins.

## Seed data: what is simulated

`public/data/leads.seed.json` holds 60 fictional Cleveland-area businesses.

- Real neighbourhoods and approximate distances from Ohio City.
- Invented names, categories and addresses.
- Phones in the `555-01xx` range. Emails at `example.com`.
- Reviews, ratings, photos, unanswered counts, verification, social platforms and
  last-post days are invented to exercise the scoring.
- The UI marks them **Sample data**. Do not send to them. Import real leads first.

The seed file is generated, not committed: `predev` and `prebuild` run the
generator, so a fresh clone gets the same 60 leads. Run `npm run seed` to write it
by hand. The generator is `scripts/gen-seed.mjs`; it is deterministic.

## Optional live lead source (off)

`scripts/fetch-live.mjs` uses the Google Places Text Search API.

1. Add `GOOGLE_PLACES_API_KEY` to `.env`.
2. Run `npm run fetch:live`.
3. It writes `public/data/leads.live.json` with name, address, rating, review
   count, website, phone, photos and distance.
4. The app merges that file on load and marks the leads `live`.

Google Places does not give unanswered review counts, social profiles or a logo
check, so those stay empty and score low. No email addresses come from it. Confirm
a lead by hand before you write.

Without a key, the script stops and says so. The app never needs this step.

## Data and privacy

Everything is in `localStorage` under `lrw.state.v1`: imported leads, notes,
weights, builds, call ticks and sent counts. Clearing browser data clears them.
Export anything you want to keep.

The only network calls are the optional `leads.live.json` fetch, the optional
preview `/api` calls, and the send call to Resend or your SMTP server.

## Project map

```
config/
  scoring.json        weights, presets, signal scales, bands, thresholds
  offers.json         offers, prices, rule order
  email.json          sender, opt-out, caps, banned words, templates
public/data/
  leads.seed.json     generated: 60 fictional leads
src/
  lib/scoring.ts      score, offer rule, config imports
  lib/emails.ts       draft build, observation, the strict check
  lib/batches.ts      daily email and call batches, call script
  lib/store.ts        localStorage state
  lib/csv.ts          CSV parse, auto-map, merge shape
  lib/deliverable.ts  four branded preview builders
  pages/              one file per page
scripts/
  serve.mjs           local static server + send API
  fetch-live.mjs      optional Google Places source
  gen-seed.mjs        sample data generator
```

## Not included

No sign-in, no payments, no server database, no analytics, no tracking, no
follow-up automation. The app only sends the batch you start, once.

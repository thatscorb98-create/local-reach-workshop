# Progress

Newest stage on top. One line per older stage. The full text of stages 1 to 6 is
in `PROGRESS-ARCHIVE.md`.

## Stage 13 — proven faults only, a full call list, and a wider trade mix

- **Variety is driven by config (stage 11).** `config/email.json` holds eight
trade groups (food, personal, fitness, pet, home, retail, health, auto), each
with three openings, three offers priced from `config/offers.json`, and the
three shared asks. The pick is deterministic: trade group, then the lead facts,
then a seven day rotation that keeps two emails in the same group apart in
opening, offer, observation, ask and subject. 3 x 3 x 3 x 9 = 243 combinations
per group, 1,944 in total. Rule test group 25 proves the rotation and fails a
shared pick or subject.
- **Observations come from a menu of stored facts.** Nine proven observations
ranked strongest first; the drafts say the one the rotation picked, not always
the strongest. Follow-ups keep the older single template.
- **The trade mix is wider (stage 12).** `config/sources.json` lists the eight
trade groups; `src/lib/markets.ts` gives every city eight searches across all
groups, and the start of the list moves with the day and with the city. Food no
longer fills a run.
- **The finder aims at email rows.** A lead counts only when it carries an email
or a contact form. Each city is worked until it has 12 email-ready leads, then
the run moves on, and the finder prints kept, email-ready, email and form for
every trade group.
- **Real run of stage 12:** 48 searches, 435 results, 25 new leads, 124 in the
file. `npm run enrich -- --limit 60 --force` fetched 96 pages: 17 verified
emails, 19 contact forms, 52 phones. Per group (kept / email / form): food
93/15/16, personal 10/1/0, home 5/0/1, auto 5/2/2, health 4/0/1, retail 4/0/0,
fitness 2/1/0, pet 1/0/0. The batch then held 5 email rows for the next run.
- **A failed check is not a fault (stage 13).** A 403, a 429, a 5xx, a timeout, a
TLS error or a blocked request means unknown. Only a completed check may prove a
fault: 404 or 410, no contact form, an old copyright year, missing hours, a
social page as the only web presence. A draft, a call reason or an email may not
name a fault from a failed check; rule test group 27 fails it.
- **Hand check of five call leads:** affoGATO Cat Cafe 403, Downtown Dental 403,
Ephesus Greek Restaurant 404, Ginko 404, Hylan Dental Care TLS error. So two of
the nine "site does not load" reasons were true and seven were wrong.
- **The call list (stage 12).** A call has no deliverability risk, so the sheet
fills from 50 up (email keeps the 65 bar) and holds at most 20 lines, best score
first. Each line: number, name, phone, area, the one reason to call, and the
first sentence of the script. Copy, Download .txt and Download CSV live on the
Call queue page (`/calls` → call queue). Ohio leads come first; other states
fill the list only when Ohio cannot. Augusta and Macon, Georgia were searched
because the day plan adds two cities from other states, and that window moves
every day.
- **The form channel (stage 13).** `src/lib/forms.ts` and
`npm run send:forms` find the contact form, fill the fields a person would fill
(name, email, phone where asked, subject if asked, message), and submit the same
draft the email gate allows: one proven fact, one price, one ask, the opt-out
line and the signature, under 150 words. Hard limits live in
`config/forms.json`: `enabled` is the kill switch, 5 a day, one per business
ever, 3 minutes between sends. A form with a captcha or other human check is
skipped, not attempted. A send counts only when the page answers with a success
signal; a plain 200 is unknown, and a failed attempt is not retried that day.
Rule test group 29 proves the cap, the gap, the switch, the skip and the
success test.
- **Two real attempts, nothing proven.** Lakewood Smiles Dentistry uses WPForms
with `wpforms[recaptcha]`, so the human check rule skipped it at 06:50Z
(`blocked`). Leavened was then submitted once at 06:53Z to
`https://leavenedcle.com/contact-us/`: the POST returned **HTTP 200 and the same
page**. The word "Thanks for" in the reply is already in the page before the
submit, so it is not a success signal. Result: **unknown**, not sent. The rule
is now stricter: a phrase that is already on the page does not count. Nothing
else was touched. `public/data/form-log.json` holds both lines.
- **Nothing was sent in stages 12 and 13** apart from the four stage 10 emails
and this one Leavened submit, whose result is unknown.

## Stage 10 — the first live email batch

- **Length fixed in the templates, not in the data.** Four template sentences in
  `config/email.json` were shortened. All 6 drafts now pass the strict check at
  **135 to 141 words**, and nothing is held for length. Every required part is
  still there: the business name in the first two lines, the one real
  observation, one price ($149 one time), the monthly line with the three month
  minimum, the demo link, the exact opt-out line, and the signature.
- **The signature has no phone number.** `config/rules.json` holds the name, the
  business, the email address and the postal address, and no phone. No number was
  invented. Give me one and I will add it.
- **Sent: 4 emails through AgentMail.** The warm-up allowed 5 today.

| # | Recipient | Subject | Message id |
| --- | --- | --- | --- |
| 1 | jonah@heartofgoldcle.com | A cleaner look for Heart of Gold | `<010001a25e7d6137-3885857a-d232-44e5-b8d3-7df575b0b545-000000@email.amazonses.com>` |
| 2 | jmango1919@gmail.com | A cleaner look for Johnny Mango's | `<010001a25e7dd887-7cfa2087-2a09-449a-a6d1-fd8e351bd651-000000@email.amazonses.com>` |
| 3 | crependrip@gmail.com | A cleaner look for Crepe N' Drip | `<010001a25e7e4fd5-0c15cdb7-2f97-46d9-9d8a-951458ee08ce-000000@email.amazonses.com>` |
| 4 | info@highpointclimbing.com | A cleaner look for High Point Climbing and Fitness | `<010001a25e7ec6b9-09bb582b-75a0-4a9a-8d9b-2a1c58409f74-000000@email.amazonses.com>` |

- **One send was refused by the provider, not by our rules.** `maaloufg78@gmail.com`
  (Nate's Deli) failed with: "Recipient limit exceeded: this organization's sending
  ramp restarted at 2026-12-10T05:30:08Z ... so it may email at most 5 distinct
  recipients in its first hour (10 in its first 24 hours). The limit rises to 10
  at 2026-12-10T06:30:08Z." The test message to the owner counted as one of
  those five recipients. Nothing was sent to that address.
- **Waiting for tomorrow:** Nate's Deli (provider limit) and Phoenix Coffee (the
  sixth row, past today's warm-up of 5). No business was emailed twice.
- **Inbox check** (`npm run sync:inbox`): 5 messages read, **0 replies, 0 bounces,
  0 opt-outs**, 0 from an address that is not on a lead. The test message was
  addressed to the owner's Gmail, so it does not arrive in the AgentMail inbox,
  and it did not bounce.
- **Today's numbers** (`npm run summary`, `npm run report`): leads 79, verified
  emails 16, contact forms 16, phones 69, social pages 22, **sent by email 4**,
  form 0, social 0, calls made 0, replies 0, **dollars quoted $596**, dollars
  closed $0. The call sheet holds 20. No form or social message was sent.
- **What is most likely to stop a reply:** the emails are nearly identical. All
  four are design offers at $149 with the same opening, the same observation
  shape ("site lists a phone number but has no contact form") and the same ask.
  A shop that reads two of them, or knows another shop that got one, sees a
  template. The first fix is more variety in the offer and the opening per
  category, not more volume.

## Stage 9 — real volume from sources that respect the city

Nominatim business search (26 terms, cached, one a second) and one HTML directory
source with the same city check; Bing must prove the city in title or snippet;
the finder works one city at a time. Real run: 25 new leads (Overpass 12,
Nominatim 13), target 20 met. The test email went out through AgentMail.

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

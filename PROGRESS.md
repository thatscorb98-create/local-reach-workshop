# Progress

Newest stage on top. One line per older stage. The full text of stages 1 to 6 is
in `PROGRESS-ARCHIVE.md`.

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
| 3 | crependrip@gmail.com | A cleaner look for Crepe N' Drip | `<010001a25e7e4fd5-0c15cdb7-2f97-46d5-9d8a-951458ee08ce-000000@email.amazonses.com>` |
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

# Stage 6 — no single paid search key, an observation from saved facts, one plan

Run on 2026-12-10 against the stage 5 copy. The two blockers were real.

## Blocker 1 — the finder needed Tavily

Tavily answered `401 Unauthorized`, so the finder stopped and kept nothing. The
finder now uses a provider layer in `scripts/lib/search.ts`, ordered in
`config/rules.json` → `search`:

1. `ddg` — DuckDuckGo HTML results, with its lite page as fallback.
2. `tavily` — only when `TAVILY_API_KEY` is set and accepted.
3. `bing` — HTML results, wrapped `bing.com/ck/a?…&u=a1<base64>` links unwrapped.

No key is needed by default. One request at a time, 1.5 to 2 seconds apart, a
normal browser User-Agent, 20 results a page, three tries with backoff. A
provider that returns nothing or blocks us hands over to the next; a provider
that blocks us gets no more requests in that run. Each kept result stores its
provider, and the run prints the provider and the result count per query plus a
tally. If every provider fails, the finder prints `No business facts were kept…`
and writes nothing.

The filters are unchanged, with two additions that the keyless providers made
necessary: the result must name the market city in the title, URL or snippet,
and four more directory hosts and generic words are rejected.

Measured on this machine: DuckDuckGo answers with an HTTP 202 challenge page and
is dropped after the first block; Mojeek (tried by hand) shows a captcha; Bing
answers. `npm run find:leads -- --limit 8` with no `TAVILY_API_KEY` kept 10 real
leads, found by bing (8 searches, 77 results).

## Blocker 2 — every email was held for "no factual observation"

`src/lib/observation.ts` builds the observation from facts already stored on the
lead, in this order:

1. no website found;
2. no email on the site (the stage 5 hook, used once — as the observation or as
   `{{noEmail}}`, never both);
3. the site is not on https;
4. an old copyright year, with the year;
5. no mobile viewport;
6. no contact form where the site lists a phone;
7. a page that failed to load, with its status;
8. unanswered Google reviews, when they are stored.

When none of these exist the lead is held, and the hold reason names every check
that ran and found nothing. No observation is invented. The lead card shows
`Why: …` with the observation that will be used, or `No observation yet`.

## Plan and queue

`dailyPlan()` gives each lead its best channel, stops the call channel at the
fixed sheet size (20) and lets the rest spill to their next channel. `planFor()`
adds the email rules: an email needs a sendable address, and a call needs the
call sheet warm bar (65). `emailQueue()` is exactly the plan's email rows, and a
follow-up that is due is an email row too, not a lost call slot. The batch prints
the plan line and then `N email(s) queued from N email row(s) in the plan`.

`scripts/rules-test-c.ts` group 22 fails when the plan's email count and the
queue length differ, in both directions, including the unverified and
already-sent-today cases.

## Checks

- `npm run build` is green: typecheck, 22 rule-test groups, vite build.
- A fresh clone of `main` installs and builds, so the pushed tree is the tested
  tree.
- `npm run find:leads -- --limit 8` with no key: 10 leads kept, written to
  `public/data/leads.json`.
- `npm run enrich -- --limit 20 --force`: 6 verified emails.
- `npm run send:batch -- --dry-run`: plan `4 email, 2 form, 1 social`, 4 email
  rows, 4 queued, 3 complete emails printed, 1 held (subject over 70 characters).
- `npm run find:leads -- --limit 1 --provider tavily` with no key prints the
  plain message and leaves the leads file byte-identical (md5 compared).

## Still weak

- The lead pool is thin and scores 19–38, below the 50 need gate and the 65 call
  bar, so the plan has no calls. More leads and more stored facts are needed.
- DuckDuckGo blocks this VM (HTTP 202). The ddg provider is written to the
  documented markup and covered by a parser test against that markup, but it
  could not be run live here. Bing carried every live search.
- Bing ignores location for many queries: one run rejected 196 of 225 results as
  not in the planned city. The city rule is correct but costs recall.
- The Tavily key on this machine is rejected (401). The provider is unchanged
  and untested live with a valid key.
- No email has ever been sent. Every check above is a dry run.
- The design templates say "It starts at A$229 starting price", which repeats the
  word price. Copy only, no rule broken; left as it was.

# Progress

Updated: stage 2, 2026-12-10.

## Done

- Removed all sample data: seed file, generator, Google Places script,
  "Sample data" labels and every fallback to invented rows. Storage key moved to
  `lrw.state.v2`; old sample state is never read.
- Honest empty states: "No leads loaded yet" on Today, Leads, Emails and Calls,
  with the finder command and CSV import.
- Tavily finder (`npm run find:leads`): 14 Cleveland categories, facts only from
  result text, source URLs and `fetchedAt` per lead, dedupe by name + area, safe
  re-run, `--dry-run` and `--limit`. Writes `public/data/leads.json` or Supabase.
- Scoring engine updated for unknown fields: missing rating/review/site data
  scores 0 for that signal and is shown as unknown, never invented.
- AgentMail is the default sender, then Resend, then SMTP, behind one interface.
- Cron sender (`npm run send:batch`): top 50 uncontacted graded leads with a
  usable email, full strict check, delay between sends, send log, and Supabase
  `emails` rows. Marks a lead contacted only when the provider returns success.
- Follow-ups: one, 4 days after the first email with no reply; never a third
  email; never to replied, bounced, opted-out or do-not-contact leads.
- Reply sync (`npm run sync:inbox`) and manual marking (`npm run mark`).
- Outreach shown per lead: contacted and when, replies, follow-ups used,
  bounce/opt-out, plus source links under "Where this came from".
- Supabase: `supabase/schema.sql` with the 7 tables, RLS on, anon SELECT only.
  Browser reads Supabase when `SUPABASE_URL`/`SUPABASE_ANON_KEY` (or the
  `VITE_` names) are set; otherwise the leads file; otherwise empty.
- Stage 1 kept: scoring page, previews, calls, CSV import, strict check.
- Docs: this file, `ARCHITECTURE.md`, rewritten `README.md`.
- Deployed: https://local-reach-workshop-xq2rx6.freebuff.site (production) and
  https://local-reach-workshop-xq2rx6-preview.freebuff.site (preview).
- Checked on the live production build: honest empty state, no "Sample data"
  text, `data/leads.json` served, phone width 390 px with no page overflow.
- Pushed to https://github.com/thatscorb98-create/local-reach-workshop and a
  fresh clone was installed and built (`npm install && npm run build`).

## In progress

- Nothing.

## Next

- Add the real keys in `.env`: `TAVILY_API_KEY`, `AGENTMAIL_API_KEY`,
  `AGENTMAIL_INBOX_ID`, `MAIL_FROM_EMAIL`, and the Supabase values.
- Run `npm run find:leads` once by hand, check the leads and source links, then
  enable the cron entries from the README.
- Add a postal address to the signature in `config/email.json` before real
  sending (US commercial email rule).

## Blocked

- No real Tavily or AgentMail key in this build, so the live search and a real
  send could not be run. The finder dry run, batch dry run and the no-key paths
  were tested; a live provider response was not.
- No Supabase project URL in this build, so the site was tested against the
  empty local file, not a live table. The schema was written, not applied.
- `npm run sync:inbox` could not be run against a real inbox. Its API shape is
  the documented AgentMail message list; confirm field names on first run.

## Config files

| File | Controls |
| --- | --- |
| `config/scoring.json` | weights, presets, signal scales, bands, thresholds |
| `config/offers.json` | offers, prices, rule order, fallback |
| `config/email.json` | sender, opt-out, caps, send delay, follow-up wait, templates, banned words |
| `config/leads.json` | search area, categories and queries, directory hosts, output path |

## Commands

```bash
npm install
npm run dev                  # http://localhost:3001
npm run build

npm run find:leads           # Tavily -> leads.json/Supabase
npm run find:leads -- --dry-run

npm run send:batch           # cron sender (needs a mail key)
npm run send:batch -- --dry-run
npm run sync:inbox           # replies/bounces/opt-outs from AgentMail
npm run mark -- --lead "Name" --do-not-contact

npm run send                 # local site + send API
```

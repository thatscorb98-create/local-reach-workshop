# Architecture

## Data flow

```
config/leads.json          queries, area, directory hosts
        │
        ▼
scripts/find-leads.mjs ── Tavily /search ──► facts only
        │                                   name, area, site, phone, email,
        │                                   rating, reviews, source URL
        ▼
public/data/leads.json   (or Supabase public.leads)
        │
        ├──► site: src/lib/leadSource.ts ──► App state ──► score, offers, UI
        │
        ▼
src/lib/scoring.ts   score + best offer
src/lib/emails.ts    draft + strict check
        │
        ▼
scripts/run-batch.ts  top 50 uncontacted, usable email, check, delay
        │                     │
        │                     └── AgentMail (default) / Resend / SMTP
        ▼
data/send-log.jsonl + Supabase public.emails
        │
        ▼
lead fields: status=contacted, contactedAt, lastSentAt, followUps
        │
        ▼
scripts/sync-inbox.mjs  AgentMail inbox ──► replied / bounced / opted_out
```

## One rule engine, two callers

`src/lib/batches.ts` and `src/lib/emails.ts` hold eligibility, draft building
and the strict check. The browser imports them directly. `scripts/run-batch.ts`
imports the same files through `tsx`, so the scheduler cannot disagree with the
site about who may receive an email.

`src/lib/batches.ts`:

- `sendsFor(lead)`: 0, 1 or 2, from `contactedAt`/`lastSentAt`/`followUps`.
- `emailEligibility(lead)`: one readable reason or null.
- `emailQueue(...)`: first emails by score, then due follow-ups, inside the cap.
- `emailRows(...)`: drafts plus checks for the Emails page.

## Where the keys live

| Key | Where | Reaches the browser? |
| --- | --- | --- |
| `TAVILY_API_KEY` | `.env`, finder script only | no |
| `AGENTMAIL_API_KEY`, `AGENTMAIL_INBOX_ID` | `.env`, sender scripts and local API | no |
| `RESEND_API_KEY`, `SMTP_*` | `.env`, sender only | no |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | `.env`, scripts only | no |
| `SUPABASE_URL`, `SUPABASE_ANON_KEY` | build env | yes, by design; anon is SELECT-only |

`.env` is git-ignored. The public site is a static build; it has no sender. The
local `scripts/serve.mjs` adds `/api/sender-status` and `/api/send` and keeps
keys on the server.

## Storage

- Browser: `localStorage` key `lrw.state.v2` — weights, notes, builds, call
  ticks, send records. The old `lrw.state.v1` sample state is never read.
- Local mode: `public/data/leads.json` (facts and outreach state) and
  `data/send-log.jsonl` (one line per attempt).
- Supabase mode: `leads` and `emails` are the source of truth for the scripts.
  The site reads `leads` with the anon key. Notes and previews remain local.

## Follow-up state machine

```
new ──first sent──► contacted (sends=1, followUps=0)
                         │
            4 days, no reply
                         ▼
                    follow-up sent (sends=2, followUps=1)
                         │
                         ▼
                       stop (never emailed again)

any state ──reply──► replied (stop)
any state ──bounce──► bounced (stop, doNotContact)
any state ──stop/do-not-contact──► opted_out (stop, doNotContact)
```

## Files

```
src/lib/types.ts        Lead, EmailDraft, AppState and config types
src/lib/scoring.ts      score, best offer, config imports
src/lib/emails.ts       observation, draft, follow-up draft, strict check
src/lib/batches.ts      eligibility, queue, call batch and script
src/lib/leadSource.ts   Supabase -> leads.json -> none (never invented)
src/lib/supabase.ts     read-only REST client and row mapping
src/lib/store.ts        browser state and remote merge
scripts/lib/env.mjs     .env loader and helpers
scripts/lib/mailer.mjs  AgentMail / Resend / SMTP interface
scripts/lib/leadsStore.mjs  lead + send-log storage (file or Supabase)
scripts/lib/leadRows.mjs    Lead <-> leads row mapping
scripts/serve.mjs       local static server + send API
supabase/schema.sql     tables, RLS, anon SELECT policies
```

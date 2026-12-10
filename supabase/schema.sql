-- Local Reach Workshop schema.
-- Run this once in the Supabase SQL editor (or `supabase db push`).
-- Row level security is on for every table. The anon key can only SELECT, so
-- the published site can read leads and never change them. The scheduler uses
-- the service role key, which bypasses RLS.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- leads: one row per real business found by the finder or imported by hand.
-- Fields that the search result did not show stay null; nothing is invented.
-- ---------------------------------------------------------------------------
create table if not exists public.leads (
  id text primary key,
  business text not null,
  category text not null default '',
  neighborhood text not null default '',
  address text,
  distance_miles numeric,
  phone text,
  email text,
  hours_listed boolean,
  website_status text not null default 'unknown'
    check (website_status in ('none', 'broken', 'outdated', 'not_mobile', 'ok', 'unknown')),
  website_url text,
  google_reviews int,
  google_rating numeric,
  google_verified boolean,
  google_photos int,
  google_category_median_reviews int,
  google_unanswered_reviews int,
  social_platforms text[] not null default '{}',
  social_last_post_days int,
  social_known boolean not null default false,
  logo boolean,
  branding_photos int,
  sources jsonb not null default '[]'::jsonb,
  fetched_at timestamptz not null default now(),
  source text not null default 'search' check (source in ('search', 'csv', 'supabase')),
  status text not null default 'new' check (status in ('new', 'contacted', 'replied', 'bounced', 'opted_out')),
  contacted_at timestamptz,
  last_sent_at timestamptz,
  replied_at timestamptz,
  bounced_at timestamptz,
  do_not_contact boolean not null default false,
  follow_ups int not null default 0 check (follow_ups between 0 and 1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists leads_status_idx on public.leads (status);
create index if not exists leads_email_idx on public.leads (lower(email));
create index if not exists leads_fetched_idx on public.leads (fetched_at desc);

-- ---------------------------------------------------------------------------
-- emails: every draft, held email, sent email and follow-up.
-- ---------------------------------------------------------------------------
create table if not exists public.emails (
  id uuid primary key default gen_random_uuid(),
  lead_id text references public.leads (id) on delete cascade,
  kind text not null default 'first' check (kind in ('first', 'follow-up')),
  status text not null default 'draft' check (status in ('draft', 'held', 'sent', 'follow_up')),
  subject text,
  body text,
  provider text,
  provider_id text,
  error text,
  sent_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists emails_lead_idx on public.emails (lead_id, created_at desc);
create index if not exists emails_sent_idx on public.emails (sent_at desc);

-- ---------------------------------------------------------------------------
-- calls, customers, invoices, expenses, events
-- ---------------------------------------------------------------------------
create table if not exists public.calls (
  id uuid primary key default gen_random_uuid(),
  lead_id text references public.leads (id) on delete set null,
  called_at timestamptz not null default now(),
  outcome text,
  note text
);

create table if not exists public.customers (
  id uuid primary key default gen_random_uuid(),
  lead_id text references public.leads (id) on delete set null,
  business text not null,
  contact_name text,
  email text,
  phone text,
  status text not null default 'active',
  created_at timestamptz not null default now()
);

create table if not exists public.invoices (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid references public.customers (id) on delete set null,
  number text not null unique,
  amount_cents int not null check (amount_cents >= 0),
  status text not null default 'open' check (status in ('open', 'paid', 'void')),
  issued_at date not null default current_date,
  paid_at date,
  note text
);

create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid(),
  vendor text not null,
  amount_cents int not null check (amount_cents >= 0),
  category text,
  spent_at date not null default current_date,
  note text
);

create table if not exists public.events (
  id uuid primary key default gen_random_uuid(),
  lead_id text references public.leads (id) on delete cascade,
  kind text not null,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Row level security: anon may read, nobody with the anon key may write.
-- ---------------------------------------------------------------------------
alter table public.leads enable row level security;
alter table public.emails enable row level security;
alter table public.calls enable row level security;
alter table public.customers enable row level security;
alter table public.invoices enable row level security;
alter table public.expenses enable row level security;
alter table public.events enable row level security;

do $$
declare
  t text;
begin
  foreach t in array array['leads', 'emails', 'calls', 'customers', 'invoices', 'expenses', 'events']
  loop
    execute format('drop policy if exists "%s anon read" on public.%I', t, t);
    execute format('create policy "%s anon read" on public.%I for select to anon using (true)', t, t);
    execute format('grant select on public.%I to anon', t);
    execute format('revoke insert, update, delete on public.%I from anon, authenticated', t);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- Stage 3 columns. These statements are safe on an existing table: run the
-- whole file again after an upgrade.
-- ---------------------------------------------------------------------------
alter table public.leads add column if not exists country text;
alter table public.leads add column if not exists country_code text;
alter table public.leads add column if not exists currency text;
alter table public.leads add column if not exists opened_at text;
alter table public.leads add column if not exists pages jsonb not null default '[]'::jsonb;
alter table public.leads add column if not exists enrichment jsonb;
alter table public.leads add column if not exists no_email_found boolean not null default false;

alter table public.emails add column if not exists tokens int not null default 0;
alter table public.emails add column if not exists cost_cents int not null default 0;
alter table public.emails add column if not exists offer_id text;
alter table public.emails add column if not exists variant int not null default 0;
alter table public.emails add column if not exists subject_style text;
alter table public.emails add column if not exists opening_style text;
alter table public.emails add column if not exists category text;
alter table public.emails add column if not exists country text;
alter table public.emails add column if not exists outcome text;

alter table public.calls add column if not exists next_step text;

create index if not exists leads_country_idx on public.leads (country_code);

-- ---------------------------------------------------------------------------
-- Stage 4 columns: email trust, contact form and social page.
-- ---------------------------------------------------------------------------
alter table public.leads add column if not exists email_status text
  check (email_status in ('verified', 'unverified'));
alter table public.leads add column if not exists email_reason text;
alter table public.leads add column if not exists email_source text;
alter table public.leads add column if not exists contact_form jsonb;
alter table public.leads add column if not exists social_page jsonb;

create index if not exists leads_email_status_idx on public.leads (email_status);

-- Article signals: a launch story names a business, but the article itself is
-- never a lead. The finder searches the name later.
create table if not exists public.signals (
  id text primary key,
  business text not null,
  city text,
  country text,
  country_code text,
  category text,
  article_url text not null,
  article_title text,
  seen_at timestamptz not null default now(),
  status text not null default 'new' check (status in ('new', 'searched', 'known'))
);

alter table public.signals enable row level security;
drop policy if exists "signals anon read" on public.signals;
create policy "signals anon read" on public.signals for select to anon using (true);
grant select on public.signals to anon;
revoke insert, update, delete on public.signals from anon, authenticated;

-- Keep updated_at current on leads.
create or replace function public.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists leads_touch_updated_at on public.leads;
create trigger leads_touch_updated_at
  before update on public.leads
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------------
-- Phone dashboard: calls, deals and replies, written only by the owner.
-- The page signs in with a magic link. `is_owner` reads the email in the
-- signed token, so a signed-in stranger can read nothing and write nothing.
-- Run the whole file again after an upgrade.
-- ---------------------------------------------------------------------------
alter table public.calls add column if not exists business text;
alter table public.calls add column if not exists at timestamptz;
update public.calls set at = coalesce(at, called_at, now()) where at is null;
alter table public.calls alter column at set default now();
alter table public.calls alter column at set not null;

create index if not exists calls_at_idx on public.calls (at desc);
create index if not exists calls_lead_idx on public.calls (lead_id);

create table if not exists public.deals (
  id uuid primary key default gen_random_uuid(),
  lead_id text references public.leads (id) on delete set null,
  business text not null,
  amount numeric not null default 0 check (amount >= 0),
  stage text not null default 'quoted' check (stage in ('quoted', 'won', 'lost')),
  note text,
  at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index if not exists deals_stage_idx on public.deals (stage);
create index if not exists deals_at_idx on public.deals (at desc);

create table if not exists public.replies (
  id uuid primary key default gen_random_uuid(),
  lead_id text references public.leads (id) on delete set null,
  sender text not null,
  subject text,
  preview text,
  draft text,
  at timestamptz not null default now(),
  handled boolean not null default false
);

create index if not exists replies_at_idx on public.replies (at desc);
create index if not exists replies_handled_idx on public.replies (handled);

create or replace function public.is_owner()
returns boolean
language sql
stable
as $$
  select coalesce(auth.jwt() ->> 'email', '') = 'thatscorb98@gmail.com'
$$;

alter table public.leads enable row level security;
alter table public.emails enable row level security;
alter table public.calls enable row level security;
alter table public.deals enable row level security;
alter table public.replies enable row level security;

-- The owner may read the leads and the send log, and read and write calls,
-- deals and replies. Nobody may delete a row with the public key.
drop policy if exists "leads owner read" on public.leads;
create policy "leads owner read" on public.leads for select to authenticated using (public.is_owner());

drop policy if exists "emails owner read" on public.emails;
create policy "emails owner read" on public.emails for select to authenticated using (public.is_owner());

do $$
declare
  t text;
begin
  foreach t in array array['calls', 'deals', 'replies']
  loop
    execute format('drop policy if exists "%s owner read" on public.%I', t, t);
    execute format('create policy "%s owner read" on public.%I for select to authenticated using (public.is_owner())', t, t);
    execute format('drop policy if exists "%s owner insert" on public.%I', t, t);
    execute format('create policy "%s owner insert" on public.%I for insert to authenticated with check (public.is_owner())', t, t);
    execute format('drop policy if exists "%s owner update" on public.%I', t, t);
    execute format('create policy "%s owner update" on public.%I for update to authenticated using (public.is_owner()) with check (public.is_owner())', t, t);
    execute format('grant select, insert, update on public.%I to authenticated', t);
    execute format('revoke delete on public.%I from authenticated, anon', t);
  end loop;
end;
$$;

grant select on public.leads, public.emails to authenticated;

-- M1 · Data model
-- Money is integer fils (1 BHD = 1000 fils), stored as bigint. Never numeric/float.
-- Lengths are metres. Timestamps are timestamptz (UTC); the app displays Asia/Bahrain.

create schema if not exists private;

-- ───────────────────────── Types ─────────────────────────
create type public.org_role as enum ('owner', 'manager', 'finance', 'door_staff');
create type public.event_status as enum ('draft', 'open', 'closed', 'live', 'done', 'cancelled');
create type public.booking_mode as enum ('curated', 'instant', 'invite_only');
create type public.landmark_kind as enum (
  'entrance', 'exit', 'stage', 'food_court', 'restroom', 'prayer_room', 'info_desk',
  'atm', 'first_aid', 'power_point', 'lounge', 'aisle_label', 'other'
);
create type public.side as enum ('n', 'e', 's', 'w');
create type public.numbering_direction as enum ('ltr', 'rtl', 'snake');
create type public.prefix_style as enum ('letter_number', 'letter_dash_number', 'hall_letter_number');
create type public.booth_status as enum ('open', 'held', 'awarded', 'blocked');
create type public.footfall as enum ('low', 'medium', 'high');
create type public.clash_rule as enum ('allow', 'warn', 'block');
create type public.application_status as enum ('draft', 'submitted', 'awarded', 'waitlisted', 'declined', 'withdrawn');
create type public.choice_state as enum ('pending', 'awarded', 'passed');
create type public.award_status as enum ('pending_payment', 'confirmed', 'expired', 'cancelled');
create type public.invoice_kind as enum ('deposit', 'balance', 'addon', 'credit_note');
create type public.invoice_status as enum ('open', 'paid', 'expired', 'credited');
create type public.payment_method as enum ('benefitpay', 'card', 'bank_transfer', 'cash');
create type public.notification_channel as enum ('email', 'whatsapp', 'sms');
create type public.notification_status as enum ('queued', 'sent', 'failed');
create type public.render_status as enum ('queued', 'done', 'failed');

-- ───────────────────────── Organizers ─────────────────────────
create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  cr_number text,
  vat_trn text,
  logo_path text,
  invoice_prefix text not null default 'INV',
  currency char(3) not null default 'BHD',
  created_at timestamptz not null default now()
);

create table public.org_members (
  organization_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role public.org_role not null,
  created_at timestamptz not null default now(),
  primary key (organization_id, user_id)
);
create index on public.org_members (user_id);

create table public.venues (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name text not null,
  address text,
  outline jsonb, -- polygon in metres: [[x,y], …]
  background_path text,
  scale_px_per_m numeric(8, 3),
  created_at timestamptz not null default now()
);
create index on public.venues (organization_id);

-- ───────────────────────── Events ─────────────────────────
create table public.events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  venue_id uuid references public.venues (id) on delete set null,
  name text not null,
  slug text not null,
  description text,
  cover_path text,
  starts_on date not null,
  ends_on date not null,
  daily_hours jsonb, -- {"open":"16:00","close":"23:00"}
  expected_visitors_per_day integer check (expected_visitors_per_day >= 0),
  status public.event_status not null default 'draft',
  booking_mode public.booking_mode not null default 'curated',
  application_deadline timestamptz,
  award_date timestamptz,
  deposit_pct smallint not null default 30 check (deposit_pct between 0 and 100),
  deposit_window_hours integer not null default 48 check (deposit_window_hours > 0),
  balance_due_at timestamptz,
  vat_enabled boolean not null default true,
  vat_rate_bp integer not null default 1000 check (vat_rate_bp between 0 and 10000), -- basis points: 1000 = 10%
  refund_policy text,
  max_choices smallint not null default 3 check (max_choices between 1 and 10),
  max_booths_per_vendor smallint not null default 1 check (max_booths_per_vendor >= 1),
  show_vendor_names boolean not null default false,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  unique (organization_id, slug),
  check (ends_on >= starts_on)
);
create index on public.events (organization_id);

-- A floor plan belongs to a venue (template, event_id null) or is an event's own copy.
create table public.floor_plans (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  venue_id uuid not null references public.venues (id) on delete cascade,
  event_id uuid unique references public.events (id) on delete cascade,
  copied_from_id uuid references public.floor_plans (id) on delete set null,
  width_m numeric(7, 2) not null check (width_m > 0),
  depth_m numeric(7, 2) not null check (depth_m > 0),
  published_at timestamptz,
  numbers_locked boolean not null default false,
  created_at timestamptz not null default now()
);
create index on public.floor_plans (organization_id);
create index on public.floor_plans (venue_id);

create table public.landmarks (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  floor_plan_id uuid not null references public.floor_plans (id) on delete cascade,
  kind public.landmark_kind not null,
  label text,
  x numeric(7, 2) not null,
  y numeric(7, 2) not null,
  width numeric(7, 2) not null default 0,
  depth numeric(7, 2) not null default 0,
  rotation numeric(5, 1) not null default 0
);
create index on public.landmarks (floor_plan_id);

create table public.sections (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  floor_plan_id uuid not null references public.floor_plans (id) on delete cascade,
  letter text not null,
  name text,
  colour_key text, -- a theme token name, never a raw colour
  numbering_direction public.numbering_direction not null default 'ltr',
  start_number integer not null default 1 check (start_number >= 0),
  prefix_style public.prefix_style not null default 'letter_number',
  next_number integer not null default 1, -- next free number once numbers are locked
  unique (floor_plan_id, letter)
);

create table public.booth_types (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  event_id uuid not null references public.events (id) on delete cascade,
  name text not null,
  width_m numeric(5, 2) not null check (width_m > 0),
  depth_m numeric(5, 2) not null check (depth_m > 0),
  inclusions text[] not null default '{}',
  food_ready boolean not null default false
);
create index on public.booth_types (event_id);

create table public.tiers (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  event_id uuid not null references public.events (id) on delete cascade,
  name text not null,
  price_fils bigint not null check (price_fils >= 0),
  early_bird_price_fils bigint check (early_bird_price_fils >= 0),
  early_bird_ends_at timestamptz,
  sort smallint not null default 0,
  unique (event_id, name)
);

create table public.booths (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  floor_plan_id uuid not null references public.floor_plans (id) on delete cascade,
  event_id uuid references public.events (id) on delete cascade, -- null on venue templates
  section_id uuid references public.sections (id) on delete set null,
  number integer,
  label text not null,
  label_is_manual boolean not null default false,
  x numeric(7, 2) not null,
  y numeric(7, 2) not null,
  width numeric(6, 2) not null check (width > 0),
  depth numeric(6, 2) not null check (depth > 0),
  rotation numeric(5, 1) not null default 0,
  front_side public.side not null default 's',
  booth_type_id uuid references public.booth_types (id) on delete set null,
  tier_id uuid references public.tiers (id) on delete set null,
  price_override_fils bigint check (price_override_fils >= 0),
  status public.booth_status not null default 'open',
  held_until timestamptz,
  held_by_vendor_id uuid, -- fk added after vendors
  -- Derived by derive_booth_attributes() (M3); stored so the vendor app never recalculates.
  is_corner boolean not null default false,
  open_sides smallint not null default 1 check (open_sides between 0 and 4),
  neighbour_ids uuid[] not null default '{}',
  distances_m jsonb not null default '{}', -- {"entrance":12,"stage":8,"food_court":20}
  footfall public.footfall,
  suggested_tier_id uuid references public.tiers (id) on delete set null,
  unique (floor_plan_id, label)
);
create index on public.booths (event_id);
create index on public.booths (floor_plan_id);

create table public.addons (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  event_id uuid not null references public.events (id) on delete cascade,
  name text not null,
  price_fils bigint not null check (price_fils >= 0),
  stock integer check (stock >= 0),
  stock_used integer not null default 0 check (stock_used >= 0),
  check (stock is null or stock_used <= stock)
);
create index on public.addons (event_id);

create table public.event_categories (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  event_id uuid not null references public.events (id) on delete cascade,
  category text not null,
  cap integer check (cap >= 0),
  clash_rule public.clash_rule not null default 'warn',
  unique (event_id, category)
);

-- ───────────────────────── Vendors ─────────────────────────
-- A vendor profile belongs to the vendor; organizers read it only through an application.
create table public.vendors (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid not null references auth.users (id) on delete cascade,
  business_name text not null,
  category text not null,
  description text,
  logo_path text, -- original upload
  logo_cutout_path text, -- background removed
  brand_colours text[] not null default '{}' check (cardinality(brand_colours) <= 3),
  photos text[] not null default '{}',
  instagram text,
  cr_number text,
  rating numeric(2, 1) check (rating between 0 and 5),
  created_at timestamptz not null default now()
);
create index on public.vendors (owner_user_id);

alter table public.booths
  add constraint booths_held_by_vendor_fk foreign key (held_by_vendor_id) references public.vendors (id) on delete set null;

create table public.vendor_documents (
  id uuid primary key default gen_random_uuid(),
  vendor_id uuid not null references public.vendors (id) on delete cascade,
  doc_type text not null, -- cr, food_licence, municipality_permit, insurance …
  file_path text not null,
  expires_on date,
  verified_at timestamptz,
  verified_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index on public.vendor_documents (vendor_id);

-- ───────────────────────── Applications and awards ─────────────────────────
create table public.applications (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  event_id uuid not null references public.events (id) on delete cascade,
  vendor_id uuid not null references public.vendors (id) on delete cascade,
  status public.application_status not null default 'draft',
  answers jsonb not null default '{}',
  decline_reason text,
  submitted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (event_id, vendor_id)
);
create index on public.applications (vendor_id);
create index on public.applications (organization_id);

create table public.application_choices (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.applications (id) on delete cascade,
  booth_id uuid not null references public.booths (id) on delete cascade,
  rank smallint not null check (rank between 1 and 10),
  state public.choice_state not null default 'pending',
  unique (application_id, rank),
  unique (application_id, booth_id)
);
create index on public.application_choices (booth_id);

create table public.application_addons (
  application_id uuid not null references public.applications (id) on delete cascade,
  addon_id uuid not null references public.addons (id) on delete cascade,
  quantity integer not null default 1 check (quantity > 0),
  primary key (application_id, addon_id)
);

create table public.awards (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  event_id uuid not null references public.events (id) on delete cascade,
  booth_id uuid not null references public.booths (id) on delete cascade,
  application_id uuid not null references public.applications (id) on delete cascade,
  awarded_by uuid references auth.users (id) on delete set null,
  awarded_at timestamptz not null default now(),
  deposit_due_at timestamptz,
  status public.award_status not null default 'pending_payment'
);
-- One live award per booth: the database, not the client, prevents double awards.
create unique index awards_one_live_per_booth on public.awards (booth_id) where status in ('pending_payment', 'confirmed');
create index on public.awards (application_id);
create index on public.awards (event_id);

-- ───────────────────────── Money ─────────────────────────
-- Gapless numbering: one row per organization, locked while a number is taken.
create table private.invoice_sequences (
  organization_id uuid primary key references public.organizations (id) on delete cascade,
  next_number bigint not null default 1
);

create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  event_id uuid references public.events (id) on delete restrict,
  vendor_id uuid not null references public.vendors (id) on delete restrict,
  application_id uuid references public.applications (id) on delete restrict,
  award_id uuid references public.awards (id) on delete restrict,
  credits_invoice_id uuid references public.invoices (id) on delete restrict,
  kind public.invoice_kind not null,
  seq bigint not null,
  number text not null,
  currency char(3) not null default 'BHD',
  issued_at timestamptz not null default now(),
  due_at timestamptz,
  subtotal_fils bigint not null,
  vat_fils bigint not null,
  total_fils bigint not null,
  status public.invoice_status not null default 'open',
  paid_at timestamptz,
  unique (organization_id, seq),
  unique (organization_id, number),
  check (total_fils = subtotal_fils + vat_fils),
  check ((kind = 'credit_note') = (credits_invoice_id is not null)),
  check (case when kind = 'credit_note' then total_fils <= 0 else total_fils >= 0 end)
);
create index on public.invoices (vendor_id);
create index on public.invoices (event_id);

create table public.invoice_lines (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references public.invoices (id) on delete restrict,
  position smallint not null,
  description text not null,
  quantity integer not null default 1 check (quantity <> 0),
  unit_price_fils bigint not null,
  vat_rate_bp integer not null default 0 check (vat_rate_bp between 0 and 10000),
  subtotal_fils bigint not null,
  vat_fils bigint not null,
  total_fils bigint not null,
  unique (invoice_id, position),
  check (subtotal_fils = quantity * unit_price_fils),
  check (total_fils = subtotal_fils + vat_fils)
);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  invoice_id uuid not null references public.invoices (id) on delete restrict,
  vendor_id uuid not null references public.vendors (id) on delete restrict,
  method public.payment_method not null,
  gateway text,
  gateway_ref text,
  amount_fils bigint not null check (amount_fils > 0),
  paid_at timestamptz not null default now(),
  recorded_by uuid references auth.users (id) on delete set null,
  unique (gateway, gateway_ref)
);
create index on public.payments (invoice_id);

-- ───────────────────────── Messages and audit ─────────────────────────
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references public.organizations (id) on delete cascade,
  user_id uuid references auth.users (id) on delete cascade,
  vendor_id uuid references public.vendors (id) on delete cascade,
  channel public.notification_channel not null,
  template text not null,
  payload jsonb not null default '{}',
  status public.notification_status not null default 'queued',
  sent_at timestamptz,
  created_at timestamptz not null default now()
);
create index on public.notifications (user_id);
create index on public.notifications (organization_id);

create table public.audit_log (
  id bigint generated always as identity primary key,
  organization_id uuid references public.organizations (id) on delete cascade,
  actor_user_id uuid references auth.users (id) on delete set null,
  action text not null, -- award, override, renumber, invoice.issue …
  entity text not null,
  entity_id uuid,
  data jsonb not null default '{}',
  at timestamptz not null default now()
);
create index on public.audit_log (organization_id, at desc);

-- ───────────────────────── Booth designer and renders ─────────────────────────
create table public.booth_designs (
  id uuid primary key default gen_random_uuid(),
  vendor_id uuid not null references public.vendors (id) on delete cascade,
  event_id uuid references public.events (id) on delete set null,
  booth_id uuid references public.booths (id) on delete set null,
  name text not null default 'My booth',
  version integer not null default 1 check (version >= 1),
  config jsonb not null, -- validated with zod in the app (M9)
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.booth_designs (vendor_id);

create table public.booth_renders (
  id uuid primary key default gen_random_uuid(),
  design_id uuid not null references public.booth_designs (id) on delete cascade,
  vendor_id uuid not null references public.vendors (id) on delete cascade,
  event_id uuid references public.events (id) on delete set null,
  user_id uuid references auth.users (id) on delete set null,
  model text not null,
  resolution text not null,
  cost_usd_micros bigint not null check (cost_usd_micros >= 0), -- 1 USD = 1,000,000
  status public.render_status not null default 'queued',
  image_path text,
  created_at timestamptz not null default now()
);
create index on public.booth_renders (vendor_id);

create table public.render_allowances (
  vendor_id uuid not null references public.vendors (id) on delete cascade,
  event_id uuid not null references public.events (id) on delete cascade,
  free_quota integer not null default 3 check (free_quota >= 0),
  purchased integer not null default 0 check (purchased >= 0),
  used integer not null default 0 check (used >= 0),
  primary key (vendor_id, event_id),
  check (used <= free_quota + purchased)
);

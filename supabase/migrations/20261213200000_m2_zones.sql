-- M2: rough floor plans and the public map read model.
--
-- Organizers often start with little more than "a 1000 sqm room, food at the back,
-- info desk front and centre". A plan can now be approximate, keep the brief it was
-- generated from, and be divided into zones (food, fashion, accessories …). Booths
-- belong to a zone; the generator (src/features/floor-plan/layout/engine.ts) fills
-- zones with rows and islands of booths.

create type public.zone_purpose as enum ('vendors', 'food', 'reserved');

alter table public.floor_plans
  add column area_sqm numeric(9, 2) check (area_sqm > 0),
  add column is_approximate boolean not null default false, -- dimensions are an estimate, not measured
  add column brief jsonb; -- the inputs the layout was generated from (schema: layout/brief.ts)

create table public.zones (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  floor_plan_id uuid not null references public.floor_plans (id) on delete cascade,
  name text not null,
  purpose public.zone_purpose not null default 'vendors',
  categories text[] not null default '{}', -- vendor categories this zone is meant for
  placement text, -- the hint the zone came from, e.g. 'back' or 'front-left'
  x numeric(7, 2) not null,
  y numeric(7, 2) not null,
  width numeric(7, 2) not null check (width > 0),
  depth numeric(7, 2) not null check (depth > 0),
  colour_key text, -- a theme token name, never a raw colour
  sort smallint not null default 0
);
create index on public.zones (floor_plan_id);

alter table public.booths add column zone_id uuid references public.zones (id) on delete set null;
create index on public.booths (zone_id);

-- RLS: same as the other layout tables.
alter table public.zones enable row level security;
create policy "members read zones" on public.zones for select using (private.is_org_member(organization_id));
create policy "managers insert zones" on public.zones
  for insert with check (private.is_org_member(organization_id, '{owner,manager}'));
create policy "managers update zones" on public.zones
  for update using (private.is_org_member(organization_id, '{owner,manager}'))
  with check (private.is_org_member(organization_id, '{owner,manager}'));
create policy "managers delete zones" on public.zones
  for delete using (private.is_org_member(organization_id, '{owner,manager}'));
create policy "public read visible zones" on public.zones for select using (private.floor_plan_visible(floor_plan_id));

-- Denormalised org id must match the floor plan's.
create or replace function private.org_matches_parent()
returns trigger language plpgsql security definer set search_path = '' as $$
declare parent_org uuid;
begin
  if tg_table_name in ('landmarks', 'sections', 'booths', 'zones') then
    select organization_id into parent_org from public.floor_plans where id = new.floor_plan_id;
  elsif tg_table_name = 'floor_plans' then
    select organization_id into parent_org from public.venues where id = new.venue_id;
  else
    select organization_id into parent_org from public.events where id = new.event_id;
  end if;
  if parent_org is distinct from new.organization_id then
    raise exception '%.organization_id does not match its parent', tg_table_name using errcode = 'check_violation';
  end if;
  return new;
end $$;

create trigger zones_org_matches before insert or update on public.zones
  for each row execute function private.org_matches_parent();

-- A booth's zone must be on the same floor plan.
create or replace function private.booth_zone_matches()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.zone_id is not null
     and not exists (select 1 from public.zones z where z.id = new.zone_id and z.floor_plan_id = new.floor_plan_id) then
    raise exception 'booth zone is on another floor plan' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger booths_zone_matches before insert or update of zone_id, floor_plan_id on public.booths
  for each row execute function private.booth_zone_matches();

-- ───────────────────────── Public map read model ─────────────────────────
-- Vendors cannot read other vendors' applications or awards (RLS). The map still needs
-- two aggregate facts, so these functions expose exactly those and nothing else.

-- Open requests per booth: a count only, never who asked.
create or replace function public.booth_demand(p_event uuid)
returns table (booth_id uuid, requests integer)
language sql stable security definer set search_path = '' as $$
  select c.booth_id, count(*)::integer
  from public.application_choices c
  join public.applications a on a.id = c.application_id
  where a.event_id = p_event
    and a.status = 'submitted'
    and c.state = 'pending'
    and (private.event_visible(p_event) or private.is_org_member(private.event_org(p_event)))
  group by c.booth_id
$$;

-- Who stands where: category always (needed for clash warnings); the business name only
-- when the organizer shows vendor names on the map, or to the organizer's own members.
create or replace function public.booth_occupants(p_event uuid)
returns table (booth_id uuid, category text, business_name text)
language sql stable security definer set search_path = '' as $$
  select w.booth_id, v.category,
         case when e.show_vendor_names or private.is_org_member(e.organization_id) then v.business_name end
  from public.awards w
  join public.applications a on a.id = w.application_id
  join public.vendors v on v.id = a.vendor_id
  join public.events e on e.id = w.event_id
  where w.event_id = p_event
    and w.status in ('pending_payment', 'confirmed')
    and (private.event_visible(p_event) or private.is_org_member(e.organization_id))
$$;

revoke execute on function public.booth_demand(uuid) from public;
revoke execute on function public.booth_occupants(uuid) from public;
grant execute on function public.booth_demand(uuid) to anon, authenticated;
grant execute on function public.booth_occupants(uuid) to anon, authenticated;
revoke execute on function private.booth_zone_matches() from public;

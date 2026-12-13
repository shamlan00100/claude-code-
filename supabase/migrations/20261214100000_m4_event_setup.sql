-- M4 · Event setup wizard
--
-- An organizer creates an event (blank, or copied from a past one), fills seven steps and
-- publishes it. Everything the wizard edits is saved in one call, save_event_setup, with an
-- optimistic version like save_floor_plan. Publishing checks the event can take bookings,
-- opens it and locks the booth numbers.

alter table public.events
  add column updated_at timestamptz not null default now(),
  add column copied_from_id uuid references public.events (id) on delete set null,
  -- Application form: [{id, label, kind: short|long|yes_no|choice, options: [], required}]
  add column form jsonb not null default '[]' check (jsonb_typeof(form) = 'array'),
  -- Document types every applicant must have on file: cr, food_licence, municipality_permit, insurance, or custom text.
  add column required_documents text[] not null default '{}',
  -- Invite-only events are reached with this token in the link (set on publish).
  add column invite_token text unique;

create trigger events_touch before update on public.events
  for each row execute function private.touch_updated_at();

-- ───────────────────────── Helpers ─────────────────────────
-- The organization's venue with this name (case-insensitive), created if new.
create or replace function private.venue_for(p_org uuid, p_name text)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare v uuid;
begin
  if coalesce(btrim(p_name), '') = '' then
    raise exception 'The venue needs a name' using errcode = 'invalid_parameter_value';
  end if;
  select id into v from public.venues where organization_id = p_org and lower(name) = lower(btrim(p_name)) limit 1;
  if v is null then
    insert into public.venues (organization_id, name) values (p_org, btrim(p_name)) returning id into v;
  end if;
  return v;
end $$;

-- A slug not yet used by the organization: "winter-market", then "winter-market-2" …
create or replace function private.free_event_slug(p_org uuid, p_slug text, p_except uuid default null)
returns text language plpgsql stable security invoker set search_path = '' as $$
declare
  base text := trim(both '-' from regexp_replace(lower(coalesce(p_slug, '')), '[^a-z0-9]+', '-', 'g'));
  candidate text;
  n integer := 1;
begin
  if base = '' then base := 'event'; end if;
  candidate := base;
  while exists (select 1 from public.events where organization_id = p_org and slug = candidate and id is distinct from p_except) loop
    n := n + 1;
    candidate := base || '-' || n;
  end loop;
  return candidate;
end $$;

-- ───────────────────────── Create ─────────────────────────
-- Basics: {name, slug, description, venueName, startsOn, endsOn, dailyHours, expectedVisitorsPerDay,
-- bookingMode, hallWidth, hallDepth}. With p_copy_from, the floor plan, booth types, tiers, add-ons,
-- categories, rules, form and payment terms are copied; dates and deadlines are not.
create or replace function public.create_event(p_org uuid, p_basics jsonb, p_copy_from uuid default null)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  src public.events;
  src_plan public.floor_plans;
  ev uuid;
  venue uuid;
  plan uuid;
  tmap jsonb := '{}';
  ymap jsonb := '{}';
  smap jsonb := '{}';
  zmap jsonb := '{}';
begin
  if not private.is_org_member(p_org, '{owner,manager}') then
    raise exception 'You cannot create events for this organization' using errcode = 'insufficient_privilege';
  end if;
  if coalesce(btrim(p_basics ->> 'name'), '') = '' then
    raise exception 'The event needs a name' using errcode = 'invalid_parameter_value';
  end if;
  if p_copy_from is not null then
    select * into src from public.events where id = p_copy_from and organization_id = p_org;
    if not found then
      raise exception 'The event to copy was not found' using errcode = 'invalid_parameter_value';
    end if;
    select * into src_plan from public.floor_plans where event_id = p_copy_from;
  end if;

  venue := private.venue_for(p_org, coalesce(p_basics ->> 'venueName', (select name from public.venues where id = src.venue_id)));

  insert into public.events (
    organization_id, venue_id, name, slug, description, starts_on, ends_on, daily_hours,
    expected_visitors_per_day, booking_mode, copied_from_id,
    deposit_pct, deposit_window_hours, vat_enabled, vat_rate_bp, refund_policy,
    max_choices, max_booths_per_vendor, show_vendor_names, form, required_documents
  ) values (
    p_org, venue, btrim(p_basics ->> 'name'),
    private.free_event_slug(p_org, coalesce(p_basics ->> 'slug', p_basics ->> 'name')),
    coalesce(p_basics ->> 'description', src.description),
    (p_basics ->> 'startsOn')::date, (p_basics ->> 'endsOn')::date,
    coalesce(p_basics -> 'dailyHours', src.daily_hours),
    coalesce((p_basics ->> 'expectedVisitorsPerDay')::integer, src.expected_visitors_per_day),
    coalesce((p_basics ->> 'bookingMode')::public.booking_mode, src.booking_mode, 'curated'),
    p_copy_from,
    coalesce(src.deposit_pct, 30), coalesce(src.deposit_window_hours, 48), coalesce(src.vat_enabled, true),
    coalesce(src.vat_rate_bp, 1000), src.refund_policy,
    coalesce(src.max_choices, 3), coalesce(src.max_booths_per_vendor, 1), coalesce(src.show_vendor_names, false),
    coalesce(src.form, '[]'), coalesce(src.required_documents, '{}')
  ) returning id into ev;

  if src_plan.id is null then
    insert into public.floor_plans (organization_id, venue_id, event_id, width_m, depth_m, is_approximate)
    values (p_org, venue, ev, coalesce((p_basics ->> 'hallWidth')::numeric, 40), coalesce((p_basics ->> 'hallDepth')::numeric, 30), true)
    returning id into plan;
  else
    insert into public.floor_plans (organization_id, venue_id, event_id, copied_from_id, width_m, depth_m, area_sqm, is_approximate, brief, background)
    values (p_org, venue, ev, src_plan.id, src_plan.width_m, src_plan.depth_m, src_plan.area_sqm, src_plan.is_approximate, src_plan.brief, src_plan.background)
    returning id into plan;
  end if;

  if p_copy_from is null then
    return ev;
  end if;

  -- Event setup rows, remembering old id → new id for the booths.
  with s as (select t.*, gen_random_uuid() as nid from public.tiers t where t.event_id = p_copy_from),
       i as (insert into public.tiers (id, organization_id, event_id, name, price_fils, sort)
             select nid, p_org, ev, name, price_fils, sort from s returning id)
  select coalesce(jsonb_object_agg(s.id, s.nid), '{}') into tmap from s;

  with s as (select t.*, gen_random_uuid() as nid from public.booth_types t where t.event_id = p_copy_from),
       i as (insert into public.booth_types (id, organization_id, event_id, name, width_m, depth_m, inclusions, food_ready)
             select nid, p_org, ev, name, width_m, depth_m, inclusions, food_ready from s returning id)
  select coalesce(jsonb_object_agg(s.id, s.nid), '{}') into ymap from s;

  insert into public.addons (organization_id, event_id, name, price_fils, stock)
  select p_org, ev, name, price_fils, stock from public.addons where event_id = p_copy_from;

  insert into public.event_categories (organization_id, event_id, category, cap, clash_rule)
  select p_org, ev, category, cap, clash_rule from public.event_categories where event_id = p_copy_from;

  -- The layout.
  with s as (select x.*, gen_random_uuid() as nid from public.sections x where x.floor_plan_id = src_plan.id),
       i as (insert into public.sections (id, organization_id, floor_plan_id, letter, name, colour_key, numbering_direction, start_number, prefix_style)
             select nid, p_org, plan, letter, name, colour_key, numbering_direction, start_number, prefix_style from s returning id)
  select coalesce(jsonb_object_agg(s.id, s.nid), '{}') into smap from s;

  with s as (select z.*, gen_random_uuid() as nid from public.zones z where z.floor_plan_id = src_plan.id),
       i as (insert into public.zones (id, organization_id, floor_plan_id, name, purpose, categories, placement, x, y, width, depth, colour_key, sort)
             select nid, p_org, plan, name, purpose, categories, placement, x, y, width, depth, colour_key, sort from s returning id)
  select coalesce(jsonb_object_agg(s.id, s.nid), '{}') into zmap from s;

  insert into public.landmarks (organization_id, floor_plan_id, kind, label, x, y, width, depth, rotation)
  select p_org, plan, kind, label, x, y, width, depth, rotation from public.landmarks where floor_plan_id = src_plan.id;

  -- Booths come back open, with no holds; labels are kept and renumbered below until publish.
  insert into public.booths (
    organization_id, floor_plan_id, event_id, section_id, zone_id, number, label, label_is_manual,
    x, y, width, depth, rotation, front_side, booth_type_id, tier_id, price_override_fils, status
  )
  select p_org, plan, ev, (smap ->> b.section_id::text)::uuid, (zmap ->> b.zone_id::text)::uuid, b.number, b.label, b.label_is_manual,
         b.x, b.y, b.width, b.depth, b.rotation, b.front_side, (ymap ->> b.booth_type_id::text)::uuid, (tmap ->> b.tier_id::text)::uuid,
         b.price_override_fils, case when b.status = 'blocked' then 'blocked'::public.booth_status else 'open'::public.booth_status end
  from public.booths b where b.floor_plan_id = src_plan.id;

  perform public.renumber_booths(plan);
  perform public.derive_booth_attributes(plan);
  return ev;
end $$;

-- ───────────────────────── Save ─────────────────────────
-- p_setup: {basics, rules, payments, form, tiers, boothTypes, addons, categories}; each group is
-- optional and replaces what is stored. Rows still used elsewhere cannot be removed.
create or replace function public.save_event_setup(p_event uuid, p_setup jsonb, p_expected_version timestamptz default null)
returns timestamptz language plpgsql security invoker set search_path = '' as $$
declare
  ev public.events;
  plan uuid;
  b jsonb := p_setup -> 'basics';
  r jsonb := p_setup -> 'rules';
  p jsonb := p_setup -> 'payments';
  f jsonb := p_setup -> 'form';
  in_use text;
  v timestamptz;
begin
  select * into ev from public.events where id = p_event for update;
  if not found or not private.is_org_member(ev.organization_id, '{owner,manager}') then
    raise exception 'Event not found, or you cannot edit it' using errcode = 'insufficient_privilege';
  end if;
  if p_expected_version is not null and ev.updated_at <> p_expected_version then
    raise exception 'This event was changed by someone else. Reload to see their changes.' using errcode = 'serialization_failure';
  end if;
  select id into plan from public.floor_plans where event_id = p_event;

  if b is not null then
    if ev.status <> 'draft' and b ? 'slug' and b ->> 'slug' is distinct from ev.slug then
      raise exception 'The link of a published event cannot change' using errcode = 'check_violation';
    end if;
    if b ? 'name' and coalesce(btrim(b ->> 'name'), '') = '' then
      raise exception 'The event needs a name' using errcode = 'invalid_parameter_value';
    end if;
    update public.events set
      name = coalesce(btrim(b ->> 'name'), name),
      slug = case when b ? 'slug' and ev.status = 'draft' then private.free_event_slug(organization_id, b ->> 'slug', id) else slug end,
      description = case when b ? 'description' then nullif(btrim(b ->> 'description'), '') else description end,
      starts_on = coalesce((b ->> 'startsOn')::date, starts_on),
      ends_on = coalesce((b ->> 'endsOn')::date, ends_on),
      daily_hours = case when b ? 'dailyHours' then b -> 'dailyHours' else daily_hours end,
      expected_visitors_per_day = case when b ? 'expectedVisitorsPerDay' then (b ->> 'expectedVisitorsPerDay')::integer else expected_visitors_per_day end,
      booking_mode = coalesce((b ->> 'bookingMode')::public.booking_mode, booking_mode),
      venue_id = case when b ? 'venueName' then private.venue_for(organization_id, b ->> 'venueName') else venue_id end
    where id = p_event;
    update public.floor_plans fp set venue_id = e.venue_id from public.events e where e.id = p_event and fp.event_id = p_event and e.venue_id is not null;
  end if;

  if r is not null then
    update public.events set
      max_choices = coalesce((r ->> 'maxChoices')::smallint, max_choices),
      max_booths_per_vendor = coalesce((r ->> 'maxBoothsPerVendor')::smallint, max_booths_per_vendor),
      show_vendor_names = coalesce((r ->> 'showVendorNames')::boolean, show_vendor_names)
    where id = p_event;
  end if;

  if p is not null then
    update public.events set
      deposit_pct = coalesce((p ->> 'depositPct')::smallint, deposit_pct),
      deposit_window_hours = coalesce((p ->> 'depositWindowHours')::integer, deposit_window_hours),
      balance_due_at = case when p ? 'balanceDueAt' then (p ->> 'balanceDueAt')::timestamptz else balance_due_at end,
      vat_enabled = coalesce((p ->> 'vatEnabled')::boolean, vat_enabled),
      vat_rate_bp = coalesce((p ->> 'vatRateBp')::integer, vat_rate_bp),
      application_deadline = case when p ? 'applicationDeadline' then (p ->> 'applicationDeadline')::timestamptz else application_deadline end,
      award_date = case when p ? 'awardDate' then (p ->> 'awardDate')::timestamptz else award_date end,
      refund_policy = case when p ? 'refundPolicy' then nullif(btrim(p ->> 'refundPolicy'), '') else refund_policy end
    where id = p_event;
  end if;

  if f is not null then
    if f ? 'questions' and (jsonb_typeof(f -> 'questions') <> 'array' or exists (
      select 1 from jsonb_array_elements(f -> 'questions') q
      where q ->> 'id' is null or coalesce(btrim(q ->> 'label'), '') = ''
         or coalesce(q ->> 'kind', '') not in ('short', 'long', 'yes_no', 'choice')
         or (q ->> 'kind' = 'choice' and jsonb_array_length(coalesce(q -> 'options', '[]')) < 2)
    )) then
      raise exception 'Every question needs a label and a type; choice questions need two options' using errcode = 'invalid_parameter_value';
    end if;
    update public.events set
      form = coalesce(f -> 'questions', form),
      required_documents = case when f ? 'requiredDocuments'
        then array(select distinct btrim(d) from jsonb_array_elements_text(f -> 'requiredDocuments') d where btrim(d) <> '')
        else required_documents end
    where id = p_event;
  end if;

  -- Tiers
  if p_setup ? 'tiers' then
    select string_agg(distinct t.name, ', ') into in_use from public.tiers t
    where t.event_id = p_event
      and t.id not in (select (e ->> 'id')::uuid from jsonb_array_elements(p_setup -> 'tiers') e)
      and exists (select 1 from public.booths x where x.tier_id = t.id);
    if in_use is not null then
      raise exception 'Booths still use the tier %. Move them to another tier first.', in_use using errcode = 'foreign_key_violation';
    end if;
    delete from public.tiers t where t.event_id = p_event
      and t.id not in (select (e ->> 'id')::uuid from jsonb_array_elements(p_setup -> 'tiers') e);
    insert into public.tiers as t (id, organization_id, event_id, name, price_fils, early_bird_price_fils, early_bird_ends_at, sort)
    select (e ->> 'id')::uuid, ev.organization_id, p_event, btrim(e ->> 'name'), (e ->> 'priceFils')::bigint,
           (e ->> 'earlyBirdPriceFils')::bigint, (e ->> 'earlyBirdEndsAt')::timestamptz, coalesce((e ->> 'sort')::smallint, 0)
    from jsonb_array_elements(p_setup -> 'tiers') e
    on conflict (id) do update set name = excluded.name, price_fils = excluded.price_fils,
      early_bird_price_fils = excluded.early_bird_price_fils, early_bird_ends_at = excluded.early_bird_ends_at, sort = excluded.sort
    where t.event_id = p_event;
  end if;

  -- Booth types
  if p_setup ? 'boothTypes' then
    select string_agg(distinct t.name, ', ') into in_use from public.booth_types t
    where t.event_id = p_event
      and t.id not in (select (e ->> 'id')::uuid from jsonb_array_elements(p_setup -> 'boothTypes') e)
      and exists (select 1 from public.booths x where x.booth_type_id = t.id);
    if in_use is not null then
      raise exception 'Booths still use the booth type %. Change them first.', in_use using errcode = 'foreign_key_violation';
    end if;
    delete from public.booth_types t where t.event_id = p_event
      and t.id not in (select (e ->> 'id')::uuid from jsonb_array_elements(p_setup -> 'boothTypes') e);
    insert into public.booth_types as t (id, organization_id, event_id, name, width_m, depth_m, inclusions, food_ready)
    select (e ->> 'id')::uuid, ev.organization_id, p_event, btrim(e ->> 'name'), (e ->> 'width')::numeric, (e ->> 'depth')::numeric,
           array(select jsonb_array_elements_text(coalesce(e -> 'inclusions', '[]'))), coalesce((e ->> 'foodReady')::boolean, false)
    from jsonb_array_elements(p_setup -> 'boothTypes') e
    on conflict (id) do update set name = excluded.name, width_m = excluded.width_m, depth_m = excluded.depth_m,
      inclusions = excluded.inclusions, food_ready = excluded.food_ready
    where t.event_id = p_event;
  end if;

  -- Add-ons
  if p_setup ? 'addons' then
    select string_agg(distinct a.name, ', ') into in_use from public.addons a
    where a.event_id = p_event
      and a.id not in (select (e ->> 'id')::uuid from jsonb_array_elements(p_setup -> 'addons') e)
      and exists (select 1 from public.application_addons x where x.addon_id = a.id);
    if in_use is not null then
      raise exception 'Vendors already asked for the add-on %. It cannot be removed.', in_use using errcode = 'foreign_key_violation';
    end if;
    delete from public.addons a where a.event_id = p_event
      and a.id not in (select (e ->> 'id')::uuid from jsonb_array_elements(p_setup -> 'addons') e);
    insert into public.addons as a (id, organization_id, event_id, name, price_fils, stock)
    select (e ->> 'id')::uuid, ev.organization_id, p_event, btrim(e ->> 'name'), (e ->> 'priceFils')::bigint, (e ->> 'stock')::integer
    from jsonb_array_elements(p_setup -> 'addons') e
    on conflict (id) do update set name = excluded.name, price_fils = excluded.price_fils, stock = excluded.stock
    where a.event_id = p_event;
  end if;

  -- Categories
  if p_setup ? 'categories' then
    delete from public.event_categories c where c.event_id = p_event
      and c.id not in (select (e ->> 'id')::uuid from jsonb_array_elements(p_setup -> 'categories') e);
    insert into public.event_categories as c (id, organization_id, event_id, category, cap, clash_rule)
    select (e ->> 'id')::uuid, ev.organization_id, p_event, btrim(e ->> 'category'), (e ->> 'cap')::integer,
           coalesce((e ->> 'clashRule')::public.clash_rule, 'warn')
    from jsonb_array_elements(p_setup -> 'categories') e
    on conflict (id) do update set category = excluded.category, cap = excluded.cap, clash_rule = excluded.clash_rule
    where c.event_id = p_event;
  end if;

  -- Suggested tiers depend on the tiers' prices.
  if p_setup ? 'tiers' and plan is not null then
    perform public.derive_booth_attributes(plan);
  end if;

  update public.events set updated_at = clock_timestamp() where id = p_event returning updated_at into v;
  return v;
end $$;

-- Give every booth without a tier its suggested tier. Returns how many booths changed.
create or replace function public.apply_suggested_tiers(p_event uuid)
returns integer language plpgsql security invoker set search_path = '' as $$
declare n integer;
begin
  if not private.is_org_member(private.event_org(p_event), '{owner,manager}') then
    raise exception 'Event not found, or you cannot edit it' using errcode = 'insufficient_privilege';
  end if;
  update public.booths set tier_id = suggested_tier_id
   where event_id = p_event and tier_id is null and suggested_tier_id is not null and price_override_fils is null;
  get diagnostics n = row_count;
  return n;
end $$;

-- ───────────────────────── Publish ─────────────────────────
-- What stops the event from taking bookings. Codes are translated in the app (setup.problems.*).
create or replace function public.event_publish_problems(p_event uuid)
returns table (code text, n integer) language sql stable security invoker set search_path = '' as $$
  with e as (select * from public.events where id = p_event),
       fp as (select id from public.floor_plans where event_id = p_event),
       bs as (select * from public.booths where event_id = p_event)
  select 'no_booths', 0 where not exists (select 1 from bs)
  union all
  select 'no_tiers', 0 where not exists (select 1 from public.tiers where event_id = p_event)
  union all
  select 'unpriced_booths', count(*)::integer from bs where tier_id is null and price_override_fils is null and status <> 'blocked'
    having count(*) > 0
  union all
  select 'starts_in_past', 0 from e where starts_on < (now() at time zone 'Asia/Bahrain')::date
  union all
  select 'no_deadline', 0 from e where application_deadline is null and booking_mode <> 'instant'
  union all
  select 'deadline_after_start', 0 from e where application_deadline >= (starts_on::timestamp at time zone 'Asia/Bahrain')
  union all
  select 'award_before_deadline', 0 from e where award_date < application_deadline
  union all
  select 'balance_after_start', 0 from e where balance_due_at > (starts_on::timestamp at time zone 'Asia/Bahrain')
  union all
  select 'no_refund_policy', 0 from e where coalesce(btrim(refund_policy), '') = ''
  union all
  select 'no_floor_plan', 0 where not exists (select 1 from fp)
$$;

-- Open the event for bookings and lock the booth numbers. Safe to call again.
create or replace function public.publish_event(p_event uuid)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  ev public.events;
  problems text;
  plan uuid;
begin
  select * into ev from public.events where id = p_event for update;
  if not found or not private.is_org_member(ev.organization_id, '{owner,manager}') then
    raise exception 'Event not found, or you cannot publish it' using errcode = 'insufficient_privilege';
  end if;
  if ev.status = 'draft' then
    select string_agg(code, ', ') into problems from public.event_publish_problems(p_event);
    if problems is not null then
      raise exception 'This event is not ready to publish: %', problems using errcode = 'check_violation';
    end if;
  end if;
  select id into plan from public.floor_plans where event_id = p_event;
  perform public.lock_booth_numbers(plan);
  update public.events set
    status = case when status = 'draft' then 'open'::public.event_status else status end,
    published_at = coalesce(published_at, now()),
    invite_token = case when booking_mode = 'invite_only' then coalesce(invite_token, replace(gen_random_uuid()::text, '-', '')) else invite_token end
  where id = p_event
  returning * into ev;
  return jsonb_build_object('publishedAt', ev.published_at, 'version', ev.updated_at, 'slug', ev.slug, 'inviteToken', ev.invite_token, 'status', ev.status);
end $$;

revoke execute on function private.venue_for(uuid, text) from public, anon;
revoke execute on function private.free_event_slug(uuid, text, uuid) from public, anon;
grant execute on function private.venue_for(uuid, text) to authenticated;
grant execute on function private.free_event_slug(uuid, text, uuid) to authenticated;

revoke execute on function public.create_event(uuid, jsonb, uuid) from public, anon;
revoke execute on function public.save_event_setup(uuid, jsonb, timestamptz) from public, anon;
revoke execute on function public.apply_suggested_tiers(uuid) from public, anon;
revoke execute on function public.event_publish_problems(uuid) from public, anon;
revoke execute on function public.publish_event(uuid) from public, anon;
grant execute on function public.create_event(uuid, jsonb, uuid) to authenticated;
grant execute on function public.save_event_setup(uuid, jsonb, timestamptz) to authenticated;
grant execute on function public.apply_suggested_tiers(uuid) to authenticated;
grant execute on function public.event_publish_problems(uuid) to authenticated;
grant execute on function public.publish_event(uuid) to authenticated;

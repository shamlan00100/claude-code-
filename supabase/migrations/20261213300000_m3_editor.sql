-- M3: floor plan editor.
-- The editor saves a whole layout in one call (save_floor_plan), so a plan is never half
-- saved. The database renumbers booths until numbers are locked on publish, and derives
-- corner / neighbours / open sides / distances / footfall / suggested tier itself.

-- ───────────────────────── Columns ─────────────────────────
-- A venue drawing traced under the plan: {"path": "<org>/<plan>/<file>", "pxPerMetre": 41.2,
-- "x": 0, "y": 0, "opacity": 0.5, "naturalWidth": 2400, "naturalHeight": 1700}. x/y in metres.
alter table public.floor_plans add column background jsonb
  check (background is null or (jsonb_typeof(background) = 'object' and background ? 'path' and background ? 'pxPerMetre'));
-- Optimistic concurrency: the editor sends the version it loaded; a stale save is refused.
alter table public.floor_plans add column updated_at timestamptz not null default now();
-- 0..1 busy-ness in front of the booth, from the walking field the app computes
-- (src/features/floor-plan/layout/footfall.ts). Ranked into footfall bands here.
alter table public.booths add column footfall_score real check (footfall_score between 0 and 1);

-- ───────────────────────── Numbering ─────────────────────────
-- Booths of a section are numbered row by row. A section whose booths mostly face east or
-- west runs in columns instead. ltr: left to right (top to bottom for columns);
-- rtl: the reverse; snake: alternate rows. Same rules as src/features/floor-plan/editor/numbering.ts.
create or replace function public.renumber_booths(p_plan uuid)
returns integer language plpgsql security invoker set search_path = '' as $$
declare
  n integer := 0;
begin
  if (select numbers_locked from public.floor_plans where id = p_plan) then
    return 0; -- numbers never change after publish
  end if;

  -- Labels are unique per plan: clear them first so a swap cannot collide.
  update public.booths set label = '~' || id::text
    where floor_plan_id = p_plan and section_id is not null and not label_is_manual;

  with sec as (
    select s.id, s.letter, s.start_number, s.numbering_direction as dir, s.prefix_style,
           (select count(*) filter (where b.front_side in ('e', 'w')) > count(*) filter (where b.front_side in ('n', 's'))
              from public.booths b where b.section_id = s.id) as columns
    from public.sections s where s.floor_plan_id = p_plan
  ), keyed as (
    select b.id, b.label_is_manual, sec.letter, sec.start_number, sec.dir, sec.prefix_style,
           round(case when sec.columns then b.x else b.y end, 1) as line,
           round(case when sec.columns then b.y else b.x end, 1) as along,
           sec.id as section_id
    from public.booths b join sec on sec.id = b.section_id
  ), ranked as (
    select k.*, dense_rank() over (partition by k.section_id order by k.line) as line_no
    from keyed k
  ), ordered as (
    select r.*, row_number() over (
             partition by r.section_id
             order by r.line,
                      case when r.dir = 'ltr' or (r.dir = 'snake' and r.line_no % 2 = 1) then r.along end asc,
                      case when r.dir = 'rtl' or (r.dir = 'snake' and r.line_no % 2 = 0) then r.along end desc
           ) as rn
    from ranked r
  )
  update public.booths b
     set number = o.start_number + o.rn - 1,
         label = case when o.label_is_manual then b.label
                      else private.format_booth_label(o.letter, (o.start_number + o.rn - 1)::integer, o.prefix_style) end
    from ordered o
   where b.id = o.id;
  get diagnostics n = row_count;
  return n;
end $$;

-- ───────────────────────── Derived attributes ─────────────────────────
-- Same rules as deriveAttributes() in src/features/floor-plan/layout/engine.ts.
create or replace function public.derive_booth_attributes(p_plan uuid)
returns integer language plpgsql security invoker set search_path = '' as $$
declare
  n integer := 0;
  scored integer;
  total integer;
  hi_cut real;
  mid_cut real;
  ev uuid;
  tier_ids uuid[];
begin
  select event_id into ev from public.floor_plans where id = p_plan;
  select count(*), count(footfall_score) into total, scored from public.booths where floor_plan_id = p_plan;
  if total = 0 then
    return 0;
  end if;

  -- Thirds of the walking-field score, highest first (ties share the band).
  if scored = total then
    select footfall_score into hi_cut from public.booths where floor_plan_id = p_plan
      order by footfall_score desc offset floor(total * (1.0 / 3 - 1e-9)) limit 1;
    select footfall_score into mid_cut from public.booths where floor_plan_id = p_plan
      order by footfall_score desc offset floor(total * (2.0 / 3 - 1e-9)) limit 1;
  end if;

  -- Tiers by price, most expensive first: prime → first, corner → middle, standard → last.
  if ev is not null then
    select array_agg(id order by price_fils desc, sort) into tier_ids from public.tiers where event_id = ev;
  end if;

  with b as (
    select id, x::float8 as x, y::float8 as y, width::float8 as w, depth::float8 as d, front_side as front, footfall_score
    from public.booths where floor_plan_id = p_plan
  ), touch as (
    select a.id, o.id as other,
           case when abs(o.x + o.w - a.x) < 0.01 then 'w'
                when abs(a.x + a.w - o.x) < 0.01 then 'e'
                when abs(o.y + o.d - a.y) < 0.01 then 'n'
                else 's' end as side
    from b a join b o on o.id <> a.id
    where ((abs(a.x + a.w - o.x) < 0.01 or abs(o.x + o.w - a.x) < 0.01)
            and least(a.y + a.d, o.y + o.d) - greatest(a.y, o.y) > 0.1)
       or ((abs(a.y + a.d - o.y) < 0.01 or abs(o.y + o.d - a.y) < 0.01)
            and least(a.x + a.w, o.x + o.w) - greatest(a.x, o.x) > 0.1)
  ), cover as (
    select b.id,
           coalesce(array_agg(t.other order by t.other) filter (where t.other is not null), '{}') as neighbours,
           coalesce(array_agg(distinct t.side) filter (where t.side is not null), '{}') as sides
    from b left join touch t on t.id = b.id
    group by b.id
  ), dist as (
    select b.id, coalesce(jsonb_object_agg(k.kind, k.m) filter (where k.kind is not null), '{}') as distances
    from b left join lateral (
      select l.kind::text as kind,
             round(min(abs((b.x + b.w / 2) - (l.x + l.width / 2)) + abs((b.y + b.d / 2) - (l.y + l.depth / 2)))::numeric)::integer as m
      from public.landmarks l
      where l.floor_plan_id = p_plan and l.kind in ('entrance', 'stage', 'food_court', 'info_desk', 'lounge')
      group by l.kind
    ) k on true
    group by b.id
  ), ent as (
    select d.id, (d.distances ->> 'entrance')::float8 as e from dist d
  ), span as (
    select min(e) as lo, max(e) as hi from ent
  ), calc as (
    select b.id, c.neighbours, d.distances,
           4 - cardinality(c.sides) as open_sides,
           exists (
             select 1 from unnest(array['n', 'e', 's', 'w']) s(side)
             where s.side <> b.front::text
               and s.side <> case b.front when 'n' then 's' when 's' then 'n' when 'e' then 'w' else 'e' end
               and not (s.side = any (c.sides))
           ) as is_corner,
           case
             when hi_cut is not null then
               case when b.footfall_score >= hi_cut then 'high' when b.footfall_score >= mid_cut then 'medium' else 'low' end
             else
               case when en.e is null or sp.hi = sp.lo then 'medium'
                    when (en.e - sp.lo) / (sp.hi - sp.lo) < 0.34 then 'high'
                    when (en.e - sp.lo) / (sp.hi - sp.lo) < 0.67 then 'medium'
                    else 'low' end
           end::public.footfall as footfall
    from b
    join cover c on c.id = b.id
    join dist d on d.id = b.id
    join ent en on en.id = b.id
    cross join span sp
  )
  update public.booths t
     set neighbour_ids = c.neighbours,
         open_sides = c.open_sides,
         is_corner = c.is_corner,
         distances_m = c.distances,
         footfall = c.footfall,
         suggested_tier_id = case
           when tier_ids is null or cardinality(tier_ids) = 0 then null
           when c.footfall = 'high' and c.is_corner then tier_ids[1]
           when c.is_corner then tier_ids[greatest(1, ceil(cardinality(tier_ids) / 2.0)::integer)]
           else tier_ids[cardinality(tier_ids)]
         end
    from calc c
   where t.id = c.id;
  get diagnostics n = row_count;
  return n;
end $$;

-- ───────────────────────── Save a whole layout ─────────────────────────
-- p_layout: {
--   "width": 48, "depth": 34, "approximate": false, "background": {...} | null,
--   "sections":  [{"id","letter","name","numbering_direction","start_number","prefix_style"}],
--   "zones":     [{"id","name","purpose","categories","x","y","width","depth","sort"}],
--   "landmarks": [{"kind","label","x","y","width","depth"}],
--   "booths":    [{"id","section_id","zone_id","x","y","width","depth","front","blocked",
--                  "label","label_is_manual","booth_type_id","tier_id","footfall_score"}]
-- }
-- Ids are made by the app (uuid), so new booths can point at new sections in one call.
-- Runs with the caller's rights: RLS decides who may write (owners and managers).
create or replace function public.save_floor_plan(p_plan uuid, p_layout jsonb, p_expected_version timestamptz default null)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  fp public.floor_plans;
  booked text;
  missing text;
begin
  if jsonb_typeof(p_layout -> 'booths') is distinct from 'array'
     or jsonb_typeof(p_layout -> 'sections') is distinct from 'array'
     or jsonb_typeof(p_layout -> 'zones') is distinct from 'array'
     or jsonb_typeof(p_layout -> 'landmarks') is distinct from 'array' then
    raise exception 'Layout needs booths, sections, zones and landmarks lists' using errcode = 'invalid_parameter_value';
  end if;
  if exists (select 1 from jsonb_array_elements(p_layout -> 'booths') e where e ->> 'id' is null)
     or exists (select 1 from jsonb_array_elements(p_layout -> 'sections') e where e ->> 'id' is null)
     or exists (select 1 from jsonb_array_elements(p_layout -> 'zones') e where e ->> 'id' is null) then
    raise exception 'Every booth, section and zone needs an id' using errcode = 'invalid_parameter_value';
  end if;

  select * into fp from public.floor_plans where id = p_plan for update;
  if not found or not private.is_org_member(fp.organization_id, '{owner,manager}') then
    raise exception 'Floor plan not found, or you cannot edit it' using errcode = 'insufficient_privilege';
  end if;
  if p_expected_version is not null and fp.updated_at <> p_expected_version then
    raise exception 'This plan was changed by someone else. Reload to see their changes.' using errcode = 'serialization_failure';
  end if;

  update public.floor_plans set
    width_m = coalesce((p_layout ->> 'width')::numeric, width_m),
    depth_m = coalesce((p_layout ->> 'depth')::numeric, depth_m),
    is_approximate = coalesce((p_layout ->> 'approximate')::boolean, is_approximate),
    background = case when p_layout ? 'background' then nullif(p_layout -> 'background', 'null'::jsonb) else background end,
    updated_at = clock_timestamp()
  where id = p_plan;

  -- Booths with requests or an award are never removed by a save.
  select string_agg(b.label, ', ' order by b.label) into booked
  from public.booths b
  where b.floor_plan_id = p_plan
    and b.id not in (select (e ->> 'id')::uuid from jsonb_array_elements(p_layout -> 'booths') e)
    and (exists (select 1 from public.application_choices c where c.booth_id = b.id)
         or exists (select 1 from public.awards w where w.booth_id = b.id and w.status in ('pending_payment', 'confirmed')));
  if booked is not null then
    raise exception 'Booths % have requests or an award and cannot be removed', booked using errcode = 'check_violation';
  end if;
  delete from public.booths
   where floor_plan_id = p_plan
     and id not in (select (e ->> 'id')::uuid from jsonb_array_elements(p_layout -> 'booths') e);

  -- Sections: free letters that are changing, then upsert, then drop the unused.
  update public.sections s set letter = '~' || s.id::text
    from jsonb_array_elements(p_layout -> 'sections') e
   where s.floor_plan_id = p_plan and s.id = (e ->> 'id')::uuid and s.letter <> e ->> 'letter';
  insert into public.sections as s (id, organization_id, floor_plan_id, letter, name, numbering_direction, start_number, prefix_style, next_number)
  select (e ->> 'id')::uuid, fp.organization_id, p_plan, e ->> 'letter', nullif(e ->> 'name', ''),
         coalesce((e ->> 'numbering_direction')::public.numbering_direction, 'ltr'),
         coalesce((e ->> 'start_number')::integer, 1),
         coalesce((e ->> 'prefix_style')::public.prefix_style, 'letter_number'),
         coalesce((e ->> 'start_number')::integer, 1)
  from jsonb_array_elements(p_layout -> 'sections') e
  on conflict (id) do update set
    letter = excluded.letter, name = excluded.name,
    numbering_direction = excluded.numbering_direction,
    start_number = excluded.start_number, prefix_style = excluded.prefix_style
  where s.floor_plan_id = p_plan;

  insert into public.zones as z (id, organization_id, floor_plan_id, name, purpose, categories, placement, x, y, width, depth, sort)
  select (e ->> 'id')::uuid, fp.organization_id, p_plan, e ->> 'name',
         coalesce((e ->> 'purpose')::public.zone_purpose, 'vendors'),
         coalesce(array(select jsonb_array_elements_text(e -> 'categories')), '{}'),
         e ->> 'placement',
         (e ->> 'x')::numeric, (e ->> 'y')::numeric, (e ->> 'width')::numeric, (e ->> 'depth')::numeric,
         coalesce((e ->> 'sort')::smallint, 0)
  from jsonb_array_elements(p_layout -> 'zones') e
  on conflict (id) do update set
    name = excluded.name, purpose = excluded.purpose, categories = excluded.categories,
    x = excluded.x, y = excluded.y, width = excluded.width, depth = excluded.depth, sort = excluded.sort
  where z.floor_plan_id = p_plan;

  -- Booths: update in place (keeps awards, requests and locked numbers), insert the new.
  update public.booths b set
    x = (e ->> 'x')::numeric, y = (e ->> 'y')::numeric,
    width = (e ->> 'width')::numeric, depth = (e ->> 'depth')::numeric,
    front_side = (e ->> 'front')::public.side,
    section_id = case when fp.numbers_locked then b.section_id else (e ->> 'section_id')::uuid end,
    zone_id = (e ->> 'zone_id')::uuid,
    booth_type_id = (e ->> 'booth_type_id')::uuid,
    tier_id = (e ->> 'tier_id')::uuid,
    status = case
      when b.status in ('held', 'awarded') then b.status
      when (e ->> 'blocked')::boolean then 'blocked'::public.booth_status
      else 'open'::public.booth_status end,
    label_is_manual = case when fp.numbers_locked then b.label_is_manual else coalesce((e ->> 'label_is_manual')::boolean, false) end,
    label = case when fp.numbers_locked or not coalesce((e ->> 'label_is_manual')::boolean, false) then b.label else e ->> 'label' end,
    footfall_score = (e ->> 'footfall_score')::real
  from jsonb_array_elements(p_layout -> 'booths') e
  where b.floor_plan_id = p_plan and b.id = (e ->> 'id')::uuid;

  if fp.numbers_locked then
    select string_agg(coalesce(e ->> 'label', '?'), ', ') into missing
    from jsonb_array_elements(p_layout -> 'booths') e
    where (e ->> 'section_id') is null
      and not exists (select 1 from public.booths b where b.id = (e ->> 'id')::uuid);
    if missing is not null then
      raise exception 'New booths need a section once numbers are locked' using errcode = 'check_violation';
    end if;
  end if;

  insert into public.booths (id, organization_id, floor_plan_id, event_id, section_id, zone_id, label, label_is_manual,
                             x, y, width, depth, front_side, booth_type_id, tier_id, status, footfall_score)
  select (e ->> 'id')::uuid, fp.organization_id, p_plan, fp.event_id, (e ->> 'section_id')::uuid, (e ->> 'zone_id')::uuid,
         case when coalesce((e ->> 'label_is_manual')::boolean, false) then e ->> 'label' else '~' || (e ->> 'id') end,
         coalesce((e ->> 'label_is_manual')::boolean, false),
         (e ->> 'x')::numeric, (e ->> 'y')::numeric, (e ->> 'width')::numeric, (e ->> 'depth')::numeric,
         (e ->> 'front')::public.side, (e ->> 'booth_type_id')::uuid, (e ->> 'tier_id')::uuid,
         case when (e ->> 'blocked')::boolean then 'blocked'::public.booth_status else 'open'::public.booth_status end,
         (e ->> 'footfall_score')::real
  from jsonb_array_elements(p_layout -> 'booths') e
  where not exists (select 1 from public.booths b where b.id = (e ->> 'id')::uuid);

  delete from public.sections s
   where s.floor_plan_id = p_plan
     and s.id not in (select (e ->> 'id')::uuid from jsonb_array_elements(p_layout -> 'sections') e)
     and not exists (select 1 from public.booths b where b.section_id = s.id);
  delete from public.zones z
   where z.floor_plan_id = p_plan
     and z.id not in (select (e ->> 'id')::uuid from jsonb_array_elements(p_layout -> 'zones') e);

  delete from public.landmarks where floor_plan_id = p_plan;
  insert into public.landmarks (organization_id, floor_plan_id, kind, label, x, y, width, depth)
  select fp.organization_id, p_plan, (e ->> 'kind')::public.landmark_kind, nullif(e ->> 'label', ''),
         (e ->> 'x')::numeric, (e ->> 'y')::numeric,
         coalesce((e ->> 'width')::numeric, 0), coalesce((e ->> 'depth')::numeric, 0)
  from jsonb_array_elements(p_layout -> 'landmarks') e;

  perform public.renumber_booths(p_plan);
  perform public.derive_booth_attributes(p_plan);

  return jsonb_build_object(
    'version', (select updated_at from public.floor_plans where id = p_plan),
    'labels', (select coalesce(jsonb_object_agg(id, label), '{}') from public.booths where floor_plan_id = p_plan)
  );
end $$;

-- Publish the layout: booth numbers are fixed from here on (see M1 lock triggers).
create or replace function public.lock_booth_numbers(p_plan uuid)
returns timestamptz language plpgsql security invoker set search_path = '' as $$
declare v timestamptz;
begin
  update public.floor_plans
     set numbers_locked = true, published_at = coalesce(published_at, now()), updated_at = clock_timestamp()
   where id = p_plan and private.is_org_member(organization_id, '{owner,manager}')
  returning updated_at into v;
  if v is null then
    raise exception 'Floor plan not found, or you cannot edit it' using errcode = 'insufficient_privilege';
  end if;
  return v;
end $$;

revoke execute on function public.renumber_booths(uuid) from public, anon;
revoke execute on function public.derive_booth_attributes(uuid) from public, anon;
revoke execute on function public.save_floor_plan(uuid, jsonb, timestamptz) from public, anon;
revoke execute on function public.lock_booth_numbers(uuid) from public, anon;
grant execute on function public.renumber_booths(uuid) to authenticated;
grant execute on function public.derive_booth_attributes(uuid) to authenticated;
grant execute on function public.save_floor_plan(uuid, jsonb, timestamptz) to authenticated;
grant execute on function public.lock_booth_numbers(uuid) to authenticated;

-- ───────────────────────── Venue drawings (Storage) ─────────────────────────
-- Private bucket; objects live under "<organization_id>/…". Members read, owners and managers write.
create or replace function private.uuid_or_null(t text)
returns uuid language plpgsql immutable set search_path = '' as $$
begin
  return t::uuid;
exception when invalid_text_representation then
  return null;
end $$;

insert into storage.buckets (id, name, public) values ('venue-plans', 'venue-plans', false)
on conflict (id) do nothing;

create policy "members read venue plans" on storage.objects for select to authenticated
  using (bucket_id = 'venue-plans' and private.is_org_member(private.uuid_or_null((storage.foldername(name))[1])));
create policy "managers upload venue plans" on storage.objects for insert to authenticated
  with check (bucket_id = 'venue-plans' and private.is_org_member(private.uuid_or_null((storage.foldername(name))[1]), '{owner,manager}'));
create policy "managers replace venue plans" on storage.objects for update to authenticated
  using (bucket_id = 'venue-plans' and private.is_org_member(private.uuid_or_null((storage.foldername(name))[1]), '{owner,manager}'));
create policy "managers delete venue plans" on storage.objects for delete to authenticated
  using (bucket_id = 'venue-plans' and private.is_org_member(private.uuid_or_null((storage.foldername(name))[1]), '{owner,manager}'));

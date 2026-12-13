-- M9: the 3D booth designer.
--
-- A vendor keeps one design per booth (booth_designs.config, JSON validated with zod in the
-- app, schemaVersion 1). Saving is a plain update through RLS, guarded here:
-- * the config must look like a design (object, numeric schemaVersion, at most 60 modules,
--   at most 32 KB);
-- * the booth must belong to a published event, and fixes event_id; it can't change later;
-- * version counts saves (the app updates "where version = what I loaded", so a save from
--   another tab is refused instead of overwritten); created_at and the owner are fixed.

-- Designs saved before M9 used a draft format: carry their preset over into a valid v1 config.
update public.booth_designs
set config = jsonb_build_object(
  'schemaVersion', 1,
  'preset', coalesce(config ->> 'preset', 'blank'),
  'walls', coalesce(config ->> 'walls', 'white-plaster'),
  'floor', coalesce(config ->> 'floor', 'concrete'),
  'accent', 'oak',
  'mood', coalesce(config ->> 'lighting', 'warm-gallery'),
  'logo', jsonb_build_object('fascia', true, 'backWall', false),
  'modules', '[]'::jsonb)
where jsonb_typeof(config -> 'schemaVersion') is distinct from 'number';

alter table public.booth_designs
  add constraint booth_designs_config_shape check (coalesce(
    jsonb_typeof(config) = 'object'
    and jsonb_typeof(config -> 'schemaVersion') = 'number'
    and jsonb_typeof(config -> 'modules') = 'array'
    and jsonb_array_length(config -> 'modules') <= 60
    and octet_length(config::text) <= 32768, false)),
  add constraint booth_designs_name_length check (char_length(btrim(name)) between 1 and 80);

-- One design per vendor and booth: the designer opens it, edits it, saves it.
create unique index booth_designs_one_per_booth on public.booth_designs (vendor_id, booth_id) where booth_id is not null;

create or replace function private.booth_designs_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  ev uuid;
  st public.event_status;
begin
  if tg_op = 'UPDATE' then
    if new.vendor_id <> old.vendor_id then
      perform private.refuse('forbidden', 'A design stays with the vendor who made it');
    end if;
    if new.booth_id is distinct from old.booth_id then
      perform private.refuse('booth_fixed', 'A design stays with its booth; start a new one for another booth');
    end if;
    new.created_at := old.created_at;
    new.event_id := old.event_id;
    new.version := old.version + 1;
    new.updated_at := now();
    return new;
  end if;

  new.version := 1;
  new.created_at := now();
  new.updated_at := now();
  if new.booth_id is not null then
    select b.event_id, e.status into ev, st
    from public.booths b join public.events e on e.id = b.event_id where b.id = new.booth_id;
    if ev is null or st not in ('open', 'closed', 'live') then
      perform private.refuse('event_not_open', 'Designs are for booths of published events');
    end if;
    new.event_id := ev;
  end if;
  return new;
end $$;

create trigger booth_designs_guard before insert or update on public.booth_designs
  for each row execute function private.booth_designs_guard();

revoke all on function private.booth_designs_guard() from public, anon, authenticated;

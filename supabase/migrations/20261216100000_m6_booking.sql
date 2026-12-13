-- M6 — Vendor booking.
-- Vendors no longer write applications, choices or add-ons directly: every change goes through
-- the functions below, which check the event's rules (deadline, max choices, booth state, holds,
-- clash rules, add-on stock, the event's questions and required documents) in one place.
-- Reading is unchanged (the M1 select policies stay).

drop policy if exists "vendors create applications" on public.applications;
drop policy if exists "vendors edit open applications" on public.applications;
drop policy if exists "vendors delete drafts" on public.applications;
drop policy if exists "vendors add choices" on public.application_choices;
drop policy if exists "vendors change choices" on public.application_choices;
drop policy if exists "vendors remove choices" on public.application_choices;
drop policy if exists "vendors add addons" on public.application_addons;
drop policy if exists "vendors change addons" on public.application_addons;
drop policy if exists "vendors remove addons" on public.application_addons;

alter table public.applications add column withdrawn_at timestamptz;

create or replace function private.my_vendor_id()
returns uuid language sql stable security definer set search_path = '' as $$
  select id from public.vendors where owner_user_id = (select auth.uid())
$$;

-- Raise a booking refusal the app can translate: message for people, detail = code.
create or replace function private.refuse(code text, msg text, errcode text default 'check_violation')
returns void language plpgsql as $$
begin
  if errcode = 'serialization_failure' then
    raise exception using message = msg, detail = code, errcode = 'serialization_failure';
  end if;
  raise exception using message = msg, detail = code, errcode = 'check_violation';
end $$;

-- A booth's list price: its own override, else its tier's price.
create or replace function private.booth_price(b uuid)
returns bigint language sql stable security definer set search_path = '' as $$
  select coalesce(bo.price_override_fils, t.price_fils)
  from public.booths bo left join public.tiers t on t.id = bo.tier_id
  where bo.id = b
$$;

-- Missing or invalid answers to the event's questions, as a list of question ids.
create or replace function private.answer_problems(form jsonb, answers jsonb)
returns text[] language sql immutable set search_path = '' as $$
  select coalesce(array_agg(q ->> 'id'), '{}')
  from jsonb_array_elements(form) q
  where case
    when not (answers ? (q ->> 'id')) or answers -> (q ->> 'id') in ('null'::jsonb, '""'::jsonb)
      then coalesce((q ->> 'required')::boolean, false)
    when q ->> 'kind' = 'yes_no' then jsonb_typeof(answers -> (q ->> 'id')) <> 'boolean'
    when q ->> 'kind' = 'choice' then
      jsonb_typeof(answers -> (q ->> 'id')) <> 'string'
      or not coalesce(q -> 'options', '[]') ? (answers ->> (q ->> 'id'))
    when q ->> 'kind' = 'long' then
      jsonb_typeof(answers -> (q ->> 'id')) <> 'string' or length(answers ->> (q ->> 'id')) > 2000
    else jsonb_typeof(answers -> (q ->> 'id')) <> 'string' or length(answers ->> (q ->> 'id')) > 200
  end
$$;

-- Required document types the vendor lacks, or holds only expiring before the event starts.
create or replace function private.missing_documents(v uuid, e uuid)
returns text[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(d), '{}')
  from public.events ev, unnest(ev.required_documents) d
  where ev.id = e
    and not exists (
      select 1 from public.vendor_documents vd
      where vd.vendor_id = v and vd.doc_type = d and (vd.expires_on is null or vd.expires_on >= ev.starts_on)
    )
$$;

-- Submit (or update) the signed-in vendor's request for an event.
--   p_choices: booth ids, most wanted first. p_addons: [{"addonId": uuid, "quantity": int}].
--   p_answers: {"<question id>": value}. p_expected_version: the updated_at the app last saw.
create or replace function public.submit_application(
  p_event uuid,
  p_choices uuid[],
  p_addons jsonb default '[]',
  p_answers jsonb default '{}',
  p_expected_version timestamptz default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := private.my_vendor_id();
  my_category text;
  ev public.events;
  app public.applications;
  n int := coalesce(cardinality(p_choices), 0);
  b record;
  i int;
  a jsonb;
  ad public.addons;
  qty int;
  problems text[];
begin
  if me is null then perform private.refuse('no_profile', 'Create your vendor profile first'); end if;
  select category into my_category from public.vendors where id = me;

  select * into ev from public.events where id = p_event;
  if not found or not private.event_visible(p_event) then
    perform private.refuse('not_open', 'This event is not taking requests');
  end if;
  if ev.status <> 'open' then perform private.refuse('not_open', 'This event is not taking requests'); end if;
  if ev.application_deadline is not null and now() > ev.application_deadline then
    perform private.refuse('deadline_passed', 'The deadline for requests has passed');
  end if;

  select * into app from public.applications where event_id = p_event and vendor_id = me for update;
  if found then
    if app.status not in ('draft', 'submitted', 'withdrawn') then
      perform private.refuse('decided', 'This request has already been decided');
    end if;
    if p_expected_version is not null and app.status = 'submitted'
       and date_trunc('milliseconds', app.updated_at) <> date_trunc('milliseconds', p_expected_version) then
      perform private.refuse('stale', 'This request changed on another device. Reload and try again', 'serialization_failure');
    end if;
  end if;

  -- Choices
  if n = 0 then perform private.refuse('no_choices', 'Choose at least one booth'); end if;
  if n > ev.max_choices then perform private.refuse('too_many', format('Choose up to %s booths', ev.max_choices)); end if;
  if (select count(distinct c) from unnest(p_choices) c) <> n then
    perform private.refuse('duplicate', 'Each booth can be chosen once');
  end if;
  if ev.booking_mode = 'instant' and n <> 1 then
    perform private.refuse('instant_one', 'Choose one booth for this event');
  end if;

  for i in 1 .. n loop
    select bo.* into b from public.booths bo where bo.id = p_choices[i] and bo.event_id = p_event for update;
    if not found then perform private.refuse('booth_taken', 'That booth is not part of this event'); end if;
    if b.status in ('awarded', 'blocked') then
      perform private.refuse('booth_taken', format('Booth %s is no longer available', b.label));
    end if;
    if coalesce(b.held_by_vendor_id <> me and b.held_until > now(), false) then
      perform private.refuse('booth_held', format('Booth %s is being booked by someone else', b.label));
    end if;
    if private.booth_price(b.id) is null then
      perform private.refuse('booth_unpriced', format('Booth %s has no price yet', b.label));
    end if;
    if ev.booking_mode = 'instant' and not coalesce(b.held_by_vendor_id = me and b.held_until > now(), false) then
      perform private.refuse('hold_expired', 'Your hold on this booth ran out. Hold it again to continue');
    end if;
    if exists (
      select 1
      from public.event_categories ec
      join public.awards w on w.event_id = p_event and w.status in ('pending_payment', 'confirmed') and w.booth_id = any (b.neighbour_ids)
      join public.applications wa on wa.id = w.application_id
      join public.vendors wv on wv.id = wa.vendor_id
      where ec.event_id = p_event and ec.category = my_category and ec.clash_rule = 'block'
        and wv.category = my_category and wv.id <> me
    ) then
      perform private.refuse('clash_blocked', format('Booth %s is next to a vendor in the same category', b.label));
    end if;
  end loop;

  -- Add-ons
  if jsonb_typeof(coalesce(p_addons, '[]')) <> 'array' then perform private.refuse('addon_invalid', 'Add-ons are not valid'); end if;
  if (select count(*) from jsonb_array_elements(coalesce(p_addons, '[]'))) <>
     (select count(distinct x ->> 'addonId') from jsonb_array_elements(coalesce(p_addons, '[]')) x) then
    perform private.refuse('addon_invalid', 'Each add-on can be listed once');
  end if;
  for a in select * from jsonb_array_elements(coalesce(p_addons, '[]')) loop
    select * into ad from public.addons where id = (a ->> 'addonId')::uuid and event_id = p_event;
    if not found then perform private.refuse('addon_invalid', 'That add-on is not offered at this event'); end if;
    qty := coalesce((a ->> 'quantity')::int, 1);
    if qty < 1 or qty > 20 then perform private.refuse('addon_invalid', 'Add-on quantity must be 1 to 20'); end if;
    if ad.stock is not null and ad.stock_used + qty > ad.stock then
      perform private.refuse('addon_sold_out', format('%s is sold out', ad.name));
    end if;
  end loop;

  -- Questions and documents
  if jsonb_typeof(coalesce(p_answers, '{}')) <> 'object' then perform private.refuse('answers_missing', 'Answers are not valid'); end if;
  problems := private.answer_problems(ev.form, coalesce(p_answers, '{}'));
  if cardinality(problems) > 0 then
    raise exception using message = 'Answer the required questions', detail = 'answers_missing',
      hint = array_to_string(problems, ','), errcode = 'check_violation';
  end if;
  problems := private.missing_documents(me, p_event);
  if cardinality(problems) > 0 then
    raise exception using message = 'Upload the required documents', detail = 'documents_missing',
      hint = array_to_string(problems, ','), errcode = 'check_violation';
  end if;

  -- Write
  -- Only keys that are questions of this event are stored.
  p_answers := coalesce((select jsonb_object_agg(k, v) from jsonb_each(coalesce(p_answers, '{}')) as x(k, v)
                         where exists (select 1 from jsonb_array_elements(ev.form) q where q ->> 'id' = k)), '{}');
  if app.id is null then
    insert into public.applications (organization_id, event_id, vendor_id, status, answers, submitted_at)
    values (ev.organization_id, p_event, me, 'submitted', p_answers, now())
    returning * into app;
  else
    update public.applications
    set status = 'submitted', answers = p_answers, submitted_at = coalesce(submitted_at, now()),
        withdrawn_at = null, updated_at = clock_timestamp()
    where id = app.id returning * into app;
  end if;

  delete from public.application_choices where application_id = app.id;
  insert into public.application_choices (application_id, booth_id, rank)
  select app.id, c, o::smallint from unnest(p_choices) with ordinality as t(c, o);

  delete from public.application_addons where application_id = app.id;
  insert into public.application_addons (application_id, addon_id, quantity)
  select app.id, (x ->> 'addonId')::uuid, coalesce((x ->> 'quantity')::int, 1)
  from jsonb_array_elements(coalesce(p_addons, '[]')) x;

  return jsonb_build_object('applicationId', app.id, 'status', app.status,
                            'version', app.updated_at, 'submittedAt', app.submitted_at);
end $$;

-- Withdraw the signed-in vendor's request (only while it is undecided). Releases their holds.
create or replace function public.withdraw_application(p_application uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me uuid := private.my_vendor_id();
  app public.applications;
begin
  select * into app from public.applications where id = p_application and vendor_id = me for update;
  if not found then perform private.refuse('not_found', 'Request not found'); end if;
  if app.status not in ('draft', 'submitted') then
    perform private.refuse('decided', 'This request has already been decided');
  end if;
  update public.applications set status = 'withdrawn', withdrawn_at = now(), updated_at = clock_timestamp()
  where id = app.id returning * into app;
  update public.booths set status = 'open', held_until = null, held_by_vendor_id = null
  where event_id = app.event_id and held_by_vendor_id = me and status = 'held';
  return jsonb_build_object('applicationId', app.id, 'status', app.status, 'version', app.updated_at);
end $$;

-- Instant events: hold one booth for ten minutes while the vendor finishes the request.
create or replace function public.hold_booth(p_booth uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me uuid := private.my_vendor_id();
  b public.booths;
  ev public.events;
begin
  if me is null then perform private.refuse('no_profile', 'Create your vendor profile first'); end if;
  select * into b from public.booths where id = p_booth for update;
  if not found or b.event_id is null then perform private.refuse('booth_taken', 'Booth not found'); end if;
  select * into ev from public.events where id = b.event_id;
  if not private.event_visible(ev.id) or ev.status <> 'open' then
    perform private.refuse('not_open', 'This event is not taking requests');
  end if;
  if ev.booking_mode <> 'instant' then perform private.refuse('not_instant', 'This event does not hold booths'); end if;
  if ev.application_deadline is not null and now() > ev.application_deadline then
    perform private.refuse('deadline_passed', 'The deadline for requests has passed');
  end if;
  if b.status in ('awarded', 'blocked') then perform private.refuse('booth_taken', 'This booth is no longer available'); end if;
  if b.status = 'held' and coalesce(b.held_by_vendor_id <> me and b.held_until > now(), false) then
    perform private.refuse('booth_held', 'Someone else is booking this booth. Try again in a few minutes');
  end if;

  update public.booths set status = 'open', held_until = null, held_by_vendor_id = null
  where event_id = ev.id and held_by_vendor_id = me and id <> b.id and status = 'held';
  update public.booths set status = 'held', held_until = now() + interval '10 minutes', held_by_vendor_id = me
  where id = b.id returning * into b;
  return jsonb_build_object('boothId', b.id, 'heldUntil', b.held_until);
end $$;

create or replace function public.release_hold(p_booth uuid)
returns void language sql security definer set search_path = '' as $$
  update public.booths set status = 'open', held_until = null, held_by_vendor_id = null
  where id = p_booth and status = 'held' and held_by_vendor_id = private.my_vendor_id()
$$;

-- Invite-only events: the link's token creates a draft request, which makes the event visible.
create or replace function public.accept_invite(p_token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me uuid := private.my_vendor_id();
  ev public.events;
  org_slug text;
begin
  if me is null then perform private.refuse('no_profile', 'Create your vendor profile first'); end if;
  select * into ev from public.events where invite_token = p_token and status in ('open', 'closed', 'live');
  if not found or p_token is null or length(p_token) < 16 then
    perform private.refuse('invite_invalid', 'This invite link is not valid');
  end if;
  insert into public.applications (organization_id, event_id, vendor_id, status)
  values (ev.organization_id, ev.id, me, 'draft')
  on conflict (event_id, vendor_id) do nothing;
  select slug into org_slug from public.organizations where id = ev.organization_id;
  return jsonb_build_object('eventId', ev.id, 'orgSlug', org_slug, 'slug', ev.slug);
end $$;

-- Expired holds read as open everywhere.
create or replace function public.booth_holds(p_event uuid)
returns table (booth_id uuid, held_until timestamptz, mine boolean)
language sql stable security definer set search_path = '' as $$
  select id, held_until, held_by_vendor_id = private.my_vendor_id()
  from public.booths
  where event_id = p_event and status = 'held' and held_until > now()
    and (private.event_visible(p_event) or private.is_org_member(private.event_org(p_event)))
$$;

revoke all on function private.refuse(text, text, text) from public;
revoke all on function private.my_vendor_id() from public;
revoke all on function private.booth_price(uuid) from public;
revoke all on function private.answer_problems(jsonb, jsonb) from public;
revoke all on function private.missing_documents(uuid, uuid) from public;
-- Internal helpers: called only from the security-definer functions above. (Hosted projects grant
-- new functions to anon and authenticated by default, so revoke those too.)
revoke all on function private.refuse(text, text, text), private.my_vendor_id(), private.booth_price(uuid),
  private.answer_problems(jsonb, jsonb), private.missing_documents(uuid, uuid) from anon, authenticated;

revoke all on function public.submit_application(uuid, uuid[], jsonb, jsonb, timestamptz) from public, anon;
revoke all on function public.withdraw_application(uuid) from public, anon;
revoke all on function public.hold_booth(uuid) from public, anon;
revoke all on function public.release_hold(uuid) from public, anon;
revoke all on function public.accept_invite(text) from public, anon;
revoke all on function public.booth_holds(uuid) from public;
grant execute on function public.submit_application(uuid, uuid[], jsonb, jsonb, timestamptz) to authenticated;
grant execute on function public.withdraw_application(uuid) to authenticated;
grant execute on function public.hold_booth(uuid) to authenticated;
grant execute on function public.release_hold(uuid) to authenticated;
grant execute on function public.accept_invite(text) to authenticated;
grant execute on function public.booth_holds(uuid) to anon, authenticated;

-- M7 · Award desk.
-- Awarding is one database function. award_booth checks the caps, writes the award,
-- passes the booth's other requesters on to their next choice and issues the deposit
-- invoice, all in one transaction. Organizers never write awards, choices or invoices
-- directly; waitlisting and declining go through decide_application, so every
-- decision has a reason and an audit row.

-- Organizers used to waitlist or decline by updating applications directly. That
-- policy also let an awarded request be moved back, so it goes: decisions are functions.
drop policy if exists "managers decide applications" on public.applications;

-- The M6 helper had no fixed search path (security advisor warning).
alter function private.refuse(text, text, text) set search_path = '';

create index if not exists application_choices_pending_booth on public.application_choices (booth_id) where state = 'pending';

-- Raise unless the signed-in user is an owner or manager of the organization.
create or replace function private.require_manager(org uuid)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_org_member(org, '{owner,manager}') then
    raise exception using message = 'Only owners and managers can decide requests', detail = 'forbidden',
      errcode = 'insufficient_privilege';
  end if;
end $$;

-- The award itself. Callers have already checked who is asking; the event row is
-- locked first, so awards in one event run one after another: two people awarding
-- the same booth (or the last place under a cap) at the same moment cannot both win.
create or replace function private.award(p_application uuid, p_booth uuid, p_actor uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  app public.applications;
  ev public.events;
  b public.booths;
  v public.vendors;
  cat public.event_categories;
  price bigint;
  tier_name text;
  live_for_vendor int;
  in_category int;
  next_rank int;
  aw public.awards;
  inv public.invoices;
  num record;
  sub bigint;
  vat bigint;
  rate int;
  passed uuid[];
begin
  select * into app from public.applications where id = p_application;
  if not found then perform private.refuse('not_found', 'That request does not exist'); end if;

  select * into ev from public.events where id = app.event_id for update;
  select * into app from public.applications where id = p_application for update;
  if ev.status not in ('open', 'closed', 'live') then
    perform private.refuse('event_not_open', 'Awards open once the event is published');
  end if;
  if app.status not in ('submitted', 'waitlisted', 'awarded') then
    perform private.refuse('not_awardable', 'This request was withdrawn, declined or not sent yet');
  end if;

  select * into b from public.booths where id = p_booth and event_id = app.event_id for update;
  if not found then perform private.refuse('booth_not_in_event', 'That booth is not part of this event'); end if;
  if b.status = 'awarded' or exists (
    select 1 from public.awards w where w.booth_id = b.id and w.status in ('pending_payment', 'confirmed')
  ) then
    perform private.refuse('booth_taken', format('Booth %s has already been awarded', b.label));
  end if;
  if b.status = 'blocked' then perform private.refuse('booth_blocked', format('Booth %s is blocked', b.label)); end if;
  if coalesce(b.held_by_vendor_id <> app.vendor_id and b.held_until > now(), false) then
    perform private.refuse('booth_held', format('Booth %s is held by another vendor', b.label));
  end if;
  price := private.booth_price(b.id);
  if price is null then perform private.refuse('booth_unpriced', format('Booth %s has no price yet', b.label)); end if;

  select * into v from public.vendors where id = app.vendor_id;

  select count(*) into live_for_vendor from public.awards w
  where w.application_id = app.id and w.status in ('pending_payment', 'confirmed');
  if live_for_vendor >= ev.max_booths_per_vendor then
    perform private.refuse('vendor_limit', format('%s already has the most booths allowed', v.business_name));
  end if;

  select * into cat from public.event_categories where event_id = ev.id and category = v.category;
  if cat.id is not null and cat.cap is not null then
    select count(*) into in_category from public.awards w
    join public.applications wa on wa.id = w.application_id
    join public.vendors wv on wv.id = wa.vendor_id
    where w.event_id = ev.id and w.status in ('pending_payment', 'confirmed') and wv.category = v.category;
    if in_category >= cat.cap then
      raise exception using message = format('The %s cap (%s) is full', v.category, cat.cap),
        detail = 'cap_reached', hint = v.category, errcode = 'check_violation';
    end if;
  end if;
  if cat.id is not null and cat.clash_rule = 'block' and exists (
    select 1 from public.awards w
    join public.applications wa on wa.id = w.application_id
    join public.vendors wv on wv.id = wa.vendor_id
    where w.event_id = ev.id and w.status in ('pending_payment', 'confirmed')
      and w.booth_id = any (b.neighbour_ids) and wv.category = v.category and wv.id <> v.id
  ) then
    perform private.refuse('clash_blocked', format('Booth %s is next to another %s vendor', b.label, v.category));
  end if;

  -- Write the award.
  insert into public.awards (organization_id, event_id, booth_id, application_id, awarded_by, deposit_due_at, status)
  values (ev.organization_id, ev.id, b.id, app.id, p_actor, now() + make_interval(hours => ev.deposit_window_hours),
          (case when ev.deposit_pct = 0 then 'confirmed' else 'pending_payment' end)::public.award_status)
  returning * into aw;
  update public.booths set status = 'awarded', held_until = null, held_by_vendor_id = null where id = b.id;

  -- The vendor's own choice: awarded (added as a choice if the organizer offered another booth).
  if exists (select 1 from public.application_choices where application_id = app.id and booth_id = b.id) then
    update public.application_choices set state = 'awarded' where application_id = app.id and booth_id = b.id;
  else
    select coalesce(max(rank), 0) + 1 into next_rank from public.application_choices where application_id = app.id;
    if next_rank > 10 then perform private.refuse('too_many', 'This request already lists ten booths'); end if;
    insert into public.application_choices (application_id, booth_id, rank, state) values (app.id, b.id, next_rank, 'awarded');
  end if;
  -- At the vendor's booth limit, their other choices are done.
  if live_for_vendor + 1 >= ev.max_booths_per_vendor then
    update public.application_choices set state = 'passed' where application_id = app.id and state = 'pending';
  end if;
  update public.applications set status = 'awarded', decline_reason = null, updated_at = clock_timestamp() where id = app.id;

  -- Everyone else who asked for this booth moves on to their next choice.
  with p as (
    update public.application_choices c set state = 'passed'
    from public.applications a
    where c.booth_id = b.id and c.state = 'pending' and a.id = c.application_id and a.id <> app.id
    returning a.id
  )
  select coalesce(array_agg(distinct id), '{}') into passed from p;
  update public.applications set updated_at = clock_timestamp() where id = any (passed);

  -- Deposit invoice: deposit % of the booth price, VAT per line.
  if ev.deposit_pct > 0 then
    select t.name into tier_name from public.tiers t where t.id = b.tier_id;
    sub := round(price::numeric * ev.deposit_pct / 100)::bigint;
    rate := case when ev.vat_enabled then ev.vat_rate_bp else 0 end;
    vat := private.vat_fils(sub, rate);
    select * into num from private.next_invoice_number(ev.organization_id);
    insert into public.invoices (organization_id, event_id, vendor_id, application_id, award_id, kind, seq, number,
                                 due_at, subtotal_fils, vat_fils, total_fils)
    values (ev.organization_id, ev.id, v.id, app.id, aw.id, 'deposit', num.seq, num.number,
            aw.deposit_due_at, sub, vat, sub + vat)
    returning * into inv;
    insert into public.invoice_lines (invoice_id, position, description, quantity, unit_price_fils, vat_rate_bp,
                                      subtotal_fils, vat_fils, total_fils)
    values (inv.id, 1, format('Deposit %s%% · %s', ev.deposit_pct, concat_ws(' ', tier_name, 'booth', b.label)),
            1, sub, rate, sub, vat, sub + vat);
  end if;

  insert into public.audit_log (organization_id, actor_user_id, action, entity, entity_id, data)
  values (ev.organization_id, p_actor, 'award', 'booth', b.id,
          jsonb_build_object('label', b.label, 'application', app.id, 'vendor', v.business_name,
                             'invoice', inv.number, 'passed', to_jsonb(passed)));
  insert into public.notifications (organization_id, user_id, vendor_id, channel, template, payload)
  values (ev.organization_id, v.owner_user_id, v.id, 'email', 'awarded',
          jsonb_build_object('event', ev.name, 'booth', b.label, 'invoice', inv.number, 'total_fils', inv.total_fils,
                             'due_at', aw.deposit_due_at));

  return jsonb_build_object(
    'awardId', aw.id, 'applicationId', app.id, 'boothId', b.id, 'label', b.label, 'status', aw.status,
    'depositDueAt', aw.deposit_due_at, 'invoiceId', inv.id, 'invoiceNumber', inv.number,
    'invoiceTotalFils', inv.total_fils, 'passed', to_jsonb(passed));
end $$;

-- Award one booth to one request. Owners and managers only.
create or replace function public.award_booth(p_application uuid, p_booth uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare org uuid;
begin
  select organization_id into org from public.applications where id = p_application;
  if org is null then perform private.refuse('not_found', 'That request does not exist'); end if;
  perform private.require_manager(org);
  return private.award(p_application, p_booth, (select auth.uid()));
end $$;

-- Waitlist, decline (with a reason the vendor sees) or reopen a request.
--   p_decision: 'waitlist' | 'decline' | 'reopen'.
create or replace function public.decide_application(p_application uuid, p_decision text, p_reason text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  app public.applications;
  ev public.events;
  v public.vendors;
  reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  select * into app from public.applications where id = p_application;
  if not found then perform private.refuse('not_found', 'That request does not exist'); end if;
  perform private.require_manager(app.organization_id);
  select * into ev from public.events where id = app.event_id for update;
  select * into app from public.applications where id = p_application for update;
  select * into v from public.vendors where id = app.vendor_id;

  if p_decision = 'waitlist' then
    if app.status <> 'submitted' then perform private.refuse('not_waiting', 'Only waiting requests can be waitlisted'); end if;
    update public.applications set status = 'waitlisted', updated_at = clock_timestamp() where id = app.id;
  elsif p_decision = 'decline' then
    if app.status not in ('submitted', 'waitlisted') then
      perform private.refuse('not_waiting', 'Only waiting requests can be declined');
    end if;
    if reason is null then perform private.refuse('reason_required', 'Give the vendor a reason'); end if;
    if length(reason) > 500 then perform private.refuse('reason_too_long', 'Keep the reason under 500 characters'); end if;
    update public.applications set status = 'declined', decline_reason = reason, updated_at = clock_timestamp() where id = app.id;
    update public.application_choices set state = 'passed' where application_id = app.id and state = 'pending';
    update public.booths set held_until = null, held_by_vendor_id = null
      where event_id = app.event_id and held_by_vendor_id = app.vendor_id;
    insert into public.notifications (organization_id, user_id, vendor_id, channel, template, payload)
    values (app.organization_id, v.owner_user_id, v.id, 'email', 'declined',
            jsonb_build_object('event', ev.name, 'reason', reason));
  elsif p_decision = 'reopen' then
    if app.status not in ('waitlisted', 'declined') then
      perform private.refuse('not_waiting', 'Only waitlisted or declined requests can be reopened');
    end if;
    if app.status = 'declined' then
      -- Choices come back if their booth is still free.
      update public.application_choices c set state = 'pending'
      from public.booths bo
      where c.application_id = app.id and c.state = 'passed' and bo.id = c.booth_id and bo.status in ('open', 'held');
    end if;
    update public.applications set status = 'submitted', decline_reason = null, updated_at = clock_timestamp() where id = app.id;
  else
    perform private.refuse('bad_decision', 'Unknown decision');
  end if;

  insert into public.audit_log (organization_id, actor_user_id, action, entity, entity_id, data)
  values (app.organization_id, (select auth.uid()), 'application.' || p_decision, 'application', app.id,
          jsonb_build_object('vendor', v.business_name, 'reason', reason));

  select * into app from public.applications where id = p_application;
  return jsonb_build_object('applicationId', app.id, 'status', app.status, 'declineReason', app.decline_reason);
end $$;

-- Award every uncontested first choice in one go: a waiting request's top remaining
-- choice that no other request is asking for. Requests are taken in the order they
-- were sent; one that fails a check (a full cap, a blocked clash) is skipped, not fatal.
create or replace function public.award_uncontested(p_event uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  org uuid := private.event_org(p_event);
  r record;
  res jsonb;
  awarded jsonb := '[]';
  skipped jsonb := '[]';
  code text;
begin
  if org is null then perform private.refuse('not_found', 'That event does not exist'); end if;
  perform private.require_manager(org);
  perform 1 from public.events where id = p_event for update;

  for r in
    select a.id as application_id, top.booth_id
    from public.applications a
    cross join lateral (
      select c.booth_id from public.application_choices c
      join public.booths bo on bo.id = c.booth_id
      where c.application_id = a.id and c.state = 'pending' and bo.status in ('open', 'held')
      order by c.rank limit 1
    ) top
    where a.event_id = p_event and a.status = 'submitted'
      and not exists (
        select 1 from public.application_choices o
        join public.applications oa on oa.id = o.application_id
        where o.booth_id = top.booth_id and o.state = 'pending' and o.application_id <> a.id
          and oa.status in ('submitted', 'waitlisted', 'awarded')
      )
    order by a.submitted_at nulls last, a.id
  loop
    begin
      res := private.award(r.application_id, r.booth_id, (select auth.uid()));
      awarded := awarded || jsonb_build_array(res);
    exception when check_violation then
      get stacked diagnostics code = pg_exception_detail;
      skipped := skipped || jsonb_build_array(jsonb_build_object(
        'applicationId', r.application_id, 'boothId', r.booth_id, 'code', code));
    end;
  end loop;

  return jsonb_build_object('awarded', awarded, 'skipped', skipped);
end $$;

revoke all on function private.require_manager(uuid), private.award(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.award_booth(uuid, uuid), public.decide_application(uuid, text, text),
  public.award_uncontested(uuid) from public, anon;
grant execute on function public.award_booth(uuid, uuid), public.decide_application(uuid, text, text),
  public.award_uncontested(uuid) to authenticated;

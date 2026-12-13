-- M1 · Integrity rules enforced by the database, whatever the client does.

-- ───────────────────────── Money helpers ─────────────────────────
-- VAT per line, rounded half away from zero to the nearest fils.
create or replace function private.vat_fils(subtotal_fils bigint, rate_bp integer)
returns bigint language sql immutable set search_path = '' as $$
  select round(subtotal_fils::numeric * rate_bp / 10000)::bigint
$$;

-- Gapless, sequential invoice numbers per organization. The row lock serialises
-- concurrent issuers; a rolled-back transaction gives its number back.
create or replace function private.next_invoice_number(org uuid, out seq bigint, out number text)
language plpgsql security definer set search_path = '' as $$
declare prefix text;
begin
  insert into private.invoice_sequences as s (organization_id, next_number) values (org, 2)
  on conflict (organization_id) do update set next_number = s.next_number + 1
  returning s.next_number - 1 into seq;
  select o.invoice_prefix into prefix from public.organizations o where o.id = org;
  number := prefix || '-' || lpad(seq::text, 5, '0');
end $$;

-- Functions are executable by PUBLIC by default; only server-side code may draw numbers.
revoke all on function private.next_invoice_number(uuid) from public, anon, authenticated;

-- ───────────────────────── Invoices are immutable ─────────────────────────
create or replace function private.invoices_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Invoices are never deleted; issue a credit note' using errcode = 'check_violation';
  end if;
  if (to_jsonb(new) - 'status' - 'paid_at') is distinct from (to_jsonb(old) - 'status' - 'paid_at') then
    raise exception 'Invoices are immutable; issue a credit note or a new invoice' using errcode = 'check_violation';
  end if;
  if new.status is distinct from old.status and not (
    (old.status = 'open' and new.status in ('paid', 'expired', 'credited'))
    or (old.status = 'paid' and new.status = 'credited')
  ) then
    raise exception 'Invoice status cannot go from % to %', old.status, new.status using errcode = 'check_violation';
  end if;
  return new;
end $$;

create trigger invoices_immutable before update or delete on public.invoices
  for each row execute function private.invoices_guard();

create or replace function private.append_only()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception '% rows cannot be changed or deleted', tg_table_name using errcode = 'check_violation';
end $$;

create trigger invoice_lines_append_only before update or delete on public.invoice_lines
  for each row execute function private.append_only();
create trigger payments_append_only before update or delete on public.payments
  for each row execute function private.append_only();
create trigger audit_log_append_only before update or delete on public.audit_log
  for each row execute function private.append_only();

-- Invoice totals must equal the sum of its lines, checked at commit, so a line
-- can't be slipped onto an existing invoice later.
create or replace function private.invoice_totals_check()
returns trigger language plpgsql set search_path = '' as $$
declare
  inv uuid;
  i record;
  l record;
begin
  if tg_table_name = 'invoices' then inv := new.id; else inv := new.invoice_id; end if;
  select subtotal_fils, vat_fils into i from public.invoices where id = inv;
  select coalesce(sum(subtotal_fils), 0) as s, coalesce(sum(vat_fils), 0) as v, count(*) as n
    into l from public.invoice_lines where invoice_id = inv;
  if l.n = 0 or l.s <> i.subtotal_fils or l.v <> i.vat_fils then
    raise exception 'Invoice % totals (% + %) do not match its lines (% + %)', inv, i.subtotal_fils, i.vat_fils, l.s, l.v
      using errcode = 'check_violation';
  end if;
  return null;
end $$;

create constraint trigger invoices_match_lines after insert on public.invoices
  deferrable initially deferred for each row execute function private.invoice_totals_check();
create constraint trigger invoice_lines_match_invoice after insert on public.invoice_lines
  deferrable initially deferred for each row execute function private.invoice_totals_check();

-- ───────────────────────── Booth numbers lock on publish ─────────────────────────
create or replace function private.format_booth_label(letter text, num integer, style public.prefix_style, hall text default null)
returns text language sql immutable set search_path = '' as $$
  select case style
    when 'letter_number' then letter || num
    when 'letter_dash_number' then letter || '-' || num
    when 'hall_letter_number' then coalesce(hall || '-', '') || letter || num
  end
$$;

-- Locking: set each section's next free number. Unlocking is not allowed.
create or replace function private.floor_plans_lock_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if old.numbers_locked and not new.numbers_locked then
    raise exception 'Booth numbers are locked once published' using errcode = 'check_violation';
  end if;
  if new.numbers_locked and not old.numbers_locked then
    update public.sections s set next_number = greatest(
      s.start_number,
      coalesce((select max(b.number) + 1 from public.booths b where b.section_id = s.id), s.start_number)
    ) where s.floor_plan_id = new.id;
  end if;
  return new;
end $$;

create trigger floor_plans_lock before update on public.floor_plans
  for each row execute function private.floor_plans_lock_guard();

create or replace function private.booths_number_guard()
returns trigger language plpgsql set search_path = '' as $$
declare
  locked boolean;
  sec record;
begin
  select numbers_locked into locked from public.floor_plans where id = coalesce(new.floor_plan_id, old.floor_plan_id);
  if not coalesce(locked, false) then
    return coalesce(new, old);
  end if;

  if tg_op = 'INSERT' then
    -- A booth added after publish takes the section's next free number.
    if new.section_id is not null then
      update public.sections set next_number = next_number + 1
        where id = new.section_id
        returning letter, prefix_style, next_number - 1 as num into sec;
      new.number := sec.num;
      if not new.label_is_manual then
        new.label := private.format_booth_label(sec.letter, sec.num, sec.prefix_style);
      end if;
    end if;
    return new;
  elsif tg_op = 'UPDATE' then
    if new.number is distinct from old.number or new.label is distinct from old.label
       or new.section_id is distinct from old.section_id or new.floor_plan_id is distinct from old.floor_plan_id then
      raise exception 'Booth % keeps its number after publishing', old.label using errcode = 'check_violation';
    end if;
    return new;
  else -- DELETE
    if exists (select 1 from public.awards where booth_id = old.id and status in ('pending_payment', 'confirmed'))
       or exists (select 1 from public.application_choices where booth_id = old.id) then
      raise exception 'Booth % has requests or an award and cannot be removed', old.label using errcode = 'check_violation';
    end if;
    return old;
  end if;
end $$;

create trigger booths_number_lock before insert or update or delete on public.booths
  for each row execute function private.booths_number_guard();

-- ───────────────────────── Denormalised org ids must match their parent ─────────────────────────
-- security definer: the check must see the parent even when RLS hides it from the caller.
create or replace function private.org_matches_parent()
returns trigger language plpgsql security definer set search_path = '' as $$
declare parent_org uuid;
begin
  if tg_table_name in ('landmarks', 'sections', 'booths') then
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

do $$
declare t text;
begin
  foreach t in array array['floor_plans', 'landmarks', 'sections', 'booths', 'booth_types', 'tiers', 'addons',
                           'event_categories', 'applications', 'awards'] loop
    execute format('create trigger %1$s_org_matches before insert or update on public.%1$I
                    for each row execute function private.org_matches_parent()', t);
  end loop;
end $$;

-- ───────────────────────── updated_at ─────────────────────────
create or replace function private.touch_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

create trigger applications_touch before update on public.applications
  for each row execute function private.touch_updated_at();
create trigger booth_designs_touch before update on public.booth_designs
  for each row execute function private.touch_updated_at();

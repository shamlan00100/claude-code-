-- M8: invoices and payments.
--
-- * Organizations carry the details an invoice needs (address, contact, bank, footer) and a
--   payments mode: off (organizer marks payments by hand), test (vendors can make a test
--   payment) or live (a real gateway; not connected yet).
-- * Every invoice freezes who sold, who bought and for which event in `parties` when it is
--   issued, so editing an organization or vendor later never changes an issued invoice.
-- * Money moves only through functions: record_payment (organizer), pay_invoice_test (vendor,
--   test mode), private.apply_gateway_payment (webhook, service role), issue_credit_note,
--   and run_billing_jobs (reminders, expiry, balance and add-on invoices).
-- * Invoices stay immutable: a credit note reverses one in full; nothing edits it.

-- ───────────────────────── Organization invoice details ─────────────────────────
alter table public.organizations
  add column address text,
  add column email text,
  add column phone text,
  add column bank_details text,
  add column invoice_footer text,
  add column payments_mode text not null default 'off',
  add constraint organizations_payments_mode check (payments_mode in ('off', 'test', 'live')),
  add constraint organizations_prefix_format check (invoice_prefix ~ '^[A-Z0-9]{2,8}$'),
  add constraint organizations_text_lengths check (
    char_length(coalesce(address, '')) <= 300 and char_length(coalesce(bank_details, '')) <= 300
    and char_length(coalesce(invoice_footer, '')) <= 300 and char_length(coalesce(email, '')) <= 120
    and char_length(coalesce(phone, '')) <= 30);

-- The prefix is part of every number already issued: it can't change once one exists.
create or replace function private.organizations_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.invoice_prefix is distinct from old.invoice_prefix
     and exists (select 1 from public.invoices where organization_id = old.id) then
    raise exception 'The invoice prefix is fixed once an invoice has been issued'
      using errcode = 'check_violation', detail = 'prefix_locked';
  end if;
  return new;
end $$;
create trigger organizations_prefix_locked before update on public.organizations
  for each row execute function private.organizations_guard();

-- ───────────────────────── Invoice snapshot ─────────────────────────
alter table public.invoices
  add column parties jsonb not null default '{}',
  add column note text check (note is null or char_length(note) <= 500);

create or replace function private.invoice_parties(p_org uuid, p_vendor uuid, p_event uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'seller', (select jsonb_strip_nulls(jsonb_build_object(
      'name', o.name, 'crNumber', o.cr_number, 'vatTrn', o.vat_trn, 'address', o.address, 'email', o.email,
      'phone', o.phone, 'bankDetails', o.bank_details, 'footer', o.invoice_footer, 'logoPath', o.logo_path))
      from public.organizations o where o.id = p_org),
    'buyer', (select jsonb_strip_nulls(jsonb_build_object(
      'name', v.business_name, 'crNumber', v.cr_number, 'contact', v.contact_name, 'email', u.email, 'phone', u.phone))
      from public.vendors v left join auth.users u on u.id = v.owner_user_id where v.id = p_vendor),
    'event', (select jsonb_strip_nulls(jsonb_build_object(
      'name', e.name, 'venue', ve.name, 'startsOn', e.starts_on, 'endsOn', e.ends_on))
      from public.events e left join public.venues ve on ve.id = e.venue_id where e.id = p_event))
$$;

create or replace function private.invoices_fill_parties()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.parties = '{}'::jsonb then
    new.parties := private.invoice_parties(new.organization_id, new.vendor_id, new.event_id);
  end if;
  return new;
end $$;
create trigger invoices_fill_parties before insert on public.invoices
  for each row execute function private.invoices_fill_parties();

-- Backfill invoices issued before M8 (the immutability guard is paused for this one statement).
alter table public.invoices disable trigger invoices_immutable;
update public.invoices set parties = private.invoice_parties(organization_id, vendor_id, event_id) where parties = '{}';
alter table public.invoices enable trigger invoices_immutable;

-- ───────────────────────── Helpers ─────────────────────────
create or replace function private.require_finance(org uuid)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_org_member(org, '{owner,finance}') then
    raise exception 'Only owners and finance can do this' using errcode = 'insufficient_privilege', detail = 'forbidden';
  end if;
end $$;

create or replace function private.invoice_paid_fils(inv uuid)
returns bigint language sql stable security definer set search_path = '' as $$
  select coalesce(sum(amount_fils), 0)::bigint from public.payments where invoice_id = inv
$$;

-- Issue one invoice from lines [{description, quantity, unitPriceFils, vatRateBp}]. VAT is
-- worked out per line (half away from zero, so a credit note mirrors its invoice exactly).
create or replace function private.issue_invoice(
  p_org uuid, p_event uuid, p_vendor uuid, p_application uuid, p_award uuid, p_kind public.invoice_kind,
  p_credits uuid, p_due timestamptz, p_lines jsonb, p_note text, p_actor uuid)
returns public.invoices language plpgsql security definer set search_path = '' as $$
declare
  num record;
  inv public.invoices;
  l jsonb;
  pos smallint := 0;
  qty integer; unit bigint; rate integer; sub bigint; vat bigint;
  tot_sub bigint := 0; tot_vat bigint := 0;
begin
  for l in select * from jsonb_array_elements(p_lines) loop
    qty := (l ->> 'quantity')::integer; unit := (l ->> 'unitPriceFils')::bigint; rate := (l ->> 'vatRateBp')::integer;
    sub := qty * unit;
    tot_sub := tot_sub + sub;
    tot_vat := tot_vat + private.vat_fils(sub, rate);
  end loop;
  select * into num from private.next_invoice_number(p_org);
  insert into public.invoices (organization_id, event_id, vendor_id, application_id, award_id, credits_invoice_id, kind,
                               seq, number, due_at, subtotal_fils, vat_fils, total_fils, note)
  values (p_org, p_event, p_vendor, p_application, p_award, p_credits, p_kind, num.seq, num.number, p_due,
          tot_sub, tot_vat, tot_sub + tot_vat, p_note)
  returning * into inv;
  for l in select * from jsonb_array_elements(p_lines) loop
    pos := pos + 1;
    qty := (l ->> 'quantity')::integer; unit := (l ->> 'unitPriceFils')::bigint; rate := (l ->> 'vatRateBp')::integer;
    sub := qty * unit; vat := private.vat_fils(sub, rate);
    insert into public.invoice_lines (invoice_id, position, description, quantity, unit_price_fils, vat_rate_bp,
                                      subtotal_fils, vat_fils, total_fils)
    values (inv.id, pos, l ->> 'description', qty, unit, rate, sub, vat, sub + vat);
  end loop;
  insert into public.audit_log (organization_id, actor_user_id, action, entity, entity_id, data)
  values (p_org, p_actor, 'invoice.issue', 'invoice', inv.id,
          jsonb_build_object('number', inv.number, 'kind', inv.kind, 'total_fils', inv.total_fils));
  return inv;
end $$;

-- Once a booth is confirmed: the balance invoice (booth price less the deposit), due on the
-- event's balance date, and an add-on invoice for what the vendor asked for. Never twice.
create or replace function private.issue_followups(p_award uuid, p_actor uuid)
returns text[] language plpgsql security definer set search_path = '' as $$
declare
  aw public.awards;
  ev public.events;
  b public.booths;
  v public.vendors;
  price bigint;
  deposit_sub bigint;
  rate integer;
  tier_name text;
  due timestamptz;
  lines jsonb;
  inv public.invoices;
  out text[] := '{}';
begin
  select * into aw from public.awards where id = p_award;
  if aw.status <> 'confirmed' then return out; end if;
  select * into ev from public.events where id = aw.event_id;
  select * into b from public.booths where id = aw.booth_id;
  select * into v from public.vendors where id = (select vendor_id from public.applications where id = aw.application_id);
  rate := case when ev.vat_enabled then ev.vat_rate_bp else 0 end;
  due := greatest(now(), coalesce(ev.balance_due_at, (ev.starts_on::timestamp at time zone 'Asia/Bahrain')));

  if not exists (select 1 from public.invoices where award_id = aw.id and kind = 'balance') then
    price := private.booth_price(b.id);
    select coalesce(sum(subtotal_fils), 0) into deposit_sub
    from public.invoices where award_id = aw.id and kind = 'deposit' and status in ('open', 'paid');
    select t.name into tier_name from public.tiers t where t.id = b.tier_id;
    if price - deposit_sub > 0 then
      inv := private.issue_invoice(aw.organization_id, aw.event_id, v.id, aw.application_id, aw.id, 'balance', null, due,
        jsonb_build_array(jsonb_build_object(
          'description', format('Balance · %s', concat_ws(' ', tier_name, 'booth', b.label)),
          'quantity', 1, 'unitPriceFils', price - deposit_sub, 'vatRateBp', rate)), null, p_actor);
      out := out || inv.number;
    end if;
  end if;

  if not exists (select 1 from public.invoices where award_id = aw.id and kind = 'addon') then
    select coalesce(jsonb_agg(jsonb_build_object('description', ad.name, 'quantity', aa.quantity,
                                                 'unitPriceFils', ad.price_fils, 'vatRateBp', rate) order by ad.name), '[]')
      into lines
    from public.application_addons aa join public.addons ad on ad.id = aa.addon_id
    where aa.application_id = aw.application_id and ad.price_fils > 0;
    if jsonb_array_length(lines) > 0 then
      inv := private.issue_invoice(aw.organization_id, aw.event_id, v.id, aw.application_id, aw.id, 'addon', null, due,
                                   lines, null, p_actor);
      out := out || inv.number;
    end if;
  end if;

  if cardinality(out) > 0 then
    insert into public.notifications (organization_id, user_id, vendor_id, channel, template, payload)
    values (aw.organization_id, v.owner_user_id, v.id, 'email', 'invoices_issued',
            jsonb_build_object('event', ev.name, 'booth', b.label, 'invoices', to_jsonb(out), 'due_at', due));
  end if;
  return out;
end $$;

-- After money arrives: mark the invoice paid when covered, confirm the booth when it was the
-- deposit, issue what follows, and queue a receipt.
create or replace function private.settle(p_invoice uuid, p_payment uuid, p_actor uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  inv public.invoices;
  pay public.payments;
  paid bigint;
  confirmed boolean := false;
  follow text[] := '{}';
  v public.vendors;
begin
  select * into inv from public.invoices where id = p_invoice for update;
  select * into pay from public.payments where id = p_payment;
  select * into v from public.vendors where id = inv.vendor_id;
  paid := private.invoice_paid_fils(inv.id);
  if paid >= inv.total_fils and inv.status = 'open' then
    update public.invoices set status = 'paid', paid_at = pay.paid_at where id = inv.id returning * into inv;
    if inv.kind = 'deposit' and inv.award_id is not null then
      update public.awards set status = 'confirmed' where id = inv.award_id and status = 'pending_payment';
      confirmed := found;
      if confirmed then follow := private.issue_followups(inv.award_id, p_actor); end if;
    end if;
  end if;
  insert into public.notifications (organization_id, user_id, vendor_id, channel, template, payload)
  values (inv.organization_id, v.owner_user_id, v.id, 'email', 'receipt',
          jsonb_build_object('invoice', inv.number, 'amount_fils', pay.amount_fils, 'method', pay.method,
                             'paid_at', pay.paid_at, 'outstanding_fils', greatest(inv.total_fils - paid, 0)));
  insert into public.audit_log (organization_id, actor_user_id, action, entity, entity_id, data)
  values (inv.organization_id, p_actor, 'payment', 'invoice', inv.id,
          jsonb_build_object('number', inv.number, 'amount_fils', pay.amount_fils, 'method', pay.method,
                             'reference', pay.gateway_ref, 'status', inv.status));
  return jsonb_build_object(
    'invoiceId', inv.id, 'invoiceNumber', inv.number, 'status', inv.status, 'paymentId', pay.id,
    'paidFils', paid, 'outstandingFils', greatest(inv.total_fils - paid, 0),
    'awardConfirmed', confirmed, 'followUps', to_jsonb(follow));
end $$;

create or replace function private.payable(p_invoice uuid)
returns public.invoices language plpgsql security definer set search_path = '' as $$
declare inv public.invoices;
begin
  select * into inv from public.invoices where id = p_invoice for update;
  if not found then perform private.refuse('not_found', 'That invoice does not exist'); end if;
  if inv.kind = 'credit_note' then perform private.refuse('credit_note', 'A credit note is not paid'); end if;
  if inv.status <> 'open' then
    perform private.refuse('not_open', format('Invoice %s is %s', inv.number, inv.status));
  end if;
  return inv;
end $$;

-- ───────────────────────── Payments ─────────────────────────
-- Organizer records a bank transfer, cash or card payment. Part payments are allowed;
-- more than what is owed is not.
create or replace function public.record_payment(
  p_invoice uuid, p_method public.payment_method, p_amount_fils bigint, p_reference text default null,
  p_paid_at timestamptz default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  inv public.invoices;
  pay public.payments;
  owed bigint;
  ref text := nullif(btrim(coalesce(p_reference, '')), '');
begin
  select organization_id into inv.organization_id from public.invoices where id = p_invoice;
  if inv.organization_id is null then perform private.refuse('not_found', 'That invoice does not exist'); end if;
  perform private.require_finance(inv.organization_id);
  inv := private.payable(p_invoice);
  owed := inv.total_fils - private.invoice_paid_fils(inv.id);
  if p_amount_fils is null or p_amount_fils <= 0 then perform private.refuse('bad_amount', 'Enter an amount above zero'); end if;
  if p_amount_fils > owed then
    perform private.refuse('overpaid', format('Only %s fils are owed on %s', owed, inv.number));
  end if;
  if ref is not null and char_length(ref) > 80 then perform private.refuse('bad_reference', 'Keep the reference under 80 characters'); end if;
  if p_paid_at is not null and p_paid_at > now() + interval '5 minutes' then
    perform private.refuse('future_date', 'A payment date can not be in the future');
  end if;
  insert into public.payments (organization_id, invoice_id, vendor_id, method, gateway, gateway_ref, amount_fils, paid_at, recorded_by)
  values (inv.organization_id, inv.id, inv.vendor_id, p_method, 'manual', ref, p_amount_fils, coalesce(p_paid_at, now()),
          (select auth.uid()))
  returning * into pay;
  return private.settle(inv.id, pay.id, (select auth.uid()));
end $$;

-- A vendor pays their own invoice through the test gateway, while the organizer has test
-- payments switched on. Nothing is charged; it exercises the same path as a real payment.
create or replace function public.pay_invoice_test(p_invoice uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  inv public.invoices;
  pay public.payments;
  mode text;
begin
  select * into inv from public.invoices where id = p_invoice;
  if not found or not private.is_my_vendor(inv.vendor_id) then perform private.refuse('not_found', 'That invoice does not exist'); end if;
  select payments_mode into mode from public.organizations where id = inv.organization_id;
  if mode <> 'test' then perform private.refuse('payments_off', 'Online payment is not switched on for this organizer'); end if;
  inv := private.payable(p_invoice);
  insert into public.payments (organization_id, invoice_id, vendor_id, method, gateway, gateway_ref, amount_fils)
  values (inv.organization_id, inv.id, inv.vendor_id, 'card', 'test', 'test_' || replace(gen_random_uuid()::text, '-', ''),
          inv.total_fils - private.invoice_paid_fils(inv.id))
  returning * into pay;
  return private.settle(inv.id, pay.id, (select auth.uid()));
end $$;

-- Webhook from a real gateway (Edge Function, service role). Idempotent on (gateway, ref).
create or replace function private.apply_gateway_payment(p_gateway text, p_ref text, p_invoice uuid, p_amount_fils bigint)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  inv public.invoices;
  pay public.payments;
begin
  select * into pay from public.payments where gateway = p_gateway and gateway_ref = p_ref;
  if found then return jsonb_build_object('duplicate', true, 'paymentId', pay.id); end if;
  inv := private.payable(p_invoice);
  if p_amount_fils <> inv.total_fils - private.invoice_paid_fils(inv.id) then
    perform private.refuse('amount_mismatch', 'The gateway amount does not match what is owed');
  end if;
  insert into public.payments (organization_id, invoice_id, vendor_id, method, gateway, gateway_ref, amount_fils)
  values (inv.organization_id, inv.id, inv.vendor_id, 'card', p_gateway, p_ref, p_amount_fils)
  returning * into pay;
  return private.settle(inv.id, pay.id, null);
end $$;

-- ───────────────────────── Credit notes ─────────────────────────
-- Reverses an invoice in full with a credit note that mirrors its lines. Crediting the
-- deposit or balance of a live booth cancels that booth's award: the booth reopens, the
-- vendor's other invoices for it are credited too, and their request goes back to waiting.
create or replace function public.issue_credit_note(p_invoice uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  inv public.invoices;
  other public.invoices;
  aw public.awards;
  cn public.invoices;
  notes text[] := '{}';
  refund bigint := 0;
  cancelled boolean := false;
  reason text := btrim(coalesce(p_reason, ''));
  actor uuid := (select auth.uid());
begin
  select * into inv from public.invoices where id = p_invoice;
  if not found then perform private.refuse('not_found', 'That invoice does not exist'); end if;
  perform private.require_finance(inv.organization_id);
  select * into inv from public.invoices where id = p_invoice for update;
  if inv.kind = 'credit_note' then perform private.refuse('credit_note', 'A credit note can not be credited'); end if;
  if inv.status not in ('open', 'paid') then
    perform private.refuse('not_creditable', format('Invoice %s is already %s', inv.number, inv.status));
  end if;
  if reason = '' then perform private.refuse('reason_required', 'Say why the invoice is credited'); end if;
  if char_length(reason) > 500 then perform private.refuse('reason_too_long', 'Keep the reason under 500 characters'); end if;

  if inv.award_id is not null and inv.kind in ('deposit', 'balance') then
    select * into aw from public.awards where id = inv.award_id for update;
    if aw.status in ('pending_payment', 'confirmed') then
      update public.awards set status = 'cancelled' where id = aw.id;
      update public.booths set status = 'open', held_by_vendor_id = null, held_until = null
      where id = aw.booth_id and status = 'awarded';
      update public.application_choices set state = 'passed' where application_id = aw.application_id and booth_id = aw.booth_id;
      update public.applications set status = 'submitted', updated_at = clock_timestamp()
      where id = aw.application_id and status = 'awarded'
        and not exists (select 1 from public.awards x where x.application_id = aw.application_id and x.id <> aw.id
                                                       and x.status in ('pending_payment', 'confirmed'));
      cancelled := true;
    end if;
  end if;

  for other in
    select * from public.invoices
    where (id = inv.id or (cancelled and award_id = inv.award_id and kind <> 'credit_note' and status in ('open', 'paid')))
    order by seq for update
  loop
    cn := private.issue_invoice(other.organization_id, other.event_id, other.vendor_id, other.application_id, other.award_id,
      'credit_note', other.id, null,
      (select jsonb_agg(jsonb_build_object('description', 'Credit · ' || l.description, 'quantity', -l.quantity,
                                           'unitPriceFils', l.unit_price_fils, 'vatRateBp', l.vat_rate_bp) order by l.position)
       from public.invoice_lines l where l.invoice_id = other.id),
      reason, actor);
    update public.invoices set status = 'credited' where id = other.id;
    refund := refund + private.invoice_paid_fils(other.id);
    notes := notes || cn.number;
  end loop;

  insert into public.notifications (organization_id, user_id, vendor_id, channel, template, payload)
  select inv.organization_id, v.owner_user_id, v.id, 'email', 'credit_note',
         jsonb_build_object('invoice', inv.number, 'credit_notes', to_jsonb(notes), 'reason', reason,
                            'refund_fils', refund, 'award_cancelled', cancelled)
  from public.vendors v where v.id = inv.vendor_id;
  insert into public.audit_log (organization_id, actor_user_id, action, entity, entity_id, data)
  values (inv.organization_id, actor, 'invoice.credit', 'invoice', inv.id,
          jsonb_build_object('number', inv.number, 'credit_notes', to_jsonb(notes), 'reason', reason,
                             'refund_fils', refund, 'award_cancelled', cancelled));
  return jsonb_build_object('invoiceId', inv.id, 'creditNotes', to_jsonb(notes), 'refundDueFils', refund,
                            'awardCancelled', cancelled);
end $$;

-- ───────────────────────── Organization settings ─────────────────────────
create or replace function public.save_org_settings(p_org uuid, p jsonb)
returns public.organizations language plpgsql security definer set search_path = '' as $$
declare
  o public.organizations;
  t text;
begin
  if not private.is_org_member(p_org, '{owner}') then
    raise exception 'Only owners can change organization settings' using errcode = 'insufficient_privilege', detail = 'forbidden';
  end if;
  if p ? 'name' and btrim(coalesce(p ->> 'name', '')) = '' then perform private.refuse('name_required', 'Enter the organization name'); end if;
  if p ? 'invoicePrefix' and coalesce(p ->> 'invoicePrefix', '') !~ '^[A-Z0-9]{2,8}$' then
    perform private.refuse('bad_prefix', 'Use 2 to 8 capital letters or digits');
  end if;
  if p ? 'paymentsMode' and coalesce(p ->> 'paymentsMode', '') not in ('off', 'test') then
    perform private.refuse('bad_payments_mode', 'Live payments need a connected gateway');
  end if;
  if p ? 'email' and nullif(btrim(p ->> 'email'), '') is not null and (p ->> 'email') !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    perform private.refuse('bad_email', 'Enter an email like name@example.com');
  end if;
  foreach t in array array['address', 'bankDetails', 'footer'] loop
    if char_length(coalesce(p ->> t, '')) > 300 then perform private.refuse('too_long', 'Keep each field under 300 characters'); end if;
  end loop;
  update public.organizations set
    name = case when p ? 'name' then btrim(p ->> 'name') else name end,
    cr_number = case when p ? 'crNumber' then nullif(btrim(p ->> 'crNumber'), '') else cr_number end,
    vat_trn = case when p ? 'vatTrn' then nullif(btrim(p ->> 'vatTrn'), '') else vat_trn end,
    address = case when p ? 'address' then nullif(btrim(p ->> 'address'), '') else address end,
    email = case when p ? 'email' then nullif(btrim(p ->> 'email'), '') else email end,
    phone = case when p ? 'phone' then nullif(btrim(p ->> 'phone'), '') else phone end,
    bank_details = case when p ? 'bankDetails' then nullif(btrim(p ->> 'bankDetails'), '') else bank_details end,
    invoice_footer = case when p ? 'footer' then nullif(btrim(p ->> 'footer'), '') else invoice_footer end,
    invoice_prefix = case when p ? 'invoicePrefix' then p ->> 'invoicePrefix' else invoice_prefix end,
    payments_mode = case when p ? 'paymentsMode' then p ->> 'paymentsMode' else payments_mode end
  where id = p_org
  returning * into o;
  insert into public.audit_log (organization_id, actor_user_id, action, entity, entity_id, data)
  values (p_org, (select auth.uid()), 'organization.settings', 'organization', p_org, p);
  return o;
end $$;

-- Organizers change settings only through save_org_settings.
drop policy "owners update organization" on public.organizations;

-- ───────────────────────── Scheduled billing ─────────────────────────
-- Every few minutes (pg_cron on the hosted project):
--  1. remind vendors halfway through the deposit window;
--  2. expire unpaid awards at the deadline: the booth reopens, the deposit invoice expires, and
--     everyone whose request for that booth was passed over is put back in line (offered to
--     the waitlist), with a note to the organizer;
--  3. issue balance and add-on invoices for confirmed booths that don't have them yet.
create or replace function public.run_billing_jobs(p_now timestamptz default now())
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  aw record;
  reminded integer := 0;
  expired integer := 0;
  restored uuid[];
  issued text[] := '{}';
  v public.vendors;
  b public.booths;
  ev public.events;
begin
  -- 1. Reminders.
  for aw in
    select a.* from public.awards a
    where a.status = 'pending_payment' and a.deposit_due_at > p_now
      and p_now >= a.awarded_at + (a.deposit_due_at - a.awarded_at) / 2
      and not exists (select 1 from public.notifications n
                      where n.template = 'deposit_reminder' and n.payload ->> 'award' = a.id::text)
  loop
    select * into v from public.vendors where id = (select vendor_id from public.applications where id = aw.application_id);
    select * into b from public.booths where id = aw.booth_id;
    select * into ev from public.events where id = aw.event_id;
    insert into public.notifications (organization_id, user_id, vendor_id, channel, template, payload)
    select aw.organization_id, v.owner_user_id, v.id, 'email', 'deposit_reminder',
           jsonb_build_object('award', aw.id, 'event', ev.name, 'booth', b.label, 'due_at', aw.deposit_due_at,
                              'invoice', i.number, 'total_fils', i.total_fils)
    from public.invoices i where i.award_id = aw.id and i.kind = 'deposit' and i.status = 'open'
    limit 1;
    reminded := reminded + 1;
  end loop;

  -- 2. Expiry.
  for aw in
    select a.* from public.awards a
    where a.status = 'pending_payment' and a.deposit_due_at <= p_now
    order by a.deposit_due_at
    for update skip locked
  loop
    -- A deposit paid in part still expires; the organizer refunds or credits it by hand.
    update public.awards set status = 'expired' where id = aw.id;
    update public.invoices set status = 'expired' where award_id = aw.id and kind = 'deposit' and status = 'open';
    update public.booths set status = 'open', held_by_vendor_id = null, held_until = null where id = aw.booth_id and status = 'awarded'
      returning * into b;
    update public.application_choices set state = 'passed' where application_id = aw.application_id and booth_id = aw.booth_id;
    update public.applications set status = 'submitted', updated_at = clock_timestamp()
    where id = aw.application_id and status = 'awarded'
      and not exists (select 1 from public.awards x where x.application_id = aw.application_id and x.id <> aw.id
                                                     and x.status in ('pending_payment', 'confirmed'));
    -- Offer the booth to the waitlist: requests passed over for it are back in line.
    with r as (
      update public.application_choices c set state = 'pending'
      from public.applications a
      where c.booth_id = aw.booth_id and c.state = 'passed' and a.id = c.application_id
        and a.id <> aw.application_id and a.status in ('submitted', 'waitlisted')
      returning a.id
    )
    select coalesce(array_agg(distinct id), '{}') into restored from r;
    select * into v from public.vendors where id = (select vendor_id from public.applications where id = aw.application_id);
    select * into ev from public.events where id = aw.event_id;
    select * into b from public.booths where id = aw.booth_id;
    insert into public.notifications (organization_id, user_id, vendor_id, channel, template, payload)
    values (aw.organization_id, v.owner_user_id, v.id, 'email', 'award_expired',
            jsonb_build_object('award', aw.id, 'event', ev.name, 'booth', b.label));
    insert into public.notifications (organization_id, user_id, channel, template, payload)
    select aw.organization_id, m.user_id, 'email', 'booth_released',
           jsonb_build_object('award', aw.id, 'event', ev.name, 'booth', b.label, 'vendor', v.business_name,
                              'waiting', cardinality(restored))
    from public.org_members m where m.organization_id = aw.organization_id and m.role in ('owner', 'manager');
    insert into public.audit_log (organization_id, actor_user_id, action, entity, entity_id, data)
    values (aw.organization_id, null, 'award.expire', 'booth', aw.booth_id,
            jsonb_build_object('label', b.label, 'vendor', v.business_name, 'restored', to_jsonb(restored)));
    expired := expired + 1;
  end loop;

  -- 3. Follow-up invoices.
  for aw in
    select a.id from public.awards a
    where a.status = 'confirmed'
      and not exists (select 1 from public.invoices i where i.award_id = a.id and i.kind = 'balance')
  loop
    issued := issued || private.issue_followups(aw.id, null);
  end loop;

  return jsonb_build_object('reminded', reminded, 'expired', expired, 'issued', to_jsonb(issued));
end $$;

-- ───────────────────────── Grants ─────────────────────────
revoke all on function private.organizations_guard() from public, anon, authenticated;
revoke all on function private.invoice_parties(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function private.invoices_fill_parties() from public, anon, authenticated;
revoke all on function private.require_finance(uuid) from public, anon, authenticated;
revoke all on function private.invoice_paid_fils(uuid) from public, anon, authenticated;
revoke all on function private.issue_invoice(uuid, uuid, uuid, uuid, uuid, public.invoice_kind, uuid, timestamptz, jsonb, text, uuid) from public, anon, authenticated;
revoke all on function private.issue_followups(uuid, uuid) from public, anon, authenticated;
revoke all on function private.settle(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function private.payable(uuid) from public, anon, authenticated;
revoke all on function private.apply_gateway_payment(text, text, uuid, bigint) from public, anon, authenticated;
revoke all on function public.record_payment(uuid, public.payment_method, bigint, text, timestamptz) from public, anon;
revoke all on function public.pay_invoice_test(uuid) from public, anon;
revoke all on function public.issue_credit_note(uuid, text) from public, anon;
revoke all on function public.save_org_settings(uuid, jsonb) from public, anon;
revoke all on function public.run_billing_jobs(timestamptz) from public, anon, authenticated;
grant execute on function public.record_payment(uuid, public.payment_method, bigint, text, timestamptz) to authenticated;
grant execute on function public.pay_invoice_test(uuid) to authenticated;
grant execute on function public.issue_credit_note(uuid, text) to authenticated;
grant execute on function public.save_org_settings(uuid, jsonb) to authenticated;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.run_billing_jobs(timestamptz) to service_role;
    grant usage on schema private to service_role;
    grant execute on function private.apply_gateway_payment(text, text, uuid, bigint) to service_role;
  end if;
end $$;

-- Run the billing job every 10 minutes where pg_cron is available (the hosted project).
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('souqos-billing', '*/10 * * * *', 'select public.run_billing_jobs()');
  end if;
end $$;

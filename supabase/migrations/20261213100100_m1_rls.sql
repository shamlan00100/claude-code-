-- M1 · Row-level security
-- Rule of thumb: org members see their organization; vendors see their own rows;
-- anyone may read a published (non-invite-only) event and its floor plan.
-- Writes to awards, invoices, payments, renders and audit happen only in
-- security-definer functions (M7+), so those tables have no write policies.

grant usage on schema private to anon, authenticated;

-- ───────────────────────── Helpers ─────────────────────────
create or replace function private.is_org_member(org uuid, roles public.org_role[] default null)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.org_members m
    where m.organization_id = org
      and m.user_id = (select auth.uid())
      and (roles is null or m.role = any (roles))
  )
$$;

create or replace function private.is_my_vendor(v uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.vendors where id = v and owner_user_id = (select auth.uid()))
$$;

create or replace function private.event_is_public(e uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.events
    where id = e and status in ('open', 'closed', 'live', 'done') and booking_mode <> 'invite_only'
  )
$$;

-- Public, or the signed-in vendor has applied to it (covers invite-only events).
create or replace function private.event_visible(e uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.event_is_public(e) or exists (
    select 1 from public.applications a
    join public.vendors v on v.id = a.vendor_id
    where a.event_id = e and v.owner_user_id = (select auth.uid())
  )
$$;

create or replace function private.floor_plan_visible(fp uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.floor_plans where id = fp and event_id is not null and private.event_visible(event_id))
$$;

create or replace function private.org_is_public(org uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.events e where e.organization_id = org and private.event_visible(e.id))
$$;

-- The vendor has applied to an event of an organization the user belongs to.
create or replace function private.vendor_visible_to_org(v uuid, roles public.org_role[] default null)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.applications a
    where a.vendor_id = v and private.is_org_member(a.organization_id, roles)
  )
$$;

create or replace function private.can_read_application(app uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.applications a
    where a.id = app
      and (private.is_my_vendor(a.vendor_id)
           or private.is_org_member(a.organization_id, '{owner,manager,finance}'))
  )
$$;

-- Vendors edit their own application until it is decided.
create or replace function private.can_edit_application(app uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.applications a
    where a.id = app and a.status in ('draft', 'submitted') and private.is_my_vendor(a.vendor_id)
  )
$$;

create or replace function private.event_org(e uuid)
returns uuid language sql stable security definer set search_path = '' as $$
  select organization_id from public.events where id = e
$$;

create or replace function private.can_read_invoice(inv uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.invoices i
    where i.id = inv
      and (private.is_my_vendor(i.vendor_id) or private.is_org_member(i.organization_id, '{owner,manager,finance}'))
  )
$$;

-- Org members see designs/renders only for vendors who applied to that org's event.
create or replace function private.design_visible_to_org(e uuid, v uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select e is not null and exists (
    select 1 from public.applications a
    where a.event_id = e and a.vendor_id = v and private.is_org_member(a.organization_id)
  )
$$;

revoke all on all functions in schema private from public;
grant execute on all functions in schema private to anon, authenticated;

-- ───────────────────────── Enable RLS everywhere ─────────────────────────
do $$
declare t record;
begin
  for t in select schemaname, tablename from pg_tables where schemaname in ('public', 'private') loop
    execute format('alter table %I.%I enable row level security', t.schemaname, t.tablename);
  end loop;
end $$;

-- ───────────────────────── Organizations ─────────────────────────
create policy "members and public events read organizations" on public.organizations
  for select using (private.is_org_member(id) or private.org_is_public(id));
create policy "owners update organization" on public.organizations
  for update using (private.is_org_member(id, '{owner}')) with check (private.is_org_member(id, '{owner}'));

create policy "members read members" on public.org_members
  for select using (private.is_org_member(organization_id));
create policy "owners add members" on public.org_members
  for insert with check (private.is_org_member(organization_id, '{owner}'));
create policy "owners change members" on public.org_members
  for update using (private.is_org_member(organization_id, '{owner}')) with check (private.is_org_member(organization_id, '{owner}'));
create policy "owners remove members" on public.org_members
  for delete using (private.is_org_member(organization_id, '{owner}'));

-- Org-scoped layout and setup tables: members read, owners/managers write.
do $$
declare t text;
begin
  foreach t in array array['venues', 'events', 'floor_plans', 'landmarks', 'sections', 'booth_types', 'tiers', 'booths', 'addons', 'event_categories'] loop
    execute format($f$create policy "members read %1$s" on public.%1$I for select using (private.is_org_member(organization_id))$f$, t);
    execute format($f$create policy "managers insert %1$s" on public.%1$I for insert with check (private.is_org_member(organization_id, '{owner,manager}'))$f$, t);
    execute format($f$create policy "managers update %1$s" on public.%1$I for update using (private.is_org_member(organization_id, '{owner,manager}')) with check (private.is_org_member(organization_id, '{owner,manager}'))$f$, t);
    execute format($f$create policy "managers delete %1$s" on public.%1$I for delete using (private.is_org_member(organization_id, '{owner,manager}'))$f$, t);
  end loop;
end $$;

-- Published events are readable by everyone (vendors browsing, the public event page).
create policy "public read visible events" on public.events for select using (private.event_visible(id));
create policy "public read visible floor plans" on public.floor_plans
  for select using (event_id is not null and private.event_visible(event_id));
create policy "public read visible landmarks" on public.landmarks for select using (private.floor_plan_visible(floor_plan_id));
create policy "public read visible sections" on public.sections for select using (private.floor_plan_visible(floor_plan_id));
create policy "public read visible booths" on public.booths
  for select using (event_id is not null and private.event_visible(event_id));
create policy "public read visible booth types" on public.booth_types for select using (private.event_visible(event_id));
create policy "public read visible tiers" on public.tiers for select using (private.event_visible(event_id));
create policy "public read visible addons" on public.addons for select using (private.event_visible(event_id));
create policy "public read visible categories" on public.event_categories for select using (private.event_visible(event_id));

-- ───────────────────────── Vendors ─────────────────────────
create policy "vendors read own profile" on public.vendors for select using (owner_user_id = (select auth.uid()));
create policy "org members read applicant profiles" on public.vendors for select using (private.vendor_visible_to_org(id));
create policy "vendors create own profile" on public.vendors for insert with check (owner_user_id = (select auth.uid()));
create policy "vendors update own profile" on public.vendors
  for update using (owner_user_id = (select auth.uid())) with check (owner_user_id = (select auth.uid()));
create policy "vendors delete own profile" on public.vendors for delete using (owner_user_id = (select auth.uid()));

create policy "vendors manage own documents" on public.vendor_documents
  for all using (private.is_my_vendor(vendor_id)) with check (private.is_my_vendor(vendor_id));
create policy "managers read applicant documents" on public.vendor_documents
  for select using (private.vendor_visible_to_org(vendor_id, '{owner,manager}'));

-- ───────────────────────── Applications ─────────────────────────
create policy "read own or org applications" on public.applications
  for select using (private.is_my_vendor(vendor_id) or private.is_org_member(organization_id, '{owner,manager,finance}'));
create policy "vendors create applications" on public.applications
  for insert with check (
    private.is_my_vendor(vendor_id)
    and status in ('draft', 'submitted')
    and organization_id = private.event_org(event_id)
    and private.event_visible(event_id)
  );
create policy "vendors edit open applications" on public.applications
  for update using (private.is_my_vendor(vendor_id) and status in ('draft', 'submitted'))
  with check (private.is_my_vendor(vendor_id) and status in ('draft', 'submitted', 'withdrawn'));
-- Organizers waitlist or decline here; awarding goes through award_booth() only.
create policy "managers decide applications" on public.applications
  for update using (private.is_org_member(organization_id, '{owner,manager}'))
  with check (private.is_org_member(organization_id, '{owner,manager}') and status in ('submitted', 'waitlisted', 'declined'));
create policy "vendors delete drafts" on public.applications
  for delete using (private.is_my_vendor(vendor_id) and status = 'draft');

create policy "read choices" on public.application_choices for select using (private.can_read_application(application_id));
create policy "vendors add choices" on public.application_choices
  for insert with check (private.can_edit_application(application_id) and state = 'pending');
create policy "vendors change choices" on public.application_choices
  for update using (private.can_edit_application(application_id))
  with check (private.can_edit_application(application_id) and state = 'pending');
create policy "vendors remove choices" on public.application_choices for delete using (private.can_edit_application(application_id));

create policy "read application addons" on public.application_addons for select using (private.can_read_application(application_id));
create policy "vendors add addons" on public.application_addons for insert with check (private.can_edit_application(application_id));
create policy "vendors change addons" on public.application_addons
  for update using (private.can_edit_application(application_id)) with check (private.can_edit_application(application_id));
create policy "vendors remove addons" on public.application_addons for delete using (private.can_edit_application(application_id));

create policy "read awards" on public.awards
  for select using (
    private.is_org_member(organization_id)
    or exists (select 1 from public.applications a where a.id = application_id and private.is_my_vendor(a.vendor_id))
  );

-- ───────────────────────── Money ─────────────────────────
create policy "read invoices" on public.invoices for select using (private.can_read_invoice(id));
create policy "read invoice lines" on public.invoice_lines for select using (private.can_read_invoice(invoice_id));
create policy "read payments" on public.payments for select using (private.can_read_invoice(invoice_id));

-- ───────────────────────── Messages and audit ─────────────────────────
create policy "read own notifications" on public.notifications
  for select using (user_id = (select auth.uid()) or private.is_my_vendor(vendor_id) or private.is_org_member(organization_id, '{owner,manager}'));
create policy "managers read audit log" on public.audit_log
  for select using (private.is_org_member(organization_id, '{owner,manager}'));

-- ───────────────────────── Designs and renders ─────────────────────────
create policy "vendors manage own designs" on public.booth_designs
  for all using (private.is_my_vendor(vendor_id)) with check (private.is_my_vendor(vendor_id));
create policy "org reads applicant designs" on public.booth_designs
  for select using (private.design_visible_to_org(event_id, vendor_id));
create policy "read renders" on public.booth_renders
  for select using (private.is_my_vendor(vendor_id) or private.design_visible_to_org(event_id, vendor_id));
create policy "vendors read own allowance" on public.render_allowances for select using (private.is_my_vendor(vendor_id));

-- private.invoice_sequences: RLS on, no policies, no grants — only security-definer functions touch it.

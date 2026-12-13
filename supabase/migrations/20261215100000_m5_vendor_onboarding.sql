-- M5 · Vendor onboarding
--
-- A vendor signs up from a link, fills a short profile (name, category, contact), then adds a
-- logo (original + cut-out), up to 3 brand colours, photos and documents with expiry dates.
-- Files live in the private "vendor-files" bucket under "<vendor_id>/…".

alter table public.vendors
  add column contact_name text,
  -- The cut-out was made automatically from a JPG (or a PNG without transparency); the app shows a note.
  add column logo_cutout_auto boolean not null default false,
  add column onboarded_at timestamptz,
  add column updated_at timestamptz not null default now(),
  add constraint vendors_one_per_user unique (owner_user_id),
  add constraint vendors_name_present check (btrim(business_name) <> '' and char_length(business_name) <= 80),
  add constraint vendors_category_present check (btrim(category) <> ''),
  add constraint vendors_colours_hex check (array_to_string(brand_colours, ',') ~ '^(#[0-9a-f]{6}(,#[0-9a-f]{6})*)?$'),
  add constraint vendors_photos_max check (cardinality(photos) <= 6),
  add constraint vendors_instagram_handle check (instagram is null or instagram ~ '^[a-z0-9._]{1,30}$'),
  add constraint vendors_description_length check (description is null or char_length(description) <= 600);

create trigger vendors_touch before update on public.vendors
  for each row execute function private.touch_updated_at();

-- Vendors cannot rate themselves; handles and colours are stored in one form.
create or replace function private.vendors_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user in ('authenticated', 'anon') then
    if tg_op = 'INSERT' then
      new.rating := null;
    elsif new.rating is distinct from old.rating then
      raise exception 'Ratings are set by organizers' using errcode = 'insufficient_privilege';
    end if;
  end if;
  new.instagram := nullif(lower(regexp_replace(btrim(coalesce(new.instagram, '')), '^@+', '')), '');
  new.brand_colours := array(select lower(btrim(c)) from unnest(new.brand_colours) with ordinality as x (c, n) order by n);
  new.business_name := btrim(new.business_name);
  return new;
end $$;

create trigger vendors_guard before insert or update on public.vendors
  for each row execute function private.vendors_guard();

-- ───────────────────────── Documents ─────────────────────────
alter table public.vendor_documents
  add column file_name text,
  add column updated_at timestamptz not null default now(),
  add constraint vendor_documents_type_present check (btrim(doc_type) <> '');

create trigger vendor_documents_touch before update on public.vendor_documents
  for each row execute function private.touch_updated_at();

-- Only organizers verify documents (through verify_vendor_document). A new file or expiry date
-- clears the verification.
create or replace function private.vendor_documents_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user in ('authenticated', 'anon') then
    if tg_op = 'INSERT' then
      new.verified_at := null;
      new.verified_by := null;
    elsif new.file_path is distinct from old.file_path or new.expires_on is distinct from old.expires_on
       or new.doc_type is distinct from old.doc_type then
      new.verified_at := null;
      new.verified_by := null;
    elsif new.verified_at is distinct from old.verified_at or new.verified_by is distinct from old.verified_by then
      raise exception 'Documents are verified by organizers' using errcode = 'insufficient_privilege';
    end if;
  end if;
  return new;
end $$;

create trigger vendor_documents_guard before insert or update on public.vendor_documents
  for each row execute function private.vendor_documents_guard();

-- Owners and managers of an organization the vendor applied to can mark a document checked.
create or replace function public.verify_vendor_document(p_document uuid, p_verified boolean default true)
returns timestamptz language plpgsql security definer set search_path = '' as $$
declare
  d public.vendor_documents;
  v timestamptz;
begin
  select * into d from public.vendor_documents where id = p_document;
  if not found or not private.vendor_visible_to_org(d.vendor_id, '{owner,manager}') then
    raise exception 'Document not found, or you cannot verify it' using errcode = 'insufficient_privilege';
  end if;
  update public.vendor_documents
     set verified_at = case when p_verified then now() end,
         verified_by = case when p_verified then (select auth.uid()) end
   where id = p_document
  returning verified_at into v;
  return v;
end $$;

revoke execute on function public.verify_vendor_document(uuid, boolean) from public, anon;
grant execute on function public.verify_vendor_document(uuid, boolean) to authenticated;

-- ───────────────────────── Files (Storage) ─────────────────────────
-- "<vendor_id>/logo/…", "<vendor_id>/photos/…", "<vendor_id>/docs/…". The vendor manages them;
-- owners and managers of an organization the vendor applied to can read them.
insert into storage.buckets (id, name, public) values ('vendor-files', 'vendor-files', false)
on conflict (id) do nothing;

do $$
begin
  if exists (select 1 from information_schema.columns
              where table_schema = 'storage' and table_name = 'buckets' and column_name = 'file_size_limit') then
    execute $q$update storage.buckets set file_size_limit = 10485760,
      allowed_mime_types = array['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml', 'application/pdf']
      where id = 'vendor-files'$q$;
  end if;
end $$;

create policy "vendors read own files" on storage.objects for select to authenticated
  using (bucket_id = 'vendor-files' and private.is_my_vendor(private.uuid_or_null((storage.foldername(name))[1])));
create policy "vendors upload own files" on storage.objects for insert to authenticated
  with check (bucket_id = 'vendor-files' and private.is_my_vendor(private.uuid_or_null((storage.foldername(name))[1])));
create policy "vendors replace own files" on storage.objects for update to authenticated
  using (bucket_id = 'vendor-files' and private.is_my_vendor(private.uuid_or_null((storage.foldername(name))[1])));
create policy "vendors delete own files" on storage.objects for delete to authenticated
  using (bucket_id = 'vendor-files' and private.is_my_vendor(private.uuid_or_null((storage.foldername(name))[1])));
create policy "organizers read applicant files" on storage.objects for select to authenticated
  using (bucket_id = 'vendor-files'
         and private.vendor_visible_to_org(private.uuid_or_null((storage.foldername(name))[1]), '{owner,manager}'));

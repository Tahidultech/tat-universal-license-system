create extension if not exists pgcrypto with schema extensions;

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create table public.software_apps (
  id uuid primary key default gen_random_uuid(),
  app_code text not null unique
    check (app_code ~ '^[A-Z0-9][A-Z0-9_-]{1,63}$'),
  app_name text not null check (length(btrim(app_name)) between 1 and 160),
  package_name text not null check (length(btrim(package_name)) between 3 and 255),
  description text,
  is_active boolean not null default true,
  security_mode text not null
    check (security_mode in ('open', 'request', 'private')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.app_licenses (
  id uuid primary key default gen_random_uuid(),
  app_code text not null references public.software_apps(app_code)
    on update cascade on delete restrict,
  license_key_hash text unique,
  device_uuid text,
  android_id_hash text,
  device_public_key text,
  username text,
  phone text,
  email text,
  organisation text,
  status text not null default 'NOT_USED'
    check (status in ('NOT_USED', 'APPROVED', 'DENIED', 'REVOKED')),
  is_active boolean not null default false,
  deactivate_at timestamptz,
  activated_at timestamptz,
  bound_at timestamptz,
  last_verified_at timestamptz,
  binding_version bigint not null default 1 check (binding_version > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint license_key_required_for_not_used
    check (status <> 'NOT_USED' or license_key_hash is not null),
  constraint active_license_must_be_approved
    check (not is_active or status = 'APPROVED'),
  constraint bound_license_has_device
    check (status <> 'APPROVED' or device_uuid is not null)
);

create unique index app_licenses_app_device_unique
  on public.app_licenses (app_code, device_uuid)
  where device_uuid is not null;
create index app_licenses_app_status_idx
  on public.app_licenses (app_code, status);
create index app_licenses_active_expiry_idx
  on public.app_licenses (is_active, deactivate_at);
create index app_licenses_last_verified_idx
  on public.app_licenses (last_verified_at desc);

create table public.license_requests (
  id uuid primary key default gen_random_uuid(),
  app_code text not null references public.software_apps(app_code)
    on update cascade on delete restrict,
  device_uuid text not null,
  android_id_hash text,
  username text not null check (length(btrim(username)) between 1 and 160),
  phone text not null check (length(btrim(phone)) between 3 and 64),
  email text not null check (email ~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'),
  organisation text not null
    check (length(btrim(organisation)) between 1 and 200),
  note text,
  status text not null default 'PENDING'
    check (status in ('PENDING', 'APPROVED', 'DENIED')),
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  license_id uuid references public.app_licenses(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index license_requests_one_pending_per_device
  on public.license_requests (app_code, device_uuid)
  where status = 'PENDING';
create index license_requests_status_created_idx
  on public.license_requests (status, created_at desc);

create table public.license_logs (
  id uuid primary key default gen_random_uuid(),
  app_code text references public.software_apps(app_code)
    on update cascade on delete set null,
  license_id uuid references public.app_licenses(id) on delete set null,
  device_uuid text,
  action text not null check (length(btrim(action)) between 1 and 120),
  details jsonb not null default '{}'::jsonb,
  performed_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index license_logs_created_idx on public.license_logs (created_at desc);
create index license_logs_app_created_idx
  on public.license_logs (app_code, created_at desc);
create index license_logs_license_created_idx
  on public.license_logs (license_id, created_at desc);

create table public.admin_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  role text not null default 'admin' check (role in ('admin', 'operator', 'viewer')),
  created_at timestamptz not null default now()
);

create trigger software_apps_set_updated_at
  before update on public.software_apps
  for each row execute function public.set_updated_at();
create trigger app_licenses_set_updated_at
  before update on public.app_licenses
  for each row execute function public.set_updated_at();
create trigger license_requests_set_updated_at
  before update on public.license_requests
  for each row execute function public.set_updated_at();

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.admin_profiles
    where id = (select auth.uid())
      and role in ('admin', 'operator', 'viewer')
  );
$$;

alter table public.software_apps enable row level security;
alter table public.app_licenses enable row level security;
alter table public.license_requests enable row level security;
alter table public.license_logs enable row level security;
alter table public.admin_profiles enable row level security;

create policy software_apps_admin_read on public.software_apps
  for select to authenticated using ((select public.is_admin()));

create policy app_licenses_admin_read on public.app_licenses
  for select to authenticated using ((select public.is_admin()));

create policy license_requests_admin_read on public.license_requests
  for select to authenticated using ((select public.is_admin()));

create policy license_logs_admin_read on public.license_logs
  for select to authenticated using ((select public.is_admin()));
create policy admin_profiles_self_or_admin_read on public.admin_profiles
  for select to authenticated
  using (id = (select auth.uid()) or (select public.is_admin()));

revoke all on public.software_apps, public.app_licenses,
  public.license_requests, public.license_logs, public.admin_profiles
  from anon, authenticated;
grant all on public.software_apps, public.app_licenses,
  public.license_requests, public.license_logs, public.admin_profiles
  to service_role;

create or replace function public.register_open_device(
  p_app_code text,
  p_device_uuid text,
  p_android_id_hash text,
  p_device_public_key text default null
)
returns public.app_licenses
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_app public.software_apps%rowtype;
  v_license public.app_licenses%rowtype;
begin
  select * into v_app
  from public.software_apps
  where app_code = p_app_code
  for share;

  if not found or not v_app.is_active then
    raise exception 'APPLICATION_DISABLED' using errcode = 'P0001';
  end if;
  if v_app.security_mode <> 'open' then
    raise exception 'SECURITY_MODE_MISMATCH' using errcode = 'P0001';
  end if;

  insert into public.app_licenses (
    app_code, device_uuid, android_id_hash, device_public_key,
    status, is_active, activated_at, bound_at
  ) values (
    p_app_code, p_device_uuid, p_android_id_hash, p_device_public_key,
    'APPROVED', true, now(), now()
  )
  on conflict (app_code, device_uuid) where device_uuid is not null
  do update set
    android_id_hash = excluded.android_id_hash,
    device_public_key = coalesce(excluded.device_public_key, app_licenses.device_public_key)
  returning * into v_license;

  return v_license;
end;
$$;

create or replace function public.submit_license_request(
  p_app_code text,
  p_device_uuid text,
  p_android_id_hash text,
  p_username text,
  p_phone text,
  p_email text,
  p_organisation text,
  p_note text default null
)
returns public.license_requests
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_app public.software_apps%rowtype;
  v_request public.license_requests%rowtype;
begin
  select * into v_app
  from public.software_apps
  where app_code = p_app_code
  for share;

  if not found or not v_app.is_active then
    raise exception 'APPLICATION_DISABLED' using errcode = 'P0001';
  end if;
  if v_app.security_mode <> 'request' then
    raise exception 'SECURITY_MODE_MISMATCH' using errcode = 'P0001';
  end if;

  insert into public.license_requests (
    app_code, device_uuid, android_id_hash, username, phone, email,
    organisation, note
  ) values (
    p_app_code, p_device_uuid, p_android_id_hash, btrim(p_username),
    btrim(p_phone), lower(btrim(p_email)), btrim(p_organisation), p_note
  )
  on conflict (app_code, device_uuid) where status = 'PENDING'
  do update set updated_at = now()
  returning * into v_request;

  return v_request;
end;
$$;

create or replace function public.activate_private_license(
  p_app_code text,
  p_license_key_hash text,
  p_device_uuid text,
  p_android_id_hash text,
  p_device_public_key text default null
)
returns public.app_licenses
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_app public.software_apps%rowtype;
  v_license public.app_licenses%rowtype;
begin
  select * into v_app
  from public.software_apps
  where app_code = p_app_code
  for share;

  if not found or not v_app.is_active then
    raise exception 'APPLICATION_DISABLED' using errcode = 'P0001';
  end if;
  if v_app.security_mode <> 'private' then
    raise exception 'SECURITY_MODE_MISMATCH' using errcode = 'P0001';
  end if;

  select * into v_license
  from public.app_licenses
  where app_code = p_app_code
    and license_key_hash = p_license_key_hash
  for update;

  if not found or v_license.status <> 'NOT_USED' or v_license.is_active then
    raise exception 'LICENSE_KEY_INVALID_OR_USED' using errcode = 'P0001';
  end if;
  if v_license.deactivate_at is not null and v_license.deactivate_at <= now() then
    raise exception 'LICENSE_EXPIRED' using errcode = 'P0001';
  end if;

  update public.app_licenses
  set device_uuid = p_device_uuid,
      android_id_hash = p_android_id_hash,
      device_public_key = p_device_public_key,
      status = 'APPROVED',
      is_active = true,
      activated_at = now(),
      bound_at = now()
  where id = v_license.id
  returning * into v_license;

  insert into public.license_logs (app_code, license_id, device_uuid, action)
  values (p_app_code, v_license.id, p_device_uuid, 'PRIVATE_LICENSE_ACTIVATED');

  return v_license;
end;
$$;

create or replace function public.review_license_request(
  p_request_id uuid,
  p_admin_id uuid,
  p_approve boolean
)
returns public.license_requests
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_request public.license_requests%rowtype;
  v_license public.app_licenses%rowtype;
begin
  if not exists (
    select 1 from public.admin_profiles
    where id = p_admin_id and role in ('admin', 'operator')
  ) then
    raise exception 'ADMIN_REQUIRED' using errcode = '42501';
  end if;

  select * into v_request
  from public.license_requests
  where id = p_request_id
  for update;

  if not found or v_request.status <> 'PENDING' then
    raise exception 'REQUEST_NOT_PENDING' using errcode = 'P0001';
  end if;

  if p_approve then
    if not exists (
      select 1 from public.software_apps
      where app_code = v_request.app_code and security_mode = 'request'
    ) then
      raise exception 'SECURITY_MODE_MISMATCH' using errcode = 'P0001';
    end if;

    insert into public.app_licenses (
      app_code, device_uuid, android_id_hash, username, phone, email,
      organisation, status, is_active, activated_at, bound_at
    ) values (
      v_request.app_code, v_request.device_uuid, v_request.android_id_hash,
      v_request.username, v_request.phone, v_request.email,
      v_request.organisation, 'APPROVED', true, now(), now()
    )
    on conflict (app_code, device_uuid) where device_uuid is not null
    do update set
      android_id_hash = excluded.android_id_hash,
      username = excluded.username,
      phone = excluded.phone,
      email = excluded.email,
      organisation = excluded.organisation,
      status = 'APPROVED',
      is_active = true,
      activated_at = coalesce(app_licenses.activated_at, now()),
      bound_at = coalesce(app_licenses.bound_at, now())
    returning * into v_license;

    update public.license_requests
    set status = 'APPROVED', reviewed_by = p_admin_id,
        reviewed_at = now(), license_id = v_license.id
    where id = p_request_id
    returning * into v_request;

    insert into public.license_logs (
      app_code, license_id, device_uuid, action, performed_by
    ) values (
      v_request.app_code, v_license.id, v_request.device_uuid,
      'REQUEST_APPROVED', p_admin_id
    );
  else
    update public.license_requests
    set status = 'DENIED', reviewed_by = p_admin_id, reviewed_at = now()
    where id = p_request_id
    returning * into v_request;

    insert into public.license_logs (
      app_code, device_uuid, action, performed_by
    ) values (
      v_request.app_code, v_request.device_uuid, 'REQUEST_DENIED', p_admin_id
    );
  end if;

  return v_request;
end;
$$;

create or replace function public.reset_device_binding(
  p_license_id uuid,
  p_admin_id uuid
)
returns public.app_licenses
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_license public.app_licenses%rowtype;
begin
  if not exists (
    select 1 from public.admin_profiles where id = p_admin_id and role = 'admin'
  ) then
    raise exception 'ADMIN_REQUIRED' using errcode = '42501';
  end if;

  select * into v_license
  from public.app_licenses
  where id = p_license_id
  for update;

  if not found then
    raise exception 'LICENSE_NOT_FOUND' using errcode = 'P0001';
  end if;

  update public.app_licenses
  set device_uuid = null,
      android_id_hash = null,
      device_public_key = null,
      binding_version = binding_version + 1,
      activated_at = null,
      bound_at = null,
      last_verified_at = null,
      status = case when license_key_hash is not null then 'NOT_USED' else 'DENIED' end,
      is_active = false
  where id = p_license_id
  returning * into v_license;

  insert into public.license_logs (
    app_code, license_id, device_uuid, action, details, performed_by
  ) values (
    v_license.app_code, v_license.id, null, 'DEVICE_BINDING_RESET',
    jsonb_build_object('binding_version', v_license.binding_version),
    p_admin_id
  );

  return v_license;
end;
$$;

revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;
revoke all on function public.register_open_device(text, text, text, text)
  from public, anon, authenticated;
revoke all on function public.submit_license_request(text, text, text, text, text, text, text, text)
  from public, anon, authenticated;
revoke all on function public.activate_private_license(text, text, text, text, text)
  from public, anon, authenticated;
revoke all on function public.review_license_request(uuid, uuid, boolean)
  from public, anon, authenticated;
revoke all on function public.reset_device_binding(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.register_open_device(text, text, text, text)
  to service_role;
grant execute on function public.submit_license_request(text, text, text, text, text, text, text, text)
  to service_role;
grant execute on function public.activate_private_license(text, text, text, text, text)
  to service_role;
grant execute on function public.review_license_request(uuid, uuid, boolean)
  to service_role;
grant execute on function public.reset_device_binding(uuid, uuid)
  to service_role;

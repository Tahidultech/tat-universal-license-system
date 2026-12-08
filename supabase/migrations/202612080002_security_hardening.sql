alter table public.license_requests
  add column device_public_key text;

create table public.edge_rate_limits (
  bucket_key text primary key,
  window_started_at timestamptz not null,
  request_count integer not null check (request_count > 0)
);
alter table public.edge_rate_limits enable row level security;
revoke all on public.edge_rate_limits from public, anon, authenticated;
grant all on public.edge_rate_limits to service_role;

create table public.license_device_challenges (
  id uuid primary key,
  app_code text not null references public.software_apps(app_code) on delete cascade,
  device_uuid text not null,
  purpose text not null check (purpose in (
    'open-registration',
    'request-submit',
    'request-status',
    'license-verification',
    'private-activation'
  )),
  challenge text not null,
  expires_at timestamptz not null,
  consumed_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.license_device_challenges enable row level security;
revoke all on public.license_device_challenges from public, anon, authenticated;
grant all on public.license_device_challenges to service_role;
create index license_device_challenges_expiry_idx
  on public.license_device_challenges (expires_at);

revoke all on public.software_apps, public.app_licenses,
  public.license_requests, public.license_logs, public.admin_profiles
  from public, anon, authenticated;

create or replace function public.consume_edge_rate_limit(
  p_bucket_key text,
  p_max_requests integer,
  p_window_seconds integer
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  if p_max_requests < 1 or p_window_seconds < 1 then
    raise exception 'INVALID_RATE_LIMIT' using errcode = '22023';
  end if;

  insert into public.edge_rate_limits as limits (
    bucket_key, window_started_at, request_count
  ) values (p_bucket_key, now(), 1)
  on conflict (bucket_key) do update
  set window_started_at = case
        when limits.window_started_at <= now() - make_interval(secs => p_window_seconds)
          then now()
        else limits.window_started_at
      end,
      request_count = case
        when limits.window_started_at <= now() - make_interval(secs => p_window_seconds)
          then 1
        else least(limits.request_count + 1, p_max_requests + 1)
      end
  returning request_count into v_count;

  if random() < 0.01 then
    delete from public.edge_rate_limits
    where window_started_at < now() - interval '1 day';
    delete from public.license_device_challenges
    where expires_at < now() - interval '1 day';
  end if;
  return v_count <= p_max_requests;
end;
$$;

create or replace function public.create_device_challenge(
  p_id uuid,
  p_app_code text,
  p_device_uuid text,
  p_purpose text,
  p_challenge text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_purpose not in (
    'open-registration',
    'request-submit',
    'request-status',
    'license-verification',
    'private-activation'
  ) then
    raise exception 'INVALID_DEVICE_CHALLENGE' using errcode = '22023';
  end if;
  insert into public.license_device_challenges (
    id, app_code, device_uuid, purpose, challenge, expires_at
  ) values (
    p_id, p_app_code, p_device_uuid, p_purpose, p_challenge, now() + interval '2 minutes'
  );
end;
$$;

create or replace function public.consume_device_challenge(
  p_id uuid,
  p_app_code text,
  p_device_uuid text,
  p_purpose text,
  p_challenge text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.license_device_challenges
  set consumed_at = now()
  where id = p_id
    and app_code = p_app_code
    and device_uuid = p_device_uuid
    and purpose = p_purpose
    and challenge = p_challenge
    and consumed_at is null
    and expires_at > now();
  return found;
end;
$$;

drop function public.register_open_device(text, text, text, text);
create or replace function public.register_open_device(
  p_app_code text,
  p_device_uuid text,
  p_android_id_hash text,
  p_device_public_key text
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
  if p_device_public_key is null or length(p_device_public_key) > 2048 then
    raise exception 'DEVICE_KEY_REQUIRED' using errcode = 'P0001';
  end if;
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
  do update set last_verified_at = now()
  where app_licenses.android_id_hash = excluded.android_id_hash
    and app_licenses.device_public_key = excluded.device_public_key
    and app_licenses.status = 'APPROVED'
    and app_licenses.is_active
  returning * into v_license;

  if not found then
    raise exception 'DEVICE_BINDING_MISMATCH' using errcode = 'P0001';
  end if;
  return v_license;
end;
$$;

drop function public.submit_license_request(text, text, text, text, text, text, text, text);
create function public.submit_license_request(
  p_app_code text,
  p_device_uuid text,
  p_android_id_hash text,
  p_username text,
  p_phone text,
  p_email text,
  p_organisation text,
  p_note text,
  p_device_public_key text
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
  if p_device_public_key is null or length(p_device_public_key) > 2048 then
    raise exception 'DEVICE_KEY_REQUIRED' using errcode = 'P0001';
  end if;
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
    app_code, device_uuid, android_id_hash, device_public_key, username,
    phone, email, organisation, note
  ) values (
    p_app_code, p_device_uuid, p_android_id_hash, p_device_public_key,
    btrim(p_username), btrim(p_phone), lower(btrim(p_email)),
    btrim(p_organisation), p_note
  )
  on conflict (app_code, device_uuid) where status = 'PENDING'
  do update set updated_at = now()
  where license_requests.android_id_hash is not distinct from excluded.android_id_hash
    and license_requests.device_public_key = excluded.device_public_key
  returning * into v_request;

  if not found then
    raise exception 'DEVICE_BINDING_MISMATCH' using errcode = 'P0001';
  end if;
  return v_request;
end;
$$;

drop function public.activate_private_license(text, text, text, text, text);
create or replace function public.activate_private_license(
  p_app_code text,
  p_license_key_hash text,
  p_device_uuid text,
  p_android_id_hash text,
  p_device_public_key text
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
  if p_device_public_key is null or length(p_device_public_key) > 2048 then
    raise exception 'DEVICE_KEY_REQUIRED' using errcode = 'P0001';
  end if;
  select * into v_app from public.software_apps
  where app_code = p_app_code for share;
  if not found or not v_app.is_active then
    raise exception 'APPLICATION_DISABLED' using errcode = 'P0001';
  end if;
  if v_app.security_mode <> 'private' then
    raise exception 'SECURITY_MODE_MISMATCH' using errcode = 'P0001';
  end if;

  select * into v_license from public.app_licenses
  where app_code = p_app_code and license_key_hash = p_license_key_hash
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

  select * into v_request from public.license_requests
  where id = p_request_id for update;
  if not found or v_request.status <> 'PENDING' then
    raise exception 'REQUEST_NOT_PENDING' using errcode = 'P0001';
  end if;

  if p_approve then
    if v_request.device_public_key is null or not exists (
      select 1 from public.software_apps
      where app_code = v_request.app_code
        and security_mode = 'request'
        and is_active
    ) then
      raise exception 'SECURITY_MODE_MISMATCH' using errcode = 'P0001';
    end if;
    insert into public.app_licenses (
      app_code, device_uuid, android_id_hash, device_public_key,
      username, phone, email, organisation, status, is_active, activated_at, bound_at
    ) values (
      v_request.app_code, v_request.device_uuid, v_request.android_id_hash,
      v_request.device_public_key, v_request.username, v_request.phone,
      v_request.email, v_request.organisation, 'APPROVED', true, now(), now()
    )
    on conflict (app_code, device_uuid) where device_uuid is not null
    do update set
      username = excluded.username,
      phone = excluded.phone,
      email = excluded.email,
      organisation = excluded.organisation
    where app_licenses.android_id_hash is not distinct from excluded.android_id_hash
      and app_licenses.device_public_key = excluded.device_public_key
      and app_licenses.status = 'APPROVED'
      and app_licenses.is_active
    returning * into v_license;
    if not found then
      raise exception 'DEVICE_BINDING_MISMATCH' using errcode = 'P0001';
    end if;

    update public.license_requests
    set status = 'APPROVED', reviewed_by = p_admin_id,
        reviewed_at = now(), license_id = v_license.id
    where id = p_request_id returning * into v_request;
    insert into public.license_logs (
      app_code, license_id, device_uuid, action, performed_by
    ) values (
      v_request.app_code, v_license.id, v_request.device_uuid,
      'REQUEST_APPROVED', p_admin_id
    );
  else
    update public.license_requests
    set status = 'DENIED', reviewed_by = p_admin_id, reviewed_at = now()
    where id = p_request_id returning * into v_request;
    insert into public.license_logs (
      app_code, device_uuid, action, performed_by
    ) values (
      v_request.app_code, v_request.device_uuid, 'REQUEST_DENIED', p_admin_id
    );
  end if;
  return v_request;
end;
$$;

revoke all on function public.consume_edge_rate_limit(text, integer, integer)
  from public, anon, authenticated;
revoke all on function public.create_device_challenge(uuid, text, text, text, text)
  from public, anon, authenticated;
revoke all on function public.consume_device_challenge(uuid, text, text, text, text)
  from public, anon, authenticated;
revoke all on function public.register_open_device(text, text, text, text)
  from public, anon, authenticated;
revoke all on function public.submit_license_request(text, text, text, text, text, text, text, text, text)
  from public, anon, authenticated;
revoke all on function public.activate_private_license(text, text, text, text, text)
  from public, anon, authenticated;
revoke all on function public.review_license_request(uuid, uuid, boolean)
  from public, anon, authenticated;
grant execute on function public.consume_edge_rate_limit(text, integer, integer)
  to service_role;
grant execute on function public.create_device_challenge(uuid, text, text, text, text)
  to service_role;
grant execute on function public.consume_device_challenge(uuid, text, text, text, text)
  to service_role;
grant execute on function public.register_open_device(text, text, text, text)
  to service_role;
grant execute on function public.submit_license_request(text, text, text, text, text, text, text, text, text)
  to service_role;
grant execute on function public.activate_private_license(text, text, text, text, text)
  to service_role;
grant execute on function public.review_license_request(uuid, uuid, boolean)
  to service_role;

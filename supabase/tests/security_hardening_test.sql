create extension if not exists pgtap with schema extensions;
begin;
set local search_path = public, extensions;

select plan(20);

insert into public.software_apps (app_code, app_name, package_name, security_mode)
values
  ('TAT_TEST_OPEN', 'Security Test Open', 'com.tat.test.open', 'open'),
  ('TAT_TEST_REQUEST', 'Security Test Request', 'com.tat.test.request', 'request'),
  ('TAT_TEST_PRIVATE', 'Security Test Private', 'com.tat.test.private', 'private');

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password,
  email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
  ('10000000-0000-4000-8000-000000000001', null, 'authenticated', 'authenticated',
   'tat-admin-test@example.test', '', now(), '{}'::jsonb, '{}'::jsonb, now(), now()),
  ('10000000-0000-4000-8000-000000000002', null, 'authenticated', 'authenticated',
   'tat-operator-test@example.test', '', now(), '{}'::jsonb, '{}'::jsonb, now(), now());

insert into public.admin_profiles (id, role)
values
  ('10000000-0000-4000-8000-000000000001', 'admin'),
  ('10000000-0000-4000-8000-000000000002', 'operator');

select ok(
  not has_table_privilege('anon', 'public.app_licenses', 'SELECT'),
  'anonymous clients cannot read license rows directly'
);
select ok(
  not has_table_privilege('authenticated', 'public.app_licenses', 'INSERT'),
  'authenticated clients cannot insert license rows directly'
);
select ok(
  not has_function_privilege(
    'anon',
    'public.register_open_device(text,text,text,text)',
    'EXECUTE'
  ),
  'anonymous clients cannot execute licensing RPCs'
);
select ok(
  not has_function_privilege(
    'authenticated',
    'public.reset_device_binding(uuid,uuid)',
    'EXECUTE'
  ),
  'authenticated clients cannot directly reset bindings'
);

select ok(
  public.consume_edge_rate_limit('security-hardening-test', 1, 60),
  'first request in a rate-limit window is accepted'
);
select ok(
  not public.consume_edge_rate_limit('security-hardening-test', 1, 60),
  'requests over the configured rate limit are rejected'
);

select public.create_device_challenge(
  '20000000-0000-4000-8000-000000000001',
  'TAT_TEST_OPEN',
  '30000000-0000-4000-8000-000000000001',
  'open-registration',
  'test-challenge-nonce'
);
select ok(
  public.consume_device_challenge(
    '20000000-0000-4000-8000-000000000001',
    'TAT_TEST_OPEN',
    '30000000-0000-4000-8000-000000000001',
    'open-registration',
    'test-challenge-nonce'
  ),
  'a valid device challenge can be consumed once'
);
select ok(
  not public.consume_device_challenge(
    '20000000-0000-4000-8000-000000000001',
    'TAT_TEST_OPEN',
    '30000000-0000-4000-8000-000000000001',
    'open-registration',
    'test-challenge-nonce'
  ),
  'a consumed device challenge cannot be replayed'
);

select is(
  (public.register_open_device(
    'TAT_TEST_OPEN',
    '30000000-0000-4000-8000-000000000001',
    'android-hash-a',
    'public-key-a'
  )).device_public_key,
  'public-key-a',
  'open registration binds the first device public key'
);
select throws_ok(
  $$select public.register_open_device(
    'TAT_TEST_OPEN',
    '30000000-0000-4000-8000-000000000001',
    'android-hash-b',
    'public-key-b'
  )$$,
  'P0001',
  'DEVICE_BINDING_MISMATCH',
  'open registration cannot overwrite a device binding'
);

select public.submit_license_request(
  'TAT_TEST_REQUEST',
  '30000000-0000-4000-8000-000000000002',
  'android-hash-request',
  'Test User',
  '+1 555 0100',
  'user@example.test',
  'Test Organisation',
  null,
  'request-public-key'
);
select is(
  (public.review_license_request(
    (select id from public.license_requests
     where app_code = 'TAT_TEST_REQUEST'
       and device_uuid = '30000000-0000-4000-8000-000000000002'),
    '10000000-0000-4000-8000-000000000002',
    true
  )).status,
  'APPROVED',
  'an operator can approve a pending request'
);
select is(
  (select device_public_key from public.app_licenses
   where app_code = 'TAT_TEST_REQUEST'
     and device_uuid = '30000000-0000-4000-8000-000000000002'),
  'request-public-key',
  'request approval preserves the device public key'
);

insert into public.app_licenses (
  id, app_code, license_key_hash, device_uuid, android_id_hash,
  device_public_key, status, is_active, activated_at, bound_at
) values (
  '40000000-0000-4000-8000-000000000001',
  'TAT_TEST_PRIVATE',
  'private-key-hash',
  '30000000-0000-4000-8000-000000000003',
  'android-hash-private',
  'private-public-key',
  'NOT_USED',
  false,
  null,
  null
);
select is(
  (public.activate_private_license(
    'TAT_TEST_PRIVATE',
    'private-key-hash',
    '30000000-0000-4000-8000-000000000003',
    'android-hash-private',
    'private-public-key'
  )).status,
  'APPROVED',
  'private activation binds an unused license'
);
select throws_ok(
  $$select public.activate_private_license(
    'TAT_TEST_PRIVATE',
    'private-key-hash',
    '30000000-0000-4000-8000-000000000004',
    'android-hash-other',
    'other-public-key'
  )$$,
  'P0001',
  'LICENSE_KEY_INVALID_OR_USED',
  'a private license cannot be activated on a second device'
);

insert into public.app_licenses (
  app_code, license_key_hash, status, is_active, deactivate_at
) values (
  'TAT_TEST_PRIVATE',
  'expired-private-key-hash',
  'NOT_USED',
  false,
  now() - interval '1 minute'
);
select throws_ok(
  $$select public.activate_private_license(
    'TAT_TEST_PRIVATE',
    'expired-private-key-hash',
    '30000000-0000-4000-8000-000000000005',
    'android-hash-expired',
    'expired-public-key'
  )$$,
  'P0001',
  'LICENSE_EXPIRED',
  'expired private licenses cannot be activated'
);

insert into public.app_licenses (
  id, app_code, license_key_hash, device_uuid, android_id_hash,
  device_public_key, status, is_active, activated_at, bound_at
) values (
  '40000000-0000-4000-8000-000000000002',
  'TAT_TEST_PRIVATE',
  'reset-private-key-hash',
  '30000000-0000-4000-8000-000000000006',
  'android-hash-reset',
  'reset-public-key',
  'APPROVED',
  true,
  now(),
  now()
);
select throws_ok(
  $$select public.reset_device_binding(
    '40000000-0000-4000-8000-000000000002',
    '10000000-0000-4000-8000-000000000002'
  )$$,
  '42501',
  'ADMIN_REQUIRED',
  'operators cannot reset device bindings'
);
select is(
  (public.reset_device_binding(
    '40000000-0000-4000-8000-000000000002',
    '10000000-0000-4000-8000-000000000001'
  )).binding_version,
  2::bigint,
  'an administrator reset increments the binding version'
);
select is(
  (select status from public.app_licenses
   where id = '40000000-0000-4000-8000-000000000002'),
  'NOT_USED',
  'binding reset returns a keyed private license to unused status'
);
select is(
  (select device_uuid from public.app_licenses
   where id = '40000000-0000-4000-8000-000000000002'),
  null,
  'binding reset removes the old device UUID'
);
select is(
  (select device_public_key from public.app_licenses
   where id = '40000000-0000-4000-8000-000000000002'),
  null,
  'binding reset removes the old device public key'
);

select * from finish();
rollback;

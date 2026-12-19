-- One global lock/cooldown for all manual sync requests.
create table if not exists irrigation_private.sync_control (
  singleton boolean primary key default true check (singleton),
  last_attempt_at timestamptz,
  last_success_at timestamptz,
  lease_until timestamptz,
  lease_token uuid,
  last_error text,
  check ((lease_until is null) = (lease_token is null))
);
insert into irrigation_private.sync_control(singleton) values (true) on conflict (singleton) do nothing;

revoke all on irrigation_private.sync_control from public, anon, authenticated;
grant select, insert, update, delete on irrigation_private.sync_control to service_role;

create or replace function irrigation_private.claim_sync()
returns table(status text, token uuid, retry_after_seconds integer)
language plpgsql
security definer
set search_path = pg_catalog, irrigation_private
as $$
declare
  s irrigation_private.sync_control%rowtype;
  t timestamptz;
  new_token uuid;
begin
  select * into strict s from irrigation_private.sync_control where singleton for update;
  t := clock_timestamp();
  if s.lease_until is not null and s.lease_until > t then
    return query select 'running'::text, null::uuid, greatest(1, ceil(extract(epoch from s.lease_until - t))::integer);
    return;
  end if;
  if s.last_attempt_at is not null and s.last_attempt_at + interval '5 minutes' > t then
    return query select 'cooldown'::text, null::uuid, greatest(1, ceil(extract(epoch from s.last_attempt_at + interval '5 minutes' - t))::integer);
    return;
  end if;
  new_token := gen_random_uuid();
  update irrigation_private.sync_control
  set last_attempt_at = t, lease_token = new_token, lease_until = t + interval '15 minutes', last_error = null
  where singleton;
  return query select 'claimed'::text, new_token, 0;
end;
$$;
revoke all on function irrigation_private.claim_sync() from public, anon, authenticated;
grant execute on function irrigation_private.claim_sync() to service_role;

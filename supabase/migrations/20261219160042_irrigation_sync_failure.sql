-- Store safe error codes and release the lease after failed syncs.
create or replace function irrigation_private.fail_sync(p_token uuid, p_error_code text)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, irrigation_private
as $$
declare affected integer;
begin
  if p_token is null or p_error_code is null or p_error_code !~ '^[a-z0-9_]{1,64}$' then
    raise exception 'invalid sync failure arguments' using errcode = '22023';
  end if;
  update irrigation_private.sync_control
  set lease_token = null, lease_until = null, last_error = p_error_code
  where singleton and lease_token = p_token and lease_until > clock_timestamp();
  get diagnostics affected = row_count;
  return affected = 1;
end;
$$;
revoke all on function irrigation_private.fail_sync(uuid, text) from public, anon, authenticated;
grant execute on function irrigation_private.fail_sync(uuid, text) to service_role;

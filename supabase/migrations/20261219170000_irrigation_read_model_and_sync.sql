-- PG2 irrigation read model and one-way Sheets -> Supabase snapshot sync.
-- Source: Google Sheets ZPAS637 + Index Solar. Dashboard remains read-only.

create table if not exists irrigation_private.sync_runs (
  id uuid primary key default gen_random_uuid(),
  trigger_kind text not null check (trigger_kind in ('manual', 'daily', 'bootstrap')),
  status text not null check (status in ('staging', 'promoted', 'failed')),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  activity_snapshot_id bigint,
  index_snapshot_id bigint,
  activity_rows integer,
  index_rows integer,
  error_code text,
  notes text
);

alter table irrigation_stage.snapshots
  add column if not exists sync_run_id uuid references irrigation_private.sync_runs(id);

alter table irrigation_private.sync_control
  add column if not exists active_activity_snapshot_id bigint references irrigation_stage.snapshots(id),
  add column if not exists active_index_snapshot_id bigint references irrigation_stage.snapshots(id);

-- Bootstrap the latest complete full captures already present in staging.
do $bootstrap$
declare
  v_activity_id bigint;
  v_index_id bigint;
  v_activity_count integer;
  v_index_count integer;
  v_run_id uuid := gen_random_uuid();
begin
  select s.id, s.expected_rows into v_activity_id, v_activity_count
  from irrigation_stage.snapshots s
  where s.source_name = 'ZPAS637' and s.capture_kind = 'full'
  order by s.captured_at desc, s.id desc limit 1;

  select s.id, s.expected_rows into v_index_id, v_index_count
  from irrigation_stage.snapshots s
  where s.source_name = 'Index Solar' and s.capture_kind = 'full'
  order by s.captured_at desc, s.id desc limit 1;

  if v_activity_id is not null and v_index_id is not null then
    if (select count(*) from irrigation_stage.rows where snapshot_id = v_activity_id) <> v_activity_count
       or (select count(*) from irrigation_stage.rows where snapshot_id = v_index_id) <> v_index_count then
      raise exception 'Latest full staging snapshots are incomplete; refusing bootstrap promotion';
    end if;

    insert into irrigation_private.sync_runs (
      id, trigger_kind, status, finished_at, activity_snapshot_id, index_snapshot_id,
      activity_rows, index_rows, notes
    ) values (
      v_run_id, 'bootstrap', 'promoted', now(), v_activity_id, v_index_id,
      v_activity_count, v_index_count, 'Activated complete full snapshots already staged before this migration.'
    );

    update irrigation_stage.snapshots set sync_run_id = v_run_id
    where id in (v_activity_id, v_index_id);

    update irrigation_private.sync_control
    set active_activity_snapshot_id = v_activity_id,
        active_index_snapshot_id = v_index_id,
        last_success_at = coalesce(last_success_at, now())
    where singleton = true;
  end if;
end
$bootstrap$;

create or replace function public.irrigation_try_numeric(p_value jsonb)
returns numeric
language plpgsql
immutable
parallel safe
set search_path = pg_catalog
as $$
declare
  v_text text;
begin
  if p_value is null or jsonb_typeof(p_value) = 'null' then return null; end if;
  v_text := p_value #>> '{}';
  if v_text is null or btrim(v_text) = '' then return null; end if;
  return v_text::numeric;
exception when invalid_text_representation or numeric_value_out_of_range then
  return null;
end;
$$;

create or replace function public.irrigation_parse_gviz_date(p_value text)
returns date
language plpgsql
immutable
parallel safe
set search_path = pg_catalog
as $$
declare
  m text[];
begin
  if p_value is null or btrim(p_value) = '' then return null; end if;
  m := regexp_match(p_value, '^Date\(([0-9]{4}),([0-9]{1,2}),([0-9]{1,2})');
  if m is not null then
    return make_date(m[1]::integer, m[2]::integer + 1, m[3]::integer);
  end if;
  if p_value ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then return p_value::date; end if;
  return null;
exception when datetime_field_overflow or invalid_datetime_format then
  return null;
end;
$$;

grant execute on function public.irrigation_try_numeric(jsonb) to anon, authenticated, service_role;
grant execute on function public.irrigation_parse_gviz_date(text) to anon, authenticated, service_role;

create or replace view public.irrigation_activities as
select
  r.source_row_number as id,
  r.source_row_number,
  s.id as source_snapshot_id,
  public.irrigation_parse_gviz_date(r.values_json->>1) as activity_date,
  nullif(r.values_json->>0, '') as month_label,
  nullif(r.values_json->>2, '') as wilayah,
  nullif(r.values_json->>3, '') as lokasi,
  nullif(r.values_json->>4, '') as engine_code,
  nullif(r.values_json->>5, '') as irigator_code,
  nullif(r.values_json->>6, '') as jenis_irigator,
  public.irrigation_try_numeric(r.values_json->7) as plan_time_hours,
  public.irrigation_try_numeric(r.values_json->8) as area_ha,
  public.irrigation_try_numeric(r.values_json->9) as average_speed,
  public.irrigation_try_numeric(r.values_json->10) as spray_thickness,
  public.irrigation_try_numeric(r.values_json->11) as prepare_hours,
  public.irrigation_try_numeric(r.values_json->12) as operating_hours,
  public.irrigation_try_numeric(r.values_json->13) as waiting_hours,
  public.irrigation_try_numeric(r.values_json->14) as repair_hours,
  public.irrigation_try_numeric(r.values_json->15) as down_hours,
  public.irrigation_try_numeric(r.values_json->16) as standby_hours,
  public.irrigation_try_numeric(r.values_json->17) as off_hours,
  public.irrigation_try_numeric(r.values_json->18) as total_operating_hours,
  public.irrigation_try_numeric(r.values_json->19) as total_available_hours,
  public.irrigation_try_numeric(r.values_json->20) as total_time_hours,
  public.irrigation_try_numeric(r.values_json->21) as availability_pct,
  public.irrigation_try_numeric(r.values_json->22) as utilization_pct,
  public.irrigation_try_numeric(r.values_json->23) as water_m3,
  public.irrigation_try_numeric(r.values_json->24) as diesel_liters,
  public.irrigation_try_numeric(r.values_json->25) as diesel_cost,
  public.irrigation_try_numeric(r.values_json->26) as labor_cost,
  public.irrigation_try_numeric(r.values_json->27) as equipment_cost,
  public.irrigation_try_numeric(r.values_json->28) as total_cost,
  public.irrigation_try_numeric(r.values_json->29) as cost_per_ha,
  public.irrigation_try_numeric(r.values_json->30) as kwh,
  public.irrigation_try_numeric(r.values_json->31) as ha_per_day,
  public.irrigation_try_numeric(r.values_json->32) as ha_per_hour,
  public.irrigation_try_numeric(r.values_json->33) as diesel_liters_per_hour,
  public.irrigation_try_numeric(r.values_json->34) as diesel_liters_per_ha,
  nullif(r.values_json->>35, '') as jenis_engine,
  nullif(r.values_json->>36, '') as source_lokasi,
  nullif(r.values_json->>37, '') as source_irigator,
  public.irrigation_try_numeric(r.values_json->38) as power_engine
from irrigation_private.sync_control c
join irrigation_stage.snapshots s on s.id = c.active_activity_snapshot_id and s.source_name = 'ZPAS637'
join irrigation_stage.rows r on r.snapshot_id = s.id
where c.singleton = true;

create or replace view public.solar_index as
select
  r.source_row_number as id,
  r.source_row_number,
  s.id as source_snapshot_id,
  nullif(r.values_json->>0, '') as engine_code,
  nullif(r.values_json->>1, '') as jenis_engine,
  public.irrigation_parse_gviz_date(r.values_json->>2) as activity_date,
  nullif(r.values_json->>3, '') as wilayah,
  nullif(r.values_json->>4, '') as lokasi,
  nullif(r.values_json->>5, '') as irigator_code,
  nullif(r.values_json->>6, '') as jenis_irigator,
  public.irrigation_try_numeric(r.values_json->7) as diesel_liters,
  public.irrigation_try_numeric(r.values_json->8) as operating_hours,
  public.irrigation_try_numeric(r.values_json->9) as liters_per_hour_sheet,
  public.irrigation_try_numeric(r.values_json->10) as calibration_liters_per_hour,
  nullif(r.values_json->>11, '') as justification_sheet,
  public.irrigation_try_numeric(r.values_json->12) as deviation_liters_per_hour_sheet,
  nullif(r.values_json->>13, '') as difference_text,
  nullif(r.values_json->>14, '') as reason_text
from irrigation_private.sync_control c
join irrigation_stage.snapshots s on s.id = c.active_index_snapshot_id and s.source_name = 'Index Solar'
join irrigation_stage.rows r on r.snapshot_id = s.id
where c.singleton = true;

create or replace view public.irrigation_sync_status as
select
  c.last_attempt_at,
  c.last_success_at,
  (c.lease_until is not null and c.lease_until > now()) as is_running,
  c.last_error as last_error_code,
  c.active_activity_snapshot_id,
  c.active_index_snapshot_id,
  r.id as latest_run_id,
  r.trigger_kind as latest_trigger,
  r.status as latest_status,
  r.started_at as latest_started_at,
  r.finished_at as latest_finished_at,
  r.activity_rows,
  r.index_rows
from irrigation_private.sync_control c
left join lateral (
  select * from irrigation_private.sync_runs order by started_at desc, id desc limit 1
) r on true
where c.singleton = true;

-- Public read-only dashboard surface. Source rows remain private and writes are RPC-only.
grant select on public.irrigation_activities, public.solar_index, public.irrigation_sync_status to anon, authenticated;
revoke insert, update, delete, truncate, references, trigger on public.irrigation_activities, public.solar_index, public.irrigation_sync_status from anon, authenticated;

-- Service-role-only RPCs used by the Edge Function.
create or replace function public.irrigation_claim_sync()
returns table(status text, token uuid, retry_after_seconds integer)
language sql
security definer
set search_path = pg_catalog, irrigation_private
as $$ select * from irrigation_private.claim_sync(); $$;

create or replace function public.irrigation_create_run(p_trigger_kind text)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, irrigation_private
as $$
declare v_id uuid;
begin
  if p_trigger_kind not in ('manual','daily') then raise exception 'invalid_trigger'; end if;
  insert into irrigation_private.sync_runs(trigger_kind,status) values (p_trigger_kind,'staging') returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.irrigation_create_snapshot(p_run_id uuid,p_source_name text,p_columns jsonb,p_expected_rows integer,p_notes text default null)
returns bigint
language plpgsql
security definer
set search_path = pg_catalog, irrigation_private, irrigation_stage
as $$
declare v_id bigint;
begin
  if p_source_name not in ('ZPAS637','Index Solar') or jsonb_typeof(p_columns) <> 'array' or p_expected_rows < 1 or p_expected_rows > 100000 then
    raise exception 'invalid_snapshot_metadata';
  end if;
  if not exists (select 1 from irrigation_private.sync_runs where id=p_run_id and status='staging') then raise exception 'invalid_sync_run'; end if;
  insert into irrigation_stage.snapshots(source_name,capture_kind,columns_json,expected_rows,notes,sync_run_id)
  values (p_source_name,'full',p_columns,p_expected_rows,p_notes,p_run_id)
  returning id into v_id;
  if p_source_name='ZPAS637' then update irrigation_private.sync_runs set activity_snapshot_id=v_id,activity_rows=p_expected_rows where id=p_run_id;
  else update irrigation_private.sync_runs set index_snapshot_id=v_id,index_rows=p_expected_rows where id=p_run_id; end if;
  return v_id;
end;
$$;

create or replace function public.irrigation_insert_snapshot_rows(p_snapshot_id bigint,p_rows jsonb)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, irrigation_stage
as $$
declare v_count integer;
begin
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) < 1 or jsonb_array_length(p_rows) > 500 then raise exception 'invalid_row_batch'; end if;
  if not exists(select 1 from irrigation_stage.snapshots where id=p_snapshot_id) then raise exception 'invalid_snapshot'; end if;
  if exists(select 1 from jsonb_array_elements(p_rows) e where jsonb_typeof(e->'values_json') <> 'array' or (e->>'source_row_number') !~ '^[0-9]{1,8}$') then raise exception 'invalid_row_payload'; end if;
  insert into irrigation_stage.rows(snapshot_id,source_row_number,values_json)
  select p_snapshot_id,x.source_row_number,x.values_json
  from jsonb_to_recordset(p_rows) as x(source_row_number integer,values_json jsonb);
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

create or replace function public.irrigation_promote_sync(p_run_id uuid,p_activity_snapshot_id bigint,p_index_snapshot_id bigint,p_token uuid)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, irrigation_private, irrigation_stage
as $$
declare v_ac integer; v_ix integer; v_ac_expected integer; v_ix_expected integer; v_updated integer;
begin
  select count(*),max(expected_rows) into v_ac,v_ac_expected from irrigation_stage.rows r join irrigation_stage.snapshots s on s.id=r.snapshot_id where r.snapshot_id=p_activity_snapshot_id and s.source_name='ZPAS637' and s.sync_run_id=p_run_id;
  select count(*),max(expected_rows) into v_ix,v_ix_expected from irrigation_stage.rows r join irrigation_stage.snapshots s on s.id=r.snapshot_id where r.snapshot_id=p_index_snapshot_id and s.source_name='Index Solar' and s.sync_run_id=p_run_id;
  if v_ac is null or v_ix is null or v_ac < 1 or v_ix < 1 or v_ac <> v_ac_expected or v_ix <> v_ix_expected then raise exception 'snapshot_incomplete'; end if;
  update irrigation_private.sync_control set active_activity_snapshot_id=p_activity_snapshot_id,active_index_snapshot_id=p_index_snapshot_id,last_success_at=now(),lease_until=null,lease_token=null,last_error=null
  where singleton=true and lease_token=p_token and lease_until > clock_timestamp();
  get diagnostics v_updated = row_count;
  if v_updated <> 1 then raise exception 'sync_lease_lost'; end if;
  update irrigation_private.sync_runs set status='promoted',finished_at=now(),activity_snapshot_id=p_activity_snapshot_id,index_snapshot_id=p_index_snapshot_id,activity_rows=v_ac,index_rows=v_ix where id=p_run_id and status='staging';
  update irrigation_stage.snapshots set notes=concat_ws(' | ',nullif(notes,''),'promoted') where id in (p_activity_snapshot_id,p_index_snapshot_id);
  return true;
end;
$$;

create or replace function public.irrigation_fail_sync(p_run_id uuid,p_token uuid,p_error_code text)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, irrigation_private
as $$
declare v_ok boolean;
begin
  v_ok := irrigation_private.fail_sync(p_token,p_error_code);
  update irrigation_private.sync_runs set status='failed',finished_at=now(),error_code=p_error_code where id=p_run_id and status='staging';
  return v_ok;
end;
$$;

revoke all on function public.irrigation_claim_sync() from public, anon, authenticated;
revoke all on function public.irrigation_create_run(text) from public, anon, authenticated;
revoke all on function public.irrigation_create_snapshot(uuid,text,jsonb,integer,text) from public, anon, authenticated;
revoke all on function public.irrigation_insert_snapshot_rows(bigint,jsonb) from public, anon, authenticated;
revoke all on function public.irrigation_promote_sync(uuid,bigint,bigint,uuid) from public, anon, authenticated;
revoke all on function public.irrigation_fail_sync(uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.irrigation_claim_sync() to service_role;
grant execute on function public.irrigation_create_run(text) to service_role;
grant execute on function public.irrigation_create_snapshot(uuid,text,jsonb,integer,text) to service_role;
grant execute on function public.irrigation_insert_snapshot_rows(bigint,jsonb) to service_role;
grant execute on function public.irrigation_promote_sync(uuid,bigint,bigint,uuid) to service_role;
grant execute on function public.irrigation_fail_sync(uuid,uuid,text) to service_role;

notify pgrst, 'reload schema';

-- Private raw snapshot staging for manual/daily irrigation data ingestion.
create schema if not exists irrigation_stage;
create schema if not exists irrigation_private;

revoke all on schema irrigation_stage from public, anon, authenticated;
revoke all on schema irrigation_private from public, anon, authenticated;

grant usage on schema irrigation_stage, irrigation_private to service_role;

create table if not exists irrigation_stage.snapshots (
  id bigint generated always as identity primary key,
  source_name text not null check (source_name in ('ZPAS637', 'Index Solar')),
  captured_at timestamptz not null default now(),
  capture_kind text not null check (capture_kind in ('sample', 'full')),
  columns_json jsonb not null check (jsonb_typeof(columns_json) = 'array'),
  expected_rows integer not null check (expected_rows >= 0),
  notes text
);

create table if not exists irrigation_stage.rows (
  snapshot_id bigint not null references irrigation_stage.snapshots(id),
  source_row_number integer not null check (source_row_number >= 2),
  values_json jsonb not null check (jsonb_typeof(values_json) = 'array'),
  primary key (snapshot_id, source_row_number)
);

alter table irrigation_stage.snapshots enable row level security;
alter table irrigation_stage.rows enable row level security;
revoke all on irrigation_stage.snapshots, irrigation_stage.rows from public, anon, authenticated;
grant select, insert, update, delete on irrigation_stage.snapshots, irrigation_stage.rows to service_role;
grant usage, select on all sequences in schema irrigation_stage to service_role;

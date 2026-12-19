-- Escape-free opening parenthesis in POSIX regex (Google GViz uses Date(y,m,d)).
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
  m := regexp_match(p_value, '^Date[(]([0-9]{4}),([0-9]{1,2}),([0-9]{1,2})');
  if m is not null then
    return make_date(m[1]::integer, m[2]::integer + 1, m[3]::integer);
  end if;
  if p_value ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then return p_value::date; end if;
  return null;
exception when datetime_field_overflow or invalid_datetime_format then
  return null;
end;
$$;
notify pgrst, 'reload schema';

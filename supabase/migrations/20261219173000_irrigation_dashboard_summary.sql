-- Small server-side rollup for fast initial feedback while full detail pages load.
create or replace view public.irrigation_dashboard_summary as
select
  source_snapshot_id,
  count(*)::bigint as activity_count,
  min(activity_date) as first_activity_date,
  max(activity_date) as last_activity_date,
  coalesce(sum(area_ha), 0)::numeric as total_area_ha,
  coalesce(sum(case
    when upper(coalesce(jenis_engine, '')) = 'SPE' or coalesce(engine_code, '') like 'SPE%' then 0
    else coalesce(diesel_liters, 0)
  end), 0)::numeric as total_diesel_liters,
  coalesce(sum(operating_hours), 0)::numeric as total_operating_hours,
  coalesce(sum(case
    when coalesce(total_cost, 0) = 0 then coalesce(diesel_cost, 0) + coalesce(labor_cost, 0) + coalesce(equipment_cost, 0)
    else total_cost
  end), 0)::numeric as total_cost,
  coalesce(sum(water_m3), 0)::numeric as total_water_m3
from public.irrigation_activities
group by source_snapshot_id;

grant select on public.irrigation_dashboard_summary to anon, authenticated;
revoke insert, update, delete, truncate, references, trigger on public.irrigation_dashboard_summary from anon, authenticated;

notify pgrst, 'reload schema';

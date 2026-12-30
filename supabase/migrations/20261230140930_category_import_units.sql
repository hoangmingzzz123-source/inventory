-- Reviewed units and categories share one transaction. No changes to the
-- existing RPC for older clients. RLS and the Master Data gate both apply.
create or replace function public.import_categories_with_units(
  p_rows jsonb, p_new_units text[], p_org_id uuid
) returns jsonb
language plpgsql
security invoker
set search_path = pg_catalog
as $$
declare
  tenant uuid := public.get_org_id();
  unit_item record;
  matches integer;
  usable boolean;
  created integer := 0;
  result jsonb;
  conflict_row bigint;
begin
  if auth.uid() is null or tenant is null or tenant is distinct from p_org_id then
    raise exception 'Invalid organization context';
  end if;
  perform public.require_permission('Master Data', 'create');
  if jsonb_typeof(p_rows) is distinct from 'array' or p_rows = '[]'::jsonb then
    raise exception 'Category import requires an array of rows';
  end if;

  -- Reject stale previews rather than silently renumbering a reviewed code.
  perform pg_advisory_xact_lock(hashtextextended('category-import:' || tenant::text, 0));
  select min(r.ordinality) into conflict_row
  from jsonb_array_elements(p_rows) with ordinality r(item, ordinality)
  join public.categories c on c.org_id = tenant
    and lower(trim(c.code)) = lower(trim(r.item->>'code'));
  if conflict_row is not null then
    raise exception 'Category import data row %: code already exists', conflict_row;
  end if;

  for unit_item in
    select lower(trim(item->>'default_unit')) as lookup,
           (array_agg(trim(item->>'default_unit') order by ordinality))[1] as label,
           min(ordinality) as first_row
    from jsonb_array_elements(p_rows) with ordinality as r(item, ordinality)
    where nullif(trim(item->>'default_unit'), '') is not null
    group by lower(trim(item->>'default_unit')) order by min(ordinality)
  loop
    begin
      select count(*), bool_and(lower(u.status) = 'active' and u.source <> 'dataDemo')
      into matches, usable
      from public.units u where u.org_id = tenant
        and unit_item.lookup in (lower(trim(u.code)), lower(trim(u.name_vi)), lower(trim(u.name_en)));
      if matches = 0 and unit_item.label = any(coalesce(p_new_units, array[]::text[])) then
        insert into public.units(org_id, code, name_vi, name_en, status)
        values (tenant, upper(unit_item.label), unit_item.label, unit_item.label, 'Active');
        created := created + 1;
      elsif matches <> 1 or usable is not true then
        raise exception 'Unit "%" unavailable', unit_item.label;
      end if;
    exception when others then
      raise exception 'Category import data row %: %', unit_item.first_row, sqlerrm;
    end;
  end loop;
  result := public.import_category_defaults(p_rows);
  return result || jsonb_build_object('created_units', created);
end;
$$;
revoke all on function public.import_categories_with_units(jsonb, text[], uuid) from public, anon;
grant execute on function public.import_categories_with_units(jsonb, text[], uuid) to authenticated;

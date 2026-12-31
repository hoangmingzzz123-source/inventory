-- Existing categories remain unassigned. One supplier may serve many categories.
alter table public.categories add column default_supplier_id uuid;
create unique index suppliers_org_id_id_link on public.suppliers(org_id, id);
alter table public.categories add constraint categories_default_supplier_fk
  foreign key (org_id, default_supplier_id) references public.suppliers(org_id, id)
  on delete set null (default_supplier_id);
create index categories_default_supplier_lookup
  on public.categories(org_id, default_supplier_id) where default_supplier_id is not null;

-- Keep the original nine-argument RPC for older clients. It does not touch the link.
-- Status is canonicalized by the existing normalize_master_status_before_write trigger.
create or replace function public.save_category_with_supplier(
  p_id uuid, p_code text, p_name text, p_status text,
  p_default_unit text, p_default_purchase_price numeric,
  p_default_sale_price numeric, p_has_vat boolean, p_default_vat_rate numeric,
  p_default_supplier_id uuid
) returns uuid
language plpgsql
security invoker
set search_path = pg_catalog
as $$
declare
  current_org uuid := public.get_org_id();
  category_id_value uuid;
  unit_id_value uuid;
  unit_name_value text;
  code_value text := upper(trim(coalesce(p_code, '')));
  name_value text := trim(coalesce(p_name, ''));
  has_vat_value boolean := coalesce(p_has_vat, false);
  vat_value numeric := greatest(coalesce(p_default_vat_rate, 0), 0);
begin
  if auth.uid() is null or current_org is null then raise exception 'Organization context is required'; end if;
  perform public.require_permission('Master Data', case when p_id is null then 'create' else 'update' end);
  if p_default_supplier_id is not null then
    perform 1 from public.suppliers s
    where s.org_id = current_org and s.id = p_default_supplier_id
      and lower(s.status) = 'active' and s.source <> 'dataDemo'
    for share;
    if not found then raise exception 'Supplier unavailable'; end if;
  end if;
  if code_value = '' then raise exception 'Category code is required'; end if;
  if name_value = '' then raise exception 'Category name is required'; end if;
  if coalesce(p_default_purchase_price, 0) < 0 or coalesce(p_default_sale_price, 0) < 0 then
    raise exception 'Category default prices cannot be negative';
  end if;
  if has_vat_value and (vat_value <= 0 or vat_value > 100) then
    raise exception 'VAT rate must be greater than 0 and at most 100 when VAT is enabled';
  end if;
  if not has_vat_value then vat_value := 0; end if;

  if nullif(trim(coalesce(p_default_unit, '')), '') is not null then
    select unit.id, coalesce(unit.name_vi, unit.name_en, unit.code)
    into unit_id_value, unit_name_value
    from public.units unit
    where unit.org_id = current_org and lower(unit.status) = 'active'
      and lower(trim(p_default_unit)) in (
        lower(trim(unit.code)), lower(trim(unit.name_vi)), lower(trim(unit.name_en))
      )
    order by unit.id limit 1;
    if not found then
      raise exception 'Unit "%" does not exist or is inactive', p_default_unit;
    end if;
  end if;

  if p_id is null then
    insert into public.categories (
      org_id, code, name_vi, name_en, status, default_unit_id, default_unit,
      default_purchase_price, default_sale_price, has_vat, default_vat_rate, default_supplier_id
    ) values (
      current_org, code_value, name_value, name_value, coalesce(nullif(trim(p_status), ''), 'Active'),
      unit_id_value, unit_name_value, greatest(coalesce(p_default_purchase_price, 0), 0),
      greatest(coalesce(p_default_sale_price, 0), 0), has_vat_value, vat_value, p_default_supplier_id
    ) returning id into category_id_value;
  else
    update public.categories set
      code = code_value, name_vi = name_value, name_en = name_value,
      status = coalesce(nullif(trim(p_status), ''), 'Active'), default_unit_id = unit_id_value,
      default_unit = unit_name_value, default_supplier_id = p_default_supplier_id,
      default_purchase_price = greatest(coalesce(p_default_purchase_price, 0), 0),
      default_sale_price = greatest(coalesce(p_default_sale_price, 0), 0),
      has_vat = has_vat_value, default_vat_rate = vat_value
    where id = p_id and org_id = current_org
    returning id into category_id_value;
    if not found then raise exception 'Category was not found in this organization'; end if;
  end if;
  return category_id_value;
end;
$$;

grant execute on function public.save_category_with_supplier(
  uuid, text, text, text, text, numeric, numeric, boolean, numeric, uuid
) to authenticated;
revoke execute on function public.save_category_with_supplier(
  uuid, text, text, text, text, numeric, numeric, boolean, numeric, uuid
) from public, anon;

create or replace function public.import_category_defaults(p_rows jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = pg_catalog
as $$
declare
  item jsonb;
  row_number integer := 0;
  imported integer := 0;
  has_vat_value boolean;
begin
  if jsonb_typeof(coalesce(p_rows, '[]'::jsonb)) <> 'array' then
    raise exception 'Category import payload must be an array';
  end if;
  perform public.require_permission('Master Data', 'create');
  for item in select value from jsonb_array_elements(p_rows) loop
    row_number := row_number + 1;
    begin
      has_vat_value := case lower(trim(coalesce(item->>'has_vat', 'false')))
        when 'true' then true when '1' then true when 'yes' then true when 'có' then true when 'co' then true
        when 'false' then false when '0' then false when 'no' then false when 'không' then false when 'khong' then false
        else null end;
      if has_vat_value is null then raise exception 'Invalid VAT flag'; end if;
      perform public.save_category_with_supplier(
        null,
        item->>'code', item->>'name', item->>'status', item->>'default_unit',
        coalesce(nullif(trim(item->>'default_purchase_price'), '')::numeric, 0),
        coalesce(nullif(trim(item->>'default_sale_price'), '')::numeric, 0),
        has_vat_value,
        coalesce(nullif(trim(item->>'default_vat_rate'), '')::numeric, 0),
        nullif(trim(item->>'default_supplier_id'), '')::uuid
      );
      imported := imported + 1;
    exception when others then
      raise exception 'Category import data row %: %', row_number, sqlerrm;
    end;
  end loop;
  return jsonb_build_object('imported', imported);
end;
$$;
grant execute on function public.import_category_defaults(jsonb) to authenticated;
revoke execute on function public.import_category_defaults(jsonb) from public, anon;

-- Look up names at read time, including renamed suppliers. Search before paging.
create function public.get_category_supplier_page(
  p_search text, p_limit integer, p_offset integer, p_supplier_code text default null
) returns jsonb
language sql stable security invoker
set search_path = pg_catalog
as $$
  with matching as (
    select c.*, s.name as supplier_name, s.code as supplier_code
    from public.categories c
    left join public.suppliers s on (s.org_id, s.id) = (c.org_id, c.default_supplier_id)
      and s.source <> 'dataDemo'
    where c.org_id = (select public.get_org_id()) and c.source <> 'dataDemo'
      and (p_supplier_code is null or s.code = p_supplier_code)
      and (nullif(trim(p_search), '') is null or
        concat_ws(' ', c.code, c.name_vi, c.name_en, s.code, s.name) ilike '%' || trim(p_search) || '%')
  ), page as (
    select * from matching order by name_vi, name_en, code, id
    limit greatest(1, least(coalesce(p_limit, 20), 100)) offset greatest(0, p_offset)
  )
  select jsonb_build_object(
    'items', coalesce(jsonb_agg(to_jsonb(page) order by name_vi, name_en, code, id), '[]'::jsonb),
    'total', (select count(*) from matching)
  ) from page;
$$;
revoke all on function public.get_category_supplier_page(text, integer, integer, text) from public, anon;
grant execute on function public.get_category_supplier_page(text, integer, integer, text) to authenticated;

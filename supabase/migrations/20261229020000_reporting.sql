create or replace function get_master_data_page(
  p_entity text,
  p_search text default null,
  p_limit integer default 20,
  p_offset integer default 0,
  p_status text default null,
  p_category text default null
) returns jsonb
language plpgsql
security definer
stable
set search_path = pg_catalog, public
as $$
declare
  current_org uuid := get_org_id();
  entity_name text := lower(trim(p_entity));
  search_text text := '%' || lower(trim(coalesce(p_search, ''))) || '%';
  row_limit integer := greatest(1, least(coalesce(p_limit, 20), 100));
  row_offset integer := greatest(coalesce(p_offset, 0), 0);
  items_value jsonb := '[]'::jsonb;
  total_value bigint := 0;
begin
  if auth.uid() is null or current_org is null then raise exception 'Authentication is required'; end if;

  if entity_name = 'categories' then
    select count(*) into total_value from categories category
    where category.org_id = current_org and category.source <> 'dataDemo'
      and (coalesce(p_search, '') = '' or lower(category.code) like search_text
        or lower(category.name_vi) like search_text or lower(category.name_en) like search_text);
    select coalesce(jsonb_agg(to_jsonb(item) order by item.name_vi, item.name_en, item.code), '[]'::jsonb)
    into items_value from (
      select * from categories category
      where category.org_id = current_org and category.source <> 'dataDemo'
        and (coalesce(p_search, '') = '' or lower(category.code) like search_text
          or lower(category.name_vi) like search_text or lower(category.name_en) like search_text)
      order by category.name_vi, category.name_en, category.code
      limit row_limit offset row_offset
    ) item;
  elsif entity_name = 'customers' then
    select count(*) into total_value from customers customer
    where customer.org_id = current_org and customer.source <> 'dataDemo'
      and (coalesce(p_search, '') = '' or lower(customer.code) like search_text
        or lower(customer.name) like search_text or lower(coalesce(customer.phone, '')) like search_text
        or lower(coalesce(customer.email, '')) like search_text);
    select coalesce(jsonb_agg(to_jsonb(item) order by item.name, item.code), '[]'::jsonb)
    into items_value from (
      select customer.*,
        coalesce((select sum(invoice.outstanding_amount) from invoices invoice
          where invoice.org_id = current_org and invoice.source <> 'dataDemo' and lower(invoice.status) not in ('cancelled','void') and invoice.customer_id = customer.id), 0) as debt
      from customers customer
      where customer.org_id = current_org and customer.source <> 'dataDemo'
        and (coalesce(p_search, '') = '' or lower(customer.code) like search_text
          or lower(customer.name) like search_text or lower(coalesce(customer.phone, '')) like search_text
          or lower(coalesce(customer.email, '')) like search_text)
      order by customer.name, customer.code limit row_limit offset row_offset
    ) item;
  elsif entity_name = 'suppliers' then
    select count(*) into total_value from suppliers supplier
    where supplier.org_id = current_org and supplier.source <> 'dataDemo'
      and (coalesce(p_search, '') = '' or lower(supplier.code) like search_text
        or lower(supplier.name) like search_text or lower(coalesce(supplier.phone, '')) like search_text
        or lower(coalesce(supplier.email, '')) like search_text);
    select coalesce(jsonb_agg(to_jsonb(item) order by item.name, item.code), '[]'::jsonb)
    into items_value from (
      select supplier.*,
        coalesce((select sum(purchase_order.outstanding_amount) from purchase_orders purchase_order
          where purchase_order.org_id = current_org and purchase_order.source <> 'dataDemo' and purchase_order.supplier_id = supplier.id
            and lower(purchase_order.status) not in ('cancelled', 'rejected')), 0) as debt
      from suppliers supplier
      where supplier.org_id = current_org and supplier.source <> 'dataDemo'
        and (coalesce(p_search, '') = '' or lower(supplier.code) like search_text
          or lower(supplier.name) like search_text or lower(coalesce(supplier.phone, '')) like search_text
          or lower(coalesce(supplier.email, '')) like search_text)
      order by supplier.name, supplier.code limit row_limit offset row_offset
    ) item;
  elsif entity_name = 'warehouses' then
    select count(*) into total_value from warehouses warehouse
    where warehouse.org_id = current_org and warehouse.source <> 'dataDemo'
      and (coalesce(p_search, '') = '' or lower(warehouse.code) like search_text
        or lower(warehouse.name) like search_text or lower(coalesce(warehouse.address, '')) like search_text);
    select coalesce(jsonb_agg(to_jsonb(item) order by item.name, item.code), '[]'::jsonb)
    into items_value from (
      select * from warehouses warehouse
      where warehouse.org_id = current_org and warehouse.source <> 'dataDemo'
        and (coalesce(p_search, '') = '' or lower(warehouse.code) like search_text
          or lower(warehouse.name) like search_text or lower(coalesce(warehouse.address, '')) like search_text)
      order by warehouse.name, warehouse.code limit row_limit offset row_offset
    ) item;
  elsif entity_name = 'brands' then
    select count(*) into total_value from brands brand
    where brand.org_id = current_org and brand.source <> 'dataDemo'
      and (coalesce(p_search, '') = '' or lower(brand.code) like search_text or lower(brand.name) like search_text);
    select coalesce(jsonb_agg(to_jsonb(item) order by item.name, item.code), '[]'::jsonb)
    into items_value from (
      select * from brands brand
      where brand.org_id = current_org and brand.source <> 'dataDemo'
        and (coalesce(p_search, '') = '' or lower(brand.code) like search_text or lower(brand.name) like search_text)
      order by brand.name, brand.code limit row_limit offset row_offset
    ) item;
  elsif entity_name = 'units' then
    select count(*) into total_value from units unit
    where unit.org_id = current_org and unit.source <> 'dataDemo'
      and (coalesce(p_search, '') = '' or lower(unit.code) like search_text
        or lower(unit.name_vi) like search_text or lower(unit.name_en) like search_text);
    select coalesce(jsonb_agg(to_jsonb(item) order by item.name_vi, item.name_en, item.code), '[]'::jsonb)
    into items_value from (
      select * from units unit
      where unit.org_id = current_org and unit.source <> 'dataDemo'
        and (coalesce(p_search, '') = '' or lower(unit.code) like search_text
          or lower(unit.name_vi) like search_text or lower(unit.name_en) like search_text)
      order by unit.name_vi, unit.name_en, unit.code limit row_limit offset row_offset
    ) item;
  elsif entity_name = 'products' then
    select count(*) into total_value from products product
    where product.org_id = current_org and product.source <> 'dataDemo'
      and (coalesce(p_status, '') = '' or lower(product.status) = lower(p_status))
      and (coalesce(p_category, '') = '' or product.category = p_category)
      and (coalesce(p_search, '') = '' or lower(product.sku) like search_text
        or lower(product.name) like search_text or lower(coalesce(product.barcode, '')) like search_text);
    select coalesce(jsonb_agg(to_jsonb(item) order by item.name, item.sku), '[]'::jsonb)
    into items_value from (
      select product.*,
        coalesce((select sum(ledger.qty_in - ledger.qty_out) from inventory_ledger ledger
          where ledger.org_id = current_org and ledger.source <> 'dataDemo' and ledger.product_id = product.id), 0) as qty,
        coalesce((select sum(reservation.qty) from inventory_reservations reservation
          where reservation.org_id = current_org and reservation.source <> 'dataDemo' and reservation.product_id = product.id
            and reservation.status = 'ACTIVE'), 0) as reserved,
        coalesce((select sum(ledger.qty_in - ledger.qty_out) from inventory_ledger ledger
          where ledger.org_id = current_org and ledger.source <> 'dataDemo' and ledger.product_id = product.id), 0)
          - coalesce((select sum(reservation.qty) from inventory_reservations reservation
            where reservation.org_id = current_org and reservation.source <> 'dataDemo' and reservation.product_id = product.id
              and reservation.status = 'ACTIVE'), 0) as available,
        coalesce((select sum(layer.remaining_qty * layer.unit_cost) / nullif(sum(layer.remaining_qty), 0)
          from inventory_cost_layers layer where layer.org_id = current_org and layer.source <> 'dataDemo'
            and layer.product_id = product.id and layer.remaining_qty > 0), product.cost, 0) as average_cost
      from products product
      where product.org_id = current_org and product.source <> 'dataDemo'
        and (coalesce(p_status, '') = '' or lower(product.status) = lower(p_status))
        and (coalesce(p_category, '') = '' or product.category = p_category)
        and (coalesce(p_search, '') = '' or lower(product.sku) like search_text
          or lower(product.name) like search_text or lower(coalesce(product.barcode, '')) like search_text)
      order by product.name, product.sku limit row_limit offset row_offset
    ) item;
  else
    raise exception 'Unsupported master-data entity: %', p_entity;
  end if;

  return jsonb_build_object(
    'items', items_value, 'total', total_value, 'limit', row_limit,
    'offset', row_offset,
    'hasMore', row_offset + jsonb_array_length(items_value) < total_value
  );
end;
$$;

-- Aggregate before the API applies row limits. Use the caller's RLS policies.
create or replace view public.live_stock_by_warehouse
with (security_invoker = true) as
with stock as (
  select org_id, product_id, warehouse_id, sum(qty_in - qty_out) as qty,
    max(created_at) as updated_at
  from public.inventory_ledger
  where org_id = public.get_org_id() and source <> 'dataDemo'
  group by org_id, product_id, warehouse_id
), costs as (
  select org_id, product_id, warehouse_id, sum(remaining_qty * unit_cost) as value,
    sum(remaining_qty * unit_cost) / nullif(sum(remaining_qty), 0) as unit_cost
  from public.inventory_cost_layers
  where org_id = public.get_org_id() and source <> 'dataDemo' and remaining_qty > 0
  group by org_id, product_id, warehouse_id
), holds as (
  select org_id, product_id, warehouse_id, sum(qty) as reserved
  from public.inventory_reservations
  where org_id = public.get_org_id() and source <> 'dataDemo' and status = 'ACTIVE'
  group by org_id, product_id, warehouse_id
)
select s.org_id, s.product_id, s.warehouse_id, p.sku, p.name as product_name,
  w.name as warehouse_name, s.updated_at, s.qty,
  coalesce(h.reserved, 0) as reserved, s.qty - coalesce(h.reserved, 0) as available,
  coalesce(c.value, 0) as value, coalesce(c.unit_cost, 0) as unit_cost
from stock s
join public.products p on p.id = s.product_id and p.org_id = s.org_id and p.source <> 'dataDemo'
left join public.warehouses w on w.id = s.warehouse_id and w.org_id = s.org_id
left join costs c on c.org_id = s.org_id and c.product_id = s.product_id
  and c.warehouse_id is not distinct from s.warehouse_id
left join holds h on h.org_id = s.org_id and h.product_id = s.product_id
  and h.warehouse_id is not distinct from s.warehouse_id;
revoke all on public.live_stock_by_warehouse from public, anon;
grant select on public.live_stock_by_warehouse to authenticated;

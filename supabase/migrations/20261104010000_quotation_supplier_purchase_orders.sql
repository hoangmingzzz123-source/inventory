-- Accepted quotation allocations create supplier-specific purchase orders.
-- New-stock allocations enter inventory only through the normal receipt RPC.

alter table purchase_orders
  add column if not exists quotation_id uuid references quotations(id) on delete set null;

alter table purchase_order_items
  add column if not exists quotation_allocation_id uuid references quotation_allocations(id) on delete set null;

alter table goods_receipt_items
  add column if not exists purchase_order_item_id uuid references purchase_order_items(id) on delete set null;

create unique index if not exists purchase_orders_org_quotation_supplier_uidx
  on purchase_orders(org_id, quotation_id, supplier_id)
  where quotation_id is not null;

create unique index if not exists purchase_order_items_quotation_allocation_uidx
  on purchase_order_items(quotation_allocation_id)
  where quotation_allocation_id is not null;

create index if not exists purchase_orders_org_quotation_idx
  on purchase_orders(org_id, quotation_id) where quotation_id is not null;

create or replace function convert_quotation_allocations(
  p_quotation_id uuid, p_allocations jsonb
) returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  current_org uuid := get_org_id();
  quotation_row quotations%rowtype;
  quotation_item_row quotation_items%rowtype;
  product_row products%rowtype;
  category_row categories%rowtype;
  supplier_row suppliers%rowtype;
  allocation jsonb;
  new_product jsonb;
  allocation_id uuid;
  product_id_value uuid;
  purchase_order_id uuid;
  lock_product_id uuid;
  source_type_value text;
  item_qty numeric;
  item_cost numeric;
  on_hand_qty numeric;
  reserved_qty numeric;
  actor_name text;
  has_new_stock boolean := false;
  purchase_ref text;
begin
  perform require_permission('Sales', 'approve');
  if current_org is null then raise exception 'Organization context is required'; end if;
  if jsonb_typeof(coalesce(p_allocations, '[]'::jsonb)) <> 'array'
    or jsonb_array_length(coalesce(p_allocations, '[]'::jsonb)) = 0 then
    raise exception 'At least one allocation is required';
  end if;

  select * into quotation_row from quotations
  where id = p_quotation_id and org_id = current_org for update;
  if not found then raise exception 'Quotation was not found'; end if;
  if lower(quotation_row.status) <> 'accepted' then
    raise exception 'Only an accepted quotation can be converted';
  end if;
  if quotation_row.warehouse_id is null or not exists (
    select 1 from warehouses
    where id = quotation_row.warehouse_id and org_id = current_org
      and lower(status) = 'active'
  ) then raise exception 'Quotation fulfillment warehouse is inactive or unavailable'; end if;
  if exists (select 1 from quotation_allocations where quotation_id = quotation_row.id) then
    raise exception 'Quotation has already been allocated';
  end if;
  if exists (
    select 1 from quotation_items
    where quotation_id = quotation_row.id and category_id is null
  ) then raise exception 'All quotation lines must have a category before conversion'; end if;

  actor_name := coalesce(
    (select coalesce(nullif(trim(full_name), ''), email)
     from profiles where id = auth.uid() and org_id = current_org),
    auth.uid()::text
  );

  for lock_product_id in
    select distinct nullif(value->>'product_id', '')::uuid
    from jsonb_array_elements(p_allocations) value
    where coalesce(value->>'product_id', '')
      ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    order by 1
  loop
    perform 1 from products
    where id = lock_product_id and org_id = current_org for update;
    perform pg_advisory_xact_lock(hashtextextended(
      current_org::text || ':' || lock_product_id::text || ':' || quotation_row.warehouse_id::text, 0
    ));
  end loop;

  for allocation in select * from jsonb_array_elements(p_allocations) loop
    begin
      select * into quotation_item_row from quotation_items
      where id = (allocation->>'quotation_item_id')::uuid
        and quotation_id = quotation_row.id for update;
    exception when invalid_text_representation then
      raise exception 'Allocation quotation line identifier is invalid';
    end;
    if not found then raise exception 'Allocation quotation line was not found'; end if;

    source_type_value := upper(coalesce(nullif(trim(allocation->>'source_type'), ''), ''));
    if source_type_value not in ('STOCK', 'NEW_STOCK') then
      raise exception 'Allocation source must be STOCK or NEW_STOCK';
    end if;
    item_qty := coalesce(nullif(allocation->>'qty', '')::numeric, 0);
    if item_qty <= 0 then raise exception 'Allocation quantity must be greater than zero'; end if;
    new_product := allocation->'new_product';
    product_id_value := null;
    supplier_row := null;

    if nullif(allocation->>'product_id', '') is not null then
      begin
        product_id_value := (allocation->>'product_id')::uuid;
      exception when invalid_text_representation then
        raise exception 'Allocation product identifier is invalid';
      end;
      select * into product_row from products
      where id = product_id_value and org_id = current_org
        and lower(status) = 'active' for update;
      if not found then raise exception 'Allocation product was not found'; end if;
      if product_row.category_id is distinct from quotation_item_row.category_id then
        raise exception 'Product % does not belong to quotation category %',
          product_row.sku, quotation_item_row.category_name;
      end if;
    elsif new_product is not null and jsonb_typeof(new_product) = 'object' then
      if source_type_value <> 'NEW_STOCK' then
        raise exception 'A new product can only be allocated as NEW_STOCK';
      end if;
      perform require_permission('Master Data', 'create');
      select * into category_row from categories
      where id = quotation_item_row.category_id and org_id = current_org;
      if not found then raise exception 'Quotation category was not found'; end if;
      if nullif(trim(new_product->>'sku'), '') is null
        or nullif(trim(new_product->>'name'), '') is null
        or nullif(trim(new_product->>'unit'), '') is null then
        raise exception 'New product requires SKU, name, and unit';
      end if;
      perform pg_advisory_xact_lock(hashtextextended(
        'product-sku:' || current_org::text || ':' || lower(trim(new_product->>'sku')), 0
      ));
      if exists (
        select 1 from products
        where org_id = current_org and lower(sku) = lower(trim(new_product->>'sku'))
      ) then raise exception 'New product SKU already exists'; end if;
      insert into products (
        org_id, sku, barcode, name, category_id, category, brand, unit,
        cost, price, qty, status, updated_by, tax_pct, min_qty, max_qty,
        description, track_inventory, track_serial, track_batch, allow_negative
      ) values (
        current_org, trim(new_product->>'sku'), nullif(trim(new_product->>'barcode'), ''),
        trim(new_product->>'name'), category_row.id,
        coalesce(category_row.name_vi, category_row.name_en, category_row.code),
        nullif(trim(new_product->>'brand'), ''), trim(new_product->>'unit'),
        greatest(coalesce(nullif(new_product->>'cost', '')::numeric, 0), 0),
        greatest(coalesce(nullif(new_product->>'price', '')::numeric,
          quotation_item_row.selling_price, 0), 0),
        0, 'Active', actor_name,
        greatest(coalesce(nullif(new_product->>'tax_pct', '')::numeric,
          quotation_item_row.vat_pct, 0), 0),
        greatest(coalesce(nullif(new_product->>'min_qty', '')::numeric, 0), 0),
        greatest(coalesce(nullif(new_product->>'max_qty', '')::numeric, 0), 0),
        nullif(trim(new_product->>'description'), ''), true,
        coalesce(nullif(new_product->>'track_serial', '')::boolean, false),
        coalesce(nullif(new_product->>'track_batch', '')::boolean, false), false
      ) returning * into product_row;
      product_id_value := product_row.id;
    else
      raise exception 'Allocation requires an existing or new product';
    end if;

    if source_type_value = 'STOCK' then
      select coalesce(sum(ledger.qty_in - ledger.qty_out), 0)
      into on_hand_qty from inventory_ledger ledger
      where ledger.org_id = current_org
        and ledger.product_id = product_id_value
        and ledger.warehouse_id is not distinct from quotation_row.warehouse_id;
      select coalesce(sum(reservation.qty), 0)
      into reserved_qty from inventory_reservations reservation
      where reservation.org_id = current_org
        and reservation.product_id = product_id_value
        and reservation.warehouse_id = quotation_row.warehouse_id
        and reservation.status = 'ACTIVE';
      if on_hand_qty - reserved_qty < item_qty then
        raise exception 'Insufficient available stock for product %: available %, requested %',
          product_row.sku, on_hand_qty - reserved_qty, item_qty;
      end if;
    else
      perform require_permission('Purchase', 'create');
      if nullif(allocation->>'supplier_id', '') is null then
        raise exception 'NEW_STOCK allocation requires a supplier';
      end if;
      begin
        select * into supplier_row from suppliers
        where id = (allocation->>'supplier_id')::uuid and org_id = current_org
          and lower(status) = 'active';
      exception when invalid_text_representation then
        raise exception 'Allocation supplier identifier is invalid';
      end;
      if not found then raise exception 'Allocation supplier was not found'; end if;
      item_cost := nullif(allocation->>'unit_cost', '')::numeric;
      if item_cost is null or item_cost < 0 then
        raise exception 'NEW_STOCK allocation requires a non-negative unit cost';
      end if;
      has_new_stock := true;
    end if;

    insert into quotation_allocations (
      org_id, quotation_id, quotation_item_id, category_id, product_id,
      warehouse_id, source_type, qty, supplier_id, created_by
    ) values (
      current_org, quotation_row.id, quotation_item_row.id,
      quotation_item_row.category_id, product_id_value,
      quotation_row.warehouse_id, source_type_value, item_qty,
      case when source_type_value = 'NEW_STOCK' then supplier_row.id else null end,
      actor_name
    ) returning id into allocation_id;

    if source_type_value = 'STOCK' then
      insert into inventory_reservations (
        org_id, quotation_id, quotation_allocation_id, product_id,
        warehouse_id, qty, status
      ) values (
        current_org, quotation_row.id, allocation_id, product_id_value,
        quotation_row.warehouse_id, item_qty, 'ACTIVE'
      );
    else
      purchase_ref := 'PO-' || coalesce(quotation_row.quotation_number, left(quotation_row.id::text, 8))
        || '-' || replace(supplier_row.id::text, '-', '');
      select id into purchase_order_id from purchase_orders
      where org_id = current_org and quotation_id = quotation_row.id
        and supplier_id = supplier_row.id for update;
      if purchase_order_id is null then
        insert into purchase_orders (
          org_id, ref, supplier_id, supplier_name, warehouse_id, warehouse_name,
          status, total, notes, expected_date, due_date, paid_amount,
          outstanding_amount, payment_status, created_by, quotation_id
        ) values (
          current_org, purchase_ref, supplier_row.id, supplier_row.name,
          quotation_row.warehouse_id,
          (select name from warehouses where id = quotation_row.warehouse_id),
          'Pending Approval', 0,
          'Created from quotation ' || coalesce(quotation_row.quotation_number, quotation_row.id::text),
          null, current_date + 30, 0, 0, 'Unpaid', actor_name, quotation_row.id
        ) returning id into purchase_order_id;
      end if;
      insert into purchase_order_items (
        po_id, product_id, product_name, sku, qty, unit_cost,
        quotation_allocation_id
      ) values (
        purchase_order_id, product_row.id, product_row.name, product_row.sku,
        item_qty, item_cost, allocation_id
      );
      update purchase_orders set total = total + item_qty * item_cost,
        outstanding_amount = outstanding_amount + item_qty * item_cost,
        updated_at = now()
      where id = purchase_order_id and org_id = current_org;
    end if;
  end loop;

  if exists (
    select 1 from quotation_items quotation_item
    left join quotation_allocations allocation
      on allocation.quotation_item_id = quotation_item.id
    where quotation_item.quotation_id = quotation_row.id
    group by quotation_item.id, quotation_item.qty
    having coalesce(sum(allocation.qty), 0) <> quotation_item.qty
  ) then raise exception 'Every quotation category must be allocated exactly'; end if;

  update quotations set status = case when has_new_stock
      then 'Awaiting Procurement' else 'Awaiting Delivery' end,
    converted_at = now(), cancelled_at = null, updated_at = now()
  where id = quotation_row.id;
  perform append_audit_event(
    'quotations', 'ALLOCATE', quotation_row.id::text,
    jsonb_build_object('status', quotation_row.status),
    jsonb_build_object(
      'status', case when has_new_stock then 'Awaiting Procurement' else 'Awaiting Delivery' end,
      'allocations', p_allocations
    )
  );
  return quotation_row.id;
end;
$$;

grant execute on function convert_quotation_allocations(uuid, jsonb) to authenticated;
revoke execute on function convert_quotation_allocations(uuid, jsonb) from public;

create or replace function guard_quotation_purchase_order_header()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if old.quotation_id is not null and (
    new.quotation_id is distinct from old.quotation_id
    or new.ref is distinct from old.ref
    or new.supplier_id is distinct from old.supplier_id
    or new.supplier_name is distinct from old.supplier_name
    or new.warehouse_id is distinct from old.warehouse_id
    or new.warehouse_name is distinct from old.warehouse_name
  ) then
    raise exception 'Supplier, warehouse, and reference are fixed for quotation purchase orders';
  end if;
  if new.quotation_id is not null and lower(new.status) = 'completed' and exists (
    select 1 from purchase_order_items order_item
    where order_item.po_id = new.id
      and order_item.qty > coalesce((
        select sum(receipt_item.qty)
        from goods_receipt_items receipt_item
        join goods_receipts receipt on receipt.id = receipt_item.receipt_id
        where receipt.org_id = new.org_id and receipt.po_id = new.id
          and receipt_item.product_id = order_item.product_id
      ), 0)
  ) then
    raise exception 'Quotation purchase order cannot complete before all quantities are received';
  end if;
  return new;
end;
$$;

drop trigger if exists guard_quotation_purchase_order_header on purchase_orders;
create trigger guard_quotation_purchase_order_header
before update on purchase_orders
for each row execute function guard_quotation_purchase_order_header();

create or replace function guard_quotation_purchase_order_item()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  linked_quotation_id uuid;
  linked_supplier_id uuid;
  allocation_row quotation_allocations%rowtype;
begin
  if tg_op in ('UPDATE', 'DELETE') then
    select quotation_id into linked_quotation_id
    from purchase_orders where id = old.po_id;
    if linked_quotation_id is not null or old.quotation_allocation_id is not null then
      raise exception 'Quotation purchase order lines cannot be changed';
    end if;
    if tg_op = 'DELETE' then return old; end if;
  end if;

  select quotation_id, supplier_id into linked_quotation_id, linked_supplier_id
  from purchase_orders where id = new.po_id;
  if linked_quotation_id is null then
    if new.quotation_allocation_id is not null then
      raise exception 'A quotation allocation can only link to its generated purchase order';
    end if;
    return new;
  end if;
  if new.quotation_allocation_id is null then
    raise exception 'Quotation purchase order lines require an allocation link';
  end if;
  select * into allocation_row from quotation_allocations
  where id = new.quotation_allocation_id and quotation_id = linked_quotation_id;
  if not found or allocation_row.source_type <> 'NEW_STOCK'
    or allocation_row.product_id is distinct from new.product_id
    or allocation_row.qty is distinct from new.qty
    or allocation_row.supplier_id is distinct from linked_supplier_id then
    raise exception 'Purchase order line does not match its quotation allocation';
  end if;
  return new;
end;
$$;

drop trigger if exists guard_quotation_purchase_order_item on purchase_order_items;
create trigger guard_quotation_purchase_order_item
before insert or update or delete on purchase_order_items
for each row execute function guard_quotation_purchase_order_item();

create or replace function link_quotation_receipt_to_allocation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  receipt_po_id uuid;
  linked_quotation_id uuid;
  linked_po_item_id uuid;
  linked_allocation_id uuid;
begin
  select receipt.po_id into receipt_po_id
  from goods_receipts receipt where receipt.id = new.receipt_id;
  if receipt_po_id is null then return new; end if;

  select purchase_order.quotation_id, order_item.id, order_item.quotation_allocation_id
  into linked_quotation_id, linked_po_item_id, linked_allocation_id
  from purchase_orders purchase_order
  join purchase_order_items order_item on order_item.po_id = purchase_order.id
  where purchase_order.id = receipt_po_id and purchase_order.quotation_id is not null
    and order_item.product_id = new.product_id;
  if not found then return new; end if;
  if linked_allocation_id is null then
    raise exception 'Quotation purchase order item is missing its allocation link';
  end if;

  update goods_receipt_items set purchase_order_item_id = linked_po_item_id
  where id = new.id;
  insert into inventory_reservations (
    org_id, quotation_id, quotation_allocation_id, product_id,
    warehouse_id, qty, status
  )
  select purchase_order.org_id, linked_quotation_id, linked_allocation_id,
    new.product_id, purchase_order.warehouse_id, new.qty, 'ACTIVE'
  from purchase_orders purchase_order where purchase_order.id = receipt_po_id
  on conflict (quotation_allocation_id) do update set
    qty = inventory_reservations.qty + excluded.qty,
    updated_at = now()
  where inventory_reservations.status = 'ACTIVE';
  if not found then
    raise exception 'Cannot add received quantity to an inactive quotation reservation';
  end if;

  insert into product_suppliers (
    org_id, product_id, supplier_id, last_unit_cost, is_preferred
  )
  select purchase_order.org_id, new.product_id, purchase_order.supplier_id,
    new.unit_cost, false
  from purchase_orders purchase_order where purchase_order.id = receipt_po_id
  on conflict (org_id, product_id, supplier_id) do update set
    last_unit_cost = excluded.last_unit_cost, updated_at = now();
  return new;
end;
$$;

drop trigger if exists link_quotation_receipt_to_allocation on goods_receipt_items;
create trigger link_quotation_receipt_to_allocation
after insert on goods_receipt_items
for each row execute function link_quotation_receipt_to_allocation();

create or replace function sync_quotation_after_purchase_order_receipt()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.quotation_id is null or lower(new.status) <> 'completed' then return new; end if;
  update quotations quotation set status = 'Awaiting Delivery',
    version = version + 1, updated_at = now()
  where quotation.id = new.quotation_id and quotation.org_id = new.org_id
    and lower(quotation.status) = 'awaiting procurement'
    and not exists (
      select 1 from purchase_orders linked_order
      where linked_order.org_id = new.org_id
        and linked_order.quotation_id = quotation.id
        and lower(linked_order.status) <> 'completed'
    )
    and not exists (
      select 1 from quotation_allocations allocation
      left join inventory_reservations reservation
        on reservation.quotation_allocation_id = allocation.id
        and reservation.status = 'ACTIVE'
      where allocation.quotation_id = quotation.id
      group by allocation.id, allocation.qty
      having coalesce(sum(reservation.qty), 0) <> allocation.qty
    );
  return new;
end;
$$;

drop trigger if exists sync_quotation_after_purchase_order_receipt on purchase_orders;
create trigger sync_quotation_after_purchase_order_receipt
after update of status on purchase_orders
for each row execute function sync_quotation_after_purchase_order_receipt();

create or replace function guard_quotation_purchase_order_cancellation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if old.quotation_id is not null and lower(new.status) = 'cancelled'
    and lower(old.status) <> 'cancelled'
    and current_setting('app.cancelling_quotation_id', true)
      is distinct from old.quotation_id::text then
    raise exception 'Cancel the quotation to cancel its linked purchase orders';
  end if;
  return new;
end;
$$;

drop trigger if exists guard_quotation_purchase_order_cancellation on purchase_orders;
create trigger guard_quotation_purchase_order_cancellation
before update of status on purchase_orders
for each row execute function guard_quotation_purchase_order_cancellation();

create or replace function guard_quotation_delivery_procurement()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.quotation_id is not null and exists (
    select 1 from purchase_orders purchase_order
    where purchase_order.org_id = new.org_id
      and purchase_order.quotation_id = new.quotation_id
      and lower(purchase_order.status) <> 'completed'
  ) then
    raise exception 'All purchase orders for this quotation must be fully received before delivery';
  end if;
  return new;
end;
$$;

drop trigger if exists guard_quotation_delivery_procurement on delivery_notes;
create trigger guard_quotation_delivery_procurement
before insert on delivery_notes
for each row execute function guard_quotation_delivery_procurement();

create or replace function cancel_quotation_conversion(p_quotation_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  current_org uuid := get_org_id();
  quotation_row quotations%rowtype;
begin
  perform require_permission('Sales', 'approve');
  perform 1 from purchase_orders
  where org_id = current_org and quotation_id = p_quotation_id
  order by id for update;
  select * into quotation_row from quotations
  where id = p_quotation_id and org_id = current_org for update;
  if not found then raise exception 'Quotation was not found'; end if;
  if lower(quotation_row.status) not in ('awaiting procurement', 'awaiting delivery') then
    raise exception 'Only an active converted quotation can release reservations';
  end if;
  if exists (
    select 1 from delivery_notes
    where quotation_id = quotation_row.id and status <> 'Reversed'
  ) then raise exception 'Reverse the quotation delivery before cancellation'; end if;

  if exists (
    select 1 from purchase_orders
    where org_id = current_org and quotation_id = quotation_row.id
      and lower(status) in ('pending approval', 'approved', 'receiving')
  ) then perform require_permission('Purchase', 'approve'); end if;
  perform set_config('app.cancelling_quotation_id', quotation_row.id::text, true);
  update inventory_reservations set status = 'RELEASED', updated_at = now()
  where quotation_id = quotation_row.id and status = 'ACTIVE';
  update purchase_orders set status = 'Cancelled', updated_at = now()
  where org_id = current_org and quotation_id = quotation_row.id
    and lower(status) in ('pending approval', 'approved', 'receiving');
  update quotations set status = 'Cancelled', cancelled_at = now(), updated_at = now()
  where id = quotation_row.id;
end;
$$;

grant execute on function cancel_quotation_conversion(uuid) to authenticated;
revoke execute on function cancel_quotation_conversion(uuid) from public;

create or replace function set_quotation_status(p_id uuid, p_status text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  current_org uuid := get_org_id();
  source_status text;
  normalized_status text := lower(trim(p_status));
begin
  select status into source_status from quotations
  where id = p_id and org_id = current_org for update;
  if not found then raise exception 'Quotation was not found'; end if;
  if lower(source_status) in ('awaiting procurement', 'awaiting delivery', 'delivered', 'converted') then
    raise exception 'Use the procurement, delivery, or cancellation workflow';
  end if;
  if normalized_status not in ('draft', 'sent', 'accepted', 'rejected', 'cancelled') then
    raise exception 'Unsupported quotation status';
  end if;
  if normalized_status = 'accepted' then
    perform require_permission('Sales', 'approve');
  else
    perform require_permission('Sales', 'update');
  end if;
  update quotations set status = initcap(normalized_status),
    version = version + 1, updated_at = now()
  where id = p_id and org_id = current_org;
end;
$$;

grant execute on function set_quotation_status(uuid, text) to authenticated;
revoke execute on function set_quotation_status(uuid, text) from public, anon;

revoke execute on function link_quotation_receipt_to_allocation() from public, anon, authenticated;
revoke execute on function sync_quotation_after_purchase_order_receipt() from public, anon, authenticated;
revoke execute on function guard_quotation_purchase_order_cancellation() from public, anon, authenticated;
revoke execute on function guard_quotation_delivery_procurement() from public, anon, authenticated;
revoke execute on function guard_quotation_purchase_order_header() from public, anon, authenticated;
revoke execute on function guard_quotation_purchase_order_item() from public, anon, authenticated;

-- Preserve the original create RPC. All edits require a version through v2.

create or replace function save_quotation_core(
  p_id uuid, p_customer_id uuid, p_customer_name text, p_warehouse_id uuid,
  p_date date, p_valid_until date, p_status text, p_discount_val numeric,
  p_discount_type text, p_notes text, p_items jsonb, p_created_by text
) returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  current_org uuid := get_org_id();
  quotation_id uuid;
  source_row quotations%rowtype;
  item jsonb;
  product_row products%rowtype;
  category_row categories%rowtype;
  item_category_id uuid;
  quotation_item_id_value uuid;
  seen_categories uuid[] := array[]::uuid[];
  customer_name_value text;
  warehouse_name_value text;
  computed_subtotal numeric := 0;
  computed_tax numeric := 0;
  computed_total numeric := 0;
  line_total numeric;
  discount_value numeric := greatest(coalesce(p_discount_val, 0), 0);
  normalized_status text := lower(coalesce(nullif(trim(p_status), ''), 'draft'));
  actor_name text;
begin
  if current_org is null then raise exception 'Organization context is required'; end if;
  if normalized_status not in ('draft', 'sent', 'accepted', 'rejected', 'cancelled') then
    raise exception 'Unsupported quotation status';
  end if;
  if p_discount_type not in ('pct', 'amount') then raise exception 'Discount is invalid'; end if;
  if p_discount_type = 'pct' and discount_value > 100 then
    raise exception 'Percentage discount cannot exceed 100';
  end if;
  if jsonb_typeof(coalesce(p_items, '[]'::jsonb)) <> 'array'
    or jsonb_array_length(coalesce(p_items, '[]'::jsonb)) = 0 then
    raise exception 'At least one quotation category is required';
  end if;

  select name into customer_name_value from customers
  where id = p_customer_id and org_id = current_org and lower(status) = 'active';
  if not found then raise exception 'A valid customer is required'; end if;
  select name into warehouse_name_value from warehouses
  where id = p_warehouse_id and org_id = current_org and lower(status) = 'active';
  if not found then raise exception 'A valid fulfillment warehouse is required'; end if;
  actor_name := coalesce(
    (select coalesce(nullif(trim(full_name), ''), email)
     from profiles where id = auth.uid() and org_id = current_org), auth.uid()::text
  );

  if p_id is null then
    perform require_permission('Sales', 'create');
    if normalized_status = 'accepted' then perform require_permission('Sales', 'approve'); end if;
    insert into quotations (
      org_id, customer_id, customer_name, warehouse_id, date, valid_until,
      status, discount_val, discount_type, notes, total, created_by
    ) values (
      current_org, p_customer_id, customer_name_value, p_warehouse_id,
      coalesce(p_date, current_date), p_valid_until, initcap(normalized_status),
      discount_value, p_discount_type, p_notes, 0, actor_name
    ) returning id into quotation_id;
  else
    select * into source_row from quotations
    where id = p_id and org_id = current_org for update;
    if not found then raise exception 'Quotation was not found'; end if;
    if lower(source_row.status) not in ('draft', 'pending') then
      raise exception 'Only a draft or pending quotation can be edited';
    end if;
    if exists (select 1 from quotation_allocations qa where qa.quotation_id = source_row.id) then
      raise exception 'A quotation with allocations cannot be edited';
    end if;
    if normalized_status = 'accepted' and lower(source_row.status) <> 'accepted' then
      perform require_permission('Sales', 'approve');
    else
      perform require_permission('Sales', 'update');
    end if;
    update quotations set customer_id = p_customer_id, customer_name = customer_name_value,
      warehouse_id = p_warehouse_id, date = coalesce(p_date, date), valid_until = p_valid_until,
      status = initcap(normalized_status), discount_val = discount_value,
      discount_type = p_discount_type, notes = p_notes, updated_at = now()
    where id = source_row.id;
    quotation_id := source_row.id;
    delete from quotation_items qi where qi.quotation_id = source_row.id;
  end if;

  for item in select * from jsonb_array_elements(p_items) loop
    item_category_id := null;
    if nullif(item->>'category_id', '') is not null then
      begin item_category_id := (item->>'category_id')::uuid;
      exception when invalid_text_representation then
        raise exception 'Quotation category identifier is invalid';
      end;
    elsif nullif(item->>'product_id', '') is not null then
      begin
        select * into product_row from products
        where id = (item->>'product_id')::uuid and org_id = current_org;
      exception when invalid_text_representation then
        raise exception 'Quotation product identifier is invalid';
      end;
      if found then item_category_id := product_row.category_id; end if;
    end if;
    if item_category_id is null then raise exception 'Every quotation line requires a category'; end if;
    select * into category_row from categories
    where id = item_category_id and org_id = current_org and lower(status) = 'active';
    if not found then raise exception 'Quotation category is inactive or outside this organization'; end if;
    if item_category_id = any(seen_categories) then
      raise exception 'A category can appear only once in a quotation';
    end if;
    seen_categories := array_append(seen_categories, item_category_id);
    if coalesce(nullif(item->>'qty', '')::numeric, 0) <= 0 then
      raise exception 'Quotation quantity must be greater than zero';
    end if;
    if greatest(coalesce(nullif(item->>'selling_price', '')::numeric, 0), 0) = 0 then
      raise exception 'Quotation selling price must be greater than zero';
    end if;
    line_total := (item->>'qty')::numeric
      * greatest(coalesce(nullif(item->>'selling_price', '')::numeric, 0), 0);
    insert into quotation_items (
      quotation_id, product_id, product_name, supplier_id, supplier_name,
      import_unit, sell_unit, qty, cost_price, profit_pct, selling_price,
      vat_pct, total, category_id, category_name
    ) values (
      quotation_id, null,
      coalesce(nullif(item->>'category_name', ''), category_row.name_vi,
        category_row.name_en, category_row.code),
      null, null, null, nullif(item->>'sell_unit', ''),
      (item->>'qty')::numeric,
      greatest(coalesce(nullif(item->>'cost_price', '')::numeric, 0), 0),
      coalesce(nullif(item->>'profit_pct', '')::numeric, 0),
      greatest(coalesce(nullif(item->>'selling_price', '')::numeric, 0), 0),
      greatest(coalesce(nullif(item->>'vat_pct', '')::numeric, 0), 0),
      line_total, category_row.id,
      coalesce(category_row.name_vi, category_row.name_en, category_row.code)
    ) returning id into quotation_item_id_value;
    if item ? 'reference' and item->'reference' is not null
      and item->'reference' <> 'null'::jsonb then
      perform persist_quotation_item_reference(
        quotation_item_id_value, item_category_id, item->'reference'
      );
    end if;
    computed_subtotal := computed_subtotal + line_total;
    computed_tax := computed_tax + line_total
      * greatest(coalesce(nullif(item->>'vat_pct', '')::numeric, 0), 0) / 100;
  end loop;

  if p_discount_type = 'pct' then
    computed_total := (computed_subtotal + computed_tax) * (1 - discount_value / 100);
  else
    if discount_value > computed_subtotal then
      raise exception 'Fixed discount cannot exceed quotation subtotal';
    end if;
    computed_total := case when computed_subtotal > 0 then
      (computed_subtotal + computed_tax) * (computed_subtotal - discount_value) / computed_subtotal
      else 0 end;
  end if;
  update quotations set total = round(computed_total), updated_at = now()
  where id = quotation_id;
  return quotation_id;
end;
$$;

revoke all on function save_quotation_core(uuid,uuid,text,uuid,date,date,text,numeric,text,text,jsonb,text)
  from public, anon, authenticated;

create or replace function save_quotation(
  p_id uuid, p_customer_id uuid, p_customer_name text, p_warehouse_id uuid,
  p_date date, p_valid_until date, p_status text, p_discount_val numeric,
  p_discount_type text, p_notes text, p_items jsonb, p_created_by text
) returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if p_id is not null then raise exception 'Use save_quotation_v2 with expectedVersion for edits'; end if;
  return save_quotation_core(p_id,p_customer_id,p_customer_name,p_warehouse_id,p_date,p_valid_until,
    p_status,p_discount_val,p_discount_type,p_notes,p_items,p_created_by);
end;
$$;

create or replace function save_quotation_v2(
  p_id uuid, p_customer_id uuid, p_customer_name text, p_warehouse_id uuid,
  p_date date, p_valid_until date, p_status text, p_discount_val numeric,
  p_discount_type text, p_notes text, p_items jsonb, p_created_by text,
  p_metadata jsonb default '{}'::jsonb
) returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  current_org uuid := get_org_id();
  quotation_id_value uuid;
  item jsonb;
  base_items jsonb;
  item_category_id uuid;
  quotation_item_id_value uuid;
  reference_snapshot jsonb;
  line_subtotal numeric;
  line_vat numeric;
begin
  select coalesce(jsonb_agg(
    (case when upper(coalesce(value->'reference'->>'referenceType', '')) = 'CATEGORY_DEFAULT'
      then value - 'reference' else value end)
    || jsonb_build_object(
      'vat_pct', case when coalesce((value->>'has_vat')::boolean,
        coalesce(nullif(value->>'vat_pct', '')::numeric, 0) > 0)
        then greatest(coalesce(nullif(value->>'vat_pct', '')::numeric, 0), 0)
        else 0 end
    ) order by ordinality
  ), '[]'::jsonb) into base_items
  from jsonb_array_elements(p_items) with ordinality source(value, ordinality);

  -- Lock before comparing. Keep the lock through the line replacement and version increment.
  if p_id is not null then
    perform 1 from quotations q
    where q.id = p_id and q.org_id = current_org
      and q.version = (p_metadata->>'expectedVersion')::integer
    for update;
    if not found then
      raise exception 'QUOTATION_VERSION_CONFLICT' using errcode = 'P0001';
    end if;
  end if;
  quotation_id_value := save_quotation_core(
    p_id, p_customer_id, p_customer_name, p_warehouse_id, p_date,
    p_valid_until, p_status, p_discount_val, p_discount_type, p_notes,
    base_items, p_created_by
  );

  for item in select value from jsonb_array_elements(p_items) loop
    quotation_item_id_value := null;
    reference_snapshot := null;
    item_category_id := (item->>'category_id')::uuid;
    if coalesce((item->>'has_vat')::boolean,
      coalesce(nullif(item->>'vat_pct', '')::numeric, 0) > 0)
      and (coalesce(nullif(item->>'vat_pct', '')::numeric, 0) <= 0
        or coalesce(nullif(item->>'vat_pct', '')::numeric, 0) > 100) then
      raise exception 'VAT rate must be greater than 0 and at most 100 when VAT is enabled';
    end if;
    line_subtotal := greatest(coalesce(nullif(item->>'selling_price', '')::numeric, 0), 0)
      * greatest(coalesce(nullif(item->>'qty', '')::numeric, 0), 0);
    line_vat := case when coalesce((item->>'has_vat')::boolean,
        coalesce(nullif(item->>'vat_pct', '')::numeric, 0) > 0)
      then line_subtotal * greatest(coalesce(nullif(item->>'vat_pct', '')::numeric, 0), 0) / 100
      else 0 end;

    select id into quotation_item_id_value from quotation_items
    where quotation_id = quotation_id_value and category_id = item_category_id;
    if quotation_item_id_value is null then
      raise exception 'Saved quotation item was not found for category %', item_category_id;
    end if;

    if upper(coalesce(item->'reference'->>'referenceType', '')) = 'CATEGORY_DEFAULT' then
      insert into quotation_item_references (
        org_id, quotation_item_id, reference_type, reference_entity_id,
        reference_category_id, snapshot
      )
      select current_org, quotation_item_id_value, 'CATEGORY_DEFAULT', category.id,
        category.id,
        jsonb_build_object(
          'referenceType', 'CATEGORY_DEFAULT',
          'categoryId', category.id,
          'categoryName', coalesce(category.name_vi, category.name_en, category.code),
          'importUnit', coalesce(category.default_unit, unit.name_vi, unit.name_en, unit.code),
          'importPrice', category.default_purchase_price,
          'salePrice', category.default_sale_price,
          'vatPct', category.default_vat_rate,
          'hasVat', category.has_vat,
          'referenceDate', current_date
        )
      from categories category
      left join units unit on unit.id = category.default_unit_id and unit.org_id = category.org_id
      where category.id = item_category_id and category.org_id = current_org;
    end if;

    select snapshot into reference_snapshot from quotation_item_references
    where quotation_item_id = quotation_item_id_value;
    update quotation_items set
      offered_description = coalesce(nullif(item->>'offered_description', ''), category_name),
      specification_brand = nullif(item->>'specification_brand', ''),
      unit_snapshot = nullif(item->>'sell_unit', ''),
      has_vat = coalesce((item->>'has_vat')::boolean,
        coalesce(nullif(item->>'vat_pct', '')::numeric, 0) > 0),
      note = nullif(item->>'note', ''),
      subtotal_snapshot = line_subtotal,
      vat_amount = line_vat,
      total_after_tax = line_subtotal + line_vat,
      reference_type = nullif(upper(coalesce(reference_snapshot->>'referenceType', '')), ''),
      reference_quotation_item_id = nullif(reference_snapshot->>'quotationItemId', '')::uuid,
      reference_purchase_price = nullif(reference_snapshot->>'importPrice', '')::numeric,
      reference_sale_price = nullif(reference_snapshot->>'salePrice', '')::numeric,
      price_overridden = case when nullif(reference_snapshot->>'salePrice', '') is null then false
        else selling_price is distinct from (reference_snapshot->>'salePrice')::numeric end
    where id = quotation_item_id_value;
  end loop;

  update quotations quotation set
    quotation_number = coalesce(nullif(trim(p_metadata->>'quotationNumber'), ''),
      quotation.quotation_number,
      'QT-' || to_char(coalesce(p_date, current_date), 'YYYYMMDD') || '-' || upper(left(quotation.id::text, 8))),
    title = coalesce(nullif(trim(p_metadata->>'title'), ''), quotation.title,
      'BẢNG BÁO GIÁ KIÊM XÁC NHẬN ĐẶT HÀNG'),
    project = nullif(trim(p_metadata->>'project'), ''),
    customer_representative = customer.representative,
    customer_address = customer.address,
    customer_phone = customer.phone,
    customer_email = customer.email,
    customer_tax_code = customer.tax_code,
    salesperson_phone = nullif(trim(p_metadata->>'salespersonPhone'), ''),
    payment_terms = nullif(p_metadata->>'paymentTerms', ''),
    delivery_terms = nullif(p_metadata->>'deliveryTerms', ''),
    footer_notes = nullif(p_metadata->>'footerNotes', ''),
    include_shipping = coalesce((p_metadata->>'includeShipping')::boolean, true),
    template_version_id = coalesce(nullif(p_metadata->>'templateVersionId', '')::uuid,
      quotation.template_version_id),
    version = case when p_id is null then quotation.version else quotation.version + 1 end,
    updated_at = now()
  from customers customer
  where quotation.id = quotation_id_value and quotation.org_id = current_org
    and customer.id = quotation.customer_id and customer.org_id = current_org;
  return quotation_id_value;
end;
$$;

create or replace function guard_quotation_purchase_order_cancellation()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if lower(new.status) = 'cancelled' and lower(old.status) <> 'cancelled' then
    if old.paid_amount > 0 or exists (
      select 1 from goods_receipts gr where gr.org_id = old.org_id and gr.po_id = old.id
    ) then raise exception 'PO_SETTLEMENT_REQUIRED'; end if;
    new.outstanding_amount := 0;
  end if;
  if lower(old.status) = 'cancelled' and lower(new.status) <> 'cancelled' then
    raise exception 'Cancelled purchase orders cannot be reopened';
  end if;
  if old.quotation_id is not null and lower(new.status) = 'cancelled'
    and lower(old.status) <> 'cancelled'
    and current_setting('app.cancelling_quotation_id', true)
      is distinct from old.quotation_id::text then
    raise exception 'Cancel the quotation to cancel its linked purchase orders';
  end if;
  return new;
end;
$$;

create or replace function cancel_quotation_conversion(p_quotation_id uuid)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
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
  -- A completed PO remains payable after the sale is cancelled. Only
  -- orders that would actually be voided must have no financial activity.
  if exists (
    select 1 from purchase_orders po
    where po.org_id = current_org and po.quotation_id = quotation_row.id
      and lower(po.status) not in ('completed','cancelled')
      and (po.paid_amount > 0 or exists (
        select 1 from goods_receipts gr where gr.org_id = current_org and gr.po_id = po.id
      ))
  ) then raise exception 'PO_SETTLEMENT_REQUIRED'; end if;
  perform set_config('app.cancelling_quotation_id', quotation_row.id::text, true);
  update inventory_reservations set status = 'RELEASED', updated_at = now()
  where quotation_id = quotation_row.id and status = 'ACTIVE';
  update purchase_orders set status = 'Cancelled', updated_at = now()
  where org_id = current_org and quotation_id = quotation_row.id
    and lower(status) in ('pending approval', 'approved', 'receiving');
  update quotations set status = 'Cancelled', version = version + 1, cancelled_at = now(), updated_at = now()
  where id = quotation_row.id;
end;
$$;

create or replace function sync_quotation_after_purchase_order_receipt()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if new.quotation_id is null or lower(new.status) <> 'completed' then return new; end if;
  -- Different suppliers can finish concurrently. Serialize the final check
  -- on the common quotation, then re-read all PO states in a new statement.
  perform 1 from quotations where id = new.quotation_id and org_id = new.org_id for update;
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

create or replace function reconciliation_summary()
returns jsonb
language sql
security definer
set search_path = pg_catalog, public
as $$
  select jsonb_build_object(
    'negative_stock_rows', (
      select count(*) from (
        select product_id, warehouse_id from inventory_ledger where org_id = get_org_id()
        group by product_id, warehouse_id having sum(qty_in - qty_out) < 0
      ) negative
    ),
    'legacy_products_without_ledger', (
      select count(*) from products product
      where product.org_id = get_org_id() and coalesce(product.qty, 0) > 0
        and not exists (
          select 1 from inventory_ledger ledger
          where ledger.org_id = product.org_id and ledger.product_id = product.id
        )
    ),
    'invoice_payment_mismatches', (
      select count(*) from invoices where org_id = get_org_id()
        and outstanding_amount is distinct from case
          when lower(status) in ('cancelled','void') then 0
          else greatest(total - paid_amount, 0) end
    ),
    'purchase_payment_mismatches', (
      select count(*) from purchase_orders where org_id = get_org_id()
        and outstanding_amount is distinct from case
          when lower(status) in ('cancelled','rejected') then 0
          else greatest(total - paid_amount, 0) end
    ),
    'inventory_balance_mismatches', (
      select count(*) from (
        select coalesce(balance.product_id, ledger.product_id) as product_id,
          coalesce(balance.warehouse_id, ledger.warehouse_id) as warehouse_id
        from (
          select product_id, warehouse_id, sum(qty) as qty
          from inventory_balance where org_id = get_org_id()
          group by product_id, warehouse_id
        ) balance
        full join (
          select product_id, warehouse_id, sum(qty_in - qty_out) as qty
          from inventory_ledger where org_id = get_org_id()
          group by product_id, warehouse_id
        ) ledger on ledger.product_id = balance.product_id
          and ledger.warehouse_id is not distinct from balance.warehouse_id
        where coalesce(balance.qty, 0) <> coalesce(ledger.qty, 0)
      ) mismatch
    ),
    'cost_layer_quantity_mismatches', (
      select count(*) from (
        select coalesce(stock.product_id, cost.product_id) as product_id,
          coalesce(stock.warehouse_id, cost.warehouse_id) as warehouse_id
        from (
          select product_id, warehouse_id, sum(qty_in - qty_out) as qty
          from inventory_ledger where org_id = get_org_id()
          group by product_id, warehouse_id
        ) stock
        full join (
          select product_id, warehouse_id, sum(remaining_qty) as qty
          from inventory_cost_layers where org_id = get_org_id()
          group by product_id, warehouse_id
        ) cost on cost.product_id = stock.product_id
          and cost.warehouse_id is not distinct from stock.warehouse_id
        where coalesce(stock.qty, 0) <> coalesce(cost.qty, 0)
      ) mismatch
    ),
    'unlinked_product_categories', (
      select count(*) from products product
      where product.org_id = get_org_id() and product.category_id is null
    ),
    'unlinked_quotation_categories', (
      select count(*) from quotation_items quotation_item
      join quotations quotation on quotation.id = quotation_item.quotation_id
      where quotation.org_id = get_org_id()
        and quotation_item.category_id is null
        and lower(quotation.status) not in ('cancelled', 'rejected')
    ),
    'allocation_quantity_mismatches', (
      select count(*) from (
        select quotation_item.id
        from quotation_items quotation_item
        join quotations quotation on quotation.id = quotation_item.quotation_id
        left join quotation_allocations allocation
          on allocation.quotation_item_id = quotation_item.id
        where quotation.org_id = get_org_id()
          and (lower(quotation.status) in ('awaiting delivery', 'delivered')
            or exists (
              select 1 from quotation_allocations existing
              where existing.quotation_id = quotation.id
            ))
        group by quotation_item.id, quotation_item.qty
        having coalesce(sum(allocation.qty), 0) <> quotation_item.qty
      ) mismatch
    ),
    'over_reserved_stock_rows', (
      select count(*) from (
        select reservation.product_id, reservation.warehouse_id
        from inventory_reservations reservation
        where reservation.org_id = get_org_id() and reservation.status = 'ACTIVE'
        group by reservation.product_id, reservation.warehouse_id
        having sum(reservation.qty) > coalesce((
          select sum(ledger.qty_in - ledger.qty_out)
          from inventory_ledger ledger
          where ledger.org_id = get_org_id()
            and ledger.product_id = reservation.product_id
            and ledger.warehouse_id is not distinct from reservation.warehouse_id
        ), 0)
      ) mismatch
    )
  )
$$;

create or replace function run_demo_scenario_v2(
  p_scenario text,
  p_idempotency_key uuid default null
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  current_org uuid := get_org_id();
  scenario_name text := upper(trim(coalesce(p_scenario, '')));
  base_scenario text;
  base_result jsonb;
  run_id uuid;
  run_suffix text;
  actor_role text;
  actor_name text;
  category_id_value uuid;
  category_name_value text;
  unit_id_value uuid;
  unit_name_value text;
  warehouse_id_value uuid;
  customer_id_value uuid;
  target_customer_id uuid;
  history_quotation_id uuid;
  target_quotation_id uuid;
  history_item_id uuid;
  created_value jsonb;
  links_value jsonb;
  verification_value jsonb;
  product_one_id uuid;
  product_two_id uuid;
  supplier_two_id uuid;
  delivery_id_value uuid;
  allocation_payload jsonb;
  ledger_count integer;
  linked_po purchase_orders%rowtype;
  receipt_lines jsonb;
begin
  if auth.uid() is null or current_org is null then raise exception 'Authentication is required'; end if;
  select lower(role), coalesce(nullif(trim(full_name), ''), email, auth.uid()::text)
  into actor_role, actor_name
  from profiles where id = auth.uid() and org_id = current_org;
  if actor_role <> 'admin' then raise exception 'Administrator access is required'; end if;

  base_scenario := case scenario_name
    when 'REFERENCE_CATEGORY_DEFAULT' then 'QUOTATION_DRAFT'
    when 'REFERENCE_CATEGORY_HISTORY' then 'QUOTATION_ACCEPTED'
    when 'REFERENCE_CUSTOMER_CATEGORY' then 'QUOTATION_ACCEPTED'
    when 'FULL_E2E' then 'QUOTATION_DRAFT'
    else null
  end;
  if base_scenario is null then raise exception 'Unsupported demo scenario: %', p_scenario; end if;

  base_result := run_demo_scenario(base_scenario, p_idempotency_key);
  if coalesce(base_result->>'status', '') <> 'SUCCESS' then
    return base_result;
  end if;
  if coalesce((base_result->>'idempotentReplay')::boolean, false) then
    return base_result || jsonb_build_object(
      'verification', coalesce((select metadata->'verification' from demo_runs
        where id = (base_result->>'demoRunId')::uuid), '{}'::jsonb)
    );
  end if;

  run_id := (base_result->>'demoRunId')::uuid;
  run_suffix := upper(left(replace(run_id::text, '-', ''), 8));
  perform set_config('app.demo_run_id', run_id::text, true);

  select id, coalesce(name_vi, name_en, code)
  into category_id_value, category_name_value
  from categories where org_id = current_org and demo_run_id = run_id limit 1;
  select id, coalesce(name_vi, name_en, code)
  into unit_id_value, unit_name_value
  from units where org_id = current_org and demo_run_id = run_id limit 1;
  select id into warehouse_id_value from warehouses
  where org_id = current_org and demo_run_id = run_id limit 1;
  select id into customer_id_value from customers
  where org_id = current_org and demo_run_id = run_id order by created_at limit 1;
  select id into history_quotation_id from quotations
  where org_id = current_org and demo_run_id = run_id order by created_at limit 1;

  if category_id_value is null or unit_id_value is null or warehouse_id_value is null
    or customer_id_value is null or history_quotation_id is null then
    raise exception 'The base Demo scenario did not create all quotation fixtures';
  end if;

  update units set name_vi = 'Cây', name_en = 'Length'
  where id = unit_id_value and org_id = current_org;
  unit_name_value := 'Cây';
  update categories set
    default_unit_id = unit_id_value,
    default_unit = unit_name_value,
    default_purchase_price = 100000,
    default_sale_price = 135000,
    has_vat = true,
    default_vat_rate = 8
  where id = category_id_value and org_id = current_org;

  if scenario_name in ('REFERENCE_CATEGORY_DEFAULT', 'FULL_E2E') then
    target_quotation_id := save_quotation_v2(
      history_quotation_id, customer_id_value, null, warehouse_id_value,
      current_date, current_date + 7, 'Draft', 0, 'pct',
      case when scenario_name = 'FULL_E2E'
        then '[DEMO] Full E2E dùng cấu hình danh mục trước khi phân bổ.'
        else '[DEMO] Không có lịch sử hợp lệ; dùng cấu hình mặc định của danh mục.' end,
      jsonb_build_array(jsonb_build_object(
        'category_id', category_id_value,
        'category_name', category_name_value,
        'offered_description', category_name_value || ' theo cấu hình chuẩn',
        'specification_brand', 'Tiêu chuẩn demo',
        'sell_unit', unit_name_value,
        'qty', 12,
        'cost_price', 100000,
        'profit_pct', 35,
        'selling_price', 135000,
        'has_vat', true,
        'vat_pct', 8,
        'note', case when scenario_name = 'FULL_E2E'
          then 'Tham chiếu mặc định trước khi chốt nguồn hàng'
          else 'Tham chiếu mặc định danh mục' end,
        'reference', jsonb_build_object('referenceType', 'CATEGORY_DEFAULT')
      )), actor_name,
      jsonb_build_object(
        'expectedVersion', (select version from quotations where id = history_quotation_id and org_id = current_org),
        'title', 'BẢNG BÁO GIÁ KIÊM XÁC NHẬN ĐẶT HÀNG',
        'project', case when scenario_name = 'FULL_E2E'
          then '[DEMO] Scenario D - toàn bộ quy trình'
          else '[DEMO] Scenario A - giá mặc định danh mục' end,
        'paymentTerms', 'Thanh toán trong vòng 7 ngày.',
        'deliveryTerms', 'Giao hàng theo thỏa thuận.',
        'includeShipping', true
      )
    );
  elsif scenario_name in ('REFERENCE_CATEGORY_HISTORY', 'REFERENCE_CUSTOMER_CATEGORY') then
    select id into history_item_id from quotation_items
    where quotation_id = history_quotation_id and category_id = category_id_value limit 1;
    if history_item_id is null then raise exception 'The reference quotation item was not created'; end if;

    if scenario_name = 'REFERENCE_CATEGORY_HISTORY' then
      insert into customers (
        org_id, code, name, phone, email, tax_code, address, representative, status
      ) values (
        current_org, 'DEMO-CUST-B-' || run_suffix, '[DEMO] Khách hàng B ' || run_suffix,
        '0944444444', 'customer-b-' || lower(run_suffix) || '@demo.local',
        'DEMO-CB-' || run_suffix, 'TP. Hồ Chí Minh — dữ liệu demo',
        'Chị Bình', 'Active'
      ) returning id into target_customer_id;
    else
      target_customer_id := customer_id_value;
    end if;

    target_quotation_id := save_quotation_v2(
      null, target_customer_id, null, warehouse_id_value,
      current_date, current_date + 7, 'Draft', 0, 'pct',
      case when scenario_name = 'REFERENCE_CATEGORY_HISTORY'
        then '[DEMO] Dùng giá bán gần đây của cùng danh mục.'
        else '[DEMO] Ưu tiên giá đã báo gần nhất cho cùng khách và danh mục.' end,
      jsonb_build_array(jsonb_build_object(
        'category_id', category_id_value,
        'category_name', category_name_value,
        'offered_description', category_name_value || ' tham chiếu lịch sử',
        'specification_brand', 'Theo báo giá nguồn',
        'sell_unit', unit_name_value,
        'qty', 12,
        'cost_price', 106250,
        'profit_pct', round((160000 - 106250) * 100.0 / 106250, 2),
        'selling_price', 160000,
        'has_vat', true,
        'vat_pct', 10,
        'note', case when scenario_name = 'REFERENCE_CATEGORY_HISTORY'
          then 'Tham chiếu lịch sử cùng danh mục'
          else 'Tham chiếu lịch sử cùng khách hàng' end,
        'reference', jsonb_build_object(
          'referenceType', 'SALE',
          'quotationItemId', history_item_id
        )
      )), actor_name,
      jsonb_build_object(
        'title', 'BẢNG BÁO GIÁ KIÊM XÁC NHẬN ĐẶT HÀNG',
        'project', case when scenario_name = 'REFERENCE_CATEGORY_HISTORY'
          then '[DEMO] Scenario B - lịch sử cùng danh mục'
          else '[DEMO] Scenario C - cùng khách và danh mục' end,
        'paymentTerms', 'Thanh toán trong vòng 7 ngày.',
        'deliveryTerms', 'Giao hàng theo thỏa thuận.',
        'includeShipping', true
      )
    );
  end if;

  if scenario_name = 'FULL_E2E' then
    perform set_quotation_status(target_quotation_id, 'Sent');
    perform set_quotation_status(target_quotation_id, 'Accepted');
    select id into history_item_id from quotation_items
    where quotation_id = target_quotation_id and category_id = category_id_value limit 1;
    select id into product_one_id from products
    where org_id = current_org and demo_run_id = run_id
    order by cost, id limit 1;
    select id into product_two_id from products
    where org_id = current_org and demo_run_id = run_id
    order by cost, id limit 1 offset 1;
    select supplier_id into supplier_two_id from product_suppliers
    where org_id = current_org and demo_run_id = run_id and product_id = product_two_id
    order by is_preferred desc, created_at desc limit 1;
    if history_item_id is null or product_one_id is null or product_two_id is null
      or supplier_two_id is null then
      raise exception 'The E2E allocation fixtures were not created';
    end if;
    allocation_payload := jsonb_build_array(
      jsonb_build_object(
        'quotation_item_id', history_item_id,
        'source_type', 'STOCK',
        'product_id', product_one_id,
        'qty', 4
      ),
      jsonb_build_object(
        'quotation_item_id', history_item_id,
        'source_type', 'STOCK',
        'product_id', product_two_id,
        'qty', 3
      ),
      jsonb_build_object(
        'quotation_item_id', history_item_id,
        'source_type', 'NEW_STOCK',
        'product_id', product_two_id,
        'qty', 5,
        'supplier_id', supplier_two_id,
        'unit_cost', 115000,
        'batch_number', 'DEMO-NEW-' || run_suffix
      )
    );
    perform convert_quotation_allocations(target_quotation_id, allocation_payload);
    for linked_po in
      select * from purchase_orders where quotation_id = target_quotation_id
        and org_id = current_org and demo_run_id = run_id order by id
    loop
      perform save_purchase_order(linked_po.id, null, null, null, null, null,
        'Approved', null, null, null, null, null);
      select jsonb_agg(jsonb_build_object(
        'product_id', line.product_id, 'qty', line.qty, 'unit_cost', line.unit_cost,
        'batch_number', 'DEMO-NEW-' || run_suffix
      ) order by line.id) into receipt_lines
      from purchase_order_items line where line.po_id = linked_po.id;
      perform receive_goods_receipt('DEMO-GR-' || linked_po.id::text, linked_po.ref,
        linked_po.warehouse_id, linked_po.warehouse_name, linked_po.supplier_name, receipt_lines);
    end loop;
    delivery_id_value := deliver_quotation(
      target_quotation_id, 'DEMO-DN-' || run_suffix
    );
  end if;

  verification_value := jsonb_build_object(
    'expectedReference', case scenario_name
      when 'REFERENCE_CATEGORY_DEFAULT' then 'CATEGORY_DEFAULT'
      when 'REFERENCE_CATEGORY_HISTORY' then 'CATEGORY_QUOTATION'
      when 'REFERENCE_CUSTOMER_CATEGORY' then 'CUSTOMER_CATEGORY_QUOTATION'
      else 'CATEGORY_DEFAULT → ALLOCATION → DELIVERY' end,
    'resolvedReference', case
      when scenario_name = 'REFERENCE_CATEGORY_DEFAULT' and exists (
        select 1 from quotation_items quotation_item
        where quotation_item.quotation_id = target_quotation_id
          and quotation_item.category_id = category_id_value
          and quotation_item.reference_type = 'CATEGORY_DEFAULT'
      ) then 'CATEGORY_DEFAULT'
      when scenario_name = 'REFERENCE_CATEGORY_HISTORY' and exists (
        select 1 from quotation_items target_item
        join quotation_item_references reference on reference.quotation_item_id = target_item.id
        join quotation_items source_item on source_item.id = reference.reference_quotation_item_id
        join quotations target_quote on target_quote.id = target_item.quotation_id
        join quotations source_quote on source_quote.id = source_item.quotation_id
        where target_quote.id = target_quotation_id and source_quote.id = history_quotation_id
          and target_quote.customer_id <> source_quote.customer_id
      ) then 'CATEGORY_QUOTATION'
      when scenario_name = 'REFERENCE_CUSTOMER_CATEGORY' and exists (
        select 1 from quotation_items target_item
        join quotation_item_references reference on reference.quotation_item_id = target_item.id
        join quotation_items source_item on source_item.id = reference.reference_quotation_item_id
        join quotations target_quote on target_quote.id = target_item.quotation_id
        join quotations source_quote on source_quote.id = source_item.quotation_id
        where target_quote.id = target_quotation_id and source_quote.id = history_quotation_id
          and target_quote.customer_id = source_quote.customer_id
      ) then 'CUSTOMER_CATEGORY_QUOTATION'
      when scenario_name = 'FULL_E2E' and exists (
        select 1 from quotation_items quotation_item
        join quotations quotation on quotation.id = quotation_item.quotation_id
        where quotation.id = target_quotation_id
          and quotation_item.reference_type = 'CATEGORY_DEFAULT'
          and lower(quotation.status) = 'delivered'
      ) then 'CATEGORY_DEFAULT → ALLOCATION → DELIVERY'
      else 'INVALID'
    end,
    'snapshotType', coalesce((
      select quotation_item.reference_type from quotation_items quotation_item
      where quotation_item.quotation_id = target_quotation_id
        and quotation_item.category_id = category_id_value limit 1
    ), 'NONE'),
    'targetQuotationStatus', (
      select quotation.status from quotations quotation
      where quotation.id = target_quotation_id and quotation.org_id = current_org
    ),
    'source', 'dataDemo'
  );

  created_value := coalesce(base_result->'created', '{}'::jsonb)
    || jsonb_build_object(
      'customers', case when scenario_name = 'REFERENCE_CATEGORY_HISTORY' then 2 else 1 end,
      'quotations', case when scenario_name in ('REFERENCE_CATEGORY_HISTORY', 'REFERENCE_CUSTOMER_CATEGORY') then 2 else 1 end
    );
  if scenario_name = 'FULL_E2E' then
    select count(*) into ledger_count from inventory_ledger
    where org_id = current_org and demo_run_id = run_id;
    created_value := created_value || jsonb_build_object('ledgerEntries', ledger_count);
  end if;
  links_value := coalesce(base_result->'links', '{}'::jsonb)
    || jsonb_build_object(
      'quotationId', target_quotation_id,
      'historyQuotationId', case when target_quotation_id <> history_quotation_id
        then history_quotation_id else null end,
      'categoryId', category_id_value,
      'deliveryId', delivery_id_value
    );

  update demo_runs set
    scenario_code = scenario_name,
    completed_at = now(),
    metadata = jsonb_build_object(
      'created', created_value,
      'links', links_value,
      'verification', verification_value
    )
  where id = run_id and org_id = current_org;

  return jsonb_build_object(
    'demoRunId', run_id,
    'status', 'SUCCESS',
    'created', created_value,
    'links', links_value,
    'verification', verification_value,
    'idempotentReplay', false
  );
end;
$$;

create or replace function guard_quotation_purchase_order_item()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  linked_quotation_id uuid;
  linked_supplier_id uuid;
  allocation_row quotation_allocations%rowtype;
begin
  -- The reset RPC validates a fresh MFA session and scopes deletion to this PO's tenant.
  if tg_op = 'DELETE' and current_setting('app.resetting_org', true) = get_org_id()::text
    and exists (select 1 from purchase_orders po where po.id = old.po_id and po.org_id = get_org_id())
  then return old; end if;
  -- Demo cleanup can remove only selected, tagged lines.
  if tg_op = 'DELETE' and old.source = 'dataDemo'
    and old.demo_run_id = any(nullif(current_setting('app.cleaning_demo_runs', true), '')::uuid[])
    and exists (select 1 from purchase_orders po where po.id = old.po_id
      and po.org_id = get_org_id() and po.demo_run_id = old.demo_run_id and po.source = 'dataDemo')
  then return old; end if;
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

create or replace function cleanup_demo_data(p_demo_run_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  current_org uuid := get_org_id();
  current_user_id uuid := auth.uid();
  run_ids uuid[];
  run_count integer := 0;
  affected integer := 0;
  deleted_count integer := 0;
  actor_is_admin boolean := false;
begin
  if current_user_id is null or current_org is null then raise exception 'Authentication is required'; end if;
  perform require_permission('Administration', 'delete');
  select lower(role) = 'admin' into actor_is_admin
  from profiles where id = current_user_id and org_id = current_org;
  select coalesce(array_agg(id), array[]::uuid[]), count(*)
  into run_ids, run_count
  from demo_runs
  where org_id = current_org and (
    (p_demo_run_id is null and created_by = current_user_id)
    or (p_demo_run_id is not null and id = p_demo_run_id
      and (created_by = current_user_id or coalesce(actor_is_admin, false)))
  );
  if run_count = 0 then
    return jsonb_build_object('success', true, 'deletedRuns', 0, 'deletedRecords', 0);
  end if;
  perform set_config('app.demo_run_id', run_ids[1]::text, true);

  -- Break the intentional delivery/invoice cycle first.
  update delivery_notes set invoice_id = null
  where demo_run_id = any(run_ids) and source = 'dataDemo';
  update invoices set delivery_id = null
  where demo_run_id = any(run_ids) and source = 'dataDemo';

  delete from sales_return_items where demo_run_id = any(run_ids) and source = 'dataDemo'; get diagnostics affected = row_count; deleted_count := deleted_count + affected;
  delete from sales_returns where demo_run_id = any(run_ids) and source = 'dataDemo'; get diagnostics affected = row_count; deleted_count := deleted_count + affected;
  delete from purchase_return_items where demo_run_id = any(run_ids) and source = 'dataDemo'; get diagnostics affected = row_count; deleted_count := deleted_count + affected;
  delete from purchase_returns where demo_run_id = any(run_ids) and source = 'dataDemo'; get diagnostics affected = row_count; deleted_count := deleted_count + affected;
  delete from finance_transactions where demo_run_id = any(run_ids) and source = 'dataDemo'; get diagnostics affected = row_count; deleted_count := deleted_count + affected;
  delete from cash_book where demo_run_id = any(run_ids) and source = 'dataDemo'; get diagnostics affected = row_count; deleted_count := deleted_count + affected;
  delete from invoices where demo_run_id = any(run_ids) and source = 'dataDemo'; get diagnostics affected = row_count; deleted_count := deleted_count + affected;
  delete from delivery_note_items where demo_run_id = any(run_ids) and source = 'dataDemo'; get diagnostics affected = row_count; deleted_count := deleted_count + affected;
  delete from delivery_notes where demo_run_id = any(run_ids) and source = 'dataDemo'; get diagnostics affected = row_count; deleted_count := deleted_count + affected;

  -- Reference snapshots must be removed before their quotation items. This is
  -- explicit even though the target FK cascades, so cleanup counts are clear
  -- and future source-reference constraints cannot reintroduce this failure.
  delete from quotation_item_references where demo_run_id = any(run_ids) and source = 'dataDemo'; get diagnostics affected = row_count; deleted_count := deleted_count + affected;
  delete from inventory_reservations where demo_run_id = any(run_ids) and source = 'dataDemo'; get diagnostics affected = row_count; deleted_count := deleted_count + affected;

  delete from inventory_cost_allocations where demo_run_id = any(run_ids) and source = 'dataDemo'; get diagnostics affected = row_count; deleted_count := deleted_count + affected;
  delete from inventory_cost_layers where demo_run_id = any(run_ids) and source = 'dataDemo'; get diagnostics affected = row_count; deleted_count := deleted_count + affected;
  delete from inventory_ledger where demo_run_id = any(run_ids) and source = 'dataDemo'; get diagnostics affected = row_count; deleted_count := deleted_count + affected;

  delete from goods_receipt_items where demo_run_id = any(run_ids) and source = 'dataDemo'; get diagnostics affected = row_count; deleted_count := deleted_count + affected;
  delete from goods_receipts where demo_run_id = any(run_ids) and source = 'dataDemo'; get diagnostics affected = row_count; deleted_count := deleted_count + affected;
  perform set_config('app.cleaning_demo_runs', run_ids::text, true);
  delete from purchase_order_items where demo_run_id = any(run_ids) and source = 'dataDemo'; get diagnostics affected = row_count; deleted_count := deleted_count + affected;
  delete from purchase_orders where demo_run_id = any(run_ids) and source = 'dataDemo'; get diagnostics affected = row_count; deleted_count := deleted_count + affected;
  delete from quotation_allocations where demo_run_id = any(run_ids) and source = 'dataDemo'; get diagnostics affected = row_count; deleted_count := deleted_count + affected;
  perform set_config('app.cleaning_demo_runs', '', true);
  delete from quotation_items where demo_run_id = any(run_ids) and source = 'dataDemo'; get diagnostics affected = row_count; deleted_count := deleted_count + affected;
  delete from quotations where demo_run_id = any(run_ids) and source = 'dataDemo'; get diagnostics affected = row_count; deleted_count := deleted_count + affected;

  delete from sales_order_items where demo_run_id = any(run_ids) and source = 'dataDemo'; get diagnostics affected = row_count; deleted_count := deleted_count + affected;
  delete from sales_orders where demo_run_id = any(run_ids) and source = 'dataDemo'; get diagnostics affected = row_count; deleted_count := deleted_count + affected;
  delete from inventory_adjustment_items where demo_run_id = any(run_ids) and source = 'dataDemo'; get diagnostics affected = row_count; deleted_count := deleted_count + affected;
  delete from inventory_adjustments where demo_run_id = any(run_ids) and source = 'dataDemo'; get diagnostics affected = row_count; deleted_count := deleted_count + affected;
  delete from inventory_transfer_items where demo_run_id = any(run_ids) and source = 'dataDemo'; get diagnostics affected = row_count; deleted_count := deleted_count + affected;
  delete from inventory_transfers where demo_run_id = any(run_ids) and source = 'dataDemo'; get diagnostics affected = row_count; deleted_count := deleted_count + affected;

  delete from product_suppliers where demo_run_id = any(run_ids) and source = 'dataDemo'; get diagnostics affected = row_count; deleted_count := deleted_count + affected;
  delete from inventory_balance where demo_run_id = any(run_ids) and source = 'dataDemo'; get diagnostics affected = row_count; deleted_count := deleted_count + affected;
  delete from products where demo_run_id = any(run_ids) and source = 'dataDemo'; get diagnostics affected = row_count; deleted_count := deleted_count + affected;
  delete from brands where demo_run_id = any(run_ids) and source = 'dataDemo'; get diagnostics affected = row_count; deleted_count := deleted_count + affected;
  -- Categories must go before their default Units. Keep the FK restrictive so
  -- cleanup cannot silently alter real or cross-run Category configuration.
  delete from categories where demo_run_id = any(run_ids) and source = 'dataDemo'; get diagnostics affected = row_count; deleted_count := deleted_count + affected;
  delete from units where demo_run_id = any(run_ids) and source = 'dataDemo'; get diagnostics affected = row_count; deleted_count := deleted_count + affected;
  delete from suppliers where demo_run_id = any(run_ids) and source = 'dataDemo'; get diagnostics affected = row_count; deleted_count := deleted_count + affected;
  delete from customers where demo_run_id = any(run_ids) and source = 'dataDemo'; get diagnostics affected = row_count; deleted_count := deleted_count + affected;
  delete from warehouses where demo_run_id = any(run_ids) and source = 'dataDemo'; get diagnostics affected = row_count; deleted_count := deleted_count + affected;
  delete from audit_events where demo_run_id = any(run_ids) and source = 'dataDemo'; get diagnostics affected = row_count; deleted_count := deleted_count + affected;
  delete from demo_runs where id = any(run_ids) and org_id = current_org;

  return jsonb_build_object(
    'success', true, 'deletedRuns', run_count, 'deletedRecords', deleted_count
  );
end;
$$;

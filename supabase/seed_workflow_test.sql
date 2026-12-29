-- Idempotent fixture for live quotation workflow testing.
-- Run this in Supabase SQL Editor after applying migrations.
-- Use only in a non-production project.
-- Then point a dedicated authenticated admin test profile at the fixture org:
-- update profiles set org_id = '11111111-1111-4111-8111-111111111111', role = 'admin'
-- where email = 'your-staging-test-user@example.com';
-- Export that user's access token as SUPABASE_TEST_ACCESS_TOKEN before pnpm test.

begin;
-- Test database only. Serialize fixture rebuilds and roll back the whole seed on failure.
select pg_advisory_xact_lock(hashtextextended('inventory-workflow-seed', 0));
insert into organizations (id, name)
values ('11111111-1111-4111-8111-111111111111', 'Workflow Test Company')
on conflict (id) do update set name = excluded.name;

insert into warehouses (id, org_id, code, name, address, phone, status)
values ('22222222-2222-4222-8222-222222222222', '11111111-1111-4111-8111-111111111111', 'TEST-WH', 'Workflow Test Warehouse', 'Test address', '0900000000', 'Active')
on conflict (id) do update set name = excluded.name, org_id = excluded.org_id;

insert into categories (
  id, org_id, code, name_vi, name_en, status, default_unit,
  default_purchase_price, default_sale_price, has_vat, default_vat_rate
)
values (
  '33333333-3333-4333-8333-333333333333', '11111111-1111-4111-8111-111111111111',
  'TEST-CAT', 'Danh mục kiểm thử', 'Test Category', 'Active', 'Cái',
  100000, 150000, true, 10
)
on conflict (id) do update set name_vi = excluded.name_vi, name_en = excluded.name_en,
  default_unit = excluded.default_unit,
  default_purchase_price = excluded.default_purchase_price,
  default_sale_price = excluded.default_sale_price,
  has_vat = excluded.has_vat,
  default_vat_rate = excluded.default_vat_rate;

insert into brands (id, org_id, code, name, country, status)
values ('44444444-4444-4444-8444-444444444444', '11111111-1111-4111-8111-111111111111', 'TEST-BRAND', 'Test Brand', 'Vietnam', 'Active')
on conflict (id) do update set name = excluded.name;

insert into units (id, org_id, code, name_vi, name_en, status)
values ('55555555-5555-4555-8555-555555555555', '11111111-1111-4111-8111-111111111111', 'PCS-TEST', 'Cái', 'Piece', 'Active')
on conflict (id) do update set name_vi = excluded.name_vi, name_en = excluded.name_en;

insert into customers (id, org_id, code, name, representative, phone, email, tax_code, address, status)
values ('66666666-6666-4666-8666-666666666666', '11111111-1111-4111-8111-111111111111', 'TEST-CUST', 'Khách hàng kiểm thử', 'Người liên hệ kiểm thử', '0911111111', 'customer@test.local', 'TEST-TAX-C', 'Địa chỉ khách hàng kiểm thử', 'Active')
on conflict (id) do update set name = excluded.name, representative = excluded.representative,
  phone = excluded.phone, email = excluded.email, address = excluded.address;

insert into suppliers (id, org_id, code, name, phone, email, tax_code, address, status)
values ('77777777-7777-4777-8777-777777777777', '11111111-1111-4111-8111-111111111111', 'TEST-SUP', 'Nhà cung cấp kiểm thử', '0922222222', 'supplier@test.local', 'TEST-TAX-S', 'Địa chỉ nhà cung cấp kiểm thử', 'Active')
on conflict (id) do update set name = excluded.name, phone = excluded.phone, email = excluded.email, address = excluded.address;

insert into products (id, org_id, sku, barcode, name, category_id, category, brand, unit, cost, price, qty, status)
values ('88888888-8888-4888-8888-888888888888', '11111111-1111-4111-8111-111111111111', 'TEST-SKU-001', 'TEST-BAR-001', 'Sản phẩm kiểm thử', '33333333-3333-4333-8333-333333333333', 'TEST-CAT', 'TEST-BRAND', 'Piece', 100000, 150000, 0, 'Active')
on conflict (id) do update set name = excluded.name, category_id = excluded.category_id,
  category = excluded.category, cost = excluded.cost, price = excluded.price, qty = 0;

-- Clean only fixture documents so the workflow test can be repeated.
create temporary table fixture_pos on commit drop as
select po.id from purchase_orders po join quotations q on q.id = po.quotation_id
where q.org_id = '11111111-1111-4111-8111-111111111111' and po.org_id = q.org_id
  and q.customer_id = '66666666-6666-4666-8666-666666666666';

delete from inventory_cost_allocations
where org_id = '11111111-1111-4111-8111-111111111111'
  and (
    outbound_ledger_id in (
      select id from inventory_ledger
      where org_id = '11111111-1111-4111-8111-111111111111'
        and product_id = '88888888-8888-4888-8888-888888888888'
    )
    or cost_layer_id in (
      select id from inventory_cost_layers
      where org_id = '11111111-1111-4111-8111-111111111111'
        and product_id = '88888888-8888-4888-8888-888888888888'
    )
  );
delete from inventory_cost_layers
where org_id = '11111111-1111-4111-8111-111111111111'
  and product_id = '88888888-8888-4888-8888-888888888888';
update delivery_notes set invoice_id = null
where org_id = '11111111-1111-4111-8111-111111111111'
  and quotation_id in (
    select id from quotations
    where org_id = '11111111-1111-4111-8111-111111111111'
      and customer_id = '66666666-6666-4666-8666-666666666666'
  );
delete from invoices
where org_id = '11111111-1111-4111-8111-111111111111'
  and delivery_id in (
    select id from delivery_notes
    where org_id = '11111111-1111-4111-8111-111111111111'
      and quotation_id in (
        select id from quotations
        where org_id = '11111111-1111-4111-8111-111111111111'
          and customer_id = '66666666-6666-4666-8666-666666666666'
      )
  );
delete from inventory_ledger l using delivery_notes dn, quotations q
where l.org_id = '11111111-1111-4111-8111-111111111111'
  and dn.org_id = l.org_id and q.org_id = l.org_id and dn.quotation_id = q.id
  and q.customer_id = '66666666-6666-4666-8666-666666666666'
  and l.ref = 'REV-' || dn.ref and l.movement_type = 'RETURN_IN';

delete from delivery_notes
where org_id = '11111111-1111-4111-8111-111111111111'
  and quotation_id in (
    select id from quotations
    where org_id = '11111111-1111-4111-8111-111111111111'
      and customer_id = '66666666-6666-4666-8666-666666666666'
  );
delete from inventory_reservations
where org_id = '11111111-1111-4111-8111-111111111111'
  and quotation_id in (
    select id from quotations
    where org_id = '11111111-1111-4111-8111-111111111111'
      and customer_id = '66666666-6666-4666-8666-666666666666'
  );
delete from inventory_ledger
where org_id = '11111111-1111-4111-8111-111111111111'
  and (ref in (select gr.ref from goods_receipts gr join fixture_pos fp on fp.id = gr.po_id
        where gr.org_id = '11111111-1111-4111-8111-111111111111')
    or ref like 'TEST-%' or quotation_id in (
    select id from quotations
    where org_id = '11111111-1111-4111-8111-111111111111'
      and customer_id = '66666666-6666-4666-8666-666666666666'
  ));
delete from inventory_balance where org_id = '11111111-1111-4111-8111-111111111111' and product_id = '88888888-8888-4888-8888-888888888888';
delete from goods_receipts
where org_id = '11111111-1111-4111-8111-111111111111'
  and (po_id in (select id from fixture_pos) or ref like 'TEST-%' or po_ref in (
    select id::text from quotations
    where org_id = '11111111-1111-4111-8111-111111111111'
      and customer_id = '66666666-6666-4666-8666-666666666666'
  ));
-- The test role owns this isolated database. The DDL lock lasts to commit.
alter table purchase_order_items disable trigger guard_quotation_purchase_order_item;
delete from purchase_order_items where po_id in (select id from fixture_pos);
alter table purchase_order_items enable trigger guard_quotation_purchase_order_item;
delete from purchase_orders where id in (select id from fixture_pos);
delete from quotation_allocations
where org_id = '11111111-1111-4111-8111-111111111111'
  and quotation_id in (
    select id from quotations
    where org_id = '11111111-1111-4111-8111-111111111111'
      and customer_id = '66666666-6666-4666-8666-666666666666'
  );
delete from quotations where org_id = '11111111-1111-4111-8111-111111111111' and customer_id = '66666666-6666-4666-8666-666666666666';

commit;

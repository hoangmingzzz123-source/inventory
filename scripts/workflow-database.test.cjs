const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const { PGlite } = require("@electric-sql/pglite")
const { uuid_ossp } = require("@electric-sql/pglite/contrib/uuid_ossp")

// Isolated PostgreSQL, no external credentials or shared test project.
const db = new PGlite({ extensions: { uuid_ossp } })
const id = (x) =>
  x.repeat(8) +
  "-" +
  x.repeat(4) +
  "-4" +
  x.repeat(3) +
  "-8" +
  x.repeat(3) +
  "-" +
  x.repeat(12)
const [org, warehouse, category, customer, supplier, product, actor] = [
  "1",
  "2",
  "3",
  "6",
  "7",
  "8",
  "9",
].map(id)
const seed = fs.readFileSync("supabase/seed_workflow_test.sql", "utf8")
const rows = async (sql, args = []) => (await db.query(sql, args)).rows
const one = async (sql, args) => (await rows(sql, args))[0]
const run = async (sql, args) => Object.values(await one(sql, args))[0]
const login = () =>
  db.exec(
    `create or replace function auth.uid() returns uuid language sql as $$select '${actor}'::uuid$$`,
  )
const logout = () =>
  db.exec(
    "create or replace function auth.uid() returns uuid language sql as $$select null::uuid$$",
  )

test.before(async () => {
  await db.exec(`create schema auth;
    create role anon; create role authenticated; create role service_role;
    create table auth.users(id uuid primary key, email text, raw_user_meta_data jsonb default '{}');
    create function auth.jwt() returns jsonb language sql as $$select '{"email":"review@example.test","aal":"aal1"}'::jsonb$$;`)
  await logout()
  for (const file of fs
    .readdirSync("supabase/migrations")
    .filter((f) => f.endsWith(".sql"))
    .sort()) {
    try {
      await db.exec(fs.readFileSync("supabase/migrations/" + file, "utf8"))
    } catch (error) {
      throw new Error(file + ": " + error.message)
    }
  }
  await db.exec(seed)
  await db.exec(`insert into auth.users(id,email) values ('${actor}','review@example.test');
    update profiles set org_id='${org}',role='admin' where id='${actor}';`)
  await login()
})
test.after(() => db.close())

const save = (status = "Accepted", quote = null, expectedVersion, qty = 3) =>
  run(
    "select save_quotation_v2($1,$2,'Test',$3,current_date,null,$4,0,'pct',null,$5,null,$6)",
    [
      quote,
      customer,
      warehouse,
      status,
      JSON.stringify([
        {
          category_id: category,
          category_name: "Test",
          sell_unit: "Piece",
          qty,
          cost_price: 100000,
          profit_pct: 50,
          selling_price: 150000,
          vat_pct: 10,
        },
      ]),
      JSON.stringify({ expectedVersion }),
    ],
  )
async function allocate(quote, lines = [[product, supplier, 3]]) {
  const item = await run(
    "select id from quotation_items where quotation_id=$1",
    [quote],
  )
  await run("select convert_quotation_allocations($1,$2)", [
    quote,
    JSON.stringify(
      lines.map(([product_id, supplier_id, qty]) => ({
        quotation_item_id: item,
        source_type: "NEW_STOCK",
        product_id,
        supplier_id,
        qty,
        unit_cost: 100000,
      })),
    ),
  ])
  return rows(
    "select * from purchase_orders where quotation_id=$1 order by total",
    [quote],
  )
}
const approve = (po) =>
  run(
    "select save_purchase_order($1,null,null,null,null,null,'Approved',null,null,null,null,null)",
    [po.id],
  )
const receive = (po, qty, ref, sku = product) =>
  run("select receive_goods_receipt($1,$2,$3,null,null,$4)", [
    ref,
    po.ref,
    warehouse,
    JSON.stringify([
      { product_id: sku, qty, unit_cost: 100000, batch_number: "LOT-A" },
    ]),
  ])
const cancel = (quote) => run("select cancel_quotation_conversion($1)", [quote])
const status = (quote) =>
  run("select status from quotations where id=$1", [quote])
const errors = () => run("select reconciliation_summary()")

test("all four scenarios complete, remain outside live stock, and clean up", async () => {
  const scenarios = (await run("select get_demo_scenarios()")).items
  assert.equal(scenarios.length, 4)
  for (const { code } of scenarios) {
    const result = await run(
      "select run_demo_scenario_v3($1,gen_random_uuid())",
      [code],
    )
    assert.equal(result.status, "SUCCESS", result.error)
    assert.equal(await run("select count(*) from live_stock_by_warehouse"), 0)
    assert.equal(
      (await run("select get_master_data_page('products')")).total,
      1,
    )
    if (code === "FULL_E2E")
      assert.equal(result.verification.targetQuotationStatus, "Delivered")
    assert.equal(
      (await run("select cleanup_demo_data($1)", [result.demoRunId]))
        .deletedRuns,
      1,
    )
    assert.equal(
      await run("select count(*) from purchase_orders where source='dataDemo'"),
      0,
    )
  }
})
test("draft edits require current version, stale writers cannot replace lines", async () => {
  const draft = await save("Draft")
  await save("Draft", draft, 1, 2)
  await assert.rejects(save("Draft", draft, 1, 8), /QUOTATION_VERSION_CONFLICT/)
  await assert.rejects(
    save("Draft", draft, undefined, 9),
    /QUOTATION_VERSION_CONFLICT/,
  )
  assert.equal(
    Number(
      await run("select qty from quotation_items where quotation_id=$1", [
        draft,
      ]),
    ),
    2,
  )
})
test("partial receipt, delivery, reversal, redelivery and repeatable staging seed", async () => {
  const quote = await save()
  const [po] = await allocate(quote)
  await approve(po)
  await receive(po, 1, "GR-1")
  assert.equal(await status(quote), "Awaiting Procurement")
  await assert.rejects(cancel(quote), /PO_SETTLEMENT_REQUIRED/)
  await assert.rejects(
    run("select deliver_quotation($1,'EARLY')", [quote]),
    /not awaiting delivery/,
  )
  await receive(po, 2, "GR-2")
  assert.equal(await status(quote), "Awaiting Delivery")
  // Model the table grants supplied by a Supabase project and exercise the invoker view.
  await db.exec(
    "grant select on products, warehouses, inventory_ledger, inventory_reservations, inventory_cost_layers to authenticated; set role authenticated",
  )
  const stock = await one("select * from live_stock_by_warehouse")
  await db.exec("reset role")
  assert.deepEqual(
    [stock.qty, stock.reserved, stock.available, stock.value].map(Number),
    [3, 3, 0, 300000],
  )
  await run("select deliver_quotation($1,'TEST-DN-01')", [quote])
  assert.equal(
    Number(
      await run("select total from invoices where delivery_ref='TEST-DN-01'"),
    ),
    495000,
  )
  await run("select reverse_delivery_note('TEST-DN-01')")
  assert.equal((await errors()).invoice_payment_mismatches, 0)
  assert.equal(await status(quote), "Awaiting Delivery")
  await run("select deliver_quotation($1,'TEST-DN-02')", [quote])
  assert.equal(await status(quote), "Delivered")
  await logout()
  await db.exec(seed)
  await db.exec(seed)
  await login()
  for (const table of [
    "purchase_orders",
    "goods_receipts",
    "quotations",
    "inventory_ledger",
    "inventory_cost_layers",
  ]) {
    assert.equal(await run("select count(*) from " + table), 0, table)
  }
})
test("only the final supplier receipt releases delivery", async () => {
  await db.exec(`insert into products(id,org_id,sku,name,unit,category_id,cost,price,status)
     values ('${id("a")}','${org}','SKU2','Test 2','Piece','${category}',100000,150000,'Active');
    insert into suppliers(id,org_id,code,name,status) values ('${id("b")}','${org}','NCC2','Test 2','Active');`)
  const quote = await save()
  const orders = await allocate(quote, [
    [product, supplier, 1],
    [id("a"), id("b"), 2],
  ])
  assert.equal(orders.length, 2)
  for (const [i, po] of orders.entries()) {
    await approve(po)
    await receive(po, i + 1, "GR-M-" + i, i ? id("a") : product)
    assert.equal(
      await status(quote),
      i ? "Awaiting Delivery" : "Awaiting Procurement",
    )
  }
})
test("cancellation zeroes unused commitments and preserves partially paid POs", async () => {
  const unused = await save()
  const [empty] = await allocate(unused)
  await cancel(unused)
  assert.equal(
    Number(
      await run("select outstanding_amount from purchase_orders where id=$1", [
        empty.id,
      ]),
    ),
    0,
  )
  const quote = await save()
  const [po] = await allocate(quote)
  await approve(po)
  await run(
    "select record_finance_transaction('PAY-C','SUPPLIER_PAYMENT',$1,null,null,null,null,50000)",
    [po.ref],
  )
  await assert.rejects(cancel(quote), /PO_SETTLEMENT_REQUIRED/)
  await receive(po, 1, "GR-C")
  await assert.rejects(cancel(quote), /PO_SETTLEMENT_REQUIRED/)
  assert.equal(await status(quote), "Awaiting Procurement")
  const order = await one("select * from purchase_orders where id=$1", [po.id])
  assert.equal(order.status, "Receiving")
  assert.equal(Number(order.outstanding_amount), 250000)
  assert.equal((await errors()).purchase_payment_mismatches, 0)
})
test("admin without a recent second factor cannot reset the organization", async () => {
  await assert.rejects(
    run("select reset_organization_data($1)", [org]),
    /authenticator/,
  )
  assert.equal(await run("select get_org_id()"), org)
})

test("reset with fresh test MFA is scoped to the selected organization", async () => {
  await db.exec(`create or replace function auth.jwt() returns jsonb language sql as $$
    select jsonb_build_object('aal','aal2','amr',jsonb_build_array(
      jsonb_build_object('method','totp','timestamp',extract(epoch from now()))))$$;`)
  await assert.rejects(
    run("select reset_organization_data($1)", [id("d")]),
    /administrator/,
  )
  await logout()
  await db.exec(`insert into organizations(id,name) values ('${id("d")}','Unrelated company');
    insert into suppliers(org_id,code,name,status) values ('${id("d")}','OTHER','Other supplier','Active');`)
  await login()
  const replacement = await run("select reset_organization_data($1)", [org])
  assert.equal(
    await run("select count(*) from suppliers where org_id=$1", [id("d")]),
    1,
  )
  assert.equal(replacement, org)
  assert.equal(
    await run("select count(*) from products where org_id=$1", [org]),
    0,
  )
  assert.equal(await run("select get_org_id()"), replacement)
  assert.equal(
    await run(
      "select count(*) from audit_events where action='RESET' and org_id=$1",
      [replacement],
    ),
    1,
  )
})

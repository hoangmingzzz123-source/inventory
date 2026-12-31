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
test("category import scopes consent and rolls back units and categories together", async () => {
  const load = (categories, units = [], target = org) =>
    run("select import_categories_with_units($1,$2::text[],$3)", [JSON.stringify(categories), units, target])
  const first = {code: "DM-000001", name: "Bolt", default_unit: "Túi", has_vat: true, default_vat_rate: 10}
  const second = {...first, code: "DM-000002", name: "Washer", default_unit: "túi"}
  const unitCount = () => run("select count(*)::int from units where org_id=$1 and name_vi='Túi'", [org])
  await assert.rejects(load([first], ["Túi"], id("d")), /organization context/)
  await assert.rejects(load([first]), /data row 1: Unit/)
  await assert.rejects(load([first, {...second, name: ""}], ["Túi"]), /data row 2: Category name/)
  assert.equal(await unitCount(), 0)
  assert.equal(await run("select count(*)::int from categories where code='DM-000001'"), 0)
  assert.deepEqual(await load([first, second], ["Túi","unused"]), {imported: 2, created_units: 1})
  assert.equal(await unitCount(), 1)
  assert.equal(await run("select count(distinct default_unit_id)::int from categories where code like 'DM-%' and default_vat_rate=10"), 1)
  assert.equal(await run("select count(*)::int from units where name_vi='unused'"), 0)
  await assert.rejects(load([first], ["Túi"]), /data row 1: code already exists/)
  await db.query("update units set status='Inactive' where org_id=$1 and name_vi='Túi'", [org])
  await assert.rejects(load([{...first, code: "OTHER"}], ["Túi"]), /data row 1: Unit/)
  assert.equal(await unitCount(), 1)
  await logout()
  await assert.rejects(load([first]), /organization context/)
  await login()
})

test("authenticated creation of a customer, warehouse and draft quotation with a linked category", async () => {
  const { masterEntry } = await import("../src/lib/masterEntry.ts")
  const entry = masterEntry("customers", { code: "NEW-C", name: "Test customer", credit_limit: "" })
  await logout()
  await db.exec(`insert into organizations(id,name) values ('${id("b")}','Other test organization') on conflict do nothing;
    insert into suppliers(id,org_id,code,name,status) values ('${id("e")}','${id("b")}','OTHER-S','Other supplier','Active')`)
  await login()
  await db.exec(`grant usage on schema auth to authenticated;
    grant select,insert,update,delete on customers, suppliers, warehouses, categories, units to authenticated;
    set role authenticated`)
  try {
    const client = await run("insert into customers(org_id,code,name,credit_limit,status) values($1,$2,$3,$4,$5) returning id",
      [org, entry.code, entry.name, entry.credit_limit, entry.status])
    const lookup = await run("select get_lookup_items_v2('customers','NEW-C',20,0,null,null,false,false)")
    assert.equal(lookup.items[0].id, client)
    const site = await run("insert into warehouses(org_id,code,name,status) values($1,'NEW-W','Test site','Active') returning id", [org])
    const vendor = await run("insert into suppliers(org_id,code,name,status) values($1,'NEW-S','New supplier','Active') returning id", [org])
    const write = (target, link) => run("select save_category_with_supplier($1,'NEW-M','Paper','Active',null,10,15,false,0,$2)", [target, link])
    const list = () => run("select get_category_supplier_page('NEW-S',20,0)")
    const item = await write(null, vendor)
    assert.equal((await list()).items[0].supplier_name, "New supplier")
    await assert.rejects(write(item, id("e")), /Supplier unavailable/)
    await db.query("update suppliers set name='Renamed' where id=$1", [vendor])
    assert.equal((await list()).items[0].supplier_name, "Renamed")
    const quote = await run("select save_quotation_v2(null,$1,'Test',$2,current_date,null,'Draft',0,'pct',null,$3,null,$4)", [
      client, site, JSON.stringify([{ category_id: item, category_name: "Paper", sell_unit: "Piece",
        qty: 12345.5, cost_price: 10, profit_pct: 50, selling_price: 15, vat_pct: 0 }]), JSON.stringify({ title: "Test" }),
    ])
    await db.exec("reset role")
    assert.equal(await run("select customer_id from quotations where id=$1", [quote]), client)
    assert.equal(Number(await run("select qty from quotation_items where quotation_id=$1", [quote])), 12345.5)
    await db.exec("set role authenticated")
    assert.equal((await run("select get_category_supplier_page(null,20,0,'NEW-S')")).total, 1)
    assert.equal((await run("select get_category_supplier_page(null,20,0,'NEW')")).total, 0)
    await write(item, null)
    assert.equal((await list()).total, 0)
    const load = () => run("select import_categories_with_units($1,'{}'::text[],$2)", [
      JSON.stringify([{ code: "NEW-B", name: "Box", default_supplier_id: vendor }]), org,
    ])
    await db.query("update suppliers set status='Inactive' where id=$1", [vendor])
    await assert.rejects(load(), /data row 1: Supplier unavailable/)
    await db.query("update suppliers set status='Active' where id=$1", [vendor])
    assert.equal((await load()).imported, 1)
    assert.equal((await list()).items[0].code, "NEW-B")
    await db.query("delete from suppliers where id=$1", [vendor])
    assert.equal(await run("select default_supplier_id from categories where code='NEW-B'"), null)
  } finally {
    await db.exec("reset role")
  }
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

// Small distinct synthetic embeddings, no photos or real staff data.
const faceFrames = (vector, n) =>
  Array.from({ length: n }, (_, i) =>
    vector.map((x, j) => (j === 0 ? x + i * 0.001 : x)),
  )
const frontChecks = (live = 0.9) =>
  Array.from({ length: 5 }, () => [0.9, live, 0])
const enrollmentChecks = [
  ...frontChecks(),
  [0.9, 0.9, 17],
  [0.9, 0.9, -17],
  [0.9, 0.9, 0],
]
const enrollScan = (vector, consent = true, checks = enrollmentChecks) =>
  run("select face_enroll('Demo','Tester',$1,$2,$3)", [
    faceFrames(vector, 8),
    checks,
    consent,
  ])
const submitScan = (key, samples, checks = frontChecks()) =>
  run("select face_match($1,$2,$3)", [key, samples, checks])

test("face demo binds one anonymous match to one user, browser, purpose and exact settings payload", async () => {
  await db.exec(
    `create or replace function auth.jwt() returns jsonb language sql as $$select '{"session_id":"first"}'::jsonb$$;`,
  )
  const vector = Array(128).fill(0.1)
  const phone = "a".repeat(64),
    browser = "b".repeat(64)
  const payload = { defaultTitle: "Đã xác thực", defaultValidityDays: 10 }
  const staff = await enrollScan(vector)
  const begin = (key, purpose = "defaults", values = payload) =>
    run("select face_begin($1,$2,'ref','qr',$3,$4,$5)", [
      staff,
      purpose,
      browser,
      key,
      values,
    ])
  const finish = (
    id,
    secret = browser,
    purpose = "defaults",
    values = payload,
    cancel = false,
  ) =>
    run("select face_finish($1,$2,$3,$4,$5)", [
      id,
      secret,
      purpose,
      values,
      cancel,
    ])
  const match = (key, sample = vector) => submitScan(key, faceFrames(sample, 5))
  const { id: request } = await begin(phone)
  assert.equal(await finish(request), "pending")
  await assert.rejects(
    run("select save_quotation_settings($1)", [payload]),
    /approval required/,
  )
  await logout()
  await db.exec("set role anon")
  await assert.rejects(
    run("select face_directory('admin')"),
    /permission denied/,
  )
  await assert.rejects(
    run("select embedding from face_demo.staff"),
    /permission denied/,
  )
  assert.equal(
    (await run("select face_prompt($1)", [phone])).purpose,
    "defaults",
  )
  assert.equal(await match(phone), true)
  assert.equal(await match(phone), false)
  await assert.rejects(finish(request), /permission denied/)
  await db.exec("reset role")
  await login()
  await assert.rejects(finish(request, phone))
  await assert.rejects(finish(request, browser, "company"))
  await assert.rejects(
    finish(request, browser, "defaults", {
      ...payload,
      defaultValidityDays: 11,
    }),
  )
  await db.exec(
    `create or replace function auth.jwt() returns jsonb language sql as $$select '{"session_id":"second"}'::jsonb$$;`,
  )
  await assert.rejects(finish(request))
  await db.exec(
    `create or replace function auth.jwt() returns jsonb language sql as $$select '{"session_id":"first"}'::jsonb$$;`,
  )
  assert.equal(await finish(request), "approved")
  assert.equal(await finish(request), "spent")
  assert.equal(
    await run("select default_title from quotation_settings where org_id=$1", [
      org,
    ]),
    payload.defaultTitle,
  )
  const fail = "c".repeat(64),
    expired = "d".repeat(64),
    cancelled = "e".repeat(64)
  const wrong = await begin(fail)
  assert.equal(
    await match(
      fail,
      vector.map((x) => -x),
    ),
    false,
  )
  assert.equal(await finish(wrong.id), "failed")
  const stale = await begin(expired)
  await db.query(
    "update face_demo.requests set expires_at=now()-interval '1 minute' where id=$1",
    [stale.id],
  )
  assert.equal(await match(expired), false)
  assert.equal(await finish(stale.id), "expired")
  const stop = await begin(cancelled)
  assert.equal(
    await finish(stop.id, browser, "defaults", payload, true),
    "cancelled",
  )
  assert.equal(await match(cancelled), false)
  const settings = {
    name: "Test Co",
    costingMethod: "FIFO",
    address: "",
    taxId: "",
    phone: "",
    email: "",
    website: "",
    representative: "",
    englishName: "",
    bankAccountName: "",
    bankAccountNumber: "",
    bankName: "",
    bankBranch: "",
  }
  const k = "f".repeat(64)
  const company = await begin(k, "company", settings)
  assert.equal(await match(k), true)
  assert.equal(
    await finish(company.id, browser, "company", settings),
    "approved",
  )
  await assert.rejects(
    db.query("update company_settings set name='Unverified' where org_id=$1", [
      org,
    ]),
    /approval required/,
  )
  const log = await run("select face_history()")
  assert.equal(
    log.filter((e) => e.method === "passive" && e.result === "matched").length,
    2,
  )
  assert.ok(log.some((e) => e.method === "enroll"))
  assert.equal(log.filter((row) => row.result === "approved").length, 2)
  assert.equal(JSON.stringify(log).includes(phone), false)
  await run("select face_revoke($1)", [staff])
  assert.deepEqual(await run("select face_directory('admin')"), [])
})

test("face scan policy enforces fresh distinct frames, pose, liveness and channel", async () => {
  const v = Array(128).fill(0.1)
  const frames = faceFrames(v, 5)
  await assert.rejects(enrollScan(v, true, frontChecks()), /Invalid enrollment/)
  await assert.rejects(
    enrollScan(
      v,
      true,
      enrollmentChecks.map(([a, b, c]) => [a, b, Math.abs(c)]),
    ),
    /Invalid enrollment/,
  )
  assert.equal(
    await run("select to_regprocedure('public.face_match(text,real[])')"),
    null,
  )
  assert.equal(
    await run(
      "select to_regprocedure('public.face_enroll(text,text,real[],boolean)')",
    ),
    null,
  )
  const person = await enrollScan(v)
  const browser = "i".repeat(64)
  const start = (key, channel = "qr") =>
    run("select face_begin($1,'quote_pdf','BG-002',$2,$3,$4,'{}')", [
      person,
      channel,
      browser,
      key,
    ])
  const camera = "j".repeat(64),
    withTilt = "k".repeat(64),
    rejected = "l".repeat(64)
  await start(camera, "camera")
  await logout()
  await db.exec("set role anon")
  assert.equal(await submitScan(camera, frames), false)
  await assert.rejects(enrollScan(v), /permission denied/)
  await db.exec("reset role")
  await login()
  assert.equal(await submitScan(camera, frames), true)
  const req = await start(withTilt)
  const tilt = req.direction === "left" ? 17 : -17
  const challenge = (angle) => [
    ...frontChecks(0.5),
    [0.8, 0.8, angle],
    [0.7, 0.7, 0],
  ]
  assert.equal(
    await submitScan(withTilt, faceFrames(v, 7), challenge(tilt)),
    true,
  )
  await start(rejected)
  assert.equal(await submitScan(rejected, [], []), false)
  assert.equal(await submitScan(rejected, frames), false)
  const log = await run("select face_history()")
  assert.ok(log.some((e) => e.method === "challenge" && e.result === "matched"))
  assert.ok(log.some((e) => e.method === "blocked" && e.result === "failed"))
  const check = (samples, checks) =>
    run("select face_demo.capture_method($1,$2,$3,false)", [
      samples,
      checks,
      req.direction,
    ])
  for (const [samples, checks] of [
    [faceFrames(v, 7), challenge(-tilt)],
    [Array(5).fill(v), frontChecks()],
    [frames, frontChecks(0.5)],
    [frames, frontChecks(0.05)],
    [frames, frontChecks(1.1)],
    [frames, frontChecks(null)],
    [frames, frontChecks().slice(1)],
    [frames, null],
    [null, frontChecks()],
    [faceFrames(v, 7), [...frontChecks(0.25), [1, 1, tilt], [1, 1, 0]]],
    [faceFrames(v, 7), [...frontChecks(0.5), [1, 1, tilt], [1, 1, tilt]]],
  ])
    assert.equal(await check(samples, checks), "blocked")
  await run("select face_revoke($1)", [person])
})

test("face demo rejects non-admin enrollment, invalid vectors and revoked requests", async () => {
  const v = Array(128).fill(0.1)
  const enroll = enrollScan
  await assert.rejects(enroll(v, false), /Invalid enrollment/)
  await assert.rejects(enroll([1], true), /Invalid enrollment/)
  await assert.rejects(enroll(Array(128).fill(0), true), /Invalid enrollment/)
  const member = await enroll(v, true)
  await assert.rejects(enroll(v, true), /đăng ký/)
  const a = "g".repeat(64),
    b = "h".repeat(64)
  await run("select face_begin($1,'quote_pdf','BG-001','camera',$2,$3,'{}')", [
    member,
    a,
    b,
  ])
  assert.equal(await run("select face_prompt($1)", [b]), null)
  await run("select face_revoke($1)", [member])
  assert.equal(await submitScan(b, faceFrames(v, 5)), false)
  await logout()
  await db.query("update profiles set role='staff' where id=$1", [actor])
  await login()
  await assert.rejects(enroll(v, true), /Administrator required/)
  await assert.rejects(run("select face_history()"), /Administrator required/)
  await assert.rejects(
    run("select face_directory('company')"),
    /Permission denied/,
  )
})

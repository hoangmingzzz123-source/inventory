const test = require("node:test")
const assert = require("node:assert/strict")

test("receipt filters distinguish item counts from line arrays", async () => {
  const { includesProduct, activeDocument } = await import(
    "../src/lib/liveData.ts"
  )
  const row = { items: 1, items_detail: [{ product_id: "A" }] }
  assert.equal(includesProduct(row, "A"), true)
  assert.equal(includesProduct(row, "B"), false)
  assert.equal(includesProduct({ items: 0 }, "A"), false)
  assert.equal(includesProduct({ items: row.items_detail }, "A"), true)
  assert.equal(includesProduct({ items: 0 }), true)
  for (const status of ["Cancelled", "VOID", "rejected"])
    assert.equal(activeDocument({ status }), false)
  assert.equal(activeDocument({ status: "Receiving" }), true)
})

test("range reads follow server caps and reject partial or shifting totals", async () => {
  const { allPages } = await import("../src/lib/liveData.ts")
  for (const count of [0, 1, 499, 500, 999, 1000, 1001, 10000]) {
    const source = Array.from({ length: count }, (_, i) => i)
    const result = await allPages(async (from, to) => ({
      data: source.slice(from, Math.min(to + 1, from + 213)),
      error: null,
      count,
    }))
    assert.deepEqual(result, source)
  }
  await assert.rejects(
    allPages(async () => ({ data: [], count: 1, error: null })),
    /Incomplete/,
  )
  await assert.rejects(
    allPages(async (from) => ({ data: [1], count: from + 2, error: null })),
    /changed/,
  )
})

test("ExcelJS preserves Unicode and numeric cells across XLSX round trips", async () => {
  const { Workbook } = require("exceljs")
  const original = new Workbook()
  original.addWorksheet("Báo giá").addRow(["Đơn giá", 150000])
  const imported = new Workbook()
  await imported.xlsx.load(await original.xlsx.writeBuffer())
  assert.deepEqual(imported.getWorksheet(1).getRow(1).values.slice(1), [
    "Đơn giá",
    150000,
  ])
})

test("invoice reports follow linked deliveries, exclude reversals and scope the order fallback", async () => {
  const { invoiceScope, activeDocument } = await import("../src/lib/liveData.ts")
  const lines = [{ product_id: "A" }, { product_id: "B" }]
  const deliveries = [
    { id: "d1", warehouse_id: "w", items: lines, status: "Completed" },
    { id: "d2", warehouse_id: "w", items: lines, status: "Reversed" },
    { id: "d3", warehouse_id: "other", items: lines },
    { id: "d4", warehouse_id: "w", items: [{ product_id: "C" }] },
  ]
  const orders = [{ id: "s1", warehouse_id: "w", items: lines }]
  const match = invoiceScope(deliveries, orders, { productId: "B", warehouseId: "w" })
  assert.equal(match({ delivery_id: "d1", status: "Paid" }), true)
  assert.equal(match({ delivery_id: "d1", status: "Cancelled" }), false)
  for (const id of ["d2", "d3", "d4", "missing"])
    assert.equal(match({ delivery_id: id, so_id: "s1" }), false)
  assert.equal(match({ so_id: "s1" }), true)
  assert.equal(match({}), false)
  assert.equal(activeDocument({ status: " REVERSED " }), false)
  assert.equal(invoiceScope([], [], {})({ status: "Paid" }), true)
  assert.equal(invoiceScope([], [], {})({ status: "Cancelled" }), false)
})

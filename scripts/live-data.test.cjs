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

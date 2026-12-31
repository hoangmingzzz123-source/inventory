const test = require("node:test")
const assert = require("node:assert/strict")
const { Workbook } = require("exceljs")
const empty = { categories: [], units: [] }
const unit = { code: "PCS", name_vi: "Cái", name_en: "Piece", status: "Active" }
const mapped = (rows) => rows.map((row, i) => ({ rowIndex: i + 2, row }))

test("automatic codes reserve later rows and keys outside the current page", async () => {
  const { buildCategoryPreview } = await import("../src/lib/categoryImport.ts")
  const input = mapped([
    { name: "A", default_unit: "Cái" },
    { name: "A", code: "dm-000002", default_unit: "kg" },
    { name: "B", default_unit: "KG" },
  ])
  const refs = {
    categories: [{ code: "DM-000001", name_vi: "Other" }],
    units: [unit],
  }
  const { rows, newUnits } = buildCategoryPreview(
    input,
    refs,
    "undecided",
    "vi",
  )
  assert.deepEqual(
    rows.map((r) => r.keyValue),
    ["DM-000003", "DM-000002", "DM-000004"],
  )
  assert.deepEqual(
    rows.flatMap((r) => r.issues),
    [],
  )
  assert.deepEqual(newUnits, ["kg"])
  assert.equal(input[0].row.code, undefined)
  const after = {
    ...refs,
    categories: rows.map(({ row }) => ({ ...row, name_vi: row.name })),
  }
  assert.ok(
    buildCategoryPreview(input, after, "undecided", "vi").rows.every(
      (r) => r.isDuplicate,
    ),
  )
})

test("all duplicate codes, inactive aliases and bad values remain visible after row eight", async () => {
  const { buildCategoryPreview } = await import("../src/lib/categoryImport.ts")
  const input = mapped(
    Array.from({ length: 20 }, (_, i) => ({
      name: "Item " + i,
      code: "I" + i,
    })),
  )
  input[18].row = {
    name: "",
    code: " i0 ",
    default_unit: "piece",
    has_vat: "có",
    default_vat_rate: 0,
    default_sale_price: -1,
  }
  const { rows, newUnits } = buildCategoryPreview(
    input,
    { categories: [], units: [{ ...unit, status: "Inactive" }] },
    "undecided",
    "vi",
  )
  assert.deepEqual(
    rows.filter((r) => r.isDuplicate).map((r) => r.rowIndex),
    [2, 20],
  )
  assert.equal(rows[18].issues.length, 5)
  assert.deepEqual(newUnits, [])
})

test("XLSX keeps physical lines and distinguishes percentages from unformatted VAT", async () => {
  const { importFromExcel } = await import("../src/lib/excelUtils.ts")
  const { buildCategoryPreview, categoryServerError } = await import(
    "../src/lib/categoryImport.ts"
  )
  const book = new Workbook()
  const sheet = book.addWorksheet("Items")
  sheet.addRow(["name", "has_vat", "default_vat_rate"])
  sheet.addRow(["A", "có", 0.1])
  sheet.getCell("C2").numFmt = "0.00%"
  sheet.addRow([])
  sheet.addRow(["B", true, 0.1])
  sheet.addRow(["C", true, "0,1%"])
  sheet.addRow(["D", true, 8])
  sheet.addRow(["E", false, 0.1])
  const file = new File([await book.xlsx.writeBuffer()], "example.xlsx")
  const raw = await importFromExcel(
    file,
    ["name", "has_vat", "default_vat_rate"],
    true,
  )
  const input = raw.map((row) => ({ row, rowIndex: row.__rowNumber }))
  const converted = buildCategoryPreview(input, empty, "fraction", "vi").rows
  assert.deepEqual(
    converted.map((r) => r.row.default_vat_rate),
    [10, 10, 0.1, 8, 0],
  )
  assert.deepEqual(
    converted.filter((r) => r.ambiguousVat).map((r) => r.rowIndex),
    [4],
  )
  assert.deepEqual(
    buildCategoryPreview(input, empty, "percent", "vi").rows.map(
      (r) => r.row.default_vat_rate,
    ),
    [10, 0.1, 0.1, 8, 0],
  )
  assert.equal(
    categoryServerError(
      "Category import data row 2: code already exists",
      converted,
      "vi",
    ).rowIndex,
    4,
  )
})

test("CSV preserves gaps and quoted separators", async () => {
  const { importFromExcel } = await import("../src/lib/excelUtils.ts")
  const file = new File(
    ['\uFEFFcode,name\r\nA,One\r\n\r\nB,"Two, three"\r\n'],
    "example.csv",
  )
  const raw = await importFromExcel(file, ["code", "name"])
  assert.deepEqual(
    raw.map((r) => [r.__rowNumber, r.name]),
    [
      [2, "One"],
      [4, "Two, three"],
    ],
  )
})

test("category import accepts old templates and identifies an active supplier uniquely", async () => {
  const { buildCategoryPreview } = await import("../src/lib/categoryImport.ts")
  const suppliers = [
    { id: "a", code: "S1", name: "Shared", status: "Active" },
    { id: "b", code: "S2", name: "Shared", status: "Active" },
    { id: "c", code: "S3", name: "Ended", status: "Inactive" },
    { id: "d", code: "S4", name: "Sample", status: "Active", source: "dataDemo" },
    { id: "e", code: "S5", name: "Unique", status: "Active" },
  ]
  const input = mapped([undefined, " s1 ", "UNIQUE", "Shared", "S3", "S4", "unknown"]
    .map((supplier_code, i) => ({ name: "Category " + i, supplier_code })))
  const { rows } = buildCategoryPreview(input, { ...empty, suppliers }, "percent", "vi")
  assert.deepEqual(rows.slice(0, 3).map(r => r.row.default_supplier_id), [null, "a", "e"])
  assert.ok(rows.slice(0, 3).every(r => r.issues.length === 0))
  assert.ok(rows.slice(3).every(r => r.issues.some(issue => issue.includes("NCC"))))
})

test("customer form and spreadsheet payloads never write an empty numeric limit or calculated debt", async () => {
  const { masterEntry } = await import("../src/lib/masterEntry.ts")
  const customer = { code: " KH1 ", name: " Customer ", debt: 99, org_id: "other", source: "dataDemo" }
  for (const credit_limit of [undefined, null, "", "  ", 0]) {
    const row = masterEntry("customers", { ...customer, credit_limit })
    assert.equal(row.credit_limit, 0)
    assert.equal(row.name, "Customer")
    assert.equal(row.status, "Active")
    for (const key of ["org_id", "source", "debt"]) assert.equal(key in row, false)
  }
  assert.equal(masterEntry("customers", { ...customer, creditLimit: "1500000" }).credit_limit, 1500000)
  for (const credit_limit of ["invalid", -1, Infinity])
    assert.throws(() => masterEntry("customers", { ...customer, credit_limit }), /INVALID_CREDIT_LIMIT/)
  assert.throws(() => masterEntry("customers", { ...customer, name: "  " }), /MISSING_CODE_OR_NAME/)
})

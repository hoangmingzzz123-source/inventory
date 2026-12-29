const test = require("node:test")
const assert = require("node:assert/strict")
const id = "12345678-ABCD-4ABC-9ABC-123456789ABC"

test("Business labels skip UUIDs, keep document numbers and allow absent links", async () => {
  const { displayLabel, auditSummary } = await import("../src/lib/displayLabel.ts")
  assert.equal(displayLabel(" ", id, " Kho Bắc ", "HN-01"), "Kho Bắc")
  assert.equal(displayLabel(id.toLowerCase(), false, null, undefined), "")
  assert.equal(displayLabel(id, "PO-202612-001"), "PO-202612-001")
  assert.equal(auditSummary({ id, ref: id, quotation_number: "QT-001" }), "QT-001")
  assert.equal(auditSummary({ user_id: id }), "")
})

test("Vietnamese screen search handles accents, uppercase and crossed d", async () => {
  const { normalizeSearch } = await import("../src/lib/displayLabel.ts")
  assert.equal(normalizeSearch("  Đơn mua hàng "), "don mua hang")
  assert.equal(normalizeSearch("CHUYỂN KHO"), "chuyen kho")
})

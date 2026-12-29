const internalId = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i

/** Never use a database key as the visible name of a business record. */
export function displayLabel(...values: unknown[]): string {
  for (const value of values) {
    const text = typeof value === "string" ? value.trim() : ""
    if (text && !internalId.test(text)) return text
  }
  return ""
}

export function auditSummary(value: unknown): string {
  if (!value || typeof value !== "object") return displayLabel(String(value ?? ""))
  const row = value as Record<string, unknown>
  return displayLabel(row.ref, row.quotation_number, row.sku, row.code, row.name,
    row.name_vi, row.product_name, row.customer_name, row.supplier_name, row.status)
}

export function normalizeSearch(value: string): string {
  return value.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d")
}

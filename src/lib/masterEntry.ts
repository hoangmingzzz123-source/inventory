export type EntryKind = "customers" | "suppliers" | "warehouses"

const clean = (value: unknown) => String(value ?? "").trim()

// FormData represents an empty numeric field as "". Never send calculated debt,
// stock value, source or tenant information back from a displayed row.
export function masterEntry(kind: EntryKind, input: Record<string, unknown>) {
  const code = clean(input.code)
  const name = clean(input.name)
  if (!code || !name) throw new Error("MISSING_CODE_OR_NAME")
  const base = {
    code, name, status: clean(input.status) || "Active",
    address: clean(input.address ?? input.location),
  }
  if (kind === "warehouses") return { ...base, manager: clean(input.manager) }
  const contact = {
    ...base, phone: clean(input.phone), email: clean(input.email),
    tax_code: clean(input.tax_code ?? input.taxCode),
  }
  if (kind === "suppliers") return contact
  const raw = input.credit_limit ?? input.creditLimit
  const limit = Number(clean(raw) || "0")
  if (!Number.isFinite(limit) || limit < 0) throw new Error("INVALID_CREDIT_LIMIT")
  return { ...contact, representative: clean(input.representative), credit_limit: limit }
}

export function entryError(error: { message?: string; code?: string }, vi: boolean) {
  if (error.code === "23505") return vi ? "Mã đã tồn tại. Vui lòng nhập mã khác." : "This code already exists. Choose another."
  switch (error.message) {
    case "MISSING_CODE_OR_NAME": return vi ? "Vui lòng nhập mã và tên." : "Enter a code and name."
    case "INVALID_CREDIT_LIMIT": return vi ? "Hạn mức tín dụng phải là số không âm." : "Credit limit must be non-negative."
    case "Supplier unavailable": return vi ? "Nhà cung cấp không còn hoạt động. Hãy chọn lại hoặc bỏ chọn." : "Select another active supplier or clear the selection."
    default: return error.message || String(error)
  }
}

export const masterChanged = "inventory:master-changed"
export function notifyMasterChanged(kind: EntryKind) {
  window.dispatchEvent(new CustomEvent(masterChanged, { detail: kind }))
}

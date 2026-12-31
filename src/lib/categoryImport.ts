import { normalizeHeader } from "./excelUtils.ts"

export type ImportPreviewRow = {
  rowIndex: number
  row: Record<string, any>
  keyValue: string
  issues: string[]
  isDuplicate: boolean
  generated?: boolean
  needsUnit?: boolean
  ambiguousVat?: boolean
}

export const categoryImportAliases: Record<string, string[]> = {
  code: ["CODE", "Mã", "Mã danh mục", "Mã hàng"],
  name: ["NAME", "Tên", "Tên danh mục", "Danh mục"],
  status: ["STATUS", "Tình trạng", "Hoạt động"],
  supplier_code: ["NCC", "Mã nhà cung cấp", "Nhà cung cấp", "Supplier", "Supplier code"],
  default_unit: ["ĐVT", "DVT", "Đơn vị", "Đơn vị tính", "Đơn vị mặc định"],
  default_purchase_price: [
    "giá nhập",
    "Giá mua",
    "Giá nhập tham khảo",
    "DefaultPurchasePrice",
  ],
  default_sale_price: [
    "giá xuất",
    "giá bán",
    "Giá bán tham khảo",
    "DefaultSalePrice",
  ],
  has_vat: ["có vat hay không", "Có VAT không", "HasVat"],
  default_vat_rate: ["vat", "VAT (%)", "Thuế suất", "DefaultVatRate"],
}

export const categoryTemplateHeaders: Record<string, string> = {
  code: "Mã danh mục",
  name: "Tên danh mục",
  status: "Trạng thái",
  default_unit: "Đơn vị tính mặc định",
  default_purchase_price: "Giá nhập mặc định",
  default_sale_price: "Giá bán mặc định",
  has_vat: "Có VAT",
  default_vat_rate: "Thuế suất VAT (%)",
  supplier_code: "Mã NCC",
}

function parseLocalizedNumber(value: unknown) {
  if (typeof value === "number") return value
  let normalized = String(value ?? "")
    .trim()
    .replace(/\s/g, "")
    .replace(/₫|vnd|%/gi, "")
  if (!normalized) return 0
  const comma = normalized.lastIndexOf(",")
  const dot = normalized.lastIndexOf(".")
  if (comma >= 0 && dot >= 0) {
    const decimalSeparator = comma > dot ? "," : "."
    const groupingSeparator = decimalSeparator === "," ? "." : ","
    normalized = normalized.split(groupingSeparator).join("")
    if (decimalSeparator === ",") normalized = normalized.replace(",", ".")
  } else if (comma >= 0) {
    const parts = normalized.split(",")
    normalized =
      parts.length > 2 || parts.at(-1)?.length === 3
        ? parts.join("")
        : normalized.replace(",", ".")
  } else if (dot >= 0) {
    const parts = normalized.split(".")
    normalized =
      parts.length > 2 || parts.at(-1)?.length === 3
        ? parts.join("")
        : normalized
  }
  return Number(normalized)
}

function parseCategoryBoolean(value: unknown) {
  if (typeof value === "boolean") return value
  const normalized = normalizeHeader(value)
  if (["true", "1", "yes", "co"].includes(normalized)) return true
  if (["false", "0", "no", "khong", ""].includes(normalized)) return false
  return null
}

function normalizeCategoryImportRow(row: Record<string, any>) {
  const hasVat = parseCategoryBoolean(row.has_vat)
  const statusValue = normalizeHeader(row.status)
  const status = [
    "",
    "hoat dong",
    "dang hoat dong",
    "active",
    "enable",
    "enabled",
    "kich hoat",
    "da kich hoat",
  ].includes(statusValue)
    ? "Active"
    : [
          "ngung hoat dong",
          "khong hoat dong",
          "inactive",
          "disable",
          "disabled",
          "tam ngung",
        ].includes(statusValue)
      ? "Inactive"
      : String(row.status || "Active").trim()
  return {
    ...row,
    code: String(row.code ?? "")
      .trim()
      .toUpperCase(),
    name: String(row.name ?? "").trim(),
    status,
    supplier_code: String(row.supplier_code ?? "").trim(),
    default_supplier_id: null as string | null,
    supplier_name: "",
    default_unit: String(row.default_unit ?? "").trim(),
    default_purchase_price: parseLocalizedNumber(row.default_purchase_price),
    default_sale_price: parseLocalizedNumber(row.default_sale_price),
    has_vat: hasVat ?? row.has_vat,
    default_vat_rate:
      hasVat === false
        ? 0
        : Number(
            String(row.default_vat_rate ?? "")
              .trim()
              .replace(/%$/, "")
              .replace(",", "."),
          ),
  }
}

function validateCategory(row: Record<string, any>, lang: string) {
  const issues: string[] = []
  if (!String(row.name ?? "").trim())
    issues.push(lang === "vi" ? "Thiếu tên danh mục" : "Category name missing")
  if (!["Active", "Inactive"].includes(row.status))
    issues.push(lang === "vi" ? "Trạng thái không hợp lệ" : "Invalid status")
  for (const [key, label] of [
    ["default_purchase_price", "giá nhập"],
    ["default_sale_price", "giá bán"],
  ] as const) {
    if (!Number.isFinite(Number(row[key])) || Number(row[key]) < 0)
      issues.push(
        lang === "vi"
          ? `${label} phải là số không âm`
          : `${label} must be non-negative`,
      )
  }
  const hasVat = parseCategoryBoolean(row.has_vat)
  if (hasVat == null)
    issues.push(
      lang === "vi"
        ? `Giá trị VAT "${row.has_vat}" không hợp lệ`
        : `Invalid VAT flag "${row.has_vat}"`,
    )
  if (
    hasVat &&
    (!Number.isFinite(Number(row.default_vat_rate)) ||
      Number(row.default_vat_rate) <= 0 ||
      Number(row.default_vat_rate) > 100)
  ) {
    issues.push(
      lang === "vi"
        ? "VAT phải lớn hơn 0 và không quá 100"
        : "VAT must be greater than 0 and at most 100",
    )
  }
  return issues
}

export type VatMode = "undecided" | "fraction" | "percent"
type Unit = {
  code: string
  name_vi: string
  name_en: string
  status: string
  source?: string
}
export type CategoryReferences = {
  categories: {
    code: string
    name_vi: string
    default_unit?: string | null
  }[]
  units: Unit[]
  suppliers?: { id?: string; code: string; name: string; status: string; source?: string }[]
}
export type MappedRow = {
  rowIndex: number
  row: Record<string, any>
}
const key = (value: unknown) =>
  String(value ?? "")
    .trim()
    .toLowerCase()

export function buildCategoryPreview(
  input: MappedRow[],
  refs: CategoryReferences,
  mode: VatMode,
  lang: string,
) {
  const vi = lang === "vi"
  type Supplier = NonNullable<CategoryReferences["suppliers"]>[number]
  const suppliers = new Map<string, Set<Supplier>>()
  for (const supplier of refs.suppliers ?? []) {
    for (const alias of [key(supplier.code), key(supplier.name)]) {
      if (!suppliers.has(alias)) suppliers.set(alias, new Set())
      suppliers.get(alias)!.add(supplier)
    }
  }
  const units = new Map<string, Set<Unit>>()
  for (const unit of refs.units) {
    for (const value of [unit.code, unit.name_vi, unit.name_en]) {
      const alias = key(value)
      if (!alias) continue
      if (!units.has(alias)) units.set(alias, new Set())
      units.get(alias)!.add(unit)
    }
  }
  const identity = (name: string, unit?: string | null) => {
    const matches = units.get(key(unit))
    const label = matches?.size === 1 ? [...matches][0].name_vi : unit
    return JSON.stringify([key(name), key(label)])
  }
  const known = new Set(refs.categories.map((c) => key(c.code)))
  const identities = new Set(
    refs.categories.map((c) => identity(c.name_vi, c.default_unit)),
  )
  const reserved = new Set(known)
  const occurrences = new Map<string, number>()
  const normalized = input.map(({ row }) => normalizeCategoryImportRow(row))
  // Reserve explicit codes even if they occur after an empty cell.
  for (const row of normalized) {
    if (row.code) {
      reserved.add(key(row.code))
      occurrences.set(key(row.code), (occurrences.get(key(row.code)) ?? 0) + 1)
      identities.add(identity(row.name, row.default_unit))
    }
  }
  let sequence = 1
  const pending = new Map<string, string>()
  const rows = normalized.map((row, index): ImportPreviewRow => {
    const rawVat = input[index].row.default_vat_rate
    const ambiguousVat =
      row.has_vat === true &&
      row.default_vat_rate > 0 &&
      row.default_vat_rate < 1 &&
      !String(rawVat).includes("%")
    if (ambiguousVat && mode === "fraction") {
      row.default_vat_rate = Number(
        (row.default_vat_rate * 100).toPrecision(14),
      )
    }
    const issues = validateCategory(row, lang)
    if (row.supplier_code) {
      const candidates = suppliers.get(key(row.supplier_code))
      const supplier = candidates?.size === 1 ? [...candidates][0] : undefined
      if (!supplier || supplier.source === "dataDemo" || key(supplier.status) !== "active") {
        issues.push(vi ? "NCC không tồn tại, bị trùng hoặc đã ngừng hoạt động. Kiểm tra mã NCC."
          : "Missing, ambiguous or inactive supplier. Check the supplier code.")
      } else {
        row.default_supplier_id = supplier.id ?? supplier.code
        row.supplier_code = supplier.code
        row.supplier_name = supplier.name
      }
    }
    const generated = !row.code
    let isDuplicate = false
    if (generated) {
      const pair = identity(row.name, row.default_unit)
      if (row.name && identities.has(pair)) {
        isDuplicate = true
        issues.push(
          vi
            ? "Trùng tên và đơn vị tính. Nhập mã riêng nếu là danh mục khác."
            : "Name and unit already used. Provide a code for a different category.",
        )
      }
      identities.add(pair)
      do {
        row.code = "DM-" + String(sequence++).padStart(6, "0")
      } while (reserved.has(key(row.code)))
      reserved.add(key(row.code))
    } else {
      if (known.has(key(row.code))) {
        issues.push(vi ? "Mã đã có trong kho" : "Code already exists")
        isDuplicate = true
      }
      if ((occurrences.get(key(row.code)) ?? 0) > 1) {
        issues.push(vi ? "Trùng mã trong file" : "Duplicate code in file")
        isDuplicate = true
      }
    }
    const label = row.default_unit
    const matches = units.get(key(label))
    const needsUnit = !!label && !matches
    if (needsUnit && !pending.has(key(label))) pending.set(key(label), label)
    if (matches) {
      const unit = [...matches][0]
      if (matches.size > 1)
        issues.push(
          vi
            ? "Đơn vị tính khớp nhiều bản ghi. Hãy dùng mã riêng."
            : "Ambiguous unit. Use its unique code.",
        )
      else if (unit.source === "dataDemo" || key(unit.status) !== "active") {
        issues.push(
          vi
            ? "Đơn vị tính đã ngừng hoạt động hoặc thuộc dữ liệu mẫu"
            : "Inactive or demo unit",
        )
      }
    }
    return {
      rowIndex: input[index].rowIndex,
      row,
      keyValue: row.code,
      generated,
      isDuplicate,
      issues,
      needsUnit,
      ambiguousVat,
    }
  })
  return { rows, newUnits: [...pending.values()] }
}

export function categoryServerError(
  message: string,
  rows: ImportPreviewRow[],
  lang: string,
) {
  const match = message.match(/Category import data row (\d+):\s*(.*)/i)
  const entry = match && rows[Number(match[1]) - 1]
  if (!match || !entry) return { message }
  const vi = lang === "vi"
  let reason = match[2]
  if (/duplicate key|code already exists/i.test(reason))
    reason = vi ? "Mã danh mục đã tồn tại" : "Category code already exists"
  else if (/supplier unavailable/i.test(reason))
    reason = vi ? "Nhà cung cấp không còn khả dụng" : "Supplier unavailable"
  else if (/unit .*inactive|unit .*unavailable/i.test(reason))
    reason = vi
      ? "Đơn vị tính không tồn tại, không hoạt động hoặc không duy nhất"
      : "Missing, inactive or ambiguous unit"
  return {
    rowIndex: entry.rowIndex,
    message:
      (vi ? "Dòng " : "Row ") +
      entry.rowIndex +
      " (" +
      entry.keyValue +
      "): " +
      reason,
  }
}

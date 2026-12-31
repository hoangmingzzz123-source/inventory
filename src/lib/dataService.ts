import { masterEntry, type EntryKind } from "./masterEntry"
import type { CategoryReferences } from "./categoryImport"
import { displayLabel } from "./displayLabel"
/**
 * Data service — returns mock data in demo mode, Supabase data in live mode.
 * Each function accepts { isDemo, orgId } and returns typed results.
 */
import { activeDocument, allPages } from "./liveData"
import { supabase } from "./supabase"
import * as mock from "../data/mockData"
import {
  defaultCompanySettings,
  defaultQuotationSettings,
  type CompanySettings,
  type QuotationSettings,
} from "./companySettings"
import { formatDateKeyUtc7 } from "./dateUtils"
import { formatVnd } from "./numberFormat"

type Ctx = { isDemo: boolean; orgId?: string }

export type LookupKind =
  | "warehouses"
  | "categories"
  | "customers"
  | "suppliers"
  | "products"
  | "units"

export type LookupItem = {
  id: string
  code: string
  label: string
  source?: string
  demoRunId?: string | null
  categoryId?: string | null
  unit?: string | null
  price?: number
  referenceCost?: number
  averageCost?: number
  trackBatch?: boolean
  onHand?: number
  reserved?: number
  available?: number
  defaultUnit?: string | null
  defaultPurchasePrice?: number
  defaultSalePrice?: number
  hasVat?: boolean
  defaultVatRate?: number
  [key: string]: unknown
}

export type DemoScenario = {
  code: string
  name: string
  description: string
  finalStatus: string
}

export type DemoRun = {
  id: string
  scenario_code: string
  status: "RUNNING" | "SUCCESS" | "FAILED"
  created_by: string
  started_at: string
  completed_at: string | null
  error_message: string | null
  metadata: Record<string, any>
}

export type ProductPricing = {
  product_id: string
  product_name: string
  sku: string
  unit: string | null
  list_price: number
  costing_method: "FIFO" | "MOVING_AVERAGE"
  available_qty: number
  average_cost: number
  estimated_cost: number
  reference_cost: number
  suggested_price: number
  latest_cost: number | null
  previous_cost: number | null
  cost_change_pct: number | null
  receipt_ref: string | null
  receipt_date: string | null
  supplier_name: string | null
  receipt_qty: number | null
  receipt_unit: string | null
  batch_number: string | null
  manufacture_date: string | null
  expiry_date: string | null
  quotation_source_ref: string | null
  latest_customer_price: number | null
  latest_customer_quotation_id: string | null
  latest_customer_quotation_date: string | null
}

export type QuotationReferenceRecord = {
  referenceType: "SALE" | "IMPORT" | "CATEGORY_DEFAULT" | "MANUAL"
  quotationItemId?: string | null
  quotationId?: string | null
  quotationLabel?: string | null
  quotationStatus?: string | null
  receiptItemId?: string | null
  receiptId?: string | null
  receiptRef?: string | null
  productId?: string | null
  productName?: string | null
  sku?: string | null
  categoryId?: string | null
  categoryName?: string | null
  customerId?: string | null
  customerName?: string | null
  supplierId?: string | null
  supplierName?: string | null
  quantity?: number | null
  salePrice?: number | null
  importPrice?: number | null
  importUnit?: string | null
  vatPct?: number | null
  hasVat?: boolean | null
  marginPct?: number | null
  referenceDate?: string | null
  warehouseId?: string | null
  warehouseName?: string | null
  salesperson?: string | null
  deliveryId?: string | null
  deliveryRef?: string | null
  invoiceId?: string | null
  invoiceRef?: string | null
}

export type QuotationReferenceContext = {
  primary: QuotationReferenceRecord | null
  matchType: "CUSTOMER_AND_CATEGORY" | "CATEGORY_ONLY" | "CATEGORY_DEFAULT" | "NONE"
  sameCustomer: QuotationReferenceRecord[]
  recentSales: QuotationReferenceRecord[]
  recentImports: QuotationReferenceRecord[]
  sameCustomerTotal: number
  recentSalesTotal: number
  recentImportsTotal: number
  categoryDefault: QuotationReferenceRecord | null
}

export type QuotationReferenceSection = "sameCustomer" | "recentSales" | "recentImports"

export type QuotationReferencePage = {
  items: QuotationReferenceRecord[]
  total: number
  limit: number
  offset: number
  hasMore: boolean
}

export type MasterDataEntity = "products" | "categories" | "customers" | "suppliers" | "warehouses" | "brands" | "units"

export type MasterDataPage = {
  items: Record<string, any>[]
  total: number
  limit: number
  offset: number
  hasMore: boolean
}

export type QuotationAllocationContext = {
  quotation: {
    id: string
    status: string
    customer_id: string
    customer_name: string
    warehouse_id: string
    warehouse_name: string
    total: number
  }
  items: Array<{
    id: string
    category_id: string
    category_name: string
    qty: number
    sell_unit: string | null
    selling_price: number
    vat_pct: number
  }>
  products: Array<{
    id: string
    category_id: string
    sku: string
    name: string
    unit: string | null
    price: number
    reference_cost: number
    track_batch: boolean
    on_hand: number
    reserved: number
    available: number
    average_cost: number
  }>
  allocations: Array<Record<string, any>>
}

export async function fetchCompanySettings({ isDemo, orgId }: Ctx) {
  if (isDemo || !orgId) return { data: defaultCompanySettings, error: null }
  const { data, error } = await singleSelect("company_settings", "*", query => query.eq("org_id", orgId).maybeSingle())
  const row = (Array.isArray(data) ? data[0] : data) as any
  return {
    data: row
      ? {
          ...defaultCompanySettings,
          ...row,
          taxId: row.tax_id ?? defaultCompanySettings.taxId,
          englishName: row.english_name ?? defaultCompanySettings.englishName,
          bankAccountName: row.bank_account_name ?? defaultCompanySettings.bankAccountName,
          bankAccountNumber: row.bank_account_number ?? defaultCompanySettings.bankAccountNumber,
          bankName: row.bank_name ?? defaultCompanySettings.bankName,
          bankBranch: row.bank_branch ?? defaultCompanySettings.bankBranch,
          logoUrl: row.logo_url ?? defaultCompanySettings.logoUrl,
          costingMethod: row.costing_method ?? defaultCompanySettings.costingMethod,
        }
      : defaultCompanySettings,
    error,
  }
}

export async function upsertCompanySettings(settings: CompanySettings, { isDemo, orgId }: Ctx) {
  if (isDemo || !orgId) return { error: null }
  const { error } = await (supabase as any).from("company_settings").upsert({
    org_id: orgId,
    name: settings.name,
    english_name: settings.englishName,
    representative: settings.representative,
    tax_id: settings.taxId,
    address: settings.address,
    phone: settings.phone,
    website: settings.website,
    email: settings.email,
    logo_url: settings.logoUrl ?? null,
    bank_account_name: settings.bankAccountName,
    bank_account_number: settings.bankAccountNumber,
    bank_name: settings.bankName,
    bank_branch: settings.bankBranch,
    costing_method: settings.costingMethod,
    updated_at: new Date().toISOString(),
  })
  return { error }
}

export async function fetchQuotationSettings({ isDemo, orgId }: Ctx) {
  if (isDemo || !orgId) return { data: defaultQuotationSettings, error: null }
  const { data, error } = await singleSelect("quotation_settings", "*", query =>
    query.eq("org_id", orgId).maybeSingle(),
  )
  const row = (Array.isArray(data) ? data[0] : data) as any
  return {
    data: row ? {
      defaultTitle: row.default_title ?? defaultQuotationSettings.defaultTitle,
      defaultPaymentTerms: row.default_payment_terms ?? defaultQuotationSettings.defaultPaymentTerms,
      defaultDeliveryTerms: row.default_delivery_terms ?? defaultQuotationSettings.defaultDeliveryTerms,
      defaultValidityDays: toNumber(row.default_validity_days, defaultQuotationSettings.defaultValidityDays),
      defaultIncludeShipping: row.default_include_shipping ?? defaultQuotationSettings.defaultIncludeShipping,
      defaultFooterNotes: row.default_footer_notes ?? defaultQuotationSettings.defaultFooterNotes,
    } satisfies QuotationSettings : defaultQuotationSettings,
    error,
  }
}

export async function fetchQuotationCustomerSnapshot(customerId: string, { isDemo, orgId }: Ctx) {
  if (!customerId) return { data: null, error: new Error("Customer is required") }
  if (isDemo) {
    const row = (mock.customers as any[]).find(customer => String(customer.id) === String(customerId))
    return { data: row ?? null, error: row ? null : new Error("Customer was not found") }
  }
  if (!orgId) return { data: null, error: new Error("Authenticated organization is required") }
  const { data, error } = await singleSelect("customers", "id, name, representative, address, phone, email, tax_code", query =>
    query.eq("org_id", orgId).eq("id", customerId).maybeSingle(),
  )
  return { data: (Array.isArray(data) ? data[0] : data) as Record<string, any> | null, error }
}

export async function upsertQuotationSettings(settings: QuotationSettings, { isDemo }: Ctx) {
  if (isDemo) return { error: null }
  const { error } = await (supabase as any).rpc("save_quotation_settings", {
    p_settings: settings,
  })
  return { error }
}

export async function assertQuotationVersion(id: string, version: number, { isDemo }: Ctx) {
  if (isDemo || !id) return { error: null }
  const { error } = await (supabase as any).rpc("assert_quotation_version", {
    p_quotation_id: id,
    p_version: version,
  })
  return { error }
}

function toNumber(value: unknown, fallback = 0) {
  const num = Number(value)
  return Number.isFinite(num) ? num : fallback
}

function normalizeBooleanInput(value: unknown, fallback = false) {
  if (typeof value === "boolean") return value
  if (typeof value === "number") return value !== 0
  const normalized = String(value ?? "").trim().toLocaleLowerCase("vi")
  if (["true", "1", "yes", "có", "co"].includes(normalized)) return true
  if (["false", "0", "no", "không", "khong", ""].includes(normalized)) return false
  return fallback
}

function normalizeNameField(row: Record<string, any>) {
  return row.name ?? row.name_vi ?? row.name_en ?? row.title ?? ""
}

function normalizeStatusValue(value: unknown) {
  if (value == null || value === "") return "Active"
  return String(value)
}

function normalizeDemoId(value: unknown) {
  return String(value ?? "").replace(/[^a-z0-9]/gi, "").toUpperCase()
}

function findDemoProduct(value: unknown) {
  const key = normalizeDemoId(value)
  return (mock.products as any[]).find(product =>
    normalizeDemoId(product.id) === key || normalizeDemoId(product.sku) === key,
  )
}

const demoGoodsReceipts: any[] = []
const demoGoodsReceiptItems: any[] = []
const demoInventoryLedger: any[] = []

function demoUpsert(collection: any[], payload: Record<string, any>) {
  const row: Record<string, any> = { ...payload, id: payload.id ?? payload.code ?? payload.ref ?? `DEMO-${Date.now()}` }
  const index = collection.findIndex((item: Record<string, any>) => String(item.id ?? item.code ?? item.ref) === String(row.id ?? row.code ?? row.ref))
  if (index >= 0) collection[index] = { ...collection[index], ...row }
  else collection.unshift(row)
  return row
}

function demoDelete(collection: any[], id: string) {
  const index = collection.findIndex((item: Record<string, any>) => String(item.id ?? item.code ?? item.ref) === String(id))
  if (index >= 0) collection.splice(index, 1)
}

// These operational tables have immutable source tags. Keep demo audit history visible.
const liveTables = new Set([
  "products", "categories", "brands", "units", "warehouses", "customers", "suppliers",
  "purchase_orders", "goods_receipts", "sales_orders", "delivery_notes", "invoices",
  "inventory_ledger", "inventory_cost_layers", "inventory_reservations",
  "inventory_adjustments", "inventory_transfers", "purchase_returns", "sales_returns",
  "cash_book", "finance_transactions",
])

async function safeSelect(table: string, columns = "*", configure?: (query: any) => any) {
  try {
    const data = await allPages<Record<string, any>>((from, to) => {
      let query: any = supabase.from(table).select(columns, { count: "exact" })
      if (liveTables.has(table)) query = query.neq("source", "dataDemo")
      if (configure) query = configure(query)
      // Append a unique tie-breaker after any requested business ordering.
      query = table === "live_stock_by_warehouse"
        ? query.order("product_id").order("warehouse_id")
        : query.order("id")
      return query.range(from, to)
    })
    return { data, error: null }
  } catch (error: any) {
    return { data: [], error }
  }
}

// Bound PostgREST URL length, including long supplier-specific PO references.
async function selectRelated(table: string, columns: string, key: string, ids: string[], configure?: (query: any) => any) {
  const unique = Array.from(new Set(ids))
  const data: Record<string, any>[] = []
  for (let offset = 0; offset < unique.length; offset += 50) {
    const result = await safeSelect(table, columns, query => {
      const batch = query.in(key, unique.slice(offset, offset + 50))
      return configure ? configure(batch) : batch
    })
    if (result.error) return { data: [], error: result.error }
    data.push(...result.data)
  }
  return { data, error: null }
}

// Resolve existing selections independently of search results, including inactive records.
// Keep the same tenant and demo-data filters as the source document.
async function relatedNames(table: "warehouses" | "customers" | "products" | "categories" | "profiles",
  ids: string[], orgId?: string) {
  const rows = new Map<string, Record<string, any>>()
  if (!orgId || !ids.length) return rows
  const columns = {
    warehouses: "id,name,code", customers: "id,name,code", products: "id,name,sku",
    categories: "id,name_vi,name_en,code", profiles: "id,full_name,email",
  }
  const result = await selectRelated(table, columns[table], "id", ids, query => query.eq("org_id", orgId))
  for (const row of result.data) rows.set(row.id, row)
  return rows
}

async function singleSelect(table: string, columns = "*", configure?: (query: any) => any) {
  try {
    let query = supabase.from(table).select(columns)
    if (configure) query = configure(query) ?? query
    const { data, error } = await query
    if (error) {
      return { data: [], error }
    }
    return { data: data ?? [], error: null }
  } catch (error: any) {
    return { data: [], error }
  }
}

function demoLookupRows(kind: LookupKind) {
  if (kind === "warehouses") return mock.warehouses
  if (kind === "categories") return mock.categories
  if (kind === "customers") return mock.customers
  if (kind === "suppliers") return mock.suppliers
  if (kind === "units") return mock.units
  return mock.products
}

/** Compact tenant-scoped read model for dropdowns. Live requests go through a
 * guarded RPC; demo-preview requests use the equivalent in-memory fixtures. */
export async function fetchLookup(
  kind: LookupKind,
  options: Ctx & {
    search?: string
    limit?: number
    offset?: number
    categoryId?: string | null
    warehouseId?: string | null
    includeStock?: boolean
    includeDemo?: boolean
  },
) {
  const {
    isDemo,
    orgId,
    search = "",
    limit = 20,
    offset = 0,
    categoryId = null,
    warehouseId = null,
    includeStock = false,
    includeDemo = false,
  } = options
  if (isDemo) {
    const normalizedSearch = search.trim().toLocaleLowerCase("vi")
    const productRows = kind === "products"
      ? ((await fetchProducts({ isDemo: true, orgId })).data as any[])
      : demoLookupRows(kind)
    const matchingRows = (productRows as any[])
      .filter(row => String(row.status ?? "Active").toLowerCase() === "active")
      .filter(row => kind !== "products" || !categoryId || String(row.category_id) === categoryId)
      .filter(row => !normalizedSearch || [row.code, row.sku, row.name, row.name_vi, row.name_en]
        .some(value => String(value ?? "").toLocaleLowerCase("vi").includes(normalizedSearch)))
    const rows = matchingRows
      .slice(Math.max(0, offset), Math.max(0, offset) + Math.max(1, Math.min(limit, 200)))
      .map(row => ({
        id: String(row.id ?? row.code),
        code: String(row.code ?? row.sku ?? ""),
        label: String(row.name ?? row.name_vi ?? row.name_en ?? row.code ?? row.sku),
        categoryId: row.category_id ?? null,
        unit: row.unit ?? row.name_vi ?? null,
        price: toNumber(row.price),
        referenceCost: toNumber(row.cost),
        averageCost: toNumber(row.average_cost ?? row.cost),
        trackBatch: Boolean(row.track_batch),
        onHand: includeStock ? toNumber(row.qty) : undefined,
        reserved: includeStock ? toNumber(row.reserved) : undefined,
        available: includeStock ? toNumber(row.available ?? row.qty) : undefined,
        representative: row.representative ?? row.contact_person ?? row.contact_name ?? "",
        address: row.address ?? row.location ?? "",
        phone: row.phone ?? "",
        email: row.email ?? "",
        taxCode: row.tax_code ?? "",
        defaultUnit: row.default_unit ?? row.unit ?? null,
        defaultPurchasePrice: toNumber(row.default_purchase_price),
        defaultSalePrice: toNumber(row.default_sale_price),
        hasVat: normalizeBooleanInput(row.has_vat),
        defaultVatRate: toNumber(row.default_vat_rate),
      })) satisfies LookupItem[]
    return { data: rows, total: matchingRows.length, limit, offset, hasMore: offset + rows.length < matchingRows.length, error: null }
  }
  if (!orgId) return { data: [] as LookupItem[], total: 0, limit, offset, hasMore: false, error: new Error("Authenticated organization is required") }
  const lookupParams = {
    p_entity: kind,
    p_search: search || null,
    p_limit: limit,
    p_offset: offset,
    p_category_id: categoryId,
    p_warehouse_id: warehouseId,
    p_include_stock: includeStock,
    p_include_demo: includeDemo,
  }
  let { data, error } = await (supabase as any).rpc("get_lookup_items_v2", lookupParams)
  // Keep rolling deployments usable while the new count-enriched RPC is still
  // propagating through PostgREST's schema cache. The legacy RPC has the same
  // paging contract, except that it may omit `total`.
  if (error && /get_lookup_items_v2|schema cache|function .* does not exist/i.test(String(error.message ?? error))) {
    ;({ data, error } = await (supabase as any).rpc("get_lookup_items", lookupParams))
  }
  const result = (data ?? {}) as any
  const rows = (result.items ?? []) as LookupItem[]
  return {
    data: rows,
    total: toNumber(result.total, rows.length),
    limit: toNumber(result.limit, limit),
    offset: toNumber(result.offset, offset),
    hasMore: Boolean(result.hasMore ?? offset + rows.length < toNumber(result.total, rows.length)),
    error,
  }
}

function normalizeMasterRows(entity: MasterDataEntity, rows: Record<string, any>[]): Record<string, any>[] {
  if (entity === "categories") return rows.map(row => ({
    ...row,
    name: row.name ?? row.name_vi ?? row.name_en ?? "",
    default_unit: row.default_unit ?? "",
    default_purchase_price: toNumber(row.default_purchase_price),
    default_sale_price: toNumber(row.default_sale_price),
    has_vat: normalizeBooleanInput(row.has_vat),
    default_vat_rate: toNumber(row.default_vat_rate),
  }))
  if (entity === "units") return rows.map(row => ({ ...row, name: row.name ?? row.name_vi ?? row.name_en ?? "" }))
  if (entity === "products") return rows.map(row => ({
    ...row,
    qty: toNumber(row.qty),
    reserved: toNumber(row.reserved),
    available: toNumber(row.available),
    average_cost: toNumber(row.average_cost ?? row.cost),
    updated: row.updated_at,
    updatedBy: row.updated_by,
  }))
  return rows
}

export async function fetchMasterDataPage(
  entity: MasterDataEntity,
  options: Ctx & { search?: string; limit?: number; offset?: number; status?: string | null; category?: string | null; supplierCode?: string },
) {
  const { isDemo, orgId, search = "", limit = 20, offset = 0, status = null, category = null } = options
  if (isDemo) {
    const rawRows = entity === "products"
      ? ((await fetchProducts({ isDemo: true, orgId })).data ?? [])
      : entity === "categories" ? mock.categories.map((row: any) => {
        const supplier = mock.suppliers.find((s: any) => (s.id ?? s.code) === row.default_supplier_id)
        return { ...row, supplier_code: supplier?.code, supplier_name: supplier?.name }
      })
      : entity === "customers" ? mock.customers
      : entity === "suppliers" ? mock.suppliers
      : entity === "warehouses" ? mock.warehouses
      : entity === "brands" ? mock.brands
      : mock.units
    const keyword = search.trim().toLocaleLowerCase("vi")
    const matchingRows = (rawRows as Record<string, any>[])
      .filter(row => !status || String(row.status ?? "").toLowerCase() === status.toLowerCase())
      .filter(row => !options.supplierCode || row.supplier_code === options.supplierCode)
      .filter(row => !category || String(row.category ?? "") === category)
      .filter(row => !keyword || [row.code, row.sku, row.name, row.name_vi, row.name_en, row.phone, row.email, row.barcode, row.supplier_code, row.supplier_name]
        .some(value => String(value ?? "").toLocaleLowerCase("vi").includes(keyword)))
    const items = normalizeMasterRows(entity, matchingRows.slice(offset, offset + limit))
    return { data: { items, total: matchingRows.length, limit, offset, hasMore: offset + items.length < matchingRows.length } satisfies MasterDataPage, error: null }
  }
  if (!orgId) return { data: null, error: new Error("Authenticated organization is required") }
  const { data, error } = entity === "categories"
    ? await (supabase as any).rpc("get_category_supplier_page", {
      p_search: search || null, p_limit: limit, p_offset: offset, p_supplier_code: options.supplierCode || null,
    })
    : await (supabase as any).rpc("get_master_data_page", {
      p_entity: entity,
      p_search: search || null,
      p_limit: limit,
      p_offset: offset,
      p_status: status || null,
      p_category: category || null,
    })
  if (error) return { data: null, error }
  const result = (data ?? {}) as any
  const items = normalizeMasterRows(entity, (result.items ?? []) as Record<string, any>[])
  return { data: {
    items,
    total: toNumber(result.total, items.length),
    limit: toNumber(result.limit, limit),
    offset: toNumber(result.offset, offset),
    hasMore: Boolean(result.hasMore ?? offset + items.length < toNumber(result.total, items.length)),
  } satisfies MasterDataPage, error: null }
}

// The RPC caps each response at 100. Never save a partial or overlapping export.
export async function fetchAllMasterRows(
  entity: MasterDataEntity,
  options: Omit<Parameters<typeof fetchMasterDataPage>[1], "offset" | "limit">,
) {
  const seen = new Set<string>()
  return allPages<Record<string, any>>(async offset => {
    const { data, error } = await fetchMasterDataPage(entity, { ...options, offset, limit: 100 })
    if (error) throw error
    if (!data || data.offset !== offset) throw new Error("Incomplete data. Please refresh.")
    for (const row of data.items) {
      const key = String(row.id ?? row.code ?? row.sku)
      if (seen.has(key)) throw new Error("Data changed while loading. Please refresh.")
      seen.add(key)
    }
    return { data: data.items, count: data.total, error: null }
  })
}

export async function fetchDemoScenarios({ isDemo, orgId }: Ctx) {
  if (isDemo || !orgId) return { data: [] as DemoScenario[], error: new Error("Authentication is required") }
  const { data, error } = await (supabase as any).rpc("get_demo_scenarios")
  return { data: ((data as any)?.items ?? []) as DemoScenario[], error }
}

export async function fetchDemoRuns({ isDemo, orgId }: Ctx) {
  if (isDemo || !orgId) return { data: [] as DemoRun[], error: new Error("Authentication is required") }
  const { data, error } = await singleSelect("demo_runs", "*", query =>
    query.eq("org_id", orgId).order("started_at", { ascending: false }).limit(30),
  )
  return { data: (data ?? []) as DemoRun[], error }
}

export async function runDemoScenario(
  scenario: string,
  idempotencyKey: string,
  { isDemo, orgId }: Ctx,
) {
  if (isDemo || !orgId) return { data: null, error: new Error("Authentication is required") }
  const params = {
    p_scenario: scenario,
    p_idempotency_key: idempotencyKey,
  }
  let { data, error } = await (supabase as any).rpc("run_demo_scenario_v3", params)
  // Keep the UI usable during a rolling deployment while the newest migration
  // is still reaching the API schema cache.
  if (error && /run_demo_scenario_v3|schema cache|function .* does not exist/i.test(String(error.message ?? error))) {
    ;({ data, error } = await (supabase as any).rpc("run_demo_scenario_v2", params))
  }
  const businessError = data?.status === "FAILED"
    ? new Error(data.error ?? "Demo scenario failed")
    : null
  return { data, error: error ?? businessError }
}

export async function cleanupDemoData(
  demoRunId: string | null,
  { isDemo, orgId }: Ctx,
) {
  if (isDemo || !orgId) return { data: null, error: new Error("Authentication is required") }
  const { data, error } = await (supabase as any).rpc("cleanup_demo_data", {
    p_demo_run_id: demoRunId,
  })
  return { data, error }
}

// ─── Products ────────────────────────────────────────────────
export async function fetchProducts({ isDemo, orgId }: Ctx) {
  if (isDemo) {
    const reservedByProduct = (mock.quotations as any[]).flatMap(quotation =>
      quotation.allocations ?? [],
    ).reduce<Record<string, number>>((totals, allocation) => {
      if (String(allocation.reservation_status).toUpperCase() === "ACTIVE" && allocation.product_id) {
        totals[allocation.product_id] = (totals[allocation.product_id] ?? 0) + toNumber(allocation.qty)
      }
      return totals
    }, {})
    return {
      data: mock.products.map((product: any) => {
      const category = mock.categories.find((row: any) =>
        [row.code, row.name_vi, row.name_en].some(value =>
          String(value).toLowerCase() === String(product.category).toLowerCase(),
        ),
      )
      const reserved = reservedByProduct[product.id] ?? 0
      return {
        ...product,
        category_id: category?.id ?? null,
        average_cost: toNumber(product.cost),
        reserved,
        available: toNumber(product.qty) - reserved,
      }
      }),
      error: null,
    }
  }
  const { data, error } = await safeSelect("products", "*", query => orgId ? query.eq("org_id", orgId) : query)
  const products = data as any[] ?? []
  const stock = await fetchInventoryBalance({ isDemo, orgId })
  const totals = new Map<string, { qty: number; reserved: number; value: number }>()
  for (const row of stock.data as any[]) {
    const entry = totals.get(row.product_id) ?? { qty: 0, reserved: 0, value: 0 }
    entry.qty += toNumber(row.qty)
    entry.reserved += toNumber(row.reserved)
    entry.value += toNumber(row.value)
    totals.set(row.product_id, entry)
  }
  return { data: products.map(product => {
    const { qty, reserved, value } = totals.get(product.id) ?? { qty: 0, reserved: 0, value: 0 }
    return { ...product, qty, reserved, available: qty - reserved,
      average_cost: qty > 0 ? value / qty : toNumber(product.cost),
      updated: product.updated_at, updatedBy: product.updated_by }
  }), error: error ?? stock.error }
}

export async function upsertProduct(payload: Record<string, unknown>, { isDemo, orgId }: Ctx) {
  const initialQty = toNumber(payload.qty)
  const normalized = { ...payload }
  delete normalized.qty
  delete normalized.warehouse_id
  delete normalized.warehouse_name
  if (isDemo) {
    const existing = mock.products.find((row: any) => (payload.id && String(row.id) === String(payload.id)) || (!payload.id && payload.sku && row.sku === payload.sku)) as any
    const product = demoUpsert(mock.products, { ...normalized, qty: existing ? existing.qty : 0, cost: normalized.cost ?? normalized.purchase_price ?? 0, price: normalized.price ?? normalized.selling_price ?? 0 }) as any
    if (!existing && initialQty > 0) {
      const receiptRef = `INIT-${product.sku || product.id}-${Date.now()}`
      const warehouseName = String(payload.warehouse_name ?? "")
      demoUpsert(demoGoodsReceipts, { ref: receiptRef, po_ref: "", warehouse_id: payload.warehouse_id ?? null, warehouse_name: warehouseName, supplier_name: "Opening Balance", items: 1, status: "Completed" })
      demoUpsert(demoGoodsReceiptItems, { receipt_id: receiptRef, product_id: product.id, product_name: product.name, sku: product.sku, qty: initialQty, unit_cost: toNumber(product.cost), unit: product.unit })
      demoUpsert(demoInventoryLedger, { ref: receiptRef, movement_type: "OPENING_BALANCE", product_id: product.id, product_name: product.name, sku: product.sku, warehouse_id: payload.warehouse_id ?? null, warehouse_name: warehouseName, qty_in: initialQty, qty_out: 0, unit_cost: toNumber(product.cost) })
      product.qty = initialQty
    }
    return { error: null }
  }

  if (!orgId) return { error: new Error("Authenticated organization is required") }
  const { error } = await (supabase as any).rpc("upsert_product_with_opening_stock", {
    p_id: payload.id ?? null,
    p_sku: String(payload.sku ?? "").trim(),
    p_barcode: payload.barcode ?? null,
    p_name: String(payload.name ?? "").trim(),
    p_category: payload.category ?? null,
    p_brand: payload.brand ?? null,
    p_unit: payload.unit ?? null,
    p_cost: toNumber(payload.cost ?? payload.purchase_price),
    p_price: toNumber(payload.price ?? payload.selling_price),
    p_status: payload.status ?? "Active",
    p_initial_qty: initialQty,
    p_warehouse_id: payload.warehouse_id ?? null,
    p_warehouse_name: payload.warehouse_name ?? null,
    p_updated_by: payload.updated_by ?? null,
    p_tax_pct: toNumber(payload.tax_pct ?? payload.tax),
    p_min_qty: toNumber(payload.min_qty ?? payload.min),
    p_max_qty: toNumber(payload.max_qty ?? payload.max),
    p_description: payload.description ?? null,
    p_track_inventory: payload.track_inventory ?? true,
    p_track_serial: payload.track_serial ?? false,
    p_track_batch: payload.track_batch ?? false,
    p_allow_negative: payload.allow_negative ?? false,
  })
  return { error }
}

export async function deleteProduct(id: string, { isDemo }: Ctx) {
  if (isDemo) { demoDelete(mock.products, id); return { error: null } }
  const { error } = await supabase.from("products").delete().eq("id", id)
  return { error }
}

// ─── Customers ───────────────────────────────────────────────
export async function fetchCustomers({ isDemo, orgId }: Ctx) {
  if (isDemo) return { data: mock.customers, error: null }
  const { data, error } = await safeSelect("customers", "*", query => orgId ? query.eq("org_id", orgId).order("created_at", { ascending: false }) : query)
  const invoiceResult = orgId
    ? await safeSelect("invoices", "customer_id, customer_name, outstanding_amount, status", query => query.eq("org_id", orgId))
    : { data: [], error: null }
  const debtByCustomer = (invoiceResult.data as any[] ?? []).reduce<Record<string, number>>((totals, invoice) => {
    if (!activeDocument(invoice)) return totals
    const key = String(invoice.customer_id ?? invoice.customer_name ?? "").toLowerCase()
    if (key) totals[key] = (totals[key] ?? 0) + toNumber(invoice.outstanding_amount)
    return totals
  }, {})
  return {
    data: (data as any[] ?? []).map((row: any) => ({
      ...row,
      credit_limit: row.credit_limit ?? row.creditLimit ?? 0,
      tax_code: row.tax_code ?? row.taxCode ?? "",
      name: row.name ?? row.customer_name ?? "",
      debt: debtByCustomer[String(row.id).toLowerCase()] ?? debtByCustomer[String(row.name ?? "").toLowerCase()] ?? 0,
    })),
    error: error ?? invoiceResult.error,
  }
}

async function saveMasterEntry(kind: EntryKind, payload: Record<string, unknown>, { isDemo, orgId }: Ctx) {
  const row = masterEntry(kind, payload)
  if (isDemo) return { data: demoUpsert(mock[kind], { ...row, id: payload.id }), error: null }
  if (!orgId) throw new Error("Authenticated organization is required")
  const table = (supabase as any).from(kind)
  const mutation = payload.id
    ? table.update(row).eq("id", String(payload.id)).eq("org_id", orgId)
    : table.insert({ ...row, org_id: orgId })
  const { data, error } = await mutation.select("id,code,name").single()
  return { data: data ? { ...row, ...data } : null, error }
}

async function importMasterEntries(kind: EntryKind, payloads: Record<string, unknown>[], { isDemo, orgId }: Ctx) {
  if (isDemo) return { error: null }
  if (!orgId) throw new Error("Authenticated organization is required")
  const rows = payloads.map(payload => ({ ...masterEntry(kind, payload), org_id: orgId }))
  const { error } = await supabase.from(kind).insert(rows as any)
  return { error }
}

export function upsertCustomer(payload: Record<string, unknown>, ctx: Ctx) {
  return saveMasterEntry("customers", payload, ctx)
}

export function bulkUpsertCustomers(payloads: Record<string, unknown>[], ctx: Ctx) {
  return importMasterEntries("customers", payloads, ctx)
}

export async function deleteCustomer(id: string, { isDemo }: Ctx) {
  if (isDemo) { demoDelete(mock.customers, id); return { error: null } }
  const { error } = await supabase.from("customers").delete().eq("id", id)
  return { error }
}

// ─── Suppliers ───────────────────────────────────────────────
export async function fetchSuppliers({ isDemo, orgId }: Ctx) {
  if (isDemo) return { data: mock.suppliers, error: null }
  const { data, error } = await safeSelect("suppliers", "*", query => orgId ? query.eq("org_id", orgId).order("created_at", { ascending: false }) : query)
  const purchaseResult = orgId
    ? await safeSelect("purchase_orders", "supplier_id, supplier_name, outstanding_amount, status", query => query.eq("org_id", orgId))
    : { data: [], error: null }
  const debtBySupplier = (purchaseResult.data as any[] ?? []).reduce<Record<string, number>>((totals, order) => {
    if (!activeDocument(order)) return totals
    const key = String(order.supplier_id ?? order.supplier_name ?? "").toLowerCase()
    if (key) totals[key] = (totals[key] ?? 0) + toNumber(order.outstanding_amount)
    return totals
  }, {})
  return {
    data: (data as any[] ?? []).map((row: any) => ({
      ...row,
      debt: debtBySupplier[String(row.id).toLowerCase()] ?? debtBySupplier[String(row.name ?? "").toLowerCase()] ?? 0,
    })),
    error: error ?? purchaseResult.error,
  }
}

export function upsertSupplier(payload: Record<string, unknown>, ctx: Ctx) {
  return saveMasterEntry("suppliers", payload, ctx)
}

export async function deleteSupplier(id: string, { isDemo }: Ctx) {
  if (isDemo) { demoDelete(mock.suppliers, id); return { error: null } }
  const { error } = await supabase.from("suppliers").delete().eq("id", id)
  return { error }
}

export function bulkUpsertSuppliers(payloads: Record<string, unknown>[], ctx: Ctx) {
  return importMasterEntries("suppliers", payloads, ctx)
}

// ─── Warehouses ──────────────────────────────────────────────
export async function fetchWarehouses({ isDemo, orgId }: Ctx) {
  if (isDemo) {
    return {
      data: mock.warehouses.map((row: any) => ({
        ...row,
        stock_value: toNumber(row.stock_value ?? row.stockValue ?? 0),
        stockValue: toNumber(row.stock_value ?? row.stockValue ?? 0),
        location: row.location ?? row.address ?? "",
        address: row.address ?? row.location ?? "",
      })),
      error: null,
    }
  }
  const { data, error } = await safeSelect("warehouses", "*", query => orgId ? query.eq("org_id", orgId) : query)
  const costLayerResult = orgId
    ? await safeSelect("inventory_cost_layers", "warehouse_id, remaining_qty, unit_cost", query => query.eq("org_id", orgId).gt("remaining_qty", 0))
    : { data: [], error: null }
  const stockValueByWarehouse = (costLayerResult.data as any[] ?? []).reduce<Record<string, number>>((totals, layer) => {
    const warehouseId = String(layer.warehouse_id ?? "")
    totals[warehouseId] = (totals[warehouseId] ?? 0) + toNumber(layer.remaining_qty) * toNumber(layer.unit_cost)
    return totals
  }, {})
  return {
    data: (data as any[] ?? []).map((row: any) => ({
      ...row,
      location: row.location ?? row.address ?? "",
      address: row.address ?? row.location ?? "",
      stock_value: stockValueByWarehouse[String(row.id)] ?? 0,
      stockValue: stockValueByWarehouse[String(row.id)] ?? 0,
    })),
    error: error ?? costLayerResult.error,
  }
}

export function upsertWarehouse(payload: Record<string, unknown>, ctx: Ctx) {
  return saveMasterEntry("warehouses", payload, ctx)
}

export function bulkUpsertWarehouses(payloads: Record<string, unknown>[], ctx: Ctx) {
  return importMasterEntries("warehouses", payloads, ctx)
}

export async function deleteWarehouse(id: string, { isDemo }: Ctx) {
  if (isDemo) { demoDelete(mock.warehouses, id); return { error: null } }
  const { error } = await supabase.from("warehouses").delete().eq("id", id)
  return { error }
}

// ─── Purchase Orders ─────────────────────────────────────────
export async function fetchPurchaseOrders({ isDemo, orgId }: Ctx) {
  if (isDemo) return {
    data: (mock.purchaseOrders as any[]).map(row => ({
      ...row, ref: displayLabel(row.ref, row.id), supplier_name: row.supplier_name ?? row.supplier,
      warehouse_name: row.warehouse_name ?? row.warehouse, created_by: row.created_by ?? row.createdBy,
      created_at: row.created_at ?? row.date,
    })), error: null,
  }
  const { data, error } = await safeSelect("purchase_orders", "*", query => orgId ? query.eq("org_id", orgId).order("created_at", { ascending: false }) : query)
  const rows = data as any[] ?? []
  const ids = rows.map(row => row.id).filter(Boolean)
  const itemResult = ids.length ? await selectRelated("purchase_order_items", "*", "po_id", ids) : { data: [], error: null }
  const itemsByPo = (itemResult.data as any[] ?? []).reduce((groups, item) => { ;(groups[item.po_id] ??= []).push(item); return groups }, {} as Record<string, any[]>)
  const refs = rows.map(row => row.ref).filter(Boolean)
  const receiptResult = refs.length ? await selectRelated("goods_receipts", "id, po_ref, ref", "po_ref", refs, query => query.eq("org_id", orgId)) : { data: [], error: null }
  const receiptIds = (receiptResult.data as any[] ?? []).map(row => row.id).filter(Boolean)
  const receiptItemResult = receiptIds.length ? await selectRelated("goods_receipt_items", "receipt_id, product_id, sku, qty", "receipt_id", receiptIds) : { data: [], error: null }
  const receiptByPo = (receiptResult.data as any[] ?? []).reduce((groups, receipt) => { ;(groups[receipt.po_ref] ??= []).push(receipt); return groups }, {} as Record<string, any[]>)
  const receiptItemsByReceipt = (receiptItemResult.data as any[] ?? []).reduce((groups, item) => { ;(groups[item.receipt_id] ??= []).push(item); return groups }, {} as Record<string, any[]>)
  return { data: rows.map((row: any) => {
    const receivedByProduct = (receiptByPo[row.ref] ?? []).flatMap((receipt: any) => receiptItemsByReceipt[receipt.id] ?? []).reduce((totals: Record<string, number>, item: any) => {
      const key = String(item.product_id ?? item.sku ?? "")
      totals[key] = (totals[key] ?? 0) + toNumber(item.qty)
      return totals
    }, {} as Record<string, number>)
    const items = (itemsByPo[row.id] ?? []).map((item: any) => ({
      ...item,
      received_qty: receivedByProduct[String(item.product_id ?? item.sku ?? "")] ?? 0,
      remaining_qty: Math.max(0, toNumber(item.qty) - (receivedByProduct[String(item.product_id ?? item.sku ?? "")] ?? 0)),
    }))
    return {
    ...row,
    items,
    received_items: items.reduce((sum: number, item: any) => sum + toNumber(item.received_qty), 0),
    date: row.expected_date ?? row.created_at,
    due_date: row.due_date ?? row.expected_date ?? row.created_at,
    paid_amount: toNumber(row.paid_amount),
    outstanding_amount: toNumber(row.outstanding_amount ?? Math.max(0, toNumber(row.total) - toNumber(row.paid_amount))),
    payment_status: row.payment_status ?? (toNumber(row.paid_amount) >= toNumber(row.total) && toNumber(row.total) > 0 ? "Paid" : toNumber(row.paid_amount) > 0 ? "Partial" : "Unpaid"),
    createdBy: row.created_by ?? row.createdBy ?? "",
    supplier: row.supplier_name ?? row.supplier ?? "",
    warehouse: row.warehouse_name ?? row.warehouse ?? "",
  }
  }), error: error ?? itemResult.error ?? receiptResult.error ?? receiptItemResult.error }
}

export async function upsertPurchaseOrder(payload: Record<string, unknown>, { isDemo, orgId }: Ctx) {
  const normalized: Record<string, any> = {
    id: payload.id ?? null,
    ref: payload.ref ?? null,
    supplier_id: payload.supplier_id ?? null,
    supplier_name: payload.supplier_name ?? payload.supplier ?? null,
    warehouse_id: payload.warehouse_id ?? null,
    warehouse_name: payload.warehouse_name ?? payload.warehouse ?? null,
    status: payload.status ?? null,
    total: payload.total == null ? null : toNumber(payload.total),
    notes: payload.notes ?? null,
    expected_date: payload.expected_date ?? payload.date ?? null,
    created_by: payload.created_by ?? payload.createdBy ?? null,
    items: Array.isArray(payload.items) ? payload.items : null,
  }
  if (isDemo) {
    const existing = (mock.purchaseOrders as any[]).find(row =>
      String(row.id ?? row.ref) === String(normalized.id ?? normalized.ref),
    )
    demoUpsert(mock.purchaseOrders, {
      ...normalized,
      supplier: normalized.supplier_name,
      warehouse: normalized.warehouse_name,
      createdBy: normalized.created_by,
      date: normalized.date ?? formatDateKeyUtc7(),
      items: Array.isArray(payload.items) ? payload.items : existing?.items ?? [],
    })
    return { error: null }
  }
  if (!orgId) return { error: new Error("Authenticated organization is required") }
  const { error } = await (supabase as any).rpc("save_purchase_order", {
    p_id: normalized.id,
    p_ref: normalized.ref,
    p_supplier_id: normalized.supplier_id,
    p_supplier_name: normalized.supplier_name,
    p_warehouse_id: normalized.warehouse_id,
    p_warehouse_name: normalized.warehouse_name,
    p_status: normalized.status,
    p_total: normalized.total,
    p_notes: normalized.notes,
    p_expected_date: normalized.expected_date,
    p_items: normalized.items,
    p_created_by: normalized.created_by,
  })
  return { error }
}

export async function deletePurchaseOrder(id: string, { isDemo }: Ctx) {
  if (isDemo) { demoDelete(mock.purchaseOrders, id); return { error: null } }
  const { error } = await (supabase as any).rpc("delete_draft_document", { p_entity: "purchase_order", p_id: id })
  return { error }
}

// ─── Sales Orders ────────────────────────────────────────────
export async function fetchSalesOrders({ isDemo, orgId }: Ctx) {
  if (isDemo) return { data: mock.salesOrders, error: null }
  const { data, error } = await safeSelect("sales_orders", "*", query => orgId ? query.eq("org_id", orgId).order("created_at", { ascending: false }) : query)
  const orders = data as any[] ?? []
  const ids = orders.map(row => row.id).filter(Boolean)
  const itemResult = ids.length ? await selectRelated("sales_order_items", "*", "sales_order_id", ids) : { data: [], error: null }
  const deliveryResult = ids.length ? await selectRelated("delivery_notes", "id, sales_order_id, status", "sales_order_id", ids, query => query.neq("status", "Reversed")) : { data: [], error: null }
  const deliveryIds = (deliveryResult.data as any[] ?? []).map(row => row.id).filter(Boolean)
  const deliveredItemResult = deliveryIds.length ? await selectRelated("delivery_note_items", "delivery_id, product_id, qty", "delivery_id", deliveryIds) : { data: [], error: null }
  const deliveryOrderById = Object.fromEntries((deliveryResult.data as any[] ?? []).map(row => [row.id, row.sales_order_id]))
  const deliveredByOrderProduct = (deliveredItemResult.data as any[] ?? []).reduce((totals, item) => {
    const key = `${deliveryOrderById[item.delivery_id]}:${item.product_id}`
    totals[key] = (totals[key] ?? 0) + toNumber(item.qty)
    return totals
  }, {} as Record<string, number>)
  const itemsByOrder = (itemResult.data as any[] ?? []).reduce((groups, item) => {
    ;(groups[item.sales_order_id] ??= []).push(item)
    return groups
  }, {} as Record<string, any[]>)
  return { data: orders.map(row => ({ ...row, items: (itemsByOrder[row.id] ?? []).map((item: any) => {
    const deliveredQty = deliveredByOrderProduct[`${row.id}:${item.product_id}`] ?? 0
    return { ...item, delivered_qty: deliveredQty, remaining_qty: Math.max(0, toNumber(item.qty) - deliveredQty) }
  }) })), error: error ?? itemResult.error ?? deliveryResult.error ?? deliveredItemResult.error }
}

export async function upsertSalesOrder(payload: Record<string, unknown>, { isDemo, orgId }: Ctx) {
  const source = payload as Record<string, any>
  const isUpdate = Boolean(source.id)
  const normalized = {
    ...(source.id ? { id: source.id } : {}),
    ref: source.ref ?? (isUpdate ? null : `SO-${formatDateKeyUtc7().replace(/-/g, "")}-${Date.now()}`),
    customer_id: source.customer_id ?? null,
    customer_name: source.customer_name ?? source.customer ?? null,
    warehouse_id: source.warehouse_id ?? null,
    warehouse_name: source.warehouse_name ?? source.warehouse ?? null,
    status: source.status ?? (isUpdate ? null : "Draft"),
    subtotal: source.subtotal == null ? null : Number(source.subtotal),
    tax: source.tax == null ? null : Number(source.tax),
    total: source.total == null ? null : Number(source.total),
    notes: source.notes ?? null,
    created_by: source.created_by ?? source.createdBy ?? "system",
    org_id: orgId,
  }
  if (isDemo) {
    demoUpsert(mock.salesOrders, { ...normalized, customer: normalized.customer_name, warehouse: normalized.warehouse_name, items: source.items ?? [] })
    return { error: null }
  }
  if (!orgId) return { error: new Error("Authenticated organization is required") }
  const items = Array.isArray(source.items) ? source.items.map((item: any) => ({
      product_id: item.product_id ?? item.productId ?? null,
      product_name: item.product_name ?? item.product ?? "",
      sku: item.sku ?? null,
      qty: Number(item.qty ?? 0),
      unit_price: Number(item.unit_price ?? item.price ?? 0),
      unit_cost: Number(item.unit_cost ?? item.cost ?? 0),
    })) : null
  const { error } = await (supabase as any).rpc("save_sales_order", {
    p_id: normalized.id ?? null,
    p_ref: normalized.ref,
    p_customer_id: normalized.customer_id,
    p_customer_name: normalized.customer_name,
    p_warehouse_id: normalized.warehouse_id,
    p_warehouse_name: normalized.warehouse_name,
    p_status: normalized.status,
    p_subtotal: normalized.subtotal,
    p_tax: normalized.tax,
    p_total: normalized.total,
    p_notes: normalized.notes,
    p_items: items,
    p_created_by: normalized.created_by,
  })
  return { error }
}

export async function deleteSalesOrder(id: string, { isDemo }: Ctx) {
  if (isDemo) return { error: null }
  const { error } = await (supabase as any).rpc("delete_draft_document", { p_entity: "sales_order", p_id: id })
  return { error }
}

export async function fetchDeliveryNotes({ isDemo, orgId }: Ctx) {
  if (isDemo) return { data: [], error: null }
  const { data, error } = await safeSelect("delivery_notes", "*", query => orgId ? query.eq("org_id", orgId).order("created_at", { ascending: false }) : query)
  const deliveries = data as any[] ?? []
  const ids = deliveries.map(row => row.id).filter(Boolean)
  const itemResult = ids.length ? await selectRelated("delivery_note_items", "*", "delivery_id", ids) : { data: [], error: null }
  const itemsByDelivery = (itemResult.data as any[] ?? []).reduce((groups, item) => {
    ;(groups[item.delivery_id] ??= []).push(item)
    return groups
  }, {} as Record<string, any[]>)
  return { data: deliveries.map(row => ({ ...row, items: itemsByDelivery[row.id] ?? [] })), error: error ?? itemResult.error }
}

export async function deliverSalesOrder(payload: Record<string, any>, { isDemo, orgId }: Ctx) {
  if (isDemo) return { error: null }
  const items = (Array.isArray(payload.items) ? payload.items : []).map((item: any) => ({
    product_id: item.product_id ?? item.productId,
    product_name: item.product_name ?? item.product ?? "",
    qty: Number(item.qty ?? item.quantity ?? 0),
    unit_cost: Number(item.unit_cost ?? item.cost ?? 0),
    unit_price: Number(item.unit_price ?? item.price ?? 0),
  }))
  const { error } = await (supabase as any).rpc("deliver_sales_order", {
    p_ref: String(payload.ref ?? payload.doc_no ?? `DN-${Date.now()}`),
    p_sales_order_id: payload.sales_order_id ?? payload.salesOrderId ?? null,
    p_sales_order_ref: payload.sales_order_ref ?? payload.salesOrderRef ?? null,
    p_customer_id: payload.customer_id ?? null,
    p_customer_name: payload.customer_name ?? payload.customer ?? "",
    p_warehouse_id: payload.warehouse_id ?? payload.warehouseId ?? null,
    p_warehouse_name: payload.warehouse_name ?? payload.warehouse ?? "",
    p_items: items,
    p_created_by: payload.created_by ?? payload.createdBy ?? "system",
    p_note: payload.note ?? null,
  })
  return { error }
}

export async function reverseDeliveryNote(ref: string, { isDemo }: Ctx) {
  if (isDemo) return { error: null }
  const { error } = await (supabase as any).rpc("reverse_delivery_note", { p_ref: ref, p_created_by: "system" })
  return { error }
}

export async function createSalesReturn(payload: Record<string, any>, { isDemo }: Ctx) {
  if (isDemo) return { error: null }
  const items = (Array.isArray(payload.items) ? payload.items : []).map((item: any) => ({
    product_id: item.product_id ?? item.productId,
    qty: Number(item.qty ?? item.quantity ?? 0),
  }))
  const { error } = await (supabase as any).rpc("create_sales_return", {
    p_ref: String(payload.ref ?? payload.doc_no ?? `RET-${Date.now()}`),
    p_delivery_ref: payload.delivery_ref ?? payload.deliveryRef ?? "",
    p_warehouse_id: payload.warehouse_id ?? payload.warehouseId ?? null,
    p_warehouse_name: payload.warehouse_name ?? payload.warehouse ?? "",
    p_items: items,
    p_reason: payload.reason ?? "",
    p_created_by: payload.created_by ?? payload.createdBy ?? "system",
  })
  return { error }
}

export async function fetchSalesReturns({ isDemo, orgId }: Ctx) {
  if (isDemo) return { data: [], error: null }
  const { data, error } = await safeSelect("sales_returns", "*", query => orgId ? query.eq("org_id", orgId).order("created_at", { ascending: false }) : query)
  const returns = data as any[] ?? []
  const ids = returns.map(row => row.id).filter(Boolean)
  const itemResult = ids.length ? await selectRelated("sales_return_items", "*", "return_id", ids) : { data: [], error: null }
  const itemsByReturn = (itemResult.data as any[] ?? []).reduce((groups, item) => {
    ;(groups[item.return_id] ??= []).push(item)
    return groups
  }, {} as Record<string, any[]>)
  return {
    data: returns.map(row => ({ ...row, items: itemsByReturn[row.id] ?? [] })),
    error: error ?? itemResult.error,
  }
}

export async function reverseSalesReturn(ref: string, { isDemo }: Ctx) {
  if (isDemo) return { error: null }
  const { error } = await (supabase as any).rpc("reverse_sales_return", { p_ref: ref, p_created_by: null })
  return { error }
}

export async function fetchInvoices({ isDemo, orgId }: Ctx) {
  if (isDemo) return { data: [], error: null }
  const { data, error } = await safeSelect("invoices", "*", query => orgId ? query.eq("org_id", orgId).order("created_at", { ascending: false }) : query)
  return { data: data as any[] ?? [], error }
}

// ─── Inventory Balance ───────────────────────────────────────
export async function fetchInventoryBalance({ isDemo, orgId }: Ctx) {
  if (isDemo) return { data: mock.inventoryBalance, error: null }
  if (!orgId) return { data: [], error: new Error("Authenticated organization is required") }
  const { data, error } = await safeSelect("live_stock_by_warehouse", "*", query => query.eq("org_id", orgId))
  return { data: data.map(row => ({
    ...row, product: row.product_name, warehouse: row.warehouse_name,
    qty: toNumber(row.qty), reserved: toNumber(row.reserved), available: toNumber(row.available),
    value: toNumber(row.value), unit_cost: toNumber(row.unit_cost), avgCost: toNumber(row.unit_cost),
    incoming: 0, outgoing: 0,
  })), error }
}

export async function fetchInventoryLedger({ isDemo, orgId }: Ctx) {
  if (isDemo) {
    const balances = new Map<string, number>()
    return {
      data: demoInventoryLedger.map((row: any) => {
        const key = `${row.product_id ?? row.sku}:${row.warehouse_id ?? row.warehouse_name ?? ""}`
        const balance = (balances.get(key) ?? 0) + toNumber(row.qty_in) - toNumber(row.qty_out)
        balances.set(key, balance)
        return { ...row, qty_in: toNumber(row.qty_in), qty_out: toNumber(row.qty_out), balance }
      }),
      error: null,
    }
  }

  const { data, error } = await safeSelect("inventory_ledger", "*", query =>
    orgId ? query.eq("org_id", orgId).order("created_at", { ascending: true }) : query,
  )
  const balances = new Map<string, number>()
  const rows = (data as any[] ?? []).map((row: any) => {
    const key = `${row.product_id ?? row.sku}:${row.warehouse_id ?? row.warehouse_name ?? ""}`
    const balance = (balances.get(key) ?? 0) + toNumber(row.qty_in) - toNumber(row.qty_out)
    balances.set(key, balance)
    return {
      ...row,
      qty_in: toNumber(row.qty_in),
      qty_out: toNumber(row.qty_out),
      unit_cost: toNumber(row.unit_cost),
      balance,
    }
  })
  return { data: rows.reverse(), error }
}

// ─── Categories, Brands, Units ──────────────────────────────
export async function fetchCategories({ isDemo, orgId }: Ctx) {
  if (isDemo) return { data: mock.categories.map((row: any) => ({
    ...row,
    name: row.name ?? row.name_vi ?? row.name_en ?? "",
    default_unit: row.default_unit ?? "",
    default_purchase_price: toNumber(row.default_purchase_price),
    default_sale_price: toNumber(row.default_sale_price),
    has_vat: normalizeBooleanInput(row.has_vat),
    default_vat_rate: toNumber(row.default_vat_rate),
  })), error: null }
  const { data, error } = await safeSelect("categories", "*", query => orgId ? query.eq("org_id", orgId) : query)
  return {
    data: (data as any[] ?? []).map((row: any) => ({
      ...row,
      name: row.name ?? row.name_vi ?? row.name_en ?? "",
      default_unit: row.default_unit ?? "",
      default_purchase_price: toNumber(row.default_purchase_price),
      default_sale_price: toNumber(row.default_sale_price),
      has_vat: normalizeBooleanInput(row.has_vat),
      default_vat_rate: toNumber(row.default_vat_rate),
    })),
    error,
  }
}

export async function fetchBrands({ isDemo, orgId }: Ctx) {
  if (isDemo) return { data: mock.brands, error: null }
  const { data, error } = await safeSelect("brands", "*", query => orgId ? query.eq("org_id", orgId) : query)
  return {
    data: (data as any[] ?? []).map((row: any) => ({
      ...row,
      name: normalizeNameField(row),
      status: normalizeStatusValue(row.status),
    })),
    error,
  }
}

export async function fetchUnits({ isDemo, orgId }: Ctx) {
  if (isDemo) return { data: mock.units, error: null }
  const { data, error } = await safeSelect("units", "*", query => orgId ? query.eq("org_id", orgId) : query)
  return {
    data: (data as any[] ?? []).map((row: any) => ({
      ...row,
      name: row.name ?? row.name_vi ?? row.name_en ?? "",
    })),
    error,
  }
}

export async function fetchRoles({ isDemo, orgId }: Ctx) {
  if (isDemo) return { data: [], error: null }
  const { data, error } = await safeSelect("roles", "*", query => orgId ? query.eq("org_id", orgId).order("created_at", { ascending: false }) : query)
  const profileResult = orgId
    ? await safeSelect("profiles", "role", query => query.eq("org_id", orgId))
    : { data: [], error: null }
  const usersByRole = (profileResult.data as any[] ?? []).reduce<Record<string, number>>((counts, row) => {
    const roleCode = String(row.role ?? "").toLowerCase()
    if (roleCode) counts[roleCode] = (counts[roleCode] ?? 0) + 1
    return counts
  }, {})
  return {
    data: (data as any[] ?? []).map((row: any) => ({
      ...row,
      name: row.name_vi ?? row.name_en ?? row.name ?? "",
      users: usersByRole[String(row.code ?? "").toLowerCase()] ?? 0,
      isSystem: Boolean(row.is_system),
      desc: row.description ?? "",
    })),
    error: error ?? profileResult.error,
  }
}

export async function upsertRole(payload: Record<string, unknown>, { isDemo, orgId }: Ctx) {
  if (isDemo) return { error: null }
  const normalized: Record<string, any> = { ...payload, org_id: orgId }
  if (normalized.name_vi == null && normalized.name != null) normalized.name_vi = String(normalized.name)
  if (normalized.name_en == null && normalized.name != null) normalized.name_en = String(normalized.name)
  if (normalized.is_system == null && normalized.isSystem != null) normalized.is_system = Boolean(normalized.isSystem)
  if (normalized.description == null && normalized.desc != null) normalized.description = String(normalized.desc)
  delete normalized.name
  delete normalized.isSystem
  delete normalized.desc
  const { error } = await supabase.from("roles").upsert([normalized] as any)
  return { error }
}

export async function deleteRole(id: string, { isDemo }: Ctx) {
  if (isDemo) return { error: null }
  const { error } = await supabase.from("roles").delete().eq("id", id)
  return { error }
}

export async function fetchRolePermissions({ isDemo, orgId }: Ctx) {
  if (isDemo) return { data: [], error: null }
  const roleIdsRes = await safeSelect("roles", "id", query => orgId ? query.eq("org_id", orgId) : query)
  const roleIds = (roleIdsRes.data ?? []).map((row: any) => row.id).filter(Boolean)

  let query = supabase.from("role_permissions").select("*")
  if (roleIds.length) query = query.in("role_id", roleIds)

  const { data, error } = await query
  return { data: (data as any[] ?? []).map((row: any) => ({ ...row, allowed: row.allowed ?? true })), error }
}

export async function upsertRolePermission(payload: Record<string, unknown>, { isDemo }: Ctx) {
  if (isDemo) return { error: null }
  const normalized = { ...payload }
  if (normalized.allowed == null && normalized.allow != null) normalized.allowed = Boolean(normalized.allow)
  delete normalized.allow
  const { error } = await supabase.from("role_permissions").upsert([normalized] as any)
  return { error }
}

export async function deleteRolePermission(roleId: string, module: string, action: string, { isDemo }: Ctx) {
  if (isDemo) return { error: null }
  const { error } = await supabase.from("role_permissions").delete().eq("role_id", roleId).eq("module", module).eq("action", action)
  return { error }
}

export async function fetchUsers({ isDemo, orgId }: Ctx) {
  if (isDemo) return { data: [], error: null }
  const { data, error } = await safeSelect("profiles", "id, email, full_name, role, created_at", query => orgId ? query.eq("org_id", orgId).order("created_at", { ascending: false }) : query)
  return { data: data as any[] ?? [], error }
}

export async function updateUserRole(userId: string, role: string, { isDemo }: Ctx) {
  if (isDemo) return { error: null }
  const { error } = await (supabase as any).rpc("set_organization_user_role", {
    p_user_id: userId,
    p_role: role,
  })
  return { error }
}

export async function createOrganizationInvitation(email: string, role: string, { isDemo }: Ctx) {
  if (isDemo) return { data: null, error: new Error("Invitation links require live mode.") }
  const { data, error } = await (supabase as any).rpc("create_organization_invitation", {
    p_email: email.trim(),
    p_role: role,
  })
  return { data: data as string | null, error }
}

export async function upsertCategory(payload: Record<string, unknown>, { isDemo, orgId }: Ctx) {
  const normalized: Record<string, any> = { ...payload }
  normalized.has_vat = normalizeBooleanInput(normalized.has_vat)
  normalized.default_vat_rate = normalized.has_vat ? toNumber(normalized.default_vat_rate) : 0
  normalized.default_purchase_price = toNumber(normalized.default_purchase_price)
  normalized.default_sale_price = toNumber(normalized.default_sale_price)
  if (isDemo) { demoUpsert(mock.categories, normalized); return { error: null } }
  if (!orgId) return { error: new Error("Authenticated organization is required") }
  const { error } = await (supabase as any).rpc("save_category_with_supplier", {
    p_default_supplier_id: normalized.default_supplier_id || null,
    p_id: normalized.id ?? null,
    p_code: normalized.code ?? "",
    p_name: normalized.name ?? normalized.name_vi ?? normalized.name_en ?? "",
    p_status: normalized.status ?? "Active",
    p_default_unit: normalized.default_unit || null,
    p_default_purchase_price: normalized.default_purchase_price,
    p_default_sale_price: normalized.default_sale_price,
    p_has_vat: normalized.has_vat,
    p_default_vat_rate: normalized.default_vat_rate,
  })
  return { error }
}

// Do not depend on the filtered 20-row list. Load only identity and status fields.
export async function fetchCategoryReferences({ isDemo, orgId }: Ctx): Promise<CategoryReferences> {
  if (isDemo) return { categories: mock.categories, units: mock.units, suppliers: mock.suppliers }
  if (!orgId) throw new Error("Authenticated organization is required")
  const [categories, units, suppliers] = await Promise.all([
    allPages<CategoryReferences["categories"][number]>((from, to) =>
      supabase.from("categories").select("code,name_vi,default_unit", { count: "exact" })
        .eq("org_id", orgId).order("id").range(from, to)),
    allPages<CategoryReferences["units"][number]>((from, to) =>
      supabase.from("units").select("code,name_vi,name_en,status,source", { count: "exact" })
        .eq("org_id", orgId).order("id").range(from, to)),
    allPages<NonNullable<CategoryReferences["suppliers"]>[number]>((from, to) =>
      supabase.from("suppliers").select("id,code,name,status,source", { count: "exact" })
        .eq("org_id", orgId).order("id").range(from, to)),
  ])
  return { categories, units, suppliers }
}

export async function bulkUpsertCategories(payloads: Record<string, unknown>[], { isDemo, orgId }: Ctx, newUnits: string[] = []) {
  if (isDemo) {
    for (const name of newUnits) demoUpsert(mock.units, { code: name.toUpperCase(), name_vi: name, name_en: name, status: "Active" })
    for (const row of payloads) demoUpsert(mock.categories, { ...row, name_vi: row.name, name_en: row.name })
    return { error: null, createdUnits: newUnits.length }
  }
  if (!orgId) return { error: new Error("Authenticated organization is required"), createdUnits: 0 }
  const rows = payloads.map(payload => {
    const hasVat = normalizeBooleanInput(payload.has_vat)
    return {
      code: payload.code,
      name: payload.name ?? payload.name_vi ?? payload.name_en,
      status: payload.status ?? "Active",
      default_unit: payload.default_unit ?? "",
      default_supplier_id: payload.default_supplier_id || null,
      default_purchase_price: toNumber(payload.default_purchase_price),
      default_sale_price: toNumber(payload.default_sale_price),
      has_vat: hasVat,
      default_vat_rate: hasVat ? toNumber(payload.default_vat_rate) : 0,
    }
  })
  const { data, error } = await (supabase as any).rpc("import_categories_with_units", {
    p_rows: rows, p_new_units: newUnits, p_org_id: orgId,
  })
  return { error, createdUnits: Number(data?.created_units ?? 0) }
}

export async function deleteCategory(id: string, { isDemo }: Ctx) {
  if (isDemo) { demoDelete(mock.categories, id); return { error: null } }
  const { error } = await supabase.from("categories").delete().eq("id", id)
  return { error }
}

export async function fetchInventoryAdjustments({ isDemo, orgId }: Ctx) {
  if (isDemo) return { data: [], error: null }
  const { data, error } = await safeSelect("inventory_adjustments", "*", query => orgId ? query.eq("org_id", orgId).order("created_at", { ascending: false }) : query)
  return { data: (data as any[] ?? []).map((row: any) => ({
    ...row,
    doc_no: row.doc_no ?? row.ref ?? "",
    warehouse: row.warehouse_name ?? row.warehouse ?? "",
    status: row.status ?? "Draft",
  })), error }
}

export async function fetchInventoryTransfers({ isDemo, orgId }: Ctx) {
  if (isDemo) return { data: [], error: null }
  const { data, error } = await safeSelect("inventory_transfers", "*", query => orgId ? query.eq("org_id", orgId).order("created_at", { ascending: false }) : query)
  return {
    data: (data as any[] ?? []).map((row: any) => ({
      ...row,
      doc_no: row.doc_no ?? row.ref ?? "",
      from: row.from_warehouse_name ?? row.from_warehouse ?? "",
      to: row.to_warehouse_name ?? row.to_warehouse ?? "",
      status: row.status ?? "Draft",
    })),
    error,
  }
}

export async function upsertInventoryAdjustment(payload: Record<string, any>, { isDemo, orgId }: Ctx) {
  if (isDemo) return { error: null }
  const items = (Array.isArray(payload.items) ? payload.items : []).map((item: any) => ({
    product_id: item.product_id ?? item.productId,
    product_name: item.product_name ?? item.product ?? "",
    qty_delta: Number(item.qty_delta ?? item.delta ?? item.qty ?? 0),
    unit_cost: Number(item.unit_cost ?? item.cost_price ?? item.cost ?? 0),
  }))
  const { error } = await (supabase as any).rpc("create_inventory_adjustment", {
    p_ref: String(payload.ref ?? payload.doc_no ?? `ADJ-${Date.now()}`),
    p_warehouse_id: payload.warehouse_id ?? payload.warehouseId ?? null,
    p_warehouse_name: String(payload.warehouse_name ?? payload.warehouse ?? "").trim(),
    p_reason: payload.reason ?? payload.type ?? "Manual adjustment",
    p_items: items,
    p_created_by: payload.created_by ?? payload.createdBy ?? "system",
  })
  return { error }
}

export async function upsertInventoryTransfer(payload: Record<string, any>, { isDemo, orgId }: Ctx) {
  if (isDemo) return { error: null }
  const items = (Array.isArray(payload.items) ? payload.items : []).map((item: any) => ({
    product_id: item.product_id ?? item.productId,
    product_name: item.product_name ?? item.product ?? "",
    qty: Number(item.qty ?? item.quantity ?? 0),
    unit_cost: Number(item.unit_cost ?? item.cost_price ?? item.cost ?? 0),
  }))
  const { error } = await (supabase as any).rpc("create_inventory_transfer", {
    p_ref: String(payload.ref ?? payload.doc_no ?? `TRF-${Date.now()}`),
    p_from_warehouse_id: payload.from_warehouse_id ?? payload.fromWarehouseId ?? null,
    p_from_warehouse_name: String(payload.from_warehouse_name ?? payload.fromWarehouse ?? "").trim(),
    p_to_warehouse_id: payload.to_warehouse_id ?? payload.toWarehouseId ?? null,
    p_to_warehouse_name: String(payload.to_warehouse_name ?? payload.toWarehouse ?? "").trim(),
    p_items: items,
    p_created_by: payload.created_by ?? payload.createdBy ?? "system",
  })
  return { error }
}

export async function reverseInventoryAdjustment(ref: string, { isDemo }: Ctx) {
  if (isDemo) return { error: null }
  const { error } = await (supabase as any).rpc("reverse_inventory_adjustment", { p_ref: ref, p_created_by: "system" })
  return { error }
}

export async function reverseInventoryTransfer(ref: string, { isDemo }: Ctx) {
  if (isDemo) return { error: null }
  const { error } = await (supabase as any).rpc("reverse_inventory_transfer", { p_ref: ref, p_created_by: "system" })
  return { error }
}

export async function upsertBrand(payload: Record<string, unknown>, { isDemo, orgId }: Ctx) {
  if (isDemo) { demoUpsert(mock.brands, payload); return { error: null } }
  const normalized: Record<string, unknown> = { ...payload, org_id: orgId }
  if (normalized.name == null && normalized.name_vi != null) normalized.name = String(normalized.name_vi)
  if (normalized.status == null || normalized.status === "") normalized.status = "Active"
  const { error } = await supabase.from("brands").upsert([normalized] as any)
  return { error }
}

export async function bulkUpsertBrands(payloads: Record<string, unknown>[], { isDemo, orgId }: Ctx) {
  if (isDemo) return { error: null }
  const rows = payloads.map(p => ({ ...p, org_id: orgId }))
  const { error } = await supabase.from("brands").upsert(rows as any)
  return { error }
}

export async function deleteBrand(id: string, { isDemo }: Ctx) {
  if (isDemo) { demoDelete(mock.brands, id); return { error: null } }
  const { error } = await supabase.from("brands").delete().eq("id", id)
  return { error }
}

export async function upsertUnit(payload: Record<string, unknown>, { isDemo, orgId }: Ctx) {
  if (isDemo) { demoUpsert(mock.units, payload); return { error: null } }
   const normalized: Record<string, any> = { ...payload, org_id: orgId }
  const name = String(normalized.name ?? normalized.name_vi ?? normalized.name_en ?? "")
  if (normalized.name_vi == null && normalized.name == null && normalized.name_en == null) {
    normalized.name_vi = name
    normalized.name_en = name
  } else {
    if (normalized.name_vi == null) normalized.name_vi = String(normalized.name_vi ?? name)
    if (normalized.name_en == null) normalized.name_en = String(normalized.name_en ?? name)
  }
  delete normalized.name
  const { error } = await supabase.from("units").upsert([normalized] as any)
  return { error }
}

export async function bulkUpsertUnits(payloads: Record<string, unknown>[], { isDemo, orgId }: Ctx) {
  if (isDemo) return { error: null }
  const rows = payloads.map(p => {
     const normalized: Record<string, any> = { ...p, org_id: orgId }
    const name = String(normalized.name ?? normalized.name_vi ?? normalized.name_en ?? "")
    if (normalized.name_vi == null && normalized.name == null && normalized.name_en == null) {
      normalized.name_vi = name
      normalized.name_en = name
    } else {
      if (normalized.name_vi == null) normalized.name_vi = String(normalized.name_vi ?? name)
      if (normalized.name_en == null) normalized.name_en = String(normalized.name_en ?? name)
    }
    delete normalized.name
    return normalized
  })
  const { error } = await supabase.from("units").upsert(rows as any)
  return { error }
}

export async function deleteUnit(id: string, { isDemo }: Ctx) {
  if (isDemo) { demoDelete(mock.units, id); return { error: null } }
  const { error } = await supabase.from("units").delete().eq("id", id)
  return { error }
}

export async function fetchGoodsReceipts({ isDemo, orgId }: Ctx) {
  if (isDemo) return { data: demoGoodsReceipts, error: null }
  const { data, error } = await safeSelect("goods_receipts", "*", query => orgId ? query.eq("org_id", orgId).order("created_at", { ascending: false }) : query)
  const receipts = data as any[] ?? []
  const receiptIds = receipts.map(row => row.id).filter(Boolean)
  const itemResult = receiptIds.length ? await selectRelated("goods_receipt_items", "*", "receipt_id", receiptIds) : { data: [], error: null }
  const itemsByReceipt = (itemResult.data as any[] ?? []).reduce((groups, item) => {
    ;(groups[item.receipt_id] ??= []).push(item)
    return groups
  }, {} as Record<string, any[]>)
  return { data: receipts.map(row => ({ ...row, items_detail: itemsByReceipt[row.id] ?? [] })), error: error ?? itemResult.error }
}

export async function fetchPurchaseReturns({ isDemo, orgId }: Ctx) {
  if (isDemo) return { data: [], error: null }
  const { data, error } = await safeSelect("purchase_returns", "*", query => orgId ? query.eq("org_id", orgId).order("created_at", { ascending: false }) : query)
  const returns = data as any[] ?? []
  const ids = returns.map(row => row.id).filter(Boolean)
  const itemResult = ids.length ? await selectRelated("purchase_return_items", "*", "return_id", ids) : { data: [], error: null }
  const itemsByReturn = (itemResult.data as any[] ?? []).reduce((groups, item) => {
    ;(groups[item.return_id] ??= []).push(item)
    return groups
  }, {} as Record<string, any[]>)
  return { data: returns.map(row => ({ ...row, items: itemsByReturn[row.id] ?? [] })), error: error ?? itemResult.error }
}

export async function createPurchaseReturn(payload: Record<string, any>, { isDemo }: Ctx) {
  if (isDemo) return { error: null }
  const items = (Array.isArray(payload.items) ? payload.items : []).map((item: any) => ({
    product_id: item.product_id ?? item.productId,
    qty: toNumber(item.qty ?? item.quantity),
  }))
  const { error } = await (supabase as any).rpc("create_purchase_return", {
    p_ref: String(payload.ref ?? `PR-${Date.now()}`),
    p_receipt_ref: String(payload.receipt_ref ?? payload.receiptRef ?? ""),
    p_items: items,
    p_reason: payload.reason ?? null,
    p_created_by: payload.created_by ?? payload.createdBy ?? null,
  })
  return { error }
}

export async function reversePurchaseReturn(ref: string, { isDemo }: Ctx) {
  if (isDemo) return { error: null }
  const { error } = await (supabase as any).rpc("reverse_purchase_return", { p_ref: ref, p_created_by: null })
  return { error }
}

export async function fetchProductPricing(
  {
    productId,
    supplierId,
    customerId,
    warehouseId,
    qty = 1,
  }: {
    productId: string
    supplierId?: string
    customerId?: string
    warehouseId?: string
    qty?: number
  },
  { isDemo, orgId }: Ctx,
) {
  if (isDemo) {
    const product = (mock.products as any[]).find(row => String(row.id) === String(productId))
    const imports = (mock.importRecords as any[])
      .filter(row => String(row.product_id) === String(productId))
      .filter(row => !supplierId || String(row.supplier_id) === String(supplierId))
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
    const latest = imports[0]
    const previous = imports[1]
    const latestCustomerQuotation = (mock.quotations as any[])
      .filter(row => !customerId || String(row.customer_id) === String(customerId))
      .filter(row => (row.items ?? []).some((item: any) => String(item.product_id) === String(productId)))
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())[0]
    const latestCustomerItem = latestCustomerQuotation?.items?.find((item: any) => String(item.product_id) === String(productId))
    const referenceCost = toNumber(latest?.cost_price ?? product?.cost)
    return {
      data: {
        product_id: productId,
        product_name: product?.name ?? latest?.product_name ?? "",
        sku: product?.sku ?? "",
        unit: product?.unit ?? latest?.unit ?? null,
        list_price: toNumber(product?.price),
        costing_method: "FIFO",
        available_qty: toNumber(product?.qty),
        average_cost: referenceCost,
        estimated_cost: referenceCost,
        reference_cost: referenceCost,
        suggested_price: toNumber(product?.price) || Math.round(referenceCost * 1.2),
        latest_cost: latest ? toNumber(latest.cost_price) : null,
        previous_cost: previous ? toNumber(previous.cost_price) : null,
        cost_change_pct: previous && toNumber(previous.cost_price) > 0
          ? (toNumber(latest.cost_price) - toNumber(previous.cost_price)) * 100 / toNumber(previous.cost_price)
          : null,
        receipt_ref: latest?.receipt_id ?? null,
        receipt_date: latest?.date ?? null,
        supplier_name: latest?.supplier_name ?? null,
        receipt_qty: latest ? toNumber(latest.quantity) : null,
        receipt_unit: latest?.unit ?? null,
        batch_number: latest?.batch_number ?? null,
        manufacture_date: latest?.manufacture_date ?? null,
        expiry_date: latest?.expiry_date ?? null,
        quotation_source_ref: latest?.quotation_id ?? null,
        latest_customer_price: latestCustomerItem ? toNumber(latestCustomerItem.selling_price) : null,
        latest_customer_quotation_id: latestCustomerQuotation?.id ?? null,
        latest_customer_quotation_date: latestCustomerQuotation?.date ?? null,
      } as ProductPricing,
      error: null,
    }
  }
  if (!orgId || !productId) return { data: null, error: null }
  const { data, error } = await (supabase as any).rpc("get_product_pricing", {
    p_product_id: productId,
    p_supplier_id: supplierId || null,
    p_customer_id: customerId || null,
    p_warehouse_id: warehouseId || null,
    p_qty: Math.max(toNumber(qty, 1), 0.01),
  })
  return { data: data as ProductPricing | null, error }
}

export async function fetchLatestImport(productId: string, { isDemo, orgId }: Ctx, supplierId?: string) {
  if (isDemo) {
    const rows = (mock.importRecords as any[])
      .filter(row => String(row.product_id) === String(productId))
      .filter(row => !supplierId || String(row.supplier_id) === String(supplierId))
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
    return { data: rows[0] ?? null, error: null }
  }
  if (!orgId || !productId) return { data: null, error: null }
  const pricingResult = await fetchProductPricing({ productId, supplierId }, { isDemo, orgId })
  const pricing = pricingResult.data
  if (!pricing?.receipt_ref) return { data: null, error: pricingResult.error }
  return {
    data: {
      receipt_id: pricing.receipt_ref,
      product_id: pricing.product_id,
      product_name: pricing.product_name,
      supplier_name: pricing.supplier_name ?? "",
      cost_price: toNumber(pricing.latest_cost),
      previous_cost: pricing.previous_cost,
      cost_change_pct: pricing.cost_change_pct,
      average_cost: pricing.average_cost,
      estimated_cost: pricing.estimated_cost,
      costing_method: pricing.costing_method,
      available_qty: pricing.available_qty,
      unit: pricing.receipt_unit ?? pricing.unit ?? "",
      quantity: toNumber(pricing.receipt_qty),
      date: pricing.receipt_date,
      quotation_id: pricing.quotation_source_ref ?? "",
      batch_number: pricing.batch_number,
      manufacture_date: pricing.manufacture_date,
      expiry_date: pricing.expiry_date,
    },
    error: pricingResult.error,
  }
}

export async function receiveGoodsReceipt(payload: { sourceRef: string; receiptRef?: string; warehouseId?: string; warehouseName: string; items: any[] }, { isDemo, orgId }: Ctx) {
  const receiptRef = payload.receiptRef ?? `GR-${payload.sourceRef}`
  if (!payload.warehouseId || !payload.warehouseName.trim()) return { error: new Error("Receiving warehouse is required") }
  if (isDemo) {
    if (demoGoodsReceipts.some((row: any) => row.ref === receiptRef)) return { error: new Error("Goods receipt already exists") }
    const receipt = demoUpsert(demoGoodsReceipts, { ref: receiptRef, po_ref: payload.sourceRef, warehouse_id: payload.warehouseId, warehouse_name: payload.warehouseName, supplier_name: payload.items[0]?.supplier_name ?? "", items: payload.items.length, status: "Completed" })
    const purchaseOrder = (mock.purchaseOrders as any[]).find(row => String(row.ref ?? row.id) === String(payload.sourceRef))
    for (const item of payload.items) {
      const product = mock.products.find((row: any) => row.id === item.product_id || row.sku === item.sku || row.id.replace(/^P0/, "P-") === item.product_id)
      if (product) {
        product.qty = Number(product.qty ?? 0) + Number(item.qty ?? 0)
        demoUpsert(demoGoodsReceiptItems, { receipt_id: receipt.id, product_id: product.id, product_name: product.name, sku: product.sku, qty: Number(item.qty ?? 0), unit_cost: Number(item.cost_price ?? item.unit_cost ?? product.cost ?? 0), unit: item.sell_unit ?? item.unit ?? product.unit, supplier_id: item.supplier_id ?? null, supplier_name: item.supplier_name ?? null, batch_number: item.batch_number ?? null, manufacture_date: item.manufacture_date ?? null, expiry_date: item.expiry_date ?? null })
        demoUpsert(demoInventoryLedger, { ref: receiptRef, movement_type: "RECEIPT", product_id: product.id, product_name: product.name, sku: product.sku, warehouse_id: payload.warehouseId, warehouse_name: payload.warehouseName, qty_in: Number(item.qty ?? 0), qty_out: 0, unit_cost: Number(item.cost_price ?? item.unit_cost ?? product.cost ?? 0), batch_number: item.batch_number ?? null, manufacture_date: item.manufacture_date ?? null, expiry_date: item.expiry_date ?? null })
        if (purchaseOrder?.quotation_id) {
          const quotation = (mock.quotations as any[]).find(row => String(row.id) === String(purchaseOrder.quotation_id))
          const orderItem = (purchaseOrder.items ?? []).find((row: any) => String(row.product_id) === String(product.id))
          if (orderItem) {
            orderItem.received_qty = toNumber(orderItem.received_qty) + Number(item.qty ?? 0)
            orderItem.remaining_qty = Math.max(0, toNumber(orderItem.qty) - orderItem.received_qty)
          }
          const allocation = quotation?.allocations?.find((row: any) =>
            row.source_type === "NEW_STOCK" && String(row.product_id) === String(product.id)
              && String(row.supplier_id) === String(purchaseOrder.supplier_id),
          )
          if (allocation) {
            allocation.received_qty = toNumber(allocation.received_qty) + Number(item.qty ?? 0)
            ;(product as any).reserved = toNumber((product as any).reserved) + Number(item.qty ?? 0)
            allocation.reservation_status = "ACTIVE"
          }
        }
      }
    }
    if (purchaseOrder) {
      const hasRemaining = (purchaseOrder.items ?? []).some((item: any) => toNumber(item.remaining_qty) > 0)
      purchaseOrder.status = hasRemaining ? "Receiving" : "Completed"
      const quotation = (mock.quotations as any[]).find(row => String(row.id) === String(purchaseOrder.quotation_id))
      const linkedOrders = (mock.purchaseOrders as any[]).filter(row => String(row.quotation_id) === String(purchaseOrder.quotation_id))
      if (quotation && linkedOrders.length > 0 && linkedOrders.every(row => row.status === "Completed")
        && (quotation.allocations ?? []).every((allocation: any) =>
          allocation.source_type !== "NEW_STOCK" || toNumber(allocation.received_qty) >= toNumber(allocation.qty),
        )) quotation.status = "Awaiting Delivery"
    }
    return { error: null }
  }
  const rpcItems = payload.items.map(item => ({
    product_id: item.product_id ?? null,
    product_name: item.product_name ?? "",
    sku: item.sku ?? "",
    qty: Number(item.qty ?? 0),
    unit_cost: Number(item.cost_price ?? item.unit_cost ?? 0),
    unit: item.sell_unit ?? item.unit ?? null,
    supplier_id: item.supplier_id ?? null,
    supplier_name: item.supplier_name ?? null,
    batch_number: item.batch_number ?? null,
    manufacture_date: item.manufacture_date || null,
    expiry_date: item.expiry_date || null,
  }))
  const { error } = await (supabase as any).rpc("receive_goods_receipt", {
    p_ref: receiptRef,
    p_po_ref: payload.sourceRef,
    p_warehouse_id: payload.warehouseId ?? null,
    p_warehouse_name: payload.warehouseName,
    p_supplier_name: payload.items[0]?.supplier_name ?? "Unknown Supplier",
    p_items: rpcItems,
  })
  return { error }
}

export async function fetchCashBook({ isDemo, orgId }: Ctx) {
  if (isDemo) return { data: [], error: null }
  const { data, error } = await safeSelect("cash_book", "*", query => orgId ? query.eq("org_id", orgId).order("created_at", { ascending: true }) : query)
  let balance = 0
  const rows = (data as any[] ?? []).map(row => {
    balance += String(row.type).toLowerCase() === "receipt" ? toNumber(row.amount) : -toNumber(row.amount)
    return { ...row, balance }
  })
  return { data: rows.reverse(), error }
}

export async function fetchFinanceTransactions({ isDemo, orgId }: Ctx) {
  if (isDemo) return { data: [], error: null }
  const { data, error } = await safeSelect("finance_transactions", "*", query => orgId ? query.eq("org_id", orgId).order("created_at", { ascending: false }) : query)
  return { data: data as any[] ?? [], error }
}

export async function fetchAuditEvents({ isDemo, orgId }: Ctx) {
  if (isDemo) return { data: [], error: null }
  const { data, error } = await safeSelect("audit_events", "*", query => orgId ? query.eq("org_id", orgId).order("created_at", { ascending: false }) : query)
  const actors = await relatedNames("profiles", data.map(row => row.actor_id).filter(Boolean), orgId)
  return { data: data.map(row => ({
    ...row, actor_name: displayLabel(actors.get(row.actor_id)?.full_name, actors.get(row.actor_id)?.email),
  })), error }
}

export async function recordFinanceTransaction(payload: Record<string, any>, { isDemo }: Ctx) {
  if (isDemo) return { error: null }
  const { error } = await (supabase as any).rpc("record_finance_transaction", {
    p_ref: String(payload.ref ?? payload.doc_no ?? `FIN-${Date.now()}`),
    p_transaction_type: payload.transaction_type,
    p_source_ref: payload.source_ref ?? payload.sourceRef ?? null,
    p_customer_id: payload.customer_id ?? null,
    p_customer_name: payload.customer_name ?? payload.customer ?? null,
    p_supplier_id: payload.supplier_id ?? null,
    p_supplier_name: payload.supplier_name ?? payload.supplier ?? null,
    p_amount: Number(payload.amount ?? 0),
    p_method: payload.method ?? "Cash",
    p_description: payload.description ?? null,
    p_created_by: payload.created_by ?? payload.createdBy ?? "system",
  })
  return { error }
}

function referenceRecordTime(record: QuotationReferenceRecord) {
  return new Date(record.referenceDate ?? 0).getTime()
}

function quotationDateToken(value: unknown) {
  const dateKey = formatDateKeyUtc7(value as string | Date | undefined)
  const [year, month, day] = dateKey.split("-")
  return `${day}${month}${year}`
}

function nextDemoQuotationLabel(dateValue: unknown, excludeId?: unknown) {
  const prefix = `H2T-${quotationDateToken(dateValue)}-`
  const maxSequence = (mock.quotations as any[]).reduce((maximum, quotation) => {
    if (excludeId != null && String(quotation.id) === String(excludeId)) return maximum
    const label = String(quotation.quotation_number ?? "")
    if (!label.startsWith(prefix)) return maximum
    const sequence = Number(label.slice(prefix.length))
    return Number.isInteger(sequence) ? Math.max(maximum, sequence) : maximum
  }, 0)
  return `${prefix}${maxSequence + 1}`
}

export async function fetchQuotationReference(
  {
    categoryId,
    customerId,
    limit = 5,
    excludeQuotationId,
  }: { categoryId: string; customerId?: string; limit?: number; excludeQuotationId?: string },
  { isDemo, orgId }: Ctx,
): Promise<{ data: QuotationReferenceContext | null; error: any }> {
  if (!categoryId) {
    return {
      data: { primary: null, matchType: "NONE", sameCustomer: [], recentSales: [], recentImports: [], sameCustomerTotal: 0, recentSalesTotal: 0, recentImportsTotal: 0, categoryDefault: null } as QuotationReferenceContext,
      error: null,
    }
  }
  if (isDemo) {
    const productResult = await fetchProducts({ isDemo: true, orgId })
    const products = (productResult.data ?? []) as any[]
    const productById = new Map(products.map(product => [normalizeDemoId(product.id), product]))
    const quotationsResult = await fetchQuotations({ isDemo: true, orgId })
    const validStatuses = new Set(["sent", "accepted", "converted", "awaiting delivery", "delivered"])
    const allRecentSales = ((quotationsResult.data ?? []) as any[]).flatMap(quotation => {
      if (!validStatuses.has(String(quotation.status).toLowerCase())) return []
      if (excludeQuotationId && String(quotation.id) === String(excludeQuotationId)) return []
      return (quotation.items ?? []).flatMap((item: any) => {
        const product = productById.get(normalizeDemoId(item.product_id))
        const itemCategoryId = item.category_id ?? product?.category_id
        if (String(itemCategoryId) !== String(categoryId)) return []
        const latestImport = (mock.importRecords as any[])
          .filter(row => normalizeDemoId(row.product_id) === normalizeDemoId(product?.id))
          .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())[0]
        const importPrice = toNumber(item.cost_price ?? latestImport?.cost_price ?? product?.cost)
        const salePrice = toNumber(item.selling_price ?? item.unit_price)
        return [{
          referenceType: "SALE" as const,
          quotationItemId: String(item.id),
          quotationId: String(quotation.id),
          quotationLabel: displayLabel(quotation.quotation_number),
          quotationStatus: quotation.status,
          productId: product?.id ?? null,
          productName: product?.name ?? item.product_name ?? item.name ?? item.category_name,
          sku: product?.sku ?? null,
          categoryId: itemCategoryId,
          categoryName: item.category_name ?? product?.category,
          customerId: quotation.customer_id,
          customerName: quotation.customer_name,
          quantity: toNumber(item.qty ?? item.quantity),
          salePrice,
          importPrice,
          vatPct: toNumber(item.vat_pct ?? quotation.tax_pct),
          marginPct: importPrice > 0 ? (salePrice - importPrice) * 100 / importPrice : null,
          referenceDate: quotation.date,
          warehouseId: quotation.warehouse_id ?? null,
          warehouseName: quotation.warehouse_name ?? null,
          salesperson: quotation.created_by ?? null,
          supplierId: latestImport?.supplier_id ?? null,
          supplierName: latestImport?.supplier_name ?? null,
          receiptId: latestImport?.receipt_id ?? null,
          receiptRef: latestImport?.receipt_id ?? null,
        } satisfies QuotationReferenceRecord]
      })
    }).sort((a, b) => {
      const priorityA = ["accepted", "converted", "awaiting delivery", "delivered"].includes(String(a.quotationStatus).toLowerCase()) ? 0 : 1
      const priorityB = ["accepted", "converted", "awaiting delivery", "delivered"].includes(String(b.quotationStatus).toLowerCase()) ? 0 : 1
      return priorityA - priorityB || referenceRecordTime(b) - referenceRecordTime(a)
    })
    const allSameCustomer = allRecentSales.filter(record =>
      customerId && normalizeDemoId(record.customerId) === normalizeDemoId(customerId),
    )
    const allRecentImports = (mock.importRecords as any[]).flatMap(row => {
      const product = productById.get(normalizeDemoId(row.product_id))
      if (String(product?.category_id) !== String(categoryId)) return []
      return [{
        referenceType: "IMPORT" as const,
        receiptItemId: String(row.id),
        receiptId: String(row.receipt_id),
        receiptRef: String(row.receipt_id),
        productId: product?.id ?? row.product_id,
        productName: product?.name ?? row.product_name,
        sku: product?.sku ?? null,
        categoryId,
        categoryName: product?.category ?? null,
        supplierId: row.supplier_id ?? null,
        supplierName: row.supplier_name ?? null,
        quantity: toNumber(row.quantity),
        importPrice: toNumber(row.cost_price),
        importUnit: row.unit ?? null,
        referenceDate: row.date,
        warehouseId: row.warehouse_id ?? null,
        warehouseName: row.warehouse_name ?? null,
      } satisfies QuotationReferenceRecord]
    }).sort((a, b) => referenceRecordTime(b) - referenceRecordTime(a))
    const pageLimit = Math.max(1, Math.min(limit, 20))
    const sameCustomer = allSameCustomer.slice(0, pageLimit)
    const recentSales = allRecentSales.slice(0, pageLimit)
    const recentImports = allRecentImports.slice(0, pageLimit)
    const category = (mock.categories as any[]).find(row => String(row.id) === String(categoryId))
    const categoryDefault = category ? {
      referenceType: "CATEGORY_DEFAULT" as const,
      categoryId,
      categoryName: category.name_vi ?? category.name_en ?? category.code,
      importUnit: category.default_unit ?? null,
      importPrice: toNumber(category.default_purchase_price),
      salePrice: toNumber(category.default_sale_price),
      vatPct: toNumber(category.default_vat_rate),
      hasVat: normalizeBooleanInput(category.has_vat),
      referenceDate: null,
    } satisfies QuotationReferenceRecord : null
    const primary = allSameCustomer[0] ?? allRecentSales[0] ?? categoryDefault
    return {
      data: {
        primary,
        matchType: sameCustomer.length ? "CUSTOMER_AND_CATEGORY"
          : recentSales.length ? "CATEGORY_ONLY"
          : categoryDefault ? "CATEGORY_DEFAULT" : "NONE",
        sameCustomer,
        recentSales,
        recentImports,
        sameCustomerTotal: allSameCustomer.length,
        recentSalesTotal: allRecentSales.length,
        recentImportsTotal: allRecentImports.length,
        categoryDefault,
      } as QuotationReferenceContext,
      error: productResult.error ?? quotationsResult.error,
    }
  }
  if (!orgId) return { data: null, error: new Error("Authenticated organization is required") }
  const pageLimit = Math.max(1, Math.min(limit, 20))
  const [baseResult, sameResult, recentResult, importResult] = await Promise.all([
    (supabase as any).rpc("get_quotation_reference_v2", {
      p_category_id: categoryId,
      p_customer_id: customerId || null,
      p_limit: 1,
    }),
    fetchQuotationReferencePage({ categoryId, customerId, section: "sameCustomer", limit: pageLimit, offset: 0, excludeQuotationId }, { isDemo: false, orgId }),
    fetchQuotationReferencePage({ categoryId, customerId, section: "recentSales", limit: pageLimit, offset: 0, excludeQuotationId }, { isDemo: false, orgId }),
    fetchQuotationReferencePage({ categoryId, customerId, section: "recentImports", limit: pageLimit, offset: 0, excludeQuotationId }, { isDemo: false, orgId }),
  ])
  const error = baseResult.error ?? sameResult.error ?? recentResult.error ?? importResult.error
  if (error) return { data: null, error }
  const base = (baseResult.data ?? {}) as Partial<QuotationReferenceContext>
  const sameCustomer = sameResult.data?.items ?? []
  const recentSales = recentResult.data?.items ?? []
  const recentImports = importResult.data?.items ?? []
  const categoryDefault = base.categoryDefault ?? null
  return { data: {
    primary: sameCustomer[0] ?? recentSales[0] ?? categoryDefault,
    matchType: sameCustomer.length ? "CUSTOMER_AND_CATEGORY"
      : recentSales.length ? "CATEGORY_ONLY"
      : categoryDefault ? "CATEGORY_DEFAULT" : "NONE",
    sameCustomer,
    recentSales,
    recentImports,
    sameCustomerTotal: sameResult.data?.total ?? sameCustomer.length,
    recentSalesTotal: recentResult.data?.total ?? recentSales.length,
    recentImportsTotal: importResult.data?.total ?? recentImports.length,
    categoryDefault,
  } satisfies QuotationReferenceContext, error: null }
}

export async function fetchQuotationReferencePage(
  {
    categoryId,
    customerId,
    section,
    limit = 5,
    offset = 0,
    excludeQuotationId,
  }: {
    categoryId: string
    customerId?: string
    section: QuotationReferenceSection
    limit?: number
    offset?: number
    excludeQuotationId?: string
  },
  { isDemo, orgId }: Ctx,
): Promise<{ data: QuotationReferencePage | null; error: any }> {
  const pageLimit = Math.max(1, Math.min(limit, 20))
  if (isDemo) {
    const result = await fetchQuotationReference({
      categoryId,
      customerId,
      limit: 20,
      excludeQuotationId,
    }, { isDemo: true, orgId })
    if (result.error || !result.data) return { data: null, error: result.error }
    const allItems = section === "sameCustomer" ? result.data.sameCustomer
      : section === "recentSales" ? result.data.recentSales : result.data.recentImports
    const total = section === "sameCustomer" ? result.data.sameCustomerTotal
      : section === "recentSales" ? result.data.recentSalesTotal : result.data.recentImportsTotal
    const items = allItems.slice(offset, offset + pageLimit)
    return { data: { items, total, limit: pageLimit, offset, hasMore: offset + items.length < total } satisfies QuotationReferencePage, error: null }
  }
  if (!orgId) return { data: null, error: new Error("Authenticated organization is required") }
  const sectionName = section === "sameCustomer" ? "SAME_CUSTOMER"
    : section === "recentSales" ? "RECENT_SALES" : "RECENT_IMPORTS"
  const { data, error } = await (supabase as any).rpc("get_quotation_reference_page", {
    p_category_id: categoryId,
    p_customer_id: customerId || null,
    p_section: sectionName,
    p_limit: pageLimit,
    p_offset: Math.max(0, offset),
    p_exclude_quotation_id: excludeQuotationId || null,
  })
  if (error) return { data: null, error }
  const result = (data ?? {}) as any
  const items = (result.items ?? []) as QuotationReferenceRecord[]
  const total = toNumber(result.total, items.length)
  return { data: {
    items,
    total,
    limit: toNumber(result.limit, pageLimit),
    offset: toNumber(result.offset, offset),
    hasMore: Boolean(result.hasMore ?? offset + items.length < total),
  } satisfies QuotationReferencePage, error: null }
}

// --- Quotations ---
export async function fetchQuotations({ isDemo, orgId }: Ctx) {
  if (isDemo) {
    const fallbackSequenceByDate = new Map<string, number>()
    return {
    data: (mock.quotations as any[]).map(quotation => {
      const dateToken = quotationDateToken(quotation.date)
      const nextSequence = (fallbackSequenceByDate.get(dateToken) ?? 0) + 1
      fallbackSequenceByDate.set(dateToken, nextSequence)
      return ({
      ...quotation,
      quotation_number: quotation.quotation_number ?? `H2T-${dateToken}-${nextSequence}`,
      customer_id: quotation.customer_id ?? "",
      customer_name: quotation.customer_name ?? quotation.customer ?? "",
      warehouse_id: quotation.warehouse_id ?? mock.warehouses[0]?.code ?? "",
      warehouse_name: displayLabel(quotation.warehouse_name,
        mock.warehouses.find((w: any) => [w.id, w.code].includes(quotation.warehouse_id ?? mock.warehouses[0]?.code))?.name),
      discount_val: quotation.discount_val ?? quotation.discount_pct ?? 0,
      discount_type: quotation.discount_type ?? "pct",
      status: quotation.status ?? "Draft",
      items: (quotation.items ?? []).map((item: any, index: number) => {
        const product = findDemoProduct(item.product_id ?? item.sku)
        const category = mock.categories.find((row: any) => row.id === item.category_id)
          ?? mock.categories.find((row: any) => [row.code, row.name_vi, row.name_en]
            .some(value => String(value).toLowerCase() === String(product?.category ?? item.category_name ?? "").toLowerCase()))
        const qty = toNumber(item.qty ?? item.quantity, 1)
        const sellingPrice = toNumber(item.selling_price ?? item.unit_price)
        return {
          ...item,
          id: item.id ?? `${quotation.id}-ITEM-${index + 1}`,
          category_id: item.category_id ?? category?.id ?? "",
          category_name: item.category_name ?? category?.name_vi ?? category?.name_en ?? product?.category ?? item.name ?? "",
          product_id: item.category_id ? null : product?.id ?? item.product_id ?? null,
          product_name: item.product_name ?? product?.name ?? item.name ?? "",
          sell_unit: item.sell_unit ?? product?.unit ?? "Piece",
          qty,
          cost_price: toNumber(item.cost_price ?? product?.cost),
          selling_price: sellingPrice,
          vat_pct: toNumber(item.vat_pct ?? quotation.tax_pct),
          total: toNumber(item.total, qty * sellingPrice),
        }
      }),
      allocations: quotation.allocations ?? [],
    })}),
    error: null,
  }
  }
  const { data, error } = await safeSelect("quotations", "*", query => orgId ? query.eq("org_id", orgId).order("date", { ascending: false }) : query)
  const quotationRows = data as any[] ?? []
  const warehouseNames = relatedNames("warehouses", quotationRows.map(row => row.warehouse_id).filter(Boolean), orgId)
  const customerNames = relatedNames("customers", quotationRows.filter(row => !displayLabel(row.customer_name)).map(row => row.customer_id).filter(Boolean), orgId)
  const quotationIds = quotationRows.map(row => row.id).filter(Boolean)
  const [itemsResult, allocationResult, reservationResult] = quotationIds.length
    ? await Promise.all([
        selectRelated("quotation_items", "*", "quotation_id", quotationIds),
        selectRelated("quotation_allocations", "*", "quotation_id", quotationIds),
        selectRelated("inventory_reservations", "quotation_id, quotation_allocation_id, status, qty", "quotation_id", quotationIds),
      ])
    : [
        { data: [], error: null },
        { data: [], error: null },
        { data: [], error: null },
      ]
  const quotationItems = itemsResult.data as any[] ?? []
  const [warehouses, customers, categories, products] = await Promise.all([
    warehouseNames, customerNames,
    relatedNames("categories", quotationItems.filter(row => !displayLabel(row.category_name)).map(row => row.category_id).filter(Boolean), orgId),
    relatedNames("products", allocationResult.data.map(row => row.product_id).filter(Boolean), orgId),
  ])
  const quotationItemIds = quotationItems.map(item => item.id).filter(Boolean)
  const referenceResult = quotationItemIds.length
    ? await selectRelated("quotation_item_references", "quotation_item_id, snapshot", "quotation_item_id", quotationItemIds)
    : { data: [], error: null }
  const referenceByItem = new Map(
    (referenceResult.data as any[] ?? []).map(reference => [reference.quotation_item_id, reference.snapshot]),
  )
  const itemsByQuotation = quotationItems.reduce((groups, item) => {
    ;(groups[item.quotation_id] ??= []).push({
      ...item,
      category_name: displayLabel(item.category_name, categories.get(item.category_id)?.name_vi,
        categories.get(item.category_id)?.name_en, categories.get(item.category_id)?.code, item.product_name),
      reference: referenceByItem.get(item.id) ?? null,
    })
    return groups
  }, {} as Record<string, any[]>)
  const reservationByAllocation = new Map(
    (reservationResult.data as any[] ?? []).map(reservation => [reservation.quotation_allocation_id, reservation]),
  )
  const allocationsByQuotation = (allocationResult.data as any[] ?? []).reduce((groups, allocation) => {
    ;(groups[allocation.quotation_id] ??= []).push({
      ...allocation,
      product_name: displayLabel(products.get(allocation.product_id)?.name, allocation.product_name),
      sku: displayLabel(products.get(allocation.product_id)?.sku, allocation.sku),
      reservation_status: reservationByAllocation.get(allocation.id)?.status ?? null,
    })
    return groups
  }, {} as Record<string, any[]>)
  return {
    data: quotationRows.map((row: any) => ({
      ...row,
      items: itemsByQuotation[row.id] ?? [],
      allocations: allocationsByQuotation[row.id] ?? [],
      quotation_number: displayLabel(row.quotation_number),
      warehouse_name: displayLabel(warehouses.get(row.warehouse_id)?.name, warehouses.get(row.warehouse_id)?.code, row.warehouse_name),
      customer_name: displayLabel(row.customer_name, customers.get(row.customer_id)?.name, customers.get(row.customer_id)?.code, row.customer),
      customer_id: row.customer_id ?? row.customerId ?? "",
      valid_until: row.valid_until ?? row.validUntil ?? "",
      discount_val: row.discount_val ?? row.discount ?? 0,
      total: toNumber(row.total ?? 0),
      status: row.status ?? "Draft",
    })),
    error: error ?? itemsResult.error ?? allocationResult.error ?? reservationResult.error ?? referenceResult.error,
  }
}

export async function fetchDashboardData({ isDemo, orgId }: Ctx) {
  if (isDemo) return { data: null, error: null }
  const [productsResult, salesResult, purchaseResult, receiptResult, ledgerResult, invoiceResult, stockResult] = await Promise.all([
    safeSelect("products", "*", query => orgId ? query.eq("org_id", orgId) : query),
    safeSelect("sales_orders", "*", query => orgId ? query.eq("org_id", orgId) : query),
    safeSelect("purchase_orders", "*", query => orgId ? query.eq("org_id", orgId) : query),
    singleSelect("goods_receipts", "*", query => query.eq("org_id", orgId).neq("source", "dataDemo").order("created_at", { ascending: false }).limit(6)),
    singleSelect("inventory_ledger", "*", query => query.eq("org_id", orgId).neq("source", "dataDemo").order("created_at", { ascending: false }).limit(6)),
    safeSelect("invoices", "*", query => orgId ? query.eq("org_id", orgId) : query),
    fetchInventoryBalance({ isDemo, orgId }),
  ])
  const sourceError = [productsResult, salesResult, purchaseResult, receiptResult, ledgerResult, invoiceResult, stockResult].find(result => result.error)?.error
  if (sourceError) return { data: null, error: sourceError }
  const products = productsResult.data as any[]
  const sales = salesResult.data as any[]
  const purchases = purchaseResult.data as any[]
  const receipts = receiptResult.data as any[]
  const ledger = ledgerResult.data as any[]
  const invoices = (invoiceResult.data as any[]).filter(activeDocument)
  const stock = stockResult.data as any[]
  const ledgerQtyByProduct = stock.reduce<Record<string, number>>((totals, row) => {
    if (row.product_id) totals[row.product_id] = (totals[row.product_id] ?? 0) + toNumber(row.qty)
    return totals
  }, {})
  const receiptIds = receipts.map(row => row.id).filter(Boolean)
  const receiptItemsResult = receiptIds.length
    ? await selectRelated("goods_receipt_items", "*", "receipt_id", receiptIds)
    : { data: [], error: null }
  const receiptItemsByReceipt = (receiptItemsResult.data as any[] ?? []).reduce((groups, item) => {
    ;(groups[item.receipt_id] ??= []).push(item)
    return groups
  }, {} as Record<string, any[]>)
  const today = formatDateKeyUtc7()
  const activeSales = sales.filter(row => !["cancelled", "rejected"].includes(String(row.status).toLowerCase()))
  const activePurchases = purchases.filter(activeDocument)
  const todaySales = activeSales.filter(row => formatDateKeyUtc7(row.date ?? row.created_at) === today)
  const todayInvoices = invoices.filter(row => formatDateKeyUtc7(row.created_at) === today && String(row.status).toLowerCase() !== "cancelled")
  const todayPurchases = activePurchases.filter(row => formatDateKeyUtc7(row.date ?? row.created_at) === today)
  const receivable = invoices.reduce((sum, row) => sum + toNumber(row.outstanding_amount ?? Math.max(0, toNumber(row.total) - toNumber(row.paid_amount))), 0)
  const payable = activePurchases.reduce((sum, row) => sum + toNumber(row.outstanding_amount ?? Math.max(0, toNumber(row.total) - toNumber(row.paid_amount))), 0)
  const productCategory = new Map(products.map(product => [String(product.id), product.category || "Other"]))
  const categoryTotals = stock.reduce<Record<string, number>>((groups, layer) => {
    const name = productCategory.get(String(layer.product_id)) || "Other"
    groups[name] = (groups[name] || 0) + toNumber(layer.value)
    return groups
  }, {})
  const inventoryValue = Object.values(categoryTotals).reduce<number>((sum, value) => sum + value, 0)
  const categoryColors = ["#2563eb", "#059669", "#d97706", "#dc2626", "#64748b", "#0f766e"]
  const categoryData = Object.entries(categoryTotals).map(([name, value], index) => ({ name, value, fill: categoryColors[index % categoryColors.length] }))
  const currentYear = Number(today.slice(0, 4))
  const monthTotals = Array.from({ length: 12 }, (_, index) => ({ date: new Date(currentYear, index, 1).toLocaleString("en", { month: "short" }), revenue: 0, purchase: 0, sales: 0 }))
  for (const row of activeSales) {
    const dateKey = formatDateKeyUtc7(row.date ?? row.created_at)
    const month = Number(dateKey.slice(5, 7)) - 1
    if (Number(dateKey.slice(0, 4)) === currentYear && month >= 0 && month < 12) monthTotals[month].sales += toNumber(row.total)
  }
  for (const row of invoices) {
    const dateKey = formatDateKeyUtc7(row.created_at)
    const month = Number(dateKey.slice(5, 7)) - 1
    if (Number(dateKey.slice(0, 4)) === currentYear && month >= 0 && month < 12 && String(row.status).toLowerCase() !== "cancelled") monthTotals[month].revenue += toNumber(row.total)
  }
  for (const row of activePurchases) {
    const dateKey = formatDateKeyUtc7(row.date ?? row.created_at)
    const month = Number(dateKey.slice(5, 7)) - 1
    if (Number(dateKey.slice(0, 4)) === currentYear && month >= 0 && month < 12) monthTotals[month].purchase += toNumber(row.total)
  }
  const activityRows = [
    ...receipts.map(row => {
      const items = receiptItemsByReceipt[row.id] ?? []
      const itemSummaryVi = items.length
        ? items.slice(0, 2).map((item: any) => `${item.product_name} × ${toNumber(item.qty)}`).join(", ")
        : `${toNumber(row.items)} mặt hàng`
      const itemSummaryEn = items.length
        ? items.slice(0, 2).map((item: any) => `${item.product_name} × ${toNumber(item.qty)}`).join(", ")
        : `${toNumber(row.items)} items`
      const extraVi = items.length > 2 ? ` và ${items.length - 2} mặt hàng khác` : ""
      const extraEn = items.length > 2 ? ` and ${items.length - 2} more` : ""
      const reference = displayLabel(row.ref, row.code) || "—"
      const warehouse = row.warehouse_name || "warehouse"
      return {
        type: "purchase",
        text: `Goods receipt ${reference} completed: ${itemSummaryEn}${extraEn} at ${warehouse}`,
        textEn: `Goods receipt ${reference} completed: ${itemSummaryEn}${extraEn} at ${warehouse}`,
        textVi: `Phiếu nhập kho ${reference} đã hoàn tất: ${itemSummaryVi}${extraVi} tại ${row.warehouse_name || "kho"}`,
        time: row.created_at,
        user: row.created_by || "System",
      }
    }),
    ...activePurchases.map(row => ({ type: "purchase", text: `Purchase order ${displayLabel(row.ref, row.code) || "—"} created`, textEn: `Purchase order ${displayLabel(row.ref, row.code) || "—"} created`, textVi: `Đơn mua hàng ${displayLabel(row.ref, row.code) || "—"} đã được tạo`, time: row.created_at || row.date, user: row.created_by || "System" })),
    ...activeSales.map(row => ({ type: "sales", text: `Sales order ${displayLabel(row.ref, row.code) || "—"} created`, textEn: `Sales order ${displayLabel(row.ref, row.code) || "—"} created`, textVi: `Đơn bán hàng ${displayLabel(row.ref, row.code) || "—"} đã được tạo`, time: row.created_at || row.date, user: row.created_by || "System" })),
    ...ledger.map(row => {
      const movementType = String(row.movement_type || "Inventory").toUpperCase()
      const movementVi: Record<string, string> = {
        OPENING_BALANCE: "Tồn đầu kỳ",
        RECEIPT: "Nhập kho",
        SALE: "Xuất bán",
        RETURN_IN: "Hàng trả nhập lại",
        RETURN_OUT: "Trả hàng nhà cung cấp",
        ADJUSTMENT_IN: "Điều chỉnh tăng",
        ADJUSTMENT_OUT: "Điều chỉnh giảm",
        TRANSFER_IN: "Nhập chuyển kho",
        TRANSFER_OUT: "Xuất chuyển kho",
      }
      const product = row.product_name || row.sku
      const quantity = toNumber(row.qty_in) - toNumber(row.qty_out)
      return {
        type: "inventory",
        text: `${row.movement_type || "Inventory"}: ${product} (${quantity})`,
        textEn: `${row.movement_type || "Inventory"}: ${product} (${quantity})`,
        textVi: `${movementVi[movementType] || "Biến động tồn kho"}: ${product} (${quantity})`,
        time: row.created_at,
        user: row.created_by || "System",
      }
    }),
  ].sort((a, b) => new Date(b.time || 0).getTime() - new Date(a.time || 0).getTime()).slice(0, 6)
  const lowStock = products.filter(row => toNumber(ledgerQtyByProduct[row.id] ?? row.qty) <= toNumber(row.min_qty ?? row.min_stock ?? 0)).map(row => ({ sku: row.sku, name: row.name, qty: toNumber(ledgerQtyByProduct[row.id] ?? row.qty), min: toNumber(row.min_qty ?? row.min_stock ?? 0), warehouse: "All warehouses" }))
  return { data: {
    kpis: [
      { label: "Doanh thu hôm nay", value: `₫${formatVnd(todayInvoices.reduce((sum, row) => sum + toNumber(row.total), 0))}`, change: "", trend: "up", sub: "theo hóa đơn" },
      { label: "Đơn bán hôm nay", value: String(todaySales.length), change: "", trend: "up", sub: "đơn bán hàng" },
      { label: "Mua hàng hôm nay", value: `₫${formatVnd(todayPurchases.reduce((sum, row) => sum + toNumber(row.total), 0))}`, change: "", trend: "up", sub: "theo dữ liệu thật" },
      { label: "Giá trị tồn kho", value: `₫${formatVnd(inventoryValue)}`, change: "", trend: "up", sub: "tổng giá trị kho" },
      { label: "Phải thu", value: `₫${formatVnd(receivable)}`, change: "", trend: "up", sub: "còn phải thu" },
      { label: "Phải trả", value: `₫${formatVnd(payable)}`, change: "", trend: "up", sub: "còn phải trả" },
    ],
    revenueData: monthTotals.map(row => ({ ...row, revenue: row.revenue / 1000000, purchase: row.purchase / 1000000, sales: row.sales / 1000000 })),
    inventoryDonutData: categoryData.length ? categoryData.map(row => ({ ...row, value: inventoryValue ? Math.round(Number(row.value) / inventoryValue * 100) : 0 })) : [],
    lowStockItems: lowStock,
    recentActivities: activityRows,
    year: currentYear,
  }, error: receiptItemsResult.error }
}

export async function upsertQuotation(payload: Record<string, unknown>, { isDemo, orgId }: Ctx) {
  if (isDemo) {
    const existingVersion = payload.id
      ? toNumber((mock.quotations as any[]).find(item => String(item.id) === String(payload.id))?.version)
      : 0
    const row = demoUpsert(mock.quotations, payload as Record<string, any>) as any
    if (Array.isArray(payload.items)) row.items = payload.items
    row.version = existingVersion + 1
    row.quotation_number ||= nextDemoQuotationLabel(row.date || formatDateKeyUtc7(), row.id)
    row.title ||= defaultQuotationSettings.defaultTitle
    return { error: null }
  }
  const source = payload as Record<string, any>
  if (!orgId) return { error: new Error("Authenticated organization is required") }
  if (source.id && !Object.prototype.hasOwnProperty.call(source, "items")) {
    const { error } = await (supabase as any).rpc("set_quotation_status", {
      p_id: source.id,
      p_status: source.status,
    })
    return { error }
  }
  const items = (Array.isArray(source.items) ? source.items : []).map((item: Record<string, any>) => ({
      category_id: item.category_id ?? null,
      category_name: item.category_name ?? item.categoryName ?? "",
      product_id: item.product_id ?? null,
      product_name: item.product_name ?? item.productName ?? "",
      supplier_id: item.supplier_id ?? null,
      supplier_name: item.supplier_name ?? item.supplierName ?? null,
      import_unit: item.import_unit ?? null,
      sell_unit: item.sell_unit ?? null,
      qty: item.qty ?? 1,
      cost_price: item.cost_price ?? 0,
      profit_pct: item.profit_pct ?? 0,
      selling_price: item.selling_price ?? 0,
      vat_pct: item.vat_pct ?? 0,
      total: item.total ?? 0,
      offered_description: item.offered_description ?? item.offeredDescription ?? item.category_name ?? "",
      specification_brand: item.specification_brand ?? item.specificationBrand ?? null,
      has_vat: item.has_vat ?? Number(item.vat_pct ?? 0) > 0,
      note: item.note ?? null,
      reference: item.reference ?? null,
  }))
  const { error } = await (supabase as any).rpc("save_quotation_v2", {
    p_id: source.id ?? null,
    p_customer_id: source.customer_id ?? null,
    p_customer_name: source.customer_name ?? source.customer ?? source.customerName ?? "",
    p_warehouse_id: source.warehouse_id ?? null,
    p_date: source.date ?? null,
    p_valid_until: source.valid_until || null,
    p_status: source.status ?? "Draft",
    p_discount_val: Number(source.discount_val ?? 0),
    p_discount_type: source.discount_type ?? "pct",
    p_notes: source.notes ?? null,
    p_items: items,
    p_created_by: source.created_by ?? null,
    p_metadata: {
      expectedVersion: source.version ?? null,
      quotationNumber: source.quotation_number ?? null,
      title: source.title ?? null,
      project: source.project ?? null,
      salespersonPhone: source.salesperson_phone ?? null,
      paymentTerms: source.payment_terms ?? null,
      deliveryTerms: source.delivery_terms ?? null,
      footerNotes: source.footer_notes ?? null,
      includeShipping: source.include_shipping ?? true,
      templateVersionId: source.template_version_id ?? null,
    },
  })
  return { error }
}

export async function fetchQuotationAllocationContext(
  quotationId: string,
  { isDemo, orgId }: Ctx,
) {
  if (isDemo) {
    const quotation = (mock.quotations as any[]).find(row => String(row.id) === String(quotationId))
    if (!quotation) return { data: null, error: new Error("Quotation was not found") }
    const products = (await fetchProducts({ isDemo, orgId })).data as any[]
    const items = (quotation.items ?? []).map((item: any, index: number) => {
      const product = products.find(row => normalizeDemoId(row.id) === normalizeDemoId(item.product_id))
      const category = mock.categories.find((row: any) => row.id === item.category_id)
        ?? mock.categories.find((row: any) => [row.code, row.name_vi, row.name_en]
          .some(value => String(value).toLowerCase() === String(product?.category ?? item.category_name ?? "").toLowerCase()))
      return {
        id: item.id ?? `${quotation.id}-ITEM-${index + 1}`,
        category_id: item.category_id ?? category?.id ?? "",
        category_name: item.category_name ?? category?.name_vi ?? category?.name_en ?? product?.category ?? "",
        qty: toNumber(item.qty ?? item.quantity, 1),
        sell_unit: item.sell_unit ?? product?.unit ?? "Piece",
        selling_price: toNumber(item.selling_price ?? item.unit_price),
        vat_pct: toNumber(item.vat_pct),
      }
    })
    return {
      data: {
        quotation: {
          id: quotation.id,
          status: quotation.status,
          customer_id: quotation.customer_id,
          customer_name: quotation.customer_name,
          warehouse_id: quotation.warehouse_id ?? "DEMO-WAREHOUSE",
          warehouse_name: quotation.warehouse_name ?? "Demo Warehouse",
          total: toNumber(quotation.total),
        },
        items,
        products: products.map(product => ({
          id: product.id,
          category_id: product.category_id,
          sku: product.sku,
          name: product.name,
          unit: product.unit,
          price: toNumber(product.price),
          reference_cost: toNumber(product.cost),
          track_batch: Boolean(product.track_batch),
          on_hand: toNumber(product.qty),
          reserved: toNumber(product.reserved),
          available: toNumber(product.available ?? product.qty),
          average_cost: toNumber(product.average_cost ?? product.cost),
        })),
        allocations: quotation.allocations ?? [],
      } as QuotationAllocationContext,
      error: null,
    }
  }
  if (!orgId) return { data: null, error: new Error("Authenticated organization is required") }
  const { data, error } = await (supabase as any).rpc("get_quotation_allocation_context_v2", {
    p_quotation_id: quotationId,
  })
  return { data: data as QuotationAllocationContext | null, error }
}

export async function convertQuotationAllocations(
  quotationId: string,
  allocations: Array<Record<string, any>>,
  { isDemo }: Ctx,
) {
  if (isDemo) {
    const quotation = (mock.quotations as any[]).find(row => String(row.id) === String(quotationId))
    if (quotation) {
      const purchaseOrdersBySupplier = new Map<string, any>()
      const normalizedAllocations = allocations.map((allocation, index) => {
        let product = findDemoProduct(allocation.product_id)
        if (!product && allocation.new_product) {
          const category = mock.categories.find((row: any) => row.id === allocation.category_id)
          product = {
            id: `P-DEMO-${Date.now()}-${index}`,
            sku: allocation.new_product.sku,
            barcode: allocation.new_product.barcode ?? "",
            name: allocation.new_product.name,
            category_id: allocation.category_id,
            category: category?.name_en ?? category?.code ?? "",
            brand: allocation.new_product.brand ?? "",
            unit: allocation.new_product.unit,
            cost: toNumber(allocation.unit_cost),
            price: toNumber(allocation.new_product.price),
            qty: 0,
            status: "Active",
            track_batch: Boolean(allocation.new_product.track_batch),
          }
          ;(mock.products as any[]).push(product)
        }
        if (product && allocation.source_type === "STOCK") {
          product.reserved = toNumber(product.reserved) + toNumber(allocation.qty)
        }
        if (product && allocation.source_type === "NEW_STOCK") {
          const supplierId = String(allocation.supplier_id)
          const supplier = (mock.suppliers as any[]).find(row => String(row.id ?? row.code) === supplierId)
          const purchaseOrder = purchaseOrdersBySupplier.get(supplierId) ?? {
            id: `PO-${quotation.quotation_number ?? quotation.id}-${supplierId.slice(-8)}`,
            ref: `PO-${quotation.quotation_number ?? quotation.id}-${supplierId.slice(-8)}`,
            supplier_id: allocation.supplier_id,
            supplier_name: displayLabel(supplier?.name, supplier?.code),
            warehouse_id: quotation.warehouse_id,
            warehouse_name: quotation.warehouse_name,
            quotation_id: quotation.id,
            status: "Pending Approval",
            total: 0,
            created_by: "Demo user",
            items: [],
          }
          purchaseOrder.items.push({
            id: `POI-DEMO-${Date.now()}-${index}`,
            product_id: product.id,
            product_name: product.name,
            sku: product.sku,
            unit: product.unit,
            qty: toNumber(allocation.qty),
            unit_cost: toNumber(allocation.unit_cost),
            received_qty: 0,
            remaining_qty: toNumber(allocation.qty),
            quotation_allocation_id: `ALLOC-DEMO-${Date.now()}-${index}`,
          })
          purchaseOrder.total += toNumber(allocation.qty) * toNumber(allocation.unit_cost)
          purchaseOrdersBySupplier.set(supplierId, purchaseOrder)
        }
        return {
          ...allocation,
          id: `ALLOC-DEMO-${Date.now()}-${index}`,
          product_id: product?.id ?? allocation.product_id,
          reservation_status: allocation.source_type === "STOCK" ? "ACTIVE" : "PENDING",
          received_qty: allocation.source_type === "STOCK" ? toNumber(allocation.qty) : 0,
        }
      })
      for (const purchaseOrder of purchaseOrdersBySupplier.values()) {
        demoUpsert(mock.purchaseOrders, purchaseOrder)
      }
      quotation.status = purchaseOrdersBySupplier.size ? "Awaiting Procurement" : "Awaiting Delivery"
      quotation.allocations = normalizedAllocations
    }
    return { error: null }
  }
  const { error } = await (supabase as any).rpc("convert_quotation_allocations", {
    p_quotation_id: quotationId,
    p_allocations: allocations,
  })
  return { error }
}

export async function deliverQuotationAllocation(
  quotationId: string,
  ref: string,
  { isDemo }: Ctx,
) {
  if (isDemo) {
    const quotation = (mock.quotations as any[]).find(row => String(row.id) === String(quotationId))
    if (quotation) {
      for (const allocation of quotation.allocations ?? []) {
        const product = findDemoProduct(allocation.product_id)
        if (product) {
          product.qty = toNumber(product.qty) - toNumber(allocation.qty)
          product.reserved = Math.max(0, toNumber(product.reserved) - toNumber(allocation.qty))
        }
        allocation.reservation_status = "CONSUMED"
      }
      quotation.status = "Delivered"
    }
    return { error: null }
  }
  const { error } = await (supabase as any).rpc("deliver_quotation", {
    p_quotation_id: quotationId,
    p_ref: ref,
  })
  return { error }
}

export async function cancelQuotationAllocation(quotationId: string, { isDemo }: Ctx) {
  if (isDemo) {
    const quotation = (mock.quotations as any[]).find(row => String(row.id) === String(quotationId))
    if (quotation) {
      if ((mock.purchaseOrders as any[]).some(po => String(po.quotation_id) === String(quotationId)
        && po.status !== "Completed" && (po.status === "Receiving" || toNumber(po.paid_amount) > 0))) {
        return { error: new Error("PO_SETTLEMENT_REQUIRED") }
      }
      for (const allocation of quotation.allocations ?? []) {
        if (String(allocation.reservation_status).toUpperCase() === "ACTIVE") {
          allocation.reservation_status = "RELEASED"
          const product = findDemoProduct(allocation.product_id)
          if (product) product.reserved = Math.max(0, toNumber(product.reserved) - toNumber(allocation.received_qty ?? allocation.qty))
        }
      }
      for (const purchaseOrder of mock.purchaseOrders as any[]) {
        if (String(purchaseOrder.quotation_id) === String(quotationId)
          && ["Pending Approval", "Approved", "Receiving"].includes(purchaseOrder.status)) {
          purchaseOrder.status = "Cancelled"
        }
      }
      quotation.status = "Cancelled"
    }
    return { error: null }
  }
  const { error } = await (supabase as any).rpc("cancel_quotation_conversion", {
    p_quotation_id: quotationId,
  })
  return { error }
}

export async function deleteQuotation(id: string, { isDemo }: Ctx) {
  if (isDemo) return { error: null }
  const { error } = await (supabase as any).rpc("delete_draft_document", { p_entity: "quotation", p_id: id })
  return { error }
}

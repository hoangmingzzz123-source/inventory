type Page<T> = {
  data: T[] | null
  error: unknown
  count: number | null
}

// Respect API caps lower than the requested page size. Never display a partial total.
export async function allPages<T>(
  load: (from: number, to: number) => PromiseLike<Page<T>>,
) {
  const rows: T[] = []
  let expected: number | null = null
  do {
    const { data, error, count } = await load(rows.length, rows.length + 499)
    if (error) throw error
    if (expected === null) expected = count
    if (expected === null || count !== expected) {
      throw new Error("Data changed while loading. Please refresh.")
    }
    if (
      !data ||
      (data.length === 0 && rows.length < expected) ||
      rows.length + data.length > expected
    ) {
      throw new Error("Incomplete data. Please refresh.")
    }
    rows.push(...data)
  } while (rows.length < expected)
  return rows
}

export function includesProduct(
  row: {
    items?: unknown
    items_detail?: unknown
  },
  productId?: string,
) {
  if (!productId) return true
  const lines = Array.isArray(row.items) ? row.items : row.items_detail
  return (
    Array.isArray(lines) &&
    lines.some((line) => String(line?.product_id ?? "") === productId)
  )
}

export function activeDocument(row: { status?: unknown }) {
  return !["cancelled", "void", "rejected"].includes(
    String(row.status).trim().toLowerCase(),
  )
}

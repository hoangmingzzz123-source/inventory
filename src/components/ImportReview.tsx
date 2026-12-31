import { useState } from "react"
import { CheckCircle2, AlertCircle, Search } from "lucide-react"
import { usePagination } from "./Pagination"
import type { ImportPreviewRow, VatMode } from "../lib/categoryImport"

type Props = {
  lang: string
  rows: ImportPreviewRow[]
  newUnits: string[]
  allowUnits: boolean
  onUnits: (value: boolean) => void
  vatMode: VatMode
  onVat: (value: VatMode) => void
  busy: boolean
}

export default function ImportReview({
  lang,
  rows,
  newUnits,
  allowUnits,
  onUnits,
  vatMode,
  onVat,
  busy,
}: Props) {
  const vi = lang === "vi"
  const [search, setSearch] = useState("")
  const [filter, setFilter] = useState("all")
  const errors = rows.filter((r) => r.issues.length)
  const generated = rows.filter((r) => r.generated)
  const decimals = rows.filter((r) => r.ambiguousVat)
  const choices: [string, string, number][] = [
    ["all", vi ? "Tất cả" : "All", rows.length],
    ["errors", vi ? "Dòng lỗi" : "Errors", errors.length],
  ]
  if (generated.length)
    choices.push([
      "generated",
      vi ? "Mã tự sinh" : "Generated",
      generated.length,
    ])
  const term = search.trim().toLowerCase()
  const items =
    filter === "errors"
      ? errors
      : filter === "generated"
        ? generated
        : [...errors, ...rows.filter((r) => !r.issues.length)]
  const visible = items.filter(
    (r) =>
      !term ||
      [
        r.rowIndex,
        r.keyValue,
        r.row.name,
        r.row.default_unit,
        r.row.supplier_code,
        r.row.supplier_name,
        ...r.issues,
      ].some((value) =>
        String(value ?? "")
          .toLowerCase()
          .includes(term),
      ),
  )
  const page = usePagination(visible, filter + ":" + term)
  const rate = (n: number) =>
    Number.isFinite(n)
      ? n.toLocaleString(vi ? "vi-VN" : "en-US", { maximumFractionDigits: 6 }) +
        "%"
      : "—"
  const sample = decimals[0]?.row.default_vat_rate
  const base = vatMode === "fraction" ? sample / 100 : sample
  return (
    <section className="space-y-3 text-xs">
      {newUnits.length > 0 && (
        <div className="rounded-xl border border-blue-200 bg-blue-50 px-3 py-2.5 text-blue-950">
          <label className="flex cursor-pointer items-center gap-2 font-semibold">
            <input
              type="checkbox"
              className="size-4 shrink-0 accent-blue-600"
              checked={allowUnits}
              disabled={busy}
              onChange={(e) => onUnits(e.target.checked)}
            />
            {vi
              ? `Tạo ${newUnits.length} đơn vị tính còn thiếu khi nhập`
              : `Create ${newUnits.length} missing units on import`}
          </label>
          <p className="mt-1 max-h-20 overflow-auto pl-6 leading-5 break-words">
            {newUnits.join(" · ")}
          </p>
        </div>
      )}
      {decimals.length > 0 && (
        <fieldset
          className="min-w-0 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-amber-950"
          disabled={busy}
        >
          <legend className="sr-only">
            {vi ? "Cách đọc VAT" : "VAT interpretation"}
          </legend>
          <p className="font-semibold">
            {vi
              ? `Chọn cách đọc VAT cho ${decimals.length} dòng có giá trị nhỏ hơn 1 và không có dấu %`
              : `Interpret VAT for ${decimals.length} decimal rates below 1 without a % sign`}
          </p>
          <div className="mt-2 flex flex-wrap gap-x-5 gap-y-2">
            {(["fraction", "percent"] as const).map((mode) => (
              <label
                className="flex cursor-pointer items-center gap-1.5"
                key={mode}
              >
                <input
                  type="radio"
                  name="category-vat"
                  value={mode}
                  checked={vatMode === mode}
                  onChange={() => onVat(mode)}
                />
                {mode === "fraction"
                  ? vi
                    ? "Nhân 100"
                    : "Multiply by 100"
                  : vi
                    ? "Giữ nguyên"
                    : "Keep as entered"}
                <strong>
                  {Number(base.toPrecision(12))} →{" "}
                  {rate(mode === "fraction" ? base * 100 : base)}
                </strong>
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {choices.map(([id, title, count]) => (
            <button
              key={id}
              type="button"
              aria-pressed={filter === id}
              onClick={() => setFilter(id)}
              className={`rounded-lg px-2 py-1.5 font-medium ${
                filter === id
                  ? "bg-slate-900 text-white"
                  : id === "errors" && count
                    ? "bg-red-50 text-red-700"
                    : "bg-slate-100 text-slate-700"
              }`}
            >
              {title} ({count})
            </button>
          ))}
        </div>
        <label className="flex min-w-40 flex-1 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2 sm:max-w-52">
          <Search size={14} className="shrink-0 text-slate-400" />
          <input
            type="search"
            aria-label={vi ? "Tìm dòng" : "Search rows"}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={vi ? "Tìm dòng, mã, tên…" : "Row, code, name…"}
            className="h-8 w-full min-w-0 bg-transparent outline-none"
          />
        </label>
      </div>
      <div className="overflow-hidden rounded-xl border border-slate-200">
        <div
          ref={page.ref}
          className="max-h-[33dvh] min-h-20 divide-y divide-slate-100 overflow-auto"
        >
          {!visible.length && (
            <p className="p-4 text-slate-500">
              {vi ? "Không có dòng phù hợp" : "No matching rows"}
            </p>
          )}
          {page.rows.map((entry) => {
            const { row, issues, rowIndex, keyValue, ambiguousVat, needsUnit } =
              entry
            const pending =
              (ambiguousVat && vatMode === "undecided") ||
              (needsUnit && !allowUnits)
            return (
              <div
                key={rowIndex}
                className={`flex items-start gap-2 px-3 py-2.5 ${
                  issues.length ? "bg-red-50" : "bg-white"
                }`}
              >
                <span className="w-8 shrink-0 pt-0.5 text-slate-500 tabular-nums">
                  #{rowIndex}
                </span>
                <div className="min-w-0 flex-1 break-words">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <strong className="break-all text-slate-800">
                      {keyValue || "—"}
                    </strong>
                    {entry.generated && (
                      <span className="rounded bg-blue-50 px-1.5 py-0.5 text-[10px] text-blue-700">
                        {vi ? "Tự sinh" : "Generated"}
                      </span>
                    )}
                    <span>{String(row.name ?? "")}</span>
                  </div>
                  {row.supplier_code && (
                    <div className="mt-1 text-slate-600">
                      {vi ? "NCC" : "Supplier"} · {row.supplier_code} {row.supplier_name}
                    </div>
                  )}
                  {row.default_unit !== undefined && (
                    <div className="mt-1 text-slate-500">
                      {row.default_unit || "—"}
                      {needsUnit && (vi ? " (mới)" : " (new)")} · VAT{" "}
                      {ambiguousVat && vatMode === "undecided"
                        ? "?"
                        : rate(row.default_vat_rate)}
                    </div>
                  )}
                  {issues.map((issue, i) => (
                    <div key={i} className="mt-1 font-medium text-red-700">
                      {issue}
                    </div>
                  ))}
                </div>
                {issues.length || pending ? (
                  <AlertCircle
                    size={16}
                    className={
                      issues.length
                        ? "shrink-0 text-red-600"
                        : "shrink-0 text-amber-600"
                    }
                    aria-label={
                      pending && !issues.length
                        ? vi
                          ? "Chờ xác nhận"
                          : "Pending"
                        : vi
                          ? "Lỗi"
                          : "Error"
                    }
                  />
                ) : (
                  <CheckCircle2
                    size={16}
                    className="shrink-0 text-emerald-600"
                    aria-label={vi ? "Sẵn sàng" : "Ready"}
                  />
                )}
              </div>
            )
          })}
        </div>
        {page.controls}
      </div>
    </section>
  )
}

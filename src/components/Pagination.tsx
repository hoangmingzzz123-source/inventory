import { useEffect, useRef, useState } from "react"
import { ChevronLeft, ChevronRight } from "lucide-react"
import { useLang } from "../i18n/LangContext"

// Keep exports and totals on the original array. Only slice what the table renders.
export function usePagination<T>(data: readonly T[], filter: string) {
  const { lang } = useLang()
  const vi = lang === "vi"
  const [size, setSize] = useState(20)
  const [cursor, setCursor] = useState({ filter, page: 1 })
  const pages = Math.max(1, Math.ceil(data.length / size))
  const page = cursor.filter === filter ? Math.min(pages, cursor.page) : 1
  const start = (page - 1) * size
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (ref.current) ref.current.scrollTop = 0
    setCursor(current => current.filter === filter && current.page === page ? current : { filter, page })
  }, [page, filter, size])

  const button = "grid size-8 place-items-center rounded-lg border border-slate-200 text-slate-700 hover:bg-blue-50 disabled:pointer-events-none disabled:opacity-35"
  const controls = (
    <nav aria-label={vi ? "Phân trang" : "Pagination"} className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t bg-white px-3 py-2 text-xs tabular-nums text-slate-600">
      <span aria-live="polite">{data.length ? `${start + 1}–${Math.min(start + size, data.length)} / ${data.length}` : "0"} {vi ? "dòng" : "rows"}</span>
      {data.length > 10 && <div className="flex items-center gap-2">
        <select aria-label={vi ? "Số dòng mỗi trang" : "Rows per page"} className="h-8 rounded-lg border bg-white px-1" value={size}
          onChange={event => { setSize(Number(event.target.value)); setCursor({ filter, page: 1 }) }}>
          {[10, 20, 50].map(n => <option key={n} value={n}>{n} / {vi ? "trang" : "page"}</option>)}
        </select>
        <button type="button" className={button} disabled={page <= 1} aria-label={vi ? "Trang trước" : "Previous page"} onClick={() => setCursor({ filter, page: page - 1 })}><ChevronLeft size={16} /></button>
        <span>{page} / {pages}</span>
        <button type="button" className={button} disabled={page >= pages} aria-label={vi ? "Trang sau" : "Next page"} onClick={() => setCursor({ filter, page: page + 1 })}><ChevronRight size={16} /></button>
      </div>}
    </nav>
  )
  return { rows: data.slice(start, start + size), controls, ref }
}

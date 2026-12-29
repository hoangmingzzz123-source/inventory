import { displayLabel } from "../lib/displayLabel"
import { TrendingUp, TrendingDown, AlertTriangle, Activity, ShoppingCart, Package, RefreshCw, FileText, PackagePlus, Truck, Boxes, ArrowUpRight, Wallet, ChartNoAxesCombined, Receipt } from "lucide-react"
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, PieChart, Pie, Cell } from "recharts"
import { useState, useEffect, useMemo } from "react"
import { kpiData, revenueData, inventoryDonutData, lowStockItems, recentActivities } from "../data/mockData"
import { useLang } from "../i18n/LangContext"
import { useDemo } from "../contexts/DemoContext"
import { useAuth } from "../contexts/AuthContext"
import { fetchDashboardData, fetchQuotations } from "../lib/dataService"
import { formatDateTimeUtc7 } from "../lib/dateUtils"

const activityIcon: Record<string, React.ReactNode> = {
  purchase: <ShoppingCart size={13} className="text-blue-500" />,
  sales: <TrendingUp size={13} className="text-emerald-500" />,
  inventory: <Package size={13} className="text-violet-500" />,
  system: <Activity size={13} className="text-slate-400" />,
}

const quotationStatusLabels: Record<string, { vi: string; en: string }> = {
  draft: { vi: "Nháp", en: "Draft" },
  pending: { vi: "Chờ duyệt", en: "Pending" },
  sent: { vi: "Đã gửi", en: "Sent" },
  accepted: { vi: "Đã chấp thuận", en: "Accepted" },
  rejected: { vi: "Đã từ chối", en: "Rejected" },
  converted: { vi: "Đã chuyển đổi", en: "Converted" },
  "awaiting procurement": { vi: "Chờ nhập hàng", en: "Awaiting procurement" },
  "awaiting delivery": { vi: "Chờ giao hàng", en: "Awaiting delivery" },
  delivered: { vi: "Đã giao hàng", en: "Delivered" },
  cancelled: { vi: "Đã hủy", en: "Cancelled" },
  unknown: { vi: "Không xác định", en: "Unknown" },
}

function quotationStatusLabel(status: unknown, lang: "vi" | "en") {
  const normalized = String(status || "unknown").trim().toLowerCase()
  return quotationStatusLabels[normalized]?.[lang] ?? String(status || quotationStatusLabels.unknown[lang])
}

function activityText(activity: any, lang: "vi" | "en") {
  return lang === "vi"
    ? activity.textVi ?? activity.text_vi ?? activity.text
    : activity.textEn ?? activity.text_en ?? activity.text
}

function activityTime(activity: any, lang: "vi" | "en") {
  const localized = lang === "vi"
    ? activity.timeVi ?? activity.time_vi
    : activity.timeEn ?? activity.time_en
  return localized || formatDateTimeUtc7(activity.time)
}

const shortcuts = [
  { id: "stock-balance", key: "stockBalance", Icon: Boxes },
  { id: "goods-receipt", key: "goodsReceipt", Icon: PackagePlus },
  { id: "quotations", key: "quotations", Icon: FileText },
  { id: "delivery", key: "deliveryNotes", Icon: Truck },
] as const
const metrics = [
  { Icon: ChartNoAxesCombined, color: "text-blue-600", id: "invoices" },
  { Icon: Receipt, color: "text-teal-600", id: "sales-orders" },
  { Icon: ShoppingCart, color: "text-violet-600", id: "purchase-orders" },
  { Icon: Boxes, color: "text-blue-600", id: "stock-balance" },
  { Icon: Wallet, color: "text-emerald-600", id: "receivable" },
  { Icon: Wallet, color: "text-amber-600", id: "payable" },
]
type DashboardProps = { onNavigate: (id: string) => void; canAccess: (id: string) => boolean }

export default function Dashboard({ onNavigate, canAccess }: DashboardProps) {
  const { t, lang } = useLang()
  const { isDemo } = useDemo()
  const { profile } = useAuth()

  const [quotationsData, setQuotationsData] = useState<any[]>([])
  const [liveDashboard, setLiveDashboard] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")

  const [refresh, setRefresh] = useState(0)
  const [updated, setUpdated] = useState<Date | null>(null)
  const vi = lang === "vi"
  const actions = shortcuts.filter(item => canAccess(item.id))
  const orgId = profile?.org_id

  useEffect(() => {
    let active = true
    setLoading(true)
    setError("")
    Promise.all([
      fetchQuotations({ isDemo, orgId }),
      fetchDashboardData({ isDemo, orgId }),
    ]).then(([quotationResult, dashboardResult]) => {
      if (!active) return
      setQuotationsData((quotationResult.data ?? []).filter((row: any) => row.source !== "dataDemo"))
      setLiveDashboard(dashboardResult.data)
      const sourceError = quotationResult.error ?? dashboardResult.error
      if (sourceError) setError(sourceError.message ?? String(sourceError))
      else setUpdated(new Date())
    }).catch(reason => {
      if (active) setError(reason instanceof Error ? reason.message : String(reason))
    }).finally(() => {
      if (active) setLoading(false)
    })
    return () => { active = false }
  }, [isDemo, orgId, refresh])

  const kpiLabels = {
    vi: [
      { label: "Doanh thu hôm nay", value: "₫24.580.000", change: "+12,5%", trend: "up", sub: "so với hôm qua" },
      { label: "Đơn bán hôm nay", value: "48", change: "+8,3%", trend: "up", sub: "đơn bán hàng" },
      { label: "Mua hàng hôm nay", value: "₫8.200.000", change: "-3,1%", trend: "down", sub: "so với hôm qua" },
      { label: "Giá trị tồn kho", value: "₫1,24 Tỷ", change: "+0,8%", trend: "up", sub: "tổng giá trị kho" },
      { label: "Phải thu", value: "₫185.000.000", change: "+5,2%", trend: "up", sub: "đang tồn đọng" },
      { label: "Phải trả", value: "₫62.400.000", change: "-8,9%", trend: "down", sub: "đang tồn đọng" },
    ],
    en: kpiData,
  }

  const kpis = isDemo ? kpiLabels[lang] : (liveDashboard?.kpis ?? []).map((item: typeof kpiData[number], i: number) =>
    vi ? item : { ...item, label: kpiData[i].label, sub: ["Invoiced", "Sales orders", "Purchase orders", "Total stock value", "Outstanding", "Outstanding"][i] }
  )
  const dashboardRevenueData = isDemo ? (vi ? revenueData.map((row, i) => ({ ...row, date: "T" + (i + 1) })) : revenueData) : (liveDashboard?.revenueData ?? [])
  const demoCategories = ["Điện tử", "Quần áo", "Thực phẩm", "Dụng cụ", "Khác"]
  const dashboardInventoryData = isDemo ? (vi ? inventoryDonutData.map((row, i) => ({ ...row, name: demoCategories[i] })) : inventoryDonutData) : (liveDashboard?.inventoryDonutData ?? [])
  const dashboardLowStockItems = isDemo ? lowStockItems : (liveDashboard?.lowStockItems ?? [])
  const dashboardActivities = isDemo ? recentActivities : (liveDashboard?.recentActivities ?? [])
  const quotationStatusData = useMemo(() => {
    const counts = quotationsData.reduce<Record<string, number>>((totals, quotation) => {
      const status = String(quotation.status || "unknown").trim().toLowerCase()
      totals[status] = (totals[status] ?? 0) + 1
      return totals
    }, {})
    return Object.entries(counts).map(([status, value]) => ({
      status,
      name: quotationStatusLabel(status, lang),
      value,
    }))
  }, [lang, quotationsData])
  const displayDate = new Intl.DateTimeFormat(lang === "vi" ? "vi-VN" : "en-US", { dateStyle: "full", timeZone: "Asia/Ho_Chi_Minh" }).format(new Date())
  const chartYear = liveDashboard?.year ?? new Date().getFullYear()

  return (
    <div className="dashboard mx-auto max-w-[1680px] space-y-4 p-3 sm:p-5 xl:p-6">
      <div className="brand-band flex flex-wrap items-center justify-between gap-4 rounded-2xl p-4 text-white sm:p-5">
        <div className="flex flex-1 items-center justify-between gap-3 sm:min-w-[280px]">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight">{t("dashboard")}</h1>
            <p className="mt-1 text-xs text-blue-100">{displayDate}
              {updated && <span className="hidden lg:block mt-1">{vi ? "Cập nhật lúc" : "Updated at"} {updated.toLocaleTimeString(vi ? "vi-VN" : "en-US", { timeZone: "Asia/Ho_Chi_Minh" })}</span>}
            </p>
          </div>
          <button onClick={() => setRefresh(prev => prev + 1)} disabled={loading} title={vi ? "Làm mới" : "Refresh"}
            className="grid size-10 shrink-0 place-items-center rounded-xl bg-white/15 hover:bg-white/25 disabled:opacity-60">
            <RefreshCw size={17} className={loading ? "animate-spin" : ""} />
          </button>
        </div>
        {actions.length > 0 && (
          <nav aria-label={vi ? "Truy cập nhanh" : "Quick access"} className="grid w-full grid-cols-2 gap-2 sm:w-auto sm:grid-cols-4">
            {actions.map(({ id, key, Icon }) => (
              <button key={id} onClick={() => onNavigate(id)}
                className="quick-action flex min-h-11 items-center gap-2 rounded-xl border border-white/15 bg-white/10 px-2 text-left text-xs font-medium hover:bg-white/20 sm:flex-col sm:justify-center sm:min-h-20 sm:w-28 sm:text-center">
                <Icon size={19} className="shrink-0 text-cyan-200" />{t(key)}
              </button>
            ))}
          </nav>
        )}
      </div>

      {error && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">{error}</div>}
      {loading && !isDemo && <div role="status" aria-label={lang === "vi" ? "Đang tải bảng điều khiển" : "Loading dashboard"} className="grid animate-pulse grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">{Array.from({ length: 6 }, (_, index) => <div key={index} className="h-24 rounded-xl border bg-white p-4" style={{ borderColor: "var(--border)" }}><div className="h-2.5 w-20 rounded bg-slate-200" /><div className="mt-4 h-5 w-16 rounded bg-slate-200" /></div>)}</div>}

      <div className="metric-grid grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3">
        {kpis.map((k: typeof kpiData[number], index: number) => {
          const { Icon, color, id } = metrics[index]
          const link = canAccess(id)
          const Card = link ? "button" : "div"
          return (
            <Card key={k.label} onClick={link ? () => onNavigate(id) : undefined}
              className="min-w-0 rounded-xl border border-slate-200 bg-white p-3 flex flex-col gap-2 text-left">
              <div className="flex w-full items-center gap-1.5 text-xs font-medium text-slate-600">
                <Icon size={15} className={color} />{k.label}
                {link && <ArrowUpRight size={13} className="ml-auto shrink-0 text-slate-400" />}
              </div>
              <div className="max-w-full text-base sm:text-lg font-bold tracking-tight tabular-nums text-slate-900 [overflow-wrap:anywhere]">{k.value}</div>
              <div className="mt-auto flex w-full items-center gap-1.5 flex-wrap text-[11px] text-slate-500">
                {k.change && <span className={k.trend === "up" ? "text-emerald-600" : "text-red-500"}>
                  {k.trend === "up" ? <TrendingUp size={12} className="inline" /> : <TrendingDown size={12} className="inline" />} {k.change}
                </span>}
                {k.sub}
              </div>
            </Card>
          )
        })}
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        {/* Revenue Area Chart */}
        <div className="xl:col-span-2 min-w-0 bg-white rounded-xl border p-4" style={{ borderColor: "var(--border)" }}>
          <div className="flex flex-wrap gap-2 items-center justify-between mb-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-800">
                {lang === "vi" ? "Doanh thu & Mua hàng" : "Revenue & Purchase"}
              </h2>
              <p className="text-xs text-slate-500">{lang === "vi" ? `Triệu VNĐ, năm ${chartYear}` : `Million VND, ${chartYear}`}</p>
            </div>
            <div className="flex gap-3">
              {[
                { color: "#2563eb", label: lang === "vi" ? "Doanh thu" : "Revenue" },
                { color: "#7c3aed", label: lang === "vi" ? "Mua hàng" : "Purchase" },
                { color: "#10b981", label: lang === "vi" ? "Bán hàng" : "Sales" },
              ].map(l => (
                <span key={l.label} className="flex items-center gap-1 text-[11px] text-slate-500">
                  <span className="w-2.5 h-2.5 rounded-sm flex-shrink-0" style={{ background: l.color }} />
                  {l.label}
                </span>
              ))}
            </div>
          </div>
          <ResponsiveContainer width="100%" height={260}>
            <AreaChart data={dashboardRevenueData} margin={{ top: 0, right: 0, left: -22, bottom: 0 }}>
              <defs>
                <linearGradient id="gRev" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#2563eb" stopOpacity={0.12} />
                  <stop offset="95%" stopColor="#2563eb" stopOpacity={0} />
                </linearGradient>
                <linearGradient id="gPur" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#7c3aed" stopOpacity={0.10} />
                  <stop offset="95%" stopColor="#7c3aed" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
              <XAxis dataKey="date" tick={{ fontSize: 11, fill: "#94a3b8" }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 11, fill: "#94a3b8" }} axisLine={false} tickLine={false} />
              <Tooltip contentStyle={{ fontSize: 12, border: "1px solid #e2e8f0", borderRadius: 8, boxShadow: "0 4px 16px rgba(0,0,0,0.08)" }} itemStyle={{ color: "#475569" }} />
              <Area isAnimationActive={false} type="monotone" dataKey="revenue" name={vi ? "Doanh thu" : "Revenue"} stroke="#2563eb" strokeWidth={2} fill="url(#gRev)" />
              <Area isAnimationActive={false} type="monotone" dataKey="purchase" name={vi ? "Mua hàng" : "Purchase"} stroke="#7c3aed" strokeWidth={2} fill="url(#gPur)" />
              <Area isAnimationActive={false} type="monotone" dataKey="sales" name={vi ? "Bán hàng" : "Sales"} stroke="#10b981" strokeWidth={2} fill="none" strokeDasharray="5 3" />
            </AreaChart>
          </ResponsiveContainer>
        </div>

        {/* Donut */}
        <div className="min-w-0 bg-white rounded-xl border p-4" style={{ borderColor: "var(--border)" }}>
          <h2 className="text-sm font-semibold text-slate-800 mb-0.5">{t("inventoryByCategory")}</h2>
          <p className="text-xs text-slate-500 mb-2">{lang === "vi" ? "Theo % giá trị tồn kho" : "By stock value %"}</p>
          <ResponsiveContainer width="100%" height={160}>
            <PieChart>
              <Pie isAnimationActive={false} data={dashboardInventoryData} cx="50%" cy="50%" innerRadius={48} outerRadius={68} dataKey="value" paddingAngle={2}>
                {dashboardInventoryData.map((entry: any, i: number) => <Cell key={i} fill={entry.fill} />)}
              </Pie>
              <Tooltip contentStyle={{ fontSize: 11, borderRadius: 8, border: "1px solid #e2e8f0" }} />
            </PieChart>
          </ResponsiveContainer>
          {!dashboardInventoryData.length && <div className="-mt-24 mb-16 text-center text-xs text-slate-400">{t("noData")}</div>}
          <div className="space-y-1.5 mt-1 max-h-36 overflow-y-auto">
            {dashboardInventoryData.map((d: any) => (
              <div key={d.name} className="flex items-center justify-between text-[11px]">
                <span className="flex items-center gap-1.5 text-slate-600">
                  <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ background: d.fill }} />
                  {d.name}
                </span>
                <span className="font-semibold text-slate-800 mono">{d.value}%</span>
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between gap-2 mb-4">
            <h2 className="text-sm font-semibold text-slate-800">{t("quotations")} · {quotationsData.length}</h2>
            {canAccess("quotations") && <button onClick={() => onNavigate("quotations")} className="text-xs font-semibold text-blue-600 hover:underline">{vi ? "Xem tất cả →" : "View all →"}</button>}
          </div>
          <div className="space-y-3">
            {quotationStatusData.map(item => (
              <div key={item.status}>
                <div className="mb-1 flex justify-between text-[13px] text-slate-700">
                  {item.name}<span className="font-semibold tabular-nums">{item.value}</span>
                </div>
                <div className="h-1.5 rounded-full bg-slate-100">
                  <div className="h-full rounded-full bg-blue-500" style={{ width: (100 * item.value / quotationsData.length) + "%" }} />
                </div>
              </div>
            ))}
            {!quotationStatusData.length && !loading && <p className="py-6 text-center text-sm text-slate-500">{vi ? "Chưa có báo giá" : "No quotations"}</p>}
          </div>
        </section>
        {/* Low Stock */}
        <div className="bg-white rounded-xl border overflow-hidden" style={{ borderColor: "var(--border)" }}>
          <div className="flex items-center justify-between px-4 py-3 border-b" style={{ borderColor: "var(--border)" }}>
            <div className="flex items-center gap-2">
              <AlertTriangle size={14} className="text-amber-500" />
              <h3 className="text-sm font-semibold text-slate-800">{t("lowStockAlert")}</h3>
              <span className="text-[11px] bg-amber-100 text-amber-700 rounded-full px-2 py-0.5 font-semibold">{dashboardLowStockItems.length}</span>
            </div>
          </div>
          <div className="max-h-72 overflow-y-auto">
          {dashboardLowStockItems.map((item: any) => (
            <div key={item.sku} className="flex items-center gap-3 px-4 py-2.5 border-b last:border-0 hover:bg-slate-50/60" style={{ borderColor: "var(--border)" }}>
              <div className="w-8 h-8 rounded-lg bg-amber-50 flex items-center justify-center flex-shrink-0">
                <Package size={14} className="text-amber-600" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-xs font-medium text-slate-800 truncate">{item.name}</div>
                <div className="truncate text-xs text-slate-500">{item.sku} · {item.warehouse === "All warehouses" ? (lang === "vi" ? "Tất cả kho" : "All warehouses") : item.warehouse}</div>
              </div>
              <div className="text-right flex-shrink-0">
                <div className="text-sm font-bold text-amber-600 mono">{new Intl.NumberFormat(lang === "vi" ? "vi-VN" : "en-US").format(Number(item.qty))}</div>
                <div className="text-xs text-slate-500">{lang === "vi" ? "Tối thiểu" : "Minimum"}: {new Intl.NumberFormat(lang === "vi" ? "vi-VN" : "en-US").format(Number(item.min))}</div>
              </div>
            </div>
          ))}
          </div>
          {!dashboardLowStockItems.length && <div className="px-4 py-10 text-center text-xs text-slate-400">{t("noData")}</div>}
        </div>

      </div>
      <div>
        {/* Recent Activity */}
        <div className="bg-white rounded-xl border overflow-hidden" style={{ borderColor: "var(--border)" }}>
          <div className="flex items-center justify-between px-4 py-3 border-b" style={{ borderColor: "var(--border)" }}>
            <div className="flex items-center gap-2">
              <Activity size={14} className="text-slate-500" />
              <h3 className="text-sm font-semibold text-slate-800">{t("recentActivity")}</h3>
            </div>
          </div>
          {dashboardActivities.map((act: any, i: number) => (
            <div key={i} className="flex items-start gap-3 px-4 py-2.5 border-b last:border-0 hover:bg-slate-50/60" style={{ borderColor: "var(--border)" }}>
              <div className="w-6 h-6 rounded-full bg-slate-100 flex items-center justify-center flex-shrink-0 mt-0.5">
                {activityIcon[act.type]}
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-xs text-slate-700 leading-relaxed">{activityText(act, lang)}</div>
                <div className="flex items-center gap-1.5 mt-0.5">
                  <span className="text-xs text-slate-500">{activityTime(act, lang)}</span>
                  <span className="text-[11px] text-slate-300">·</span>
                  <span className="text-[11px] text-blue-600">{lang === "vi" && String(act.user).toLowerCase() === "system" ? "Hệ thống" : displayLabel(act.user) || (vi ? "Nhân viên" : "Staff")}</span>
                </div>
              </div>
            </div>
          ))}
          {!dashboardActivities.length && <div className="px-4 py-10 text-center text-xs text-slate-400">{t("noData")}</div>}
        </div>
      </div>
    </div>
  )
}

import {
  LayoutDashboard, Package, Warehouse, ShoppingCart, TrendingUp,
  DollarSign, BarChart2, Settings, Shield, ChevronRight,
  ChevronDown, Box, Users, Truck, Tag, Layers, ArrowLeftRight,
  ClipboardList, FileText, Receipt, CreditCard, UserCog,
  ScanFace, KeyRound, ScrollText, Boxes, X, BookOpen, PlayCircle,
} from "lucide-react"
import { useEffect, useState } from "react"
import { useAuth } from "../contexts/AuthContext"
import { useLang } from "../i18n/LangContext"

type NavChild = { id: string; labelKey: string; icon: React.ReactNode }
type NavItem = { id: string; labelKey: string; icon: React.ReactNode; children?: NavChild[] }

const navItems: NavItem[] = [
  { id: "dashboard", labelKey: "dashboard", icon: <LayoutDashboard size={16} /> },
  { id: "user-guide", labelKey: "userGuide", icon: <BookOpen size={16} /> },
  {
    id: "masterdata", labelKey: "masterData", icon: <Box size={16} />,
    children: [
      { id: "products", labelKey: "products", icon: <Package size={14} /> },
      { id: "categories", labelKey: "categories", icon: <Tag size={14} /> },
      { id: "brands", labelKey: "brands", icon: <Layers size={14} /> },
      { id: "units", labelKey: "units", icon: <BookOpen size={14} /> },
      { id: "warehouses", labelKey: "warehouses", icon: <Warehouse size={14} /> },
      { id: "customers", labelKey: "customers", icon: <Users size={14} /> },
      { id: "suppliers", labelKey: "suppliers", icon: <Truck size={14} /> },
    ]
  },
  {
    id: "inventory", labelKey: "inventory", icon: <Warehouse size={16} />,
    children: [
      { id: "stock-balance", labelKey: "stockBalance", icon: <ClipboardList size={14} /> },
      { id: "stock-ledger", labelKey: "stockLedger", icon: <ScrollText size={14} /> },
      { id: "adjustment", labelKey: "adjustment", icon: <ArrowLeftRight size={14} /> },
      { id: "transfer", labelKey: "transfer", icon: <ArrowLeftRight size={14} /> },
    ]
  },
  {
    id: "purchase", labelKey: "purchase", icon: <ShoppingCart size={16} />,
    children: [
      { id: "purchase-orders", labelKey: "purchaseOrders", icon: <ClipboardList size={14} /> },
      { id: "goods-receipt", labelKey: "goodsReceipt", icon: <Package size={14} /> },
      { id: "purchase-return", labelKey: "purchaseReturn", icon: <Receipt size={14} /> },
      { id: "supplier-payment", labelKey: "supplierPayment", icon: <CreditCard size={14} /> },
    ]
  },
  {
    id: "sales", labelKey: "sales", icon: <TrendingUp size={16} />,
    children: [
      { id: "quotations", labelKey: "quotations", icon: <FileText size={14} /> },
      { id: "sales-orders", labelKey: "salesOrders", icon: <FileText size={14} /> },
      { id: "delivery", labelKey: "deliveryNotes", icon: <Truck size={14} /> },
      { id: "invoices", labelKey: "invoices", icon: <Receipt size={14} /> },
      { id: "customer-receipt", labelKey: "customerReceipts", icon: <CreditCard size={14} /> },
    ]
  },
  {
    id: "finance", labelKey: "finance", icon: <DollarSign size={16} />,
    children: [
      { id: "receivable", labelKey: "receivables", icon: <Receipt size={14} /> },
      { id: "payable", labelKey: "payables", icon: <CreditCard size={14} /> },
      { id: "cashbook", labelKey: "cashBook", icon: <DollarSign size={14} /> },
    ]
  },
  { id: "reports", labelKey: "reports", icon: <BarChart2 size={16} /> },
  { id: "system-demo", labelKey: "systemDemo", icon: <PlayCircle size={16} /> },
  {
    id: "administration", labelKey: "administration", icon: <Shield size={16} />,
    children: [
      { id: "users", labelKey: "users", icon: <UserCog size={14} /> },
      { id: "roles", labelKey: "roles", icon: <KeyRound size={14} /> },
      { id: "face-admin", labelKey: "faceAdmin", icon: <ScanFace size={14} /> },
      { id: "audit-logs", labelKey: "auditLogs", icon: <ScrollText size={14} /> },
    ]
  },
  { id: "settings", labelKey: "settings", icon: <Settings size={16} /> },
]

interface SidebarProps {
  active: string
  onNavigate: (id: string) => void
  collapsed: boolean
  canAccess: (screen: string) => boolean
  onExpand: () => void
  onClose?: () => void
}

export default function Sidebar({ active, onNavigate, collapsed, canAccess, onExpand, onClose }: SidebarProps) {
  const { t, lang } = useLang()
  const { profile } = useAuth()
  const navItemsFiltered = navItems.filter(item => {
    if (!item.children) return canAccess(item.id)
    const visibleChildren = item.children.filter(child => canAccess(child.id))
    return visibleChildren.length > 0
  })

  const [expanded, setExpanded] = useState<Record<string, boolean>>({})
  useEffect(() => {
    const parent = navItems.find(item => item.children?.some(child => child.id === active))
    if (parent) setExpanded(prev => ({ ...prev, [parent.id]: true }))
  }, [active])

  const toggle = (id: string) => {
    if (collapsed) onExpand()
    setExpanded(prev => ({ ...prev, [id]: collapsed || !prev[id] }))
  }
  const isChildActive = (item: NavItem) => item.children?.some(c => c.id === active) ?? false

  return (
    <aside
      className="app-nav flex h-full max-w-full flex-col border-r bg-white transition-[width] duration-200 flex-shrink-0"
      style={{ width: collapsed ? 60 : onClose ? 304 : 236, borderColor: "var(--sidebar-border)" }}
    >
      {/* Logo */}
      <div className="flex items-center gap-2.5 px-3 border-b flex-shrink-0" style={{ height: 60, borderColor: "var(--border)" }}>
        <div className="w-8 h-8 rounded-xl bg-blue-600 shadow-sm flex items-center justify-center flex-shrink-0">
          <Boxes size={20} color="white" />
        </div>
        {!collapsed && (
          <div className="min-w-0">
            <div className="text-sm font-bold text-slate-900 leading-none">WarehouseOS</div>
            <div className="text-[11px] text-slate-500 mt-1">{lang === "vi" ? "Quản lý kho" : "Inventory management"}</div>
          </div>
        )}
        {onClose && (
          <button onClick={onClose} aria-label={lang === "vi" ? "Đóng menu" : "Close menu"}
            className="ml-auto grid size-10 place-items-center rounded-lg text-slate-500 hover:bg-slate-100"><X size={19} /></button>
        )}
      </div>

      {/* Nav */}
      <nav className="flex-1 space-y-0.5 p-2.5 overflow-y-auto overflow-x-hidden">
        {navItemsFiltered.map(item => {
          const hasChildren = !!item.children
          const visibleChildren = item.children?.filter(child => canAccess(child.id)) ?? []
          const isExpanded = expanded[item.id]
          const childActive = isChildActive(item)
          const selfActive = active === item.id

          return (
            <div key={item.id}>
              <button
                onClick={() => hasChildren ? toggle(item.id) : onNavigate(item.id)}
                className={`w-full flex items-center gap-2.5 min-h-11 min-[900px]:min-h-10 rounded-lg text-left transition-colors text-[13px] font-medium
                  ${selfActive && !hasChildren ? "bg-blue-50 text-blue-700 font-semibold" : ""}
                  ${childActive && hasChildren ? "text-blue-700 font-semibold" : ""}
                  ${!selfActive && !childActive ? "text-slate-600 hover:bg-slate-50 hover:text-slate-900" : ""}
                  ${collapsed ? "justify-center px-0" : "px-2.5"}
                `}
                aria-expanded={hasChildren ? !collapsed && !!isExpanded : undefined}
                aria-current={selfActive ? "page" : undefined}
                aria-label={t(item.labelKey as any)}
                title={collapsed ? t(item.labelKey as any) : undefined}
              >
                <span className={`flex-shrink-0 ${selfActive || childActive ? "text-blue-600" : ""}`}>{item.icon}</span>
                {!collapsed && (
                  <>
                    <span className="flex-1 truncate">{t(item.labelKey as any)}</span>
                    {hasChildren && (
                      <span className="text-slate-400 flex-shrink-0">
                        {isExpanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                      </span>
                    )}
                  </>
                )}
              </button>

              {hasChildren && isExpanded && !collapsed && (
                <div className="ml-4 my-1 border-l pl-2" style={{ borderColor: "var(--border)" }}>
                  {visibleChildren.map(child => (
                    <button
                      key={child.id}
                      aria-current={active === child.id ? "page" : undefined}
                      onClick={() => onNavigate(child.id)}
                      className={`w-full flex items-center gap-2 min-h-11 min-[900px]:min-h-9 px-2 rounded-lg text-left text-[13px] transition-colors
                        ${active === child.id ? "bg-blue-50 text-blue-700 font-semibold" : "text-slate-600 hover:bg-slate-50 hover:text-slate-800"}
                      `}
                    >
                      <span className={active === child.id ? "text-blue-500" : "text-slate-400"}>{child.icon}</span>
                      <span className="truncate">{t(child.labelKey as any)}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )
        })}
      </nav>

      {/* User */}
      {!collapsed && (
        <div className="border-t p-3 flex-shrink-0" style={{ borderColor: "var(--border)" }}>
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-full bg-blue-600 flex items-center justify-center text-white text-[11px] font-bold flex-shrink-0">
              {(profile?.full_name || profile?.email || "U").split(/\s+/).map(part => part[0]).join("").slice(0, 2).toUpperCase()}
            </div>
            <div className="min-w-0">
              <div className="text-xs font-semibold text-slate-800 truncate">{profile?.full_name || profile?.email || (lang === "vi" ? "Khách dùng thử" : "Demo user")}</div>
              <div className="text-[10px] text-slate-400 capitalize">{profile?.role || (lang === "vi" ? "Bản dùng thử" : "Demo")}</div>
            </div>
          </div>
        </div>
      )}
    </aside>
  )
}

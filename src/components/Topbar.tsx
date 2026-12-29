import { normalizeSearch } from "../lib/displayLabel"
import { Bell, Search, PanelLeft, ChevronRight, Globe, X, AlertTriangle, CheckCircle, Info, Clock, AlertCircle, Trash2, Check, Moon, Sun, Monitor } from "lucide-react"
import { useState, useEffect, useRef } from "react"
import { useLang } from "../i18n/LangContext"
import { useNotifications, type NotifType, type AppNotification } from "../contexts/NotificationContext"
import { useTheme, type ThemePreference } from "../contexts/ThemeContext"

interface TopbarProps {
  breadcrumbs: string[]
  expanded: boolean
  destinations: { id: string; label: string; group: string }[]
  onToggleSidebar: () => void
  onNavigate?: (screen: string) => void
  onNavigateBack?: () => void
  userMenu?: React.ReactNode
}

function NotifIcon({ type, size = 13 }: { type: NotifType; size?: number }) {
  if (type === "warning") return <AlertTriangle size={size} className="text-amber-500" />
  if (type === "success") return <CheckCircle size={size} className="text-emerald-500" />
  if (type === "pending") return <Clock size={size} className="text-blue-500" />
  if (type === "error") return <AlertCircle size={size} className="text-red-500" />
  return <Info size={size} className="text-slate-400" />
}

const notifBg: Record<NotifType, string> = {
  warning: "bg-amber-50",
  success: "bg-emerald-50",
  pending: "bg-blue-50",
  error: "bg-red-50",
  info: "bg-slate-50",
}

function timeAgo(ts: number, lang: string) {
  const diff = Date.now() - ts
  const m = Math.floor(diff / 60000)
  const h = Math.floor(diff / 3600000)
  if (lang === "vi") {
    if (m < 1) return "Vừa xong"
    if (m < 60) return `${m} phút trước`
    return `${h} giờ trước`
  }
  if (m < 1) return "Just now"
  if (m < 60) return `${m}m ago`
  return `${h}h ago`
}

function NotifRow({ n, lang, onRead, onDismiss, onNavigate }: { n: AppNotification; lang: string; onRead: () => void; onDismiss: () => void; onNavigate?: (screen: string) => void }) {
  const title = lang === "vi" ? n.titleVi : n.titleEn
  const body = lang === "vi" ? n.bodyVi : n.bodyEn
  const action = lang === "vi" ? n.actionVi : n.actionEn

  const navigate = () => {
    if (!n.navigateTo) return
    const params = new URLSearchParams()
    params.set("screen", n.navigateTo)
    if (n.navigateId) params.set("id", n.navigateId)
    if (n.navigateSearch) params.set("search", n.navigateSearch)
    window.history.pushState({}, "", `${window.location.pathname}?${params.toString()}`)
    onNavigate?.(n.navigateTo)
  }
  const handleClick = () => {
    onRead()
    navigate()
  }
  const handleAction = (e: React.MouseEvent) => {
    e.stopPropagation()
    onRead()
    navigate()
  }

  return (
    <div
      onClick={handleClick}
      className={`flex items-start gap-3 px-4 py-3 border-b transition-colors cursor-pointer hover:bg-slate-50 group ${n.unread ? notifBg[n.type] : ""}`}
      style={{ borderColor: "var(--border)" }}
    >
      <div className="mt-0.5 flex-shrink-0"><NotifIcon type={n.type} /></div>
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            {n.unread && <span className="w-1.5 h-1.5 rounded-full bg-blue-500 flex-shrink-0" />}
            <span className={`text-xs font-semibold truncate ${n.unread ? "text-slate-900" : "text-slate-600"}`}>{title}</span>
          </div>
          <button
            onClick={e => { e.stopPropagation(); onDismiss() }}
            className="w-4 h-4 flex items-center justify-center rounded text-slate-300 hover:text-slate-600 flex-shrink-0 mt-0.5 opacity-0 group-hover:opacity-100"
          >
            <X size={11} />
          </button>
        </div>
        <div className="text-[11px] text-slate-500 mt-0.5 leading-relaxed line-clamp-2">{body}</div>
        <div className="flex items-center justify-between mt-1">
          <span className="text-[10px] text-slate-400">{timeAgo(n.timestamp, lang)}</span>
          {action && (
            <button onClick={handleAction} className="text-[10px] font-semibold text-blue-600 hover:underline">
              {action} →
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

export default function Topbar({ breadcrumbs, destinations, expanded, onToggleSidebar, onNavigate, onNavigateBack, userMenu }: TopbarProps) {
  const { lang, setLang, t } = useLang()
  const { notifications, unreadCount, markRead, markAllRead, dismiss, dismissAll } = useNotifications()
  const { theme, resolvedTheme, setTheme } = useTheme()
  const search = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const [selected, setSelected] = useState(0)
  const [searchTerm, setSearchTerm] = useState("")
  const [notifOpen, setNotifOpen] = useState(false)

  const openSearch = () => {
    setNotifOpen(false)
    setSearchTerm("")
    setSelected(0)
    search.current?.showModal()
    input.current?.focus()
  }

  useEffect(() => {
    const handler = openSearch
    window.addEventListener("open-search", handler)
    return () => window.removeEventListener("open-search", handler)
  }, [])

  const preview = notifications.slice(0, 5)
  const nextTheme: Record<ThemePreference, ThemePreference> = { light: "dark", dark: "system", system: "light" }
  const query = normalizeSearch(searchTerm)
  const quickAccess = destinations.filter(item =>
    normalizeSearch(item.label + " " + item.group).includes(query)
  ).sort((a, b) => Number(normalizeSearch(b.label).startsWith(query)) - Number(normalizeSearch(a.label).startsWith(query)))
  const current = quickAccess[selected]
  useEffect(() => {
    if (search.current?.open && current) {
      document.getElementById("screen-" + current.id)?.scrollIntoView({ block: "nearest" })
    }
  }, [current?.id, searchTerm])
  const go = (id: string) => {
    search.current?.close()
    onNavigate?.(id)
  }

  return (
    <header className="flex items-center gap-1 px-2 sm:gap-3 sm:px-4 border-b bg-white" style={{ height: 60, borderColor: "var(--border)", flexShrink: 0 }}>
      <button aria-label={lang === "vi" ? "Menu chính" : "Main menu"} aria-expanded={expanded} onClick={onToggleSidebar} className="w-10 h-10 flex items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 transition-colors flex-shrink-0">
        <PanelLeft size={19} />
      </button>

      <nav className="flex items-center gap-1 text-sm flex-1 min-w-0">
        {breadcrumbs.map((crumb, i) => (
          <span key={i} className={i === 0 ? "hidden sm:flex min-w-0" : "flex items-center gap-1 min-w-0"}>
            {i > 0 && <ChevronRight size={13} className="hidden sm:block text-slate-300 flex-shrink-0" />}
            {i === 0 && onNavigateBack ? (
              <button type="button" onClick={onNavigateBack} title={lang === "vi" ? "Quay lại tab trước" : "Back to previous tab"} aria-label={lang === "vi" ? "Quay lại tab trước" : "Back to previous tab"} className="truncate text-slate-400 transition-colors hover:text-blue-600">
                {crumb}
              </button>
            ) : (
              <span className={`truncate ${i === breadcrumbs.length - 1 ? "text-slate-900 font-medium" : "text-slate-400"}`}>{crumb}</span>
            )}
          </span>
        ))}
      </nav>

      <div className="flex items-center gap-1 flex-shrink-0">
        {/* Search */}
        <button
          aria-label={t("search")} onClick={openSearch}
          className="flex items-center gap-2 h-10 px-2.5 sm:px-3 rounded-lg bg-slate-100 text-slate-500 hover:bg-slate-200 transition-colors text-xs"
        >
          <Search size={17} />
          <span className="hidden sm:inline">{t("search")}...</span>
          <span className="hidden sm:inline text-[10px] text-slate-400 border border-slate-300 rounded px-1">Ctrl+K</span>
        </button>

        {/* Notifications bell */}
        <div className="relative">
          <button
            aria-label={t("notifications")} aria-expanded={notifOpen} onClick={() => setNotifOpen(v => !v)}
            className="w-10 h-10 flex items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 transition-colors relative"
          >
            <Bell size={18} />
            {unreadCount > 0 && (
              <span className="absolute top-1 right-1 min-w-[14px] h-[14px] bg-red-500 rounded-full text-white text-[9px] font-bold flex items-center justify-center px-0.5">
                {unreadCount > 9 ? "9+" : unreadCount}
              </span>
            )}
          </button>

          {notifOpen && (
            <>
              <div className="fixed inset-0 z-40" onClick={() => setNotifOpen(false)} />
              <div className="fixed right-2 top-16 sm:absolute sm:right-0 sm:top-12 max-w-[calc(100vw-1rem)] max-h-[75dvh] overflow-auto z-50 bg-white border rounded-xl shadow-xl" style={{ borderColor: "var(--border)", width: 380 }}>
                {/* Dropdown header */}
                <div className="flex items-center justify-between px-4 py-3 border-b" style={{ borderColor: "var(--border)" }}>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-slate-800">{lang === "vi" ? "Thông báo" : "Notifications"}</span>
                    {unreadCount > 0 && (
                      <span className="text-[10px] bg-red-500 text-white px-1.5 py-0.5 rounded-full font-bold leading-none">{unreadCount}</span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    {unreadCount > 0 && (
                      <button onClick={markAllRead} className="flex items-center gap-1 text-[11px] text-blue-600 hover:underline">
                        <Check size={11} /> {lang === "vi" ? "Đọc tất cả" : "Mark all read"}
                      </button>
                    )}
                    <button onClick={dismissAll} title={lang === "vi" ? "Xóa tất cả" : "Clear all"} className="text-slate-400 hover:text-red-500">
                      <Trash2 size={12} />
                    </button>
                  </div>
                </div>

                {/* Notification rows */}
                <div className="max-h-[360px] overflow-y-auto">
                  {preview.length === 0 ? (
                    <div className="py-12 text-center">
                      <Bell size={28} className="text-slate-200 mx-auto mb-2" />
                      <div className="text-xs text-slate-400">{lang === "vi" ? "Không có thông báo mới" : "No notifications"}</div>
                    </div>
                  ) : (
                    preview.map(n => (
                      <NotifRow
                        key={n.id}
                        n={n}
                        lang={lang}
                        onRead={() => markRead(n.id)}
                        onDismiss={() => dismiss(n.id)}
                        onNavigate={screen => { setNotifOpen(false); onNavigate?.(screen) }}
                      />
                    ))
                  )}
                </div>

                {/* Footer */}
                <div className="px-4 py-2.5 border-t bg-slate-50 flex items-center justify-between" style={{ borderColor: "var(--border)" }}>
                  <span className="text-[10px] text-slate-400">{notifications.length} {lang === "vi" ? "thông báo" : "notifications"}</span>
                  <button
                    onClick={() => { setNotifOpen(false); onNavigate?.("notifications") }}
                    className="text-xs font-semibold text-blue-600 hover:underline"
                  >
                    {lang === "vi" ? "Xem tất cả →" : "View all →"}
                  </button>
                </div>
              </div>
            </>
          )}
        </div>

        <button
          onClick={() => setTheme(nextTheme[theme])}
          className="flex h-10 w-9 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-100"
          title={lang === "vi" ? `Giao diện: ${theme === "system" ? "Hệ thống" : resolvedTheme === "dark" ? "Tối" : "Sáng"}` : `Theme: ${theme === "system" ? "System" : resolvedTheme}`}
          aria-label={lang === "vi" ? "Đổi giao diện sáng tối" : "Change color theme"}
        >
          {theme === "system" ? <Monitor size={15} /> : resolvedTheme === "dark" ? <Moon size={15} /> : <Sun size={15} />}
        </button>

        {/* Language Toggle */}
        <div className="relative">
          <button
            onClick={() => setLang(lang === "vi" ? "en" : "vi")}
            className="flex items-center gap-1.5 h-10 px-2 rounded-lg border text-xs font-medium text-slate-600 hover:bg-slate-50 transition-colors"
            style={{ borderColor: "var(--border)" }}
            title={lang === "vi" ? "Switch to English" : "Chuyển tiếng Việt"}
          >
            <Globe size={13} className="hidden sm:block text-slate-400" />
            <span>{lang === "vi" ? "VI" : "EN"}</span>
          </button>
        </div>

        {/* User menu or avatar */}
        {userMenu}
      </div>
      <dialog ref={search} aria-label={t("search")} onClick={event => {
        if (event.target === event.currentTarget) search.current?.close()
      }} className="mx-auto mt-[10dvh] w-[min(32rem,94vw)] rounded-2xl bg-white text-slate-800 shadow-2xl backdrop:bg-slate-950/40">
        <div className="flex items-center gap-3 border-b px-4 py-3" style={{ borderColor: "var(--border)" }}>
          <Search size={18} className="text-slate-500" />
          <input ref={input} role="combobox" aria-controls="screen-list" aria-expanded="true"
            aria-label={t("search")} aria-autocomplete="list" aria-activedescendant={current ? "screen-" + current.id : undefined}
            value={searchTerm} placeholder={lang === "vi" ? "Tìm chức năng, ví dụ nhập kho" : "Find a screen, e.g. products"}
            className="min-w-0 flex-1 bg-transparent text-base outline-none"
            onChange={event => { setSearchTerm(event.target.value); setSelected(0) }}
            onKeyDown={event => {
              if (!quickAccess.length || event.nativeEvent.isComposing) return
              if (event.key === "Enter" && current) go(current.id)
              if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                event.preventDefault()
                const count = quickAccess.length
                setSelected(index => (index + (event.key === "ArrowDown" ? 1 : -1) + count) % count)
              }
            }} />
          <button onClick={() => search.current?.close()} className="grid size-9 place-items-center rounded-lg hover:bg-slate-100"
            aria-label={lang === "vi" ? "Đóng tìm kiếm" : "Close search"}><X size={18} /></button>
        </div>
        <div id="screen-list" role="listbox" aria-label={lang === "vi" ? "Chức năng" : "Screens"} className="p-2 max-h-[52dvh] overflow-auto">
          {quickAccess.map(item => (
            <button type="button" role="option" tabIndex={-1} key={item.id} id={"screen-" + item.id}
              aria-selected={item === current} onClick={() => go(item.id)}
              className="flex items-center justify-between w-full gap-2 px-3 min-h-11 rounded-lg text-sm text-left hover:bg-slate-100 aria-selected:bg-blue-50 aria-selected:text-blue-700">
              {item.label}<span className="text-xs text-slate-500">{item.group}</span>
            </button>
          ))}
        </div>
        {!quickAccess.length && <p role="status" className="text-center pb-6 text-sm text-slate-500">{lang === "vi" ? "Không tìm thấy chức năng phù hợp" : "No matching screen"}</p>}
        <div className="hidden sm:block border-t px-5 py-3 text-xs text-slate-500" style={{ borderColor: "var(--border)" }}>
          {lang === "vi" ? "↑ ↓ Chọn   ·   Enter Mở   ·   Esc Đóng" : "↑ ↓ Select   ·   Enter Open   ·   Esc Close"}
        </div>
      </dialog>
    </header>
  )
}

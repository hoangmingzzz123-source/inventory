import { useId, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { useAuth } from "../contexts/AuthContext"
import { useDemo } from "../contexts/DemoContext"
import { useLang } from "../i18n/LangContext"
import { upsertCustomer, upsertSupplier, upsertWarehouse } from "../lib/dataService"
import { entryError, notifyMasterChanged, type EntryKind } from "../lib/masterEntry"

type Props = {
  kind: EntryKind
  onCreated: (row: { id: string; code: string; name: string }) => void
}

const saveEntry = { customers: upsertCustomer, suppliers: upsertSupplier, warehouses: upsertWarehouse }

export default function QuickMasterCreate({ kind, onCreated }: Props) {
  const { profile, can } = useAuth()
  const { isDemo } = useDemo()
  const { lang } = useLang()
  const vi = lang === "vi"
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  if (!can("Master Data", "create")) return null
  const title = {
    customers: vi ? "Thêm khách hàng" : "Add customer",
    suppliers: vi ? "Thêm NCC" : "Add supplier",
    warehouses: vi ? "Thêm kho" : "Add warehouse",
  }[kind]
  const fields = [
    ["code", vi ? "Mã" : "Code"], ["name", vi ? "Tên" : "Name"],
    ...(kind === "customers" ? [["representative", vi ? "Người liên hệ" : "Contact person"]] : []),
    ...(kind === "warehouses" ? [["manager", vi ? "Thủ kho" : "Manager"]] : [
      ["phone", vi ? "Điện thoại" : "Phone", "tel"], ["email", "Email", "email"],
      ["tax_code", vi ? "Mã số thuế" : "Tax code"],
    ]),
    ["address", vi ? "Địa chỉ" : "Address"],
  ]
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    event.stopPropagation()
    if (busy) return
    setBusy(true)
    setError("")
    const input = Object.fromEntries(new FormData(event.currentTarget))
    try {
      const result = await saveEntry[kind](input, { isDemo, orgId: profile?.org_id })
      if (result.error) throw result.error
      if (!result.data?.id) throw new Error(vi ? "Chưa lấy được mã bản ghi." : "Missing record ID.")
      onCreated(result.data)
      notifyMasterChanged(kind)
      dialog.current?.close()
    } catch (err: any) {
      setError(entryError(err, vi))
    } finally {
      setBusy(false)
    }
  }
  return <>
    <button type="button" className="text-[11px] font-semibold text-blue-700 hover:underline"
      onClick={() => { setError(""); dialog.current?.showModal() }}>+ {title}</button>
    {createPortal(
      <dialog ref={dialog} aria-labelledby={titleId}
        className="m-auto max-h-[90dvh] w-[min(92vw,30rem)] overflow-auto rounded-2xl bg-white p-5 text-slate-800 shadow-2xl backdrop:bg-black/40"
        onClick={e => e.stopPropagation()} onCancel={e => { if (busy) e.preventDefault() }}
        onClose={e => e.currentTarget.querySelector("form")?.reset()}>
        <h3 id={titleId} className="mb-4 text-base font-semibold">{title}</h3>
        <form onSubmit={submit}>
          <fieldset disabled={busy} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {fields.map(([key, label, type]) => {
              const required = key === "name" || key === "code"
              return <label key={key} className={`text-xs font-medium ${key === "address" ? "sm:col-span-2" : ""}`}>
                {label}{required && " *"}
                <input name={key} required={required} type={type ?? "text"}
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-base focus:border-blue-500 sm:text-sm" />
              </label>
            })}
          </fieldset>
          {error && <p role="alert" className="mt-3 text-xs text-red-700">{error}</p>}
          <div className="mt-5 flex justify-end gap-2 text-sm">
            <button type="button" disabled={busy} className="rounded-lg border px-4 py-2" onClick={() => dialog.current?.close()}>{vi ? "Hủy" : "Cancel"}</button>
            <button type="submit" disabled={busy} className="rounded-lg bg-blue-600 px-4 py-2 font-medium text-white disabled:opacity-50">
              {busy ? "…" : vi ? "Lưu và chọn" : "Save and select"}
            </button>
          </div>
        </form>
      </dialog>, document.body)}
  </>
}

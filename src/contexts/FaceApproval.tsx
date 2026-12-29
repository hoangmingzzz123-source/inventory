import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react"
import { Camera, QrCode, ShieldCheck, X } from "lucide-react"
import { QRCodeSVG } from "qrcode.react"
import FaceCamera from "../components/FaceCamera"
import { matchFace, finish, phoneUrl, purposes, rpc, startApproval, type Approval, type Channel, type RequestInfo, type Staff } from "../lib/faceApproval"
import { useAuth } from "./AuthContext"
import { showAppToast } from "../lib/appEvents"

type Result = "unconfigured" | "approved" | "cancelled"
type Task = RequestInfo & { staff: Staff[]; resolve: (result: Result) => void }
const Context = createContext<((info: RequestInfo) => Promise<Result>) | null>(null)
export function useFaceApproval() {
  const guard = useContext(Context)
  if (!guard) throw new Error("Missing approval provider")
  return guard
}

export default function FaceApprovalProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  const [task, setTask] = useState<Task | null>(null)
  const busy = useRef(false)
  const active = useRef(false)
  useEffect(() => {
    active.current = true
    return () => { active.current = false }
  }, [])
  async function guard(info: RequestInfo): Promise<Result> {
    if (!user) return "unconfigured" // Offline sample data only.
    if (busy.current) return "cancelled"
    busy.current = true
    try {
      const staff = await rpc<Staff[]>("face_directory", { p_purpose: info.purpose })
      if (!active.current) return "cancelled"
      if (staff.length === 0) return "unconfigured"
      return await new Promise<Result>(resolve => setTask({ ...info, staff, resolve }))
    } catch (e) {
      showAppToast(e)
      return "cancelled"
    } finally { busy.current = false }
  }
  return <Context.Provider value={guard}>
    {children}
    {task && <ApprovalDialog task={task} close={result => { setTask(null); task.resolve(result) }} />}
  </Context.Provider>
}

function ApprovalDialog({ task, close }: { task: Task; close: (result: Result) => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [staffId,setStaffId] = useState(task.staff.length === 1 ? task.staff[0].id : "")
  const [request,setRequest] = useState<Approval>()
  const [error,setError] = useState("")
  const [working,setWorking] = useState(false)
  const [now,setNow] = useState(Date.now)
  const active = useRef(true)
  const pending = useRef<Approval | undefined>(undefined)
  const lock = useRef(false)
  const staff = task.staff.find(person => person.id === staffId)
  const [enabled,setEnabled] = useState(Boolean(navigator.mediaDevices?.getUserMedia))
  useEffect(() => {
    navigator.mediaDevices?.enumerateDevices?.().then(devices => {
      if (devices.length && !devices.some(device => device.kind === "videoinput")) setEnabled(false)
    }).catch(() => {})
  },[])
  useEffect(() => {
    active.current = true
    const node = dialog.current!
    node.showModal()
    const clock = setInterval(() => setNow(Date.now()),1000)
    return () => {
      active.current = false
      clearInterval(clock)
      node.close()
      if (pending.current) void finish(task,pending.current,true).catch(() => {})
    }
  },[task])

  function settle(result: Result) {
    pending.current = undefined
    close(result)
  }

  async function begin(channel: Channel | "cancel") {
    if (lock.current) return
    lock.current = true
    setWorking(true)
    setError("")
    try {
      const old = pending.current
      pending.current = undefined
      setRequest(undefined)
      if (old) {
        const state = await finish(task,old,true)
        if (state === "spent") { settle("approved"); return }
      }
      if (channel === "cancel") { settle("cancelled"); return }
      if (!active.current) return
      const next = await startApproval(task,staffId,channel)
      if (!active.current) { await finish(task,next,true); return }
      pending.current = next
      setNow(Date.now())
      setRequest(next)
    } catch (e: any) {
      if (channel === "cancel") settle("cancelled")
      else setError(e.message)
    } finally { lock.current = false; setWorking(false) }
  }

  useEffect(() => {
    if (!request) return
    let timeout: ReturnType<typeof setTimeout>
    let disposed = false
    async function poll(current: Approval) {
      if (disposed || pending.current !== current) return
      try {
        const state = await finish(task,current)
        if (disposed || pending.current !== current) return
        if (state === "pending") { timeout = setTimeout(() => void poll(current), 1600); return }
        if (state === "approved") { settle("approved"); return }
        pending.current = undefined
        setRequest(undefined)
        setError(state === "failed" ? "Chưa xác minh được khuôn mặt. Kiểm tra người đã chọn và ánh sáng rồi thử lại." : "Yêu cầu đã hết hạn hoặc bị hủy.")
      } catch (e: any) {
        if (disposed || pending.current !== current) return
        setError(e.message)
        setRequest(undefined)
      }
    }
    timeout = setTimeout(() => void poll(request),1200)
    return () => { disposed = true; clearTimeout(timeout) }
  },[request,task])
  const seconds = request ? Math.min(180,Math.max(0,Math.ceil((Date.parse(request.expires)-now)/1000))) : 0

  return <dialog ref={dialog} aria-label="Xác thực thao tác" aria-modal="true" onCancel={e => { e.preventDefault(); void begin("cancel") }}
    className="fixed inset-0 m-auto max-h-[92dvh] w-[min(94vw,440px)] overflow-auto rounded-3xl bg-white p-5 text-slate-800 shadow-2xl backdrop:bg-slate-950/65">
    <div className="flex items-center justify-between">
      <span className="flex items-center gap-2 text-xs font-semibold text-teal-700"><ShieldCheck size={18}/> XÁC THỰC · DEMO</span>
      <button aria-label="Hủy xác thực" disabled={working} onClick={() => void begin("cancel")} className="rounded-xl p-2 hover:bg-slate-100"><X size={18}/></button>
    </div>
    <h2 className="mt-2 text-lg font-bold">{purposes[task.purpose]}</h2>
    <p className="mt-1 break-words text-sm text-slate-500">{task.reference}</p>
    {error && <p role="alert" className="my-2 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
    {!request ? <div className="mt-5 space-y-4">
      <label className="block text-xs font-medium">Nhân viên xác thực
        <select value={staffId} disabled={working} onChange={e => setStaffId(e.target.value)} className="mt-2 h-11 w-full rounded-xl border border-slate-200 px-3 text-sm">
          <option value="">Chọn nhân viên</option>
          {task.staff.map(s=><option key={s.id} value={s.id}>{s.name} · {s.title}</option>)}
        </select>
      </label>
      <p className="text-xs leading-5 text-slate-500">Chỉ tiếp tục khi đồng ý đối chiếu khuôn mặt cho thao tác này. Nhìn thẳng vào camera. Chỉ nghiêng đầu khi có hướng dẫn. Hệ thống ghi nhật ký xác thực và không lưu ảnh.</p>
      {enabled && <button className="flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 py-3 text-sm font-semibold text-white disabled:opacity-50" disabled={!staff || working} onClick={() => void begin("camera")}><Camera size={17}/> Dùng camera thiết bị</button>}
      <button className="flex w-full items-center justify-center gap-2 rounded-xl border border-blue-200 bg-blue-50 py-3 text-sm font-semibold text-blue-700 disabled:opacity-50" disabled={!staff || working} onClick={() => void begin("qr")}><QrCode size={17}/> Quét QR bằng điện thoại</button>
    </div> : <>
      <div className="my-4 flex items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2 text-xs"><span className="truncate">{staff?.name} · {staff?.title}</span><span className="shrink-0 font-mono">{Math.floor(seconds/60)}:{String(seconds%60).padStart(2,"0")}</span></div>
      {request.channel === "qr" ? <div className="text-center">
        <QRCodeSVG className="mx-auto rounded-xl bg-white" size={232} level="M" marginSize={4} value={phoneUrl(request.phone)}/>
        <p className="mt-2 text-sm font-semibold">Đang chờ điện thoại xác thực…</p>
        <p className="mt-1 text-xs leading-5 text-slate-500">Dùng camera điện thoại quét mã. Không cần đăng nhập. Giữ cửa sổ này mở và không chia sẻ mã.</p>
      </div> : <FaceCamera direction={request.direction} onUnavailable={() => void begin("qr")} onSamples={async scan => {
        await matchFace(request.phone, scan)
      }}/>}
      {(enabled || request.channel === "camera") && <button disabled={working} className="mt-3 w-full rounded-xl border border-slate-200 p-2.5 text-sm font-medium" onClick={() => void begin(request.channel === "qr" ? "camera" : "qr")}>{request.channel === "qr" ? "Dùng camera thiết bị" : "Chuyển sang mã QR"}</button>}
    </>}
  </dialog>
}

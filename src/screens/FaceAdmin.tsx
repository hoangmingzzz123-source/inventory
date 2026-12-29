import type { FaceScan } from "../lib/facePolicy"
import { useEffect, useState } from "react"
import {
  Camera,
  History,
  RefreshCw,
  ScanFace,
  Trash2,
  UserRound,
} from "lucide-react"
import FaceCamera from "../components/FaceCamera"
import { confirmAppAction, showAppToast } from "../lib/appEvents"
import { purposes, rpc, type Direction, type Staff } from "../lib/faceApproval"
import { formatDateTimeUtc7 } from "../lib/dateUtils"

type Entry = {
  id: number
  staff_name: string
  job_title: string
  reference: string
  requester: string
  purpose: keyof typeof actions
  channel: string
  method: keyof typeof methods | null
  result: keyof typeof outcomes
  occurred_at: string
}
const actions = { ...purposes, enroll: "Đăng ký", revoke: "Thu hồi" }
const methods = {
  passive: "Nhìn thẳng",
  challenge: "Kiểm tra bổ sung",
  enroll: "Đa góc",
  blocked: "Chưa đạt kiểm tra",
}
const outcomes = {
  requested: "Đã yêu cầu",
  matched: "Đã khớp",
  failed: "Không đạt",
  approved: "Đã cho phép",
  expired: "Hết hạn",
  cancelled: "Đã hủy",
  enrolled: "Đã đăng ký",
  revoked: "Đã thu hồi",
}

export default function FaceAdmin() {
  const [staff, setStaff] = useState<Staff[]>([])
  const [events, setEvents] = useState<Entry[]>([])
  const [history, setHistory] = useState<number[]>([])
  const [name, setName] = useState("")
  const [title, setTitle] = useState("")
  const [consent, setConsent] = useState(false)
  const [direction, setDirection] = useState<Direction>()
  const [error, setError] = useState("")
  const [saving, setSaving] = useState(false)
  const reload = () => setHistory([])
  useEffect(() => {
    let active = true
    setError("")
    Promise.all([
      rpc<Staff[]>("face_directory", { p_purpose: "admin" }),
      rpc<Entry[]>("face_history", { p_before: history.at(-1) ?? null }),
    ])
      .then(([people, rows]) => {
        if (active) {
          setStaff(people)
          setEvents(rows)
        }
      })
      .catch((e) => {
        if (active) setError(e.message)
      })
    return () => {
      active = false
    }
  }, [history])

  async function enroll(scan: FaceScan) {
    setSaving(true)
    try {
      await rpc("face_enroll", {
        p_name: name.trim(),
        p_title: title.trim(),
        p_samples: scan.samples,
        p_checks: scan.checks,
        p_consent: consent,
      })
      setDirection(undefined)
      setName("")
      setTitle("")
      setConsent(false)
      reload()
      showAppToast("Đã đăng ký nhân viên và bật xác thực.", "success")
    } finally {
      setSaving(false)
    }
  }
  async function remove(person: Staff) {
    const last =
      staff.length === 1
        ? " Đây là nhân viên cuối cùng. Xác thực khuôn mặt sẽ tắt cho công ty."
        : ""
    if (
      !(await confirmAppAction(
        `Xóa mẫu khuôn mặt của ${person.name} và hủy các yêu cầu đang chờ?${last}`,
        { destructive: true, confirmLabel: "Thu hồi" },
      ))
    )
      return
    try {
      await rpc("face_revoke", { p_staff: person.id })
      reload()
    } catch (e) {
      showAppToast(e)
    }
  }
  const field =
    "mt-1 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm"
  return (
    <div className="mx-auto max-w-6xl space-y-4 p-3 sm:p-6">
      <div className="brand-band flex items-center gap-4 rounded-2xl p-5 text-white">
        <ScanFace size={38} className="shrink-0" />
        <div>
          <p className="text-[11px] font-bold tracking-wider text-blue-100">
            QUẢN TRỊ · DEMO
          </p>
          <h1 className="text-xl font-bold">Xác thực khuôn mặt</h1>
          <p className="mt-1 text-sm text-blue-100">
            {staff.length
              ? "Đang bật cho xuất báo giá và lưu cài đặt công ty, mặc định báo giá."
              : "Đăng ký nhân viên đầu tiên để bật xác thực cho cả công ty."}
          </p>
        </div>
      </div>
      {error && (
        <p
          role="alert"
          className="rounded-xl bg-red-50 p-3 text-sm text-red-700"
        >
          {error}
        </p>
      )}
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5">
          <h2 className="font-semibold">Đăng ký nhân viên</h2>
          {direction ? (
            <>
              <p className="text-sm">
                {name} · {title}
              </p>
              <FaceCamera enroll direction={direction} onSamples={enroll} />
              <button
                disabled={saving}
                onClick={() => setDirection(undefined)}
                className="w-full rounded-xl border border-slate-200 py-2 text-sm"
              >
                Hủy đăng ký
              </button>
            </>
          ) : (
            <>
              <label className="block text-xs font-medium">
                Họ và tên
                <input
                  className={field}
                  placeholder="Nhập tên nhân viên"
                  maxLength={100}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
              <label className="block text-xs font-medium">
                Chức vụ
                <input
                  className={field}
                  placeholder="Ví dụ Trưởng phòng kinh doanh"
                  maxLength={100}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </label>
              <label className="flex items-start gap-2 text-xs leading-5 text-slate-600">
                <input
                  className="mt-1"
                  type="checkbox"
                  checked={consent}
                  onChange={(e) => setConsent(e.target.checked)}
                />
                Nhân viên đã đồng ý lưu mẫu khuôn mặt để xác thực xuất báo giá
                và lưu cài đặt. Thu hồi sẽ xóa mẫu và giữ lại lịch sử thao tác.
              </label>
              <button
                disabled={!name.trim() || !title.trim() || !consent}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 py-3 text-sm font-semibold text-white disabled:opacity-50"
                onClick={() =>
                  setDirection(Math.random() < 0.5 ? "left" : "right")
                }
              >
                <Camera size={17} /> Mở camera đăng ký
              </button>
              <p className="text-xs leading-5 text-slate-500">
                Dùng thiết bị có camera đã đăng nhập Admin. Chỉ thử với người tự
                nguyện. Đăng ký một lần bằng cách nhìn thẳng, nghiêng đầu lần
                lượt sang hai bên rồi nhìn thẳng lại. Khi xác thực, chỉ nghiêng
                đầu nếu được yêu cầu. Kiểm tra chống giả mạo đang trong giai
                đoạn thử nghiệm.
              </p>
            </>
          )}
        </section>
        <section className="rounded-2xl border border-slate-200 bg-white p-5">
          <h2 className="font-semibold">Được phép xác thực · {staff.length}</h2>
          <p className="my-2 text-xs leading-5 text-slate-500">
            Mỗi người trong danh sách có thể xác thực cả hai nhóm thao tác. Tài
            khoản yêu cầu vẫn phải có quyền tương ứng.
          </p>
          <div className="max-h-72 divide-y divide-slate-100 overflow-y-auto">
            {!staff.length && (
              <p className="py-8 text-center text-sm text-slate-500">
                Chưa đăng ký khuôn mặt
              </p>
            )}
            {staff.map((s) => (
              <div className="flex items-center gap-3 py-3" key={s.id}>
                <UserRound size={18} className="shrink-0 text-blue-600" />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold">{s.name}</div>
                  <p className="truncate text-xs text-slate-500">{s.title}</p>
                </div>
                <button
                  onClick={() => void remove(s)}
                  className="flex items-center gap-1 rounded-lg px-2 py-2 text-xs text-red-600 hover:bg-red-50"
                >
                  <Trash2 size={14} /> Thu hồi
                </button>
              </div>
            ))}
          </div>
        </section>
      </div>
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <div className="flex items-center gap-2 p-4">
          <History size={18} />
          <h2 className="flex-1 font-semibold">Lịch sử xác thực</h2>
          <button aria-label="Làm mới" onClick={reload} className="p-2">
            <RefreshCw size={16} />
          </button>
        </div>
        <div className="max-h-80 overflow-auto">
          <table className="w-full min-w-[810px] text-left text-xs">
            <thead className="sticky top-0 bg-slate-50 text-slate-600">
              <tr>
                {[
                  "Thời gian",
                  "Tài khoản yêu cầu",
                  "Nhân viên được chọn",
                  "Mục đích",
                  "Thiết bị và cách quét",
                  "Kết quả",
                ].map((h) => (
                  <th key={h} className="p-3">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {events.map((e) => (
                <tr className="border-t border-slate-100" key={e.id}>
                  <td className="p-3">{formatDateTimeUtc7(e.occurred_at)}</td>
                  <td className="p-3">{e.requester}</td>
                  <td className="p-3">
                    {e.staff_name}
                    <div className="text-slate-500">{e.job_title}</div>
                  </td>
                  <td className="p-3">
                    {actions[e.purpose]}
                    <div className="text-slate-500">{e.reference}</div>
                  </td>
                  <td className="p-3">
                    {e.channel === "qr"
                      ? "QR"
                      : e.channel === "camera"
                        ? "Camera"
                        : "—"}
                    {e.method && (
                      <div className="text-slate-500">{methods[e.method]}</div>
                    )}
                  </td>
                  <td className="p-3">
                    <span
                      className={
                        e.result === "approved" || e.result === "matched"
                          ? "font-semibold text-teal-700"
                          : e.result === "failed"
                            ? "text-red-600"
                            : ""
                      }
                    >
                      {outcomes[e.result]}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!events.length && (
            <p className="p-5 text-center text-xs text-slate-500">
              Chưa có bản ghi
            </p>
          )}
        </div>
        <div className="flex items-center justify-end gap-3 border-t border-slate-200 p-3 text-xs">
          <button
            disabled={!history.length}
            className="rounded-lg border border-slate-200 p-2 disabled:opacity-40"
            onClick={() => setHistory((h) => h.slice(0, -1))}
          >
            Trước
          </button>{" "}
          Trang {history.length + 1}
          <button
            disabled={events.length < 20}
            className="rounded-lg border border-slate-200 p-2 disabled:opacity-40"
            onClick={() =>
              setHistory((h) => [...h, events[events.length - 1].id])
            }
          >
            Sau
          </button>
        </div>
      </section>
    </div>
  )
}

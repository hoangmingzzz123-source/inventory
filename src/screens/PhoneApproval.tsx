import { useEffect, useState } from "react"
import { ShieldCheck, Smartphone } from "lucide-react"
import FaceCamera from "../components/FaceCamera"
import { rpc, purposes, type Prompt } from "../lib/faceApproval"

export default function PhoneApproval() {
  const [token] = useState(() => location.hash.slice(1))
  const [prompt, setPrompt] = useState<Prompt>()
  const [started, setStarted] = useState(false)
  const [result, setResult] = useState("")
  const [success, setSuccess] = useState(false)
  useEffect(() => {
    history.replaceState(null, "", location.pathname + "?face=1")
    let active = true
    if (!/^[a-f0-9]{64}$/.test(token)) setResult("Hãy quét mã mới từ máy tính.")
    else
      void rpc<Prompt | null>("face_prompt", { p_phone: token })
        .then((data) => {
          if (!active) return
          if (data) setPrompt(data)
          else setResult("Mã đã hết hạn hoặc đã sử dụng. Vui lòng tạo mã mới.")
        })
        .catch((e) => {
          if (active) setResult(e.message)
        })
    return () => {
      active = false
    }
  }, [token])
  useEffect(() => {
    if (!prompt || result) return
    const timer = setTimeout(
      () => setResult("Mã đã hết hạn. Hãy tạo lại mã trên máy tính."),
      Math.max(0, Date.parse(prompt.expires) - Date.now()),
    )
    return () => clearTimeout(timer)
  }, [prompt, result])
  return (
    <main className="grid min-h-dvh place-items-center bg-slate-950 p-4">
      <section className="w-full max-w-md space-y-4 rounded-3xl bg-white p-5 text-slate-900">
        <div className="flex items-center gap-2 text-xs font-semibold text-teal-700">
          <Smartphone size={18} /> WarehouseOS · XÁC THỰC MỘT LẦN
        </div>
        <h1 className="text-xl font-bold">
          {prompt ? purposes[prompt.purpose] : "Xác thực bằng điện thoại"}
        </h1>
        {prompt && (
          <p className="break-words text-sm text-slate-600">
            {prompt.reference}
          </p>
        )}
        {result ? (
          <div
            role="status"
            className={
              success
                ? "rounded-xl bg-teal-50 p-4 text-teal-800"
                : "rounded-xl bg-orange-50 p-4 text-orange-900"
            }
          >
            {result}
          </div>
        ) : !prompt ? (
          <p>Đang kiểm tra mã…</p>
        ) : started ? (
          <FaceCamera
            direction={prompt.direction}
            onSamples={async (samples) => {
              const ok = await rpc<boolean>("face_match", {
                p_phone: token,
                p_samples: samples,
              })
              setSuccess(ok)
              setResult(
                ok
                  ? "Đã đối chiếu thành công. Quay lại máy tính để kiểm tra thao tác."
                  : "Không khớp hoặc mã đã hết hạn. Hãy tạo yêu cầu mới.",
              )
            }}
          />
        ) : (
          <>
            <p className="text-sm leading-6">
              Chỉ đồng ý nếu chính bạn yêu cầu thao tác trên. Mẫu khuôn mặt sẽ
              được đối chiếu một lần và ghi nhận kết quả. Không lưu ảnh hoặc
              video.
            </p>
            <button
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 py-3 font-semibold text-white"
              onClick={() => setStarted(true)}
            >
              <ShieldCheck size={18} /> Đồng ý và mở camera
            </button>
          </>
        )}
        <p className="text-xs text-slate-500">
          Bản thử nghiệm · Không cần đăng nhập
        </p>
      </section>
    </main>
  )
}

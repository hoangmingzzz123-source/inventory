import { useEffect, useRef, useState } from "react"
import { ScanFace, VideoOff } from "lucide-react"
import type { Direction } from "../lib/faceApproval"
import type { FaceScan } from "../lib/facePolicy"
import { capture, type Feedback } from "../lib/faceCapture"

export default function FaceCamera({
  direction,
  enroll = false,
  onSamples,
  onUnavailable,
}: {
  direction: Direction
  enroll?: boolean
  onSamples: (scan: FaceScan) => Promise<void>
  onUnavailable?: () => void
}) {
  const video = useRef<HTMLVideoElement>(null)
  const [hint, setHint] = useState<Feedback>({
    text: "Đang mở camera…",
    phase: "Chuẩn bị",
    progress: 0,
  })
  const [error, setError] = useState("")
  const [retry, setRetry] = useState(0)
  const callbacks = useRef({ onSamples, onUnavailable })
  callbacks.current = { onSamples, onUnavailable }
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    const player = video.current!
    let stream: MediaStream | undefined
    const stop = () => {
      stream?.getTracks().forEach((track) => track.stop())
      player.srcObject = null
    }
    let opening = true
    const pause = () => {
      if (!document.hidden || signal.aborted || (!stream && !opening)) return
      controller.abort()
      stop()
      setError("Camera đã dừng khi rời trang.")
    }
    document.addEventListener("visibilitychange", pause)
    async function scan() {
      setHint({ text: "Đang mở camera…", phase: "Chuẩn bị", progress: 0 })
      setError("")
      try {
        if (document.hidden) {
          pause()
          return
        }
        if (!navigator.mediaDevices?.getUserMedia)
          throw new Error("Cần trình duyệt hỗ trợ camera và HTTPS.")
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "user", width: { ideal: 640 } },
          audio: false,
        })
        if (signal.aborted) {
          stream.getTracks().forEach((track) => track.stop())
          return
        }
        player.srcObject = stream
        await player.play()
        opening = false
        const samples = await capture(
          player,
          direction,
          enroll,
          signal,
          setHint,
        )
        if (signal.aborted) return
        stop()
        stream = undefined
        setHint({ text: "Đang kiểm tra…", phase: "Đối chiếu", progress: 1 })
        await callbacks.current.onSamples(samples)
      } catch (e: any) {
        if (signal.aborted) return
        stop()
        stream = undefined
        if (opening && callbacks.current.onUnavailable) {
          callbacks.current.onUnavailable()
          return
        }
        setError(
          e?.name === "NotAllowedError"
            ? "Hãy cấp quyền camera trong trình duyệt."
            : e?.message || "Không mở được camera.",
        )
      }
    }
    void scan()
    return () => {
      controller.abort()
      stop()
      document.removeEventListener("visibilitychange", pause)
    }
  }, [direction, enroll, retry])
  return (
    <div className="space-y-3">
      <div className="relative mx-auto aspect-[4/3] max-h-72 overflow-hidden rounded-2xl bg-slate-950">
        <video
          ref={video}
          autoPlay
          muted
          playsInline
          className="h-full w-full -scale-x-100 object-cover"
        />
        <div className="pointer-events-none absolute inset-y-[7%] left-1/2 aspect-[4/5] -translate-x-1/2 rounded-[50%] border-2 border-teal-300/80 shadow-[0_0_0_120px_#02061766]" />
      </div>
      {!error && (
        <div className="space-y-1.5">
          <div className="flex justify-between text-xs font-semibold text-slate-600">
            <span>{hint.phase}</span>
            <span className="tabular-nums">
              {Math.round(hint.progress * 100)}%
            </span>
          </div>
          <div
            role="progressbar"
            aria-label={hint.phase}
            aria-valuenow={Math.round(hint.progress * 100)}
            className="h-1.5 overflow-hidden rounded-full bg-slate-100"
          >
            <div
              className="h-full rounded-full bg-teal-500 motion-safe:transition-all"
              style={{ width: hint.progress * 100 + "%" }}
            />
          </div>
        </div>
      )}
      <div
        role="status"
        className="flex items-center justify-center gap-2 text-center text-sm font-semibold"
      >
        {error ? (
          <VideoOff size={18} />
        ) : (
          <ScanFace className="text-teal-600" size={20} />
        )}
        {error || hint.text}
      </div>
      {error && (
        <button
          className="w-full rounded-xl border py-2 text-sm"
          onClick={() => setRetry((n) => n + 1)}
        >
          Thử lại camera
        </button>
      )}
    </div>
  )
}

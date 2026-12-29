import { useEffect, useRef, useState } from "react"
import { ScanFace, VideoOff } from "lucide-react"
import type { Direction } from "../lib/faceApproval"
import { capture } from "../lib/faceCapture"

export default function FaceCamera({
  direction,
  onSamples,
  onUnavailable,
}: {
  direction: Direction
  onSamples: (samples: number[][]) => Promise<void>
  onUnavailable?: () => void
}) {
  const video = useRef<HTMLVideoElement>(null)
  const [hint, setHint] = useState("Đang mở camera…")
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
    const pause = () => {
      if (!document.hidden || !stream) return
      controller.abort()
      stop()
      setError("Camera đã dừng khi rời trang.")
    }
    document.addEventListener("visibilitychange", pause)
    async function scan() {
      setHint("Đang mở camera…")
      setError("")
      let opening = true
      try {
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
        const samples = await capture(player, direction, signal, setHint)
        if (signal.aborted) return
        stop()
        stream = undefined
        setHint("Đang kiểm tra…")
        await callbacks.current.onSamples(samples)
      } catch (e: any) {
        if (signal.aborted) return
        stop()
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
  }, [direction, retry])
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
      <div
        role="status"
        className="flex items-center justify-center gap-2 text-center text-sm font-semibold"
      >
        {error ? (
          <VideoOff size={18} />
        ) : (
          <ScanFace className="text-teal-600" size={20} />
        )}
        {error || hint}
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

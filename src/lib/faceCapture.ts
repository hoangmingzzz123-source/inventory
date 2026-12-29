import type { Direction } from "./faceApproval"
import { loadLiveness } from "./faceLiveness"
import {
  nextStep,
  poseMatches,
  qualityIssue,
  type FaceScan,
  type Pose,
} from "./facePolicy"

async function loadModels() {
  const api = await import("@vladmandic/face-api/dist/face-api.esm.js")
  // The bundled WASM backend requires an additional binary. Prefer local
  // WebGL with a CPU fallback on devices without a supported GPU.
  const backend = api.tf as unknown as {
    setBackend: (name: "webgl" | "cpu") => Promise<boolean>
    ready: () => Promise<void>
  }
  if (!(await backend.setBackend("webgl").catch(() => false)))
    await backend.setBackend("cpu")
  await backend.ready()
  const root = import.meta.env.BASE_URL + "face-models"
  await Promise.all(
    [
      api.nets.tinyFaceDetector,
      api.nets.faceLandmark68Net,
      api.nets.faceRecognitionNet,
    ]
      .filter((net) => !net.isLoaded)
      .map((net) => net.loadFromUri(root)),
  )
  return { api, score: await loadLiveness(api.tf, root) }
}
let models: ReturnType<typeof loadModels> | undefined

export type Feedback = { text: string; progress: number; phase: string }

function instruction(pose: Pose, n: number) {
  if (pose === "front")
    return n >= 5 ? "Trở lại nhìn thẳng" : "Nhìn thẳng vào camera"
  return pose === "left" ? "Nghiêng đầu sang trái" : "Nghiêng đầu sang phải"
}

// Camera-only demo. PAD is local and cannot attest to an unmodified browser.
export async function capture(
  video: HTMLVideoElement,
  direction: Direction,
  enroll: boolean,
  signal: AbortSignal,
  feedback: (state: Feedback) => void,
): Promise<FaceScan> {
  feedback({
    text: "Đang nạp mô hình trên thiết bị…",
    progress: 0,
    phase: "Chuẩn bị",
  })
  models ??= loadModels().catch(() => {
    models = undefined
    throw new Error(
      "Không tải được mô hình xác thực. Kiểm tra kết nối rồi thử lại.",
    )
  })
  const { api, score } = await models
  signal.throwIfAborted()
  const detector = new api.TinyFaceDetectorOptions({
    inputSize: 320,
    scoreThreshold: 0.55,
  })
  const until = performance.now() + 60000
  const frame = document.createElement("canvas")
  const scale = Math.min(1, 640 / Math.max(video.videoWidth, video.videoHeight))
  frame.width = Math.round(video.videoWidth * scale)
  frame.height = Math.round(video.videoHeight * scale)
  const ctx = frame.getContext("2d")!
  const crop = document.createElement("canvas")
  crop.width = crop.height = 128
  const face = crop.getContext("2d", { willReadFrequently: true })!
  const { samples, checks }: FaceScan = { samples: [], checks: [] }
  let previous: Uint8ClampedArray | undefined
  let lastFrame = -1
  let stable = 0
  const reset = (text: string) => {
    stable = samples.length = checks.length = 0
    previous = undefined
    feedback({ text, progress: 0, phase: "Căn chỉnh" })
  }
  const blocked = (): FaceScan => {
    if (enroll)
      throw new Error(
        "Không xác nhận được người thật. Kiểm tra ánh sáng và thử lại.",
      )
    // Consume this request and log a rejection without sending any vectors.
    return { samples: [], checks: [] }
  }
  while (performance.now() < until) {
    signal.throwIfAborted()
    const n = checks.length
    const step = nextStep(checks, direction, enroll)
    if (step === "blocked") return blocked()
    if (step === "passive" || step === "challenge" || step === "enroll")
      return { samples, checks }
    const phase = enroll
      ? "Đăng ký"
      : n >= 5
        ? "Kiểm tra bổ sung"
        : "Kiểm tra tự động"
    const progress = enroll ? n / 8 : n < 5 ? n / 5 : (n + 3) / 10
    const hint = (text: string) => feedback({ text, progress, phase })
    await new Promise((resolve) => setTimeout(resolve, 180))
    signal.throwIfAborted()
    if (video.readyState < 2 || video.currentTime <= lastFrame) {
      reset("Đang chờ tín hiệu camera…")
      continue
    }
    lastFrame = video.currentTime
    ctx.drawImage(video, 0, 0, frame.width, frame.height)
    const faces = await api.detectAllFaces(frame, detector).withFaceLandmarks()
    signal.throwIfAborted()
    if (faces.length !== 1) {
      reset(
        faces.length
          ? "Chỉ một người trong khung hình"
          : "Đưa khuôn mặt vào khung hình",
      )
      continue
    }
    const {
      detection: { box },
      landmarks: { positions: points },
      alignedRect,
    } = faces[0]
    const cx = box.x + box.width / 2,
      cy = box.y + box.height / 2
    const short = Math.min(frame.width, frame.height)
    if (box.width < Math.max(105, short * 0.29)) {
      reset("Di chuyển gần camera hơn")
      continue
    }
    if (Math.max(box.width, box.height) > short * 0.88) {
      reset("Lùi ra xa camera một chút")
      continue
    }
    if (
      Math.abs(cx - frame.width / 2) > short * 0.21 ||
      Math.abs(cy - frame.height / 2) > short * 0.21
    ) {
      reset("Đưa mặt vào giữa khung")
      continue
    }
    const dx = points[45].x - points[36].x,
      dy = points[45].y - points[36].y
    const radians = Math.atan2(dy, dx)
    const roll = Math.round((radians * 1800) / Math.PI) / 10
    // Project the nose onto the eye axis so head roll does not look like yaw.
    const nose =
      ((points[30].x - points[36].x) * dx +
        (points[30].y - points[36].y) * dy) /
      (dx * dx + dy * dy)
    if (
      !Number.isFinite(nose) ||
      Math.abs(nose - 0.5) > 0.2 ||
      !poseMatches(roll, step)
    ) {
      hint(instruction(step, n))
      stable = 0
      continue
    }
    if (++stable < 2) {
      hint(instruction(step, n))
      continue
    }
    face.save()
    face.fillStyle = "black"
    face.fillRect(0, 0, 128, 128)
    face.translate(64, 64)
    face.rotate(-radians)
    const zoom = 128 / (Math.max(box.width, box.height) * 1.35)
    face.scale(zoom, zoom)
    face.drawImage(frame, -cx, -cy)
    face.restore()
    const pixels = face.getImageData(0, 0, 128, 128).data
    const issue = qualityIssue(pixels, previous)
    if (issue) {
      reset(issue)
      continue
    }
    hint(instruction(step, n))
    const check = await score(pixels, roll)
    signal.throwIfAborted()
    checks.push(check)
    if (nextStep(checks, direction, enroll) === "blocked") return blocked()
    const [input] = await api.extractFaces(frame, [alignedRect])
    const vector = (await api.computeFaceDescriptor(input)) as Float32Array
    signal.throwIfAborted()
    if (vector.length !== 128 || !vector.every(Number.isFinite))
      throw new Error("Không đọc được mẫu khuôn mặt. Vui lòng thử lại.")
    if (
      samples.length &&
      (api.euclideanDistance(samples[0], vector) > 0.48 ||
        api.euclideanDistance(samples[n - 1], vector) === 0)
    )
      return blocked()
    samples.push(Array.from(vector))
    previous = pixels
    if (samples.length >= 5) stable = 0
  }
  throw new Error("Đã hết thời gian quét. Vui lòng thử lại.")
}

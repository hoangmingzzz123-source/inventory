import type { Direction } from "./faceApproval"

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
    ].map((net) => net.loadFromUri(root)),
  )
  return api
}
let models: ReturnType<typeof loadModels> | undefined

// This client-side pose challenge is a demo, not certified presentation attack detection.
export async function capture(
  video: HTMLVideoElement,
  direction: Direction,
  signal: AbortSignal,
  hint: (text: string) => void,
) {
  hint("Đang nạp mô hình trên thiết bị…")
  models ??= loadModels().catch((error) => {
    models = undefined
    throw error
  })
  const api = await models
  signal.throwIfAborted()
  const detector = new api.TinyFaceDetectorOptions({
    inputSize: 320,
    scoreThreshold: 0.55,
  })
  const samples: number[][] = []
  const instructions = [
    "Nhìn thẳng vào camera",
    direction === "left" ? "Nghiêng đầu sang trái" : "Nghiêng đầu sang phải",
    "Trở lại nhìn thẳng",
  ]
  const until = Date.now() + 60000
  const frame = document.createElement("canvas")
  frame.width = Math.min(640, video.videoWidth)
  frame.height = Math.round(
    (video.videoHeight * frame.width) / video.videoWidth,
  )
  const ctx = frame.getContext("2d")!
  let stable = 0
  while (!signal.aborted && Date.now() < until) {
    await new Promise((resolve) => setTimeout(resolve, 120))
    if (signal.aborted) break
    ctx.drawImage(video, 0, 0, frame.width, frame.height)
    const faces = await api.detectAllFaces(frame, detector).withFaceLandmarks()
    if (signal.aborted) break
    let issue = ""
    if (faces.length !== 1)
      issue = faces.length
        ? "Chỉ một người trong khung hình"
        : "Đưa khuôn mặt vào khung hình"
    else {
      const box = faces[0].detection.box
      if (box.width < frame.width * 0.23) issue = "Di chuyển gần camera hơn"
      else if (
        Math.abs(box.x + box.width / 2 - frame.width / 2) >
        frame.width * 0.21
      )
        issue = "Đưa mặt vào giữa khung"
    }
    if (issue) {
      hint(issue)
      stable = 0
      samples.length = 0
      continue
    }
    const pose = samples.length
    hint(`${pose + 1}/3 · ${instructions[pose]}`)
    const points = faces[0].landmarks.positions
    // Mirrored front camera. A positive slope tilts left on screen.
    const angle =
      (Math.atan2(points[45].y - points[36].y, points[45].x - points[36].x) *
        180) /
      Math.PI
    const correct =
      pose !== 1
        ? Math.abs(angle) < 8
        : angle * (direction === "left" ? 1 : -1) > 13
    if (!correct) {
      stable = 0
      continue
    }
    if (++stable < 2) continue
    const input = await api.extractFaces(frame, [faces[0].alignedRect])
    const vector = (await api.computeFaceDescriptor(input[0])) as Float32Array
    if (samples.length && api.euclideanDistance(samples[0], vector) > 0.48)
      throw new Error("Khuôn mặt thay đổi. Hãy thử lại.")
    samples.push(Array.from(vector))
    stable = 0
    if (samples.length === 3) return samples
  }
  throw new Error("Đã hết thời gian quét. Vui lòng thử lại.")
}

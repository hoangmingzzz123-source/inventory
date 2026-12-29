import type { Direction } from "./faceApproval"

// Demo operating points. Keep in sync with face_demo.capture_method.
// Each row belongs to the exact frame that produced the corresponding vector.
export type Check = [real: number, live: number, roll: number]
export type FaceScan = { samples: number[][]; checks: Check[] }
export type Pose = "front" | Direction
export type Step = Pose | "passive" | "challenge" | "enroll" | "blocked"

export function poseMatches(roll: number, pose: Pose) {
  if (pose === "front") return Math.abs(roll) <= 8
  // Mirrored front camera. A positive slope tilts left on screen.
  const tilt = pose === "left" ? roll : -roll
  return tilt >= 13 && tilt <= 28
}

export function nextStep(
  checks: Check[],
  direction: Direction,
  enroll: boolean,
): Step {
  let strong = 0,
    usable = 0
  const opposite = direction === "left" ? "right" : "left"
  for (const [i, [real, live, roll]] of checks.entries()) {
    const expected =
      i < 5
        ? "front"
        : i === 5
          ? direction
          : enroll && i === 6
            ? opposite
            : "front"
    if (
      !poseMatches(roll, expected) ||
      ![real, live].every((x) => Number.isFinite(x) && x >= 0.1 && x <= 1)
    )
      return "blocked"
    const score = Math.min(real, live)
    if (i < 5) {
      if (score >= 0.6) strong++
      if (score >= 0.35) usable++
    } else if (score < 0.35) return "blocked"
  }
  if (checks.length < 5) return "front"
  if (usable < 3) return "blocked"
  if (!enroll && strong >= 4 && usable === 5)
    return checks.length === 5 ? "passive" : "blocked"
  if (checks.length === 5) return direction
  if (enroll && checks.length === 6) return opposite
  const size = enroll ? 8 : 7
  if (checks.length < size) return "front"
  if (checks.length > size) return "blocked"
  return enroll ? "enroll" : "challenge"
}

// Use the aligned face, excluding the padded border and the background.
// Compare against the prior accepted frame to catch a frozen camera feed.
export function qualityIssue(
  pixels: Uint8ClampedArray,
  previous?: Uint8ClampedArray,
) {
  let light = 0,
    squared = 0,
    edges = 0,
    change = 0
  const gray = (i: number) =>
    (pixels[i] + 2 * pixels[i + 1] + pixels[i + 2]) / 4
  for (let y = 24; y < 104; y++) {
    for (let x = 24; x < 104; x++) {
      const i = (128 * y + x) * 4
      const value = gray(i)
      light += value
      squared += value * value
      edges += Math.abs(value - gray(i - 4)) + Math.abs(value - gray(i - 512))
      if (previous) change += Math.abs(pixels[i + 1] - previous[i + 1])
    }
  }
  const count = 80 * 80
  const mean = light / count
  if (mean < 40) return "Hãy di chuyển tới nơi sáng hơn"
  if (mean > 222) return "Tránh ánh sáng chiếu trực tiếp vào mặt"
  if (squared / count - mean * mean < 12 ** 2 || edges / count < 4)
    return "Giữ camera ổn định và kiểm tra độ nét"
  if (previous && change / count < 0.5)
    return "Hình ảnh đứng yên. Hãy kiểm tra camera"
  return ""
}

const { test } = require("node:test")
const assert = require("node:assert/strict")

const policy = import("../src/lib/facePolicy.ts")
const front = (value = 0.8) =>
  Array.from({ length: 5 }, () => [value, value, 0])

test("five confident frames verify straight on without a gesture", async () => {
  const { nextStep } = await policy
  const rows = front(0.6)
  rows[2] = [0.4, 0.35, 8]
  for (let n = 0; n < 5; n++)
    assert.equal(nextStep(rows.slice(0, n), "left", false), "front")
  assert.equal(nextStep(rows, "left", false), "passive")
  assert.equal(nextStep(rows, "right", true), "right")
})

test("borderline scans prompt for the assigned tilt then a frontal sample", async () => {
  const { nextStep } = await policy
  for (const dir of ["left", "right"]) {
    const rows = front(0.5)
    const roll = dir === "left" ? 15 : -15
    assert.equal(nextStep(rows, dir, false), dir)
    assert.equal(nextStep([...rows, [1, 1, -roll]], dir, false), "blocked")
    rows.push([0.7, 0.8, roll])
    assert.equal(nextStep(rows, dir, false), "front")
    assert.equal(nextStep([...rows, [0.2, 0.8, 0]], dir, false), "blocked")
    assert.equal(nextStep([...rows, [0.7, 0.8, 0]], dir, false), "challenge")
  }
})

test("enrollment requires both directions and a return to center", async () => {
  const { nextStep } = await policy
  const rows = front()
  rows.push([0.95, 0.95, -17])
  assert.equal(nextStep(rows, "right", true), "left")
  assert.equal(nextStep([...rows, [1, 1, -14]], "right", true), "blocked")
  rows.push([0.95, 0.95, 17])
  assert.equal(nextStep(rows, "right", true), "front")
  assert.equal(nextStep([...rows, [1, 1, 0]], "right", true), "enroll")
})

test("invalid values and strong spoof signals cannot take the challenge path", async () => {
  const { nextStep, poseMatches } = await policy
  for (const value of [NaN, Infinity, 1.1, -0.1, 0, 0.09]) {
    for (const row of [
      [value, 1, 0],
      [1, value, 0],
    ]) {
      assert.equal(
        nextStep([...front().slice(1), row], "right", false),
        "blocked",
      )
    }
  }
  assert.equal(nextStep(front(0.29), "left", false), "blocked")
  assert.equal(nextStep(front(0.29), "left", true), "blocked")
  assert.equal(poseMatches(12, "left"), false)
  assert.equal(poseMatches(-29, "right"), false)
  assert.equal(poseMatches(NaN, "front"), false)
})

test("poor lighting, low contrast and frozen frames prompt a retake", async () => {
  const { qualityIssue } = await policy
  const pixels = new Uint8ClampedArray(128 * 128 * 4)
  assert.match(qualityIssue(pixels), /sáng hơn/)
  assert.match(qualityIssue(pixels.fill(255)), /trực tiếp/)
  assert.match(qualityIssue(pixels.fill(121)), /độ nét/)
  for (let i = 0; i < pixels.length; i++) pixels[i] = 90 + (i % 11) * 7
  assert.equal(qualityIssue(pixels), "")
  assert.match(qualityIssue(pixels, pixels.slice()), /đứng yên/)
})

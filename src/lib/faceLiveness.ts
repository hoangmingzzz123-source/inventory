import type { Check } from "./facePolicy"

// Narrow interface for the TensorFlow.js runtime already bundled with face-api.
// Its public .d.ts omits the graph converter. No second TF runtime is loaded.
type Tensor = { data: () => Promise<Float32Array>; dispose: () => void }
type Model = { execute: (input: Tensor) => Tensor; dispose: () => void }
type Runtime = {
  loadGraphModel: (url: string) => Promise<Model>
  tidy: (run: () => Tensor[]) => Tensor[]
  tensor4d: (data: Float32Array, shape: number[]) => Tensor
  image: { resizeBilinear: (input: Tensor, size: number[]) => Tensor }
}

export async function loadLiveness(runtime: unknown, root: string) {
  const tf = runtime as Runtime
  const real = await tf.loadGraphModel(root + "/antispoof.json")
  const live = await tf
    .loadGraphModel(root + "/liveness.json")
    .catch((error) => {
      real.dispose()
      throw error
    })
  // Human 3.3.6 expects RGB in [0,1]. The live class is output index 0.
  return async (rgba: Uint8ClampedArray, roll: number): Promise<Check> => {
    const rgb = new Float32Array(128 * 128 * 3)
    for (let src = 0, dst = 0; src < rgba.length; src += 4) {
      rgb[dst++] = rgba[src] / 255
      rgb[dst++] = rgba[src + 1] / 255
      rgb[dst++] = rgba[src + 2] / 255
    }
    const outputs = tf.tidy(() => {
      const input = tf.tensor4d(rgb, [1, 128, 128, 3])
      return [
        real.execute(input),
        live.execute(tf.image.resizeBilinear(input, [32, 32])),
      ]
    })
    try {
      const [anti, liveness] = await Promise.all(outputs.map((t) => t.data()))
      if (
        anti.length !== 1 ||
        liveness.length !== 2 ||
        ![anti[0], liveness[0]].every(
          (x) => Number.isFinite(x) && x >= 0 && x <= 1,
        )
      )
        throw new Error("Không đọc được kết quả kiểm tra khuôn mặt.")
      return [anti[0], liveness[0], roll]
    } finally {
      outputs.forEach((t) => t.dispose())
    }
  }
}

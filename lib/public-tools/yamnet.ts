import { createFFT } from "./fft"

// Google YAMNet TF.js v1. See public/genre/NOTICE.txt and scripts/pack-genre-model.mjs.
// AudioSet frame input: 96 windows of 400 samples, step 160, 16 kHz.
export const windowSamples = 15600
const bins = 257
const classes = 276
const fft = createFFT(512)
const hann = Float32Array.from({ length: 400 }, (_, i) => .5 - .5 * Math.cos(2 * Math.PI * i / 400))

type Layer = { weights: Float32Array; bias: Float32Array }

export function createClassifier(bytes: ArrayBuffer) {
  if (bytes.byteLength !== 3622692 || new DataView(bytes).getUint32(0) !== 0x504d4731) {
    throw new Error("Неверная версия модели")
  }
  let offset = 4
  function floats(length: number) {
    const values = new Float32Array(bytes, offset, length)
    offset += length * 4
    return values
  }
  function layer(rows: number, columns: number, depthwise = false): Layer {
    const bias = floats(columns), scales = floats(columns)
    const raw = new Int8Array(bytes, offset, rows * columns)
    offset += raw.length
    const weights = Float32Array.from(raw, (v, i) => v * scales[depthwise ? i % columns : Math.floor(i / rows)])
    return { weights, bias }
  }
  const mel = floats(bins * 64)
  const first = layer(9, 32)
  let channels = 32
  const blocks = [64, 128, 128, 256, 256, 512, 512, 512, 512, 512, 512, 1024, 1024].map((n, i) => {
    const depth = layer(9, channels, true), point = layer(channels, n)
    channels = n
    return { depth, point, stride: [1, 3, 5, 11].includes(i) ? 2 : 1 }
  })
  const dense = layer(1024, classes)
  if (offset !== bytes.byteLength) throw new Error("Ошибка чтения модели")

  const x = new Float64Array(512), y = new Float64Array(512)
  const patch = new Float32Array(96 * 64)
  // Reuse activation buffers between segments, including the first 48x32x64 output.
  const a = new Float32Array(48 * 32 * 64), b = new Float32Array(a.length)
  const pooled = new Float32Array(1024)
  return function predict(samples: Float32Array) {
    if (samples.length !== windowSamples) throw new RangeError("Неполный фрагмент")
    patch.fill(0)
    for (let frame = 0; frame < 96; frame++) {
      x.fill(0)
      y.fill(0)
      for (let i = 0; i < 400; i++) x[fft.reversed[i]] = samples[frame * 160 + i] * hann[i]
      fft.transform(x, y)
      for (let k = 0; k < bins; k++) {
        const magnitude = Math.sqrt(x[k] * x[k] + y[k] * y[k])
        for (let j = 0; j < 64; j++) patch[frame * 64 + j] += magnitude * mel[k * 64 + j]
      }
    }
    for (let i = 0; i < patch.length; i++) patch[i] = Math.log(patch[i] + .001)

    let rows = 48, cols = 32, depth = 32
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        for (let d = 0; d < depth; d++) {
          let sum = first.bias[d]
          for (let i = 0; i < 3 && row * 2 + i < 96; i++) {
            for (let j = 0; j < 3 && col * 2 + j < 64; j++) {
              sum += patch[(row * 2 + i) * 64 + col * 2 + j] * first.weights[d * 9 + i * 3 + j]
            }
          }
          a[(row * cols + col) * depth + d] = Math.max(0, sum)
        }
      }
    }
    for (const block of blocks) {
      depthwiseConv(a, b, block.depth, rows, cols, depth, block.stride)
      rows /= block.stride
      cols /= block.stride
      project(b, a, block.point, rows * cols, depth)
      depth = block.point.bias.length
    }
    pooled.fill(0)
    for (let i = 0; i < rows * cols * depth; i++) pooled[i % depth] += a[i] / (rows * cols)
    const scores = new Float32Array(classes)
    project(pooled, scores, dense, 1, depth, true)
    return scores
  }
}

// TensorFlow SAME padding for even input sizes, with zero padding on the trailing
// edges only at stride 2. A depthwise kernel is shared across spatial positions.
function depthwiseConv(input: Float32Array, out: Float32Array, layer: Layer,
  h: number, w: number, channels: number, stride: number) {
  const pad = stride === 1 ? 1 : 0
  let pos = 0
  for (let r = -pad; r < h - pad; r += stride) {
    for (let c = -pad; c < w - pad; c += stride) {
      out.set(layer.bias, pos)
      for (let i = 0; i < 3; i++) {
        if (r + i < 0 || r + i >= h) continue
        for (let j = 0; j < 3; j++) {
          if (c + j < 0 || c + j >= w) continue
          const at = ((r + i) * w + c + j) * channels
          const k = (3 * i + j) * channels
          for (let d = 0; d < channels; d++) out[pos + d] += input[at + d] * layer.weights[k + d]
        }
      }
      for (let d = 0; d < channels; d++) out[pos + d] = Math.max(0, out[pos + d])
      pos += channels
    }
  }
}

function project(input: Float32Array, out: Float32Array, { weights, bias }: Layer,
  cells: number, depth: number, final = false) {
  let pos = 0
  for (let i = 0; i < cells * depth; i += depth) {
    let k = 0
    for (const offset of bias) {
      let sum = offset
      for (let j = i; j < i + depth; j += 4, k += 4) {
        sum += input[j] * weights[k] + input[j + 1] * weights[k + 1] +
          input[j + 2] * weights[k + 2] + input[j + 3] * weights[k + 3]
      }
      out[pos++] = final ? 1 / (1 + Math.exp(-sum)) : Math.max(0, sum)
    }
  }
}

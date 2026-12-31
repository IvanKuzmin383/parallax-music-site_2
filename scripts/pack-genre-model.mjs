// Repack Google YAMNet TF.js v1 (Apache-2.0) without a runtime ML dependency.
// Usage: node scripts/pack-genre-model.mjs <directory containing model.json and four shards>
import { readFileSync, writeFileSync, mkdirSync } from "node:fs"
import { join } from "node:path"
import { createHash } from "node:crypto"
import assert from "node:assert/strict"

const input = process.argv[2]
const output = "public/genre"
const checksums = [
  "552a4e59884a7fad25dbdbc1bbe75af2a416bca44de12523081d4b55606d59d3",
  "2ba509dbfc875e0483e5e3f6935cd9be9f986dd1219796c649422fd337dde4ca",
  "b789c08119ef33a534475b964c25447586e18328039c06322d4b5337887d1fca",
  "464a4a19cfb207c81bbd6ba079d2f36402902c07faa8b6d305f438dc0ab74212",
  "311fcb65f9985e825a9f162b7ef82bdc81a745bff11f90bd7b1eaabbd1f55e6b",
]

function read(name) {
  const blob = readFileSync(join(input, name))
  assert.equal(createHash("sha256").update(blob).digest("hex"), checksums.shift())
  return blob
}

const graph = JSON.parse(read("model.json"))
const [{ weights, paths }] = graph.weightsManifest
const raw = Buffer.concat(paths.map(read))
const tensors = new Map()
const data = [Buffer.from("PMG1")]
let offset = 0
for (const { name, shape, dtype } of weights) {
  assert.ok(["float32", "int32"].includes(dtype))
  const length = shape.reduce((a, b) => a * b, 1)
  const values = new Float32Array(raw.buffer, raw.byteOffset + offset, length)
  tensors.set(name, values)
  if (shape.join() === "257,64") data.push(Buffer.from(values.buffer, values.byteOffset, values.byteLength))
  offset += length * 4
}
assert.equal(offset, raw.length)

for (const layer of graph.modelTopology.node) {
  if (!["_FusedConv2D", "FusedDepthwiseConv2dNative", "_FusedMatMul"].includes(layer.op)) continue
  const [, kernel, bias] = layer.input
  const w = tensors.get(kernel)
  const b = tensors.get(bias)
  const depthwise = layer.op.startsWith("FusedDepth")
  const rows = w.length / b.length
  // Only AudioSet indices 0..275 are consumed by the application.
  const columns = Math.min(b.length, layer.op === "_FusedMatMul" ? 276 : Infinity)
  const q = new Int8Array(rows * columns)
  const scale = new Float32Array(columns)
  for (let j = 0; j < columns; j++) {
    let peak = 0
    for (let i = 0; i < rows; i++) peak = Math.max(peak, Math.abs(w[i * b.length + j]))
    scale[j] = peak / 127 || 1
    for (let i = 0; i < rows; i++) {
      q[depthwise ? i * columns + j : j * rows + i] = Math.round(w[i * b.length + j] / scale[j])
    }
  }
  data.push(Buffer.from(b.slice(0, columns).buffer), Buffer.from(scale.buffer), Buffer.from(q.buffer))
}
assert.equal(data.length, 2 + 28 * 3)
mkdirSync(output, { recursive: true })
const packed = Buffer.concat(data)
console.log("Packed", packed.length, "bytes")
writeFileSync(join(output, "yamnet-v1.bin"), packed)

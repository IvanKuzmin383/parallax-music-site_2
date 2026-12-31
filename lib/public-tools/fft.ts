// Both callers window their own input and write it into bit-reversed positions.
export function createFFT(size: 512 | 8192) {
  const cos = Float64Array.from({ length: size }, (_, i) => Math.cos(2 * Math.PI * i / size))
  const sin = Float64Array.from(cos, (_, i) => -Math.sin(2 * Math.PI * i / size))
  const reversed = Uint16Array.from(cos, (_, i) => {
    let index = 0
    for (let n = size; n > 1; n >>= 1, i >>= 1) index = index * 2 + (i & 1)
    return index
  })

  function transform(x: Float64Array, y: Float64Array) {
    for (let half = 1; half < size; half *= 2) {
      for (let base = 0; base < size; base += 2 * half) {
        for (let a = base, k = 0; a < base + half; a++, k += size / (2 * half)) {
          const b = a + half
          const re = x[b] * cos[k] - y[b] * sin[k]
          const im = x[b] * sin[k] + y[b] * cos[k]
          x[b] = x[a] - re
          y[b] = y[a] - im
          x[a] += re
          y[a] += im
        }
      }
    }
  }
  return { cos, reversed, transform }
}

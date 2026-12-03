const notes = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B']
const minHz = 65
const maxHz = 1400
export type Tuning = { note: string; hz: number; cents: number }

function refinePeriod(samples: Float32Array, coarseLag: number, stride: number) {
  // Refine the selected valley at the original sample rate, especially for high fretted notes.
  const center = coarseLag * stride
  const first = Math.max(1, center - stride - 1)
  const last = center + stride + 1
  let minimum = Infinity
  let best = center
  const differences = new Float64Array(last - first + 1)
  for (let lag = first; lag <= last; lag++) {
    let difference = 0
    for (let i = 0; i < samples.length - last; i += stride) {
      const delta = samples[i] - samples[i + lag]
      difference += delta * delta
    }
    differences[lag - first] = difference
    if (difference < minimum) {
      minimum = difference
      best = lag
    }
  }
  if (best === first || best === last) return best
  const left = differences[best - first - 1]
  const right = differences[best - first + 1]
  const curvature = left + right - 2 * minimum
  return curvature > 0 ? best + (left - right) / (2 * curvature) : best
}

export function detectTuning(samples: Float32Array, sampleRate: number): Tuning | null {
  // Average adjacent samples before looking for periods. Keep at least 12 kHz for interpolation.
  const stride = Math.max(1, Math.floor(sampleRate / 12000))
  const rate = sampleRate / stride
  const signal = new Float32Array(Math.floor(samples.length / stride))
  let sum = 0
  let energy = 0
  for (let i = 0; i < signal.length; i++) {
    let value = 0
    for (let j = 0; j < stride; j++) value += samples[i * stride + j]
    value /= stride
    signal[i] = value
    sum += value
    energy += value * value
  }
  const maxLag = Math.ceil(rate / minHz) + 1
  const window = signal.length - maxLag
  if (window < maxLag || energy / signal.length - (sum / signal.length) ** 2 < 0.001 ** 2)
    return null

  // YIN's cumulative mean normalized difference. Use the first pronounced local minimum.
  let cumulative = 0
  let previous = 1
  let beforePrevious = 1
  for (let lag = 1; lag <= maxLag; lag++) {
    let difference = 0
    for (let i = 0; i < window; i++) {
      const delta = signal[i] - signal[i + lag]
      difference += delta * delta
    }
    cumulative += difference
    const current = cumulative ? (difference * lag) / cumulative : 1
    if (previous < 0.12 && current > previous && beforePrevious >= previous) {
      const hz = sampleRate / refinePeriod(samples, lag - 1, stride)
      if (hz < minHz || hz > maxHz) return null
      const midi = 69 + 12 * Math.log2(hz / 440)
      const nearest = Math.round(midi)
      return {
        note: notes[nearest % 12] + (Math.floor(nearest / 12) - 1),
        hz,
        cents: (midi - nearest) * 100,
      }
    }
    beforePrevious = previous
    previous = current
  }
  return null
}

export class InputTuner {
  private analyser: AnalyserNode
  private samples: Float32Array<ArrayBuffer>
  constructor(private input: AudioNode) {
    this.analyser = input.context.createAnalyser()
    this.analyser.fftSize = Math.min(
      32768,
      2 ** Math.ceil(Math.log2(input.context.sampleRate * 0.07)),
    )
    this.samples = new Float32Array(this.analyser.fftSize)
    input.connect(this.analyser)
  }
  read() {
    if (this.input.context.state !== 'running') return null
    this.analyser.getFloatTimeDomainData(this.samples)
    return detectTuning(this.samples, this.input.context.sampleRate)
  }
  disconnect() {
    this.input.disconnect(this.analyser)
    this.analyser.disconnect()
  }
}

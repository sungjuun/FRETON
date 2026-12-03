export const tempoRange = { min: 40, max: 240 } as const
export const barLengths = [2, 3, 4, 6] as const

export function validateRhythm(bpm: number, beats: number) {
  if (!Number.isInteger(bpm) || bpm < tempoRange.min || bpm > tempoRange.max)
    throw Error('템포는 40~240 BPM의 정수로 지정하세요.')
  if (!barLengths.some((length) => length === beats)) throw Error('마디당 박 수를 확인하세요.')
}

// Each onset is rounded from the start of the bar, so rounding never accumulates between beats.
function clickBar(ctx: BaseAudioContext, bpm: number, beats: number) {
  const rate = ctx.sampleRate
  const framesPerBeat = (rate * 60) / bpm
  const buffer = ctx.createBuffer(1, Math.round(framesPerBeat * beats), rate)
  const samples = buffer.getChannelData(0)
  const length = Math.round(0.03 * rate)
  for (let beat = 0; beat < beats; beat++) {
    const offset = Math.round(beat * framesPerBeat)
    const frequency = beat === 0 ? 1500 : 1000
    const amplitude = beat === 0 ? 0.8 : 0.5
    for (let i = 0; i < length; i++) {
      const t = i / rate
      const envelope = Math.min(1, t / 0.001) * (1 - i / length) ** 4
      samples[offset + i] = amplitude * envelope * Math.sin(2 * Math.PI * frequency * t)
    }
  }
  return buffer
}

export class Metronome {
  private source: AudioBufferSourceNode
  private origin: number
  private barSeconds: number
  constructor(
    private ctx: BaseAudioContext,
    target: AudioNode,
    bpm: number,
    private beats: number,
    beatOffset = 0,
  ) {
    const buffer = clickBar(ctx, bpm, beats)
    this.barSeconds = buffer.duration
    this.source = ctx.createBufferSource()
    this.source.buffer = buffer
    this.source.loop = true
    this.source.connect(target)
    const now = ctx.currentTime
    const offset = ((beatOffset % beats) * this.barSeconds) / beats
    this.origin = now - offset
    this.source.start(now, offset)
  }
  get beatPosition() {
    return (((this.ctx.currentTime - this.origin) % this.barSeconds) * this.beats) / this.barSeconds
  }
  stop() {
    this.source.stop()
    this.source.disconnect()
  }
}

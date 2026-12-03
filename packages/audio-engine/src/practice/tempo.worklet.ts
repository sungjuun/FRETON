import { Stretch } from '@soundtouchjs/core'
import { playbackPosition } from '../inputs/FileInput'

// TypeScript's DOM library defines the node, but not the worklet global scope.
declare const sampleRate: number, currentTime: number
declare class AudioWorkletProcessor {
  readonly port: MessagePort
}
declare function registerProcessor(name: string, processor: typeof TempoProcessor): void

type Play = {
  kind: 'play'
  position: number
  when: number
  rate: number
  loop: boolean
  start: number
  end: number
}
export type TempoCommand = Play | { kind: 'pause' | 'dispose' }

const inputFrames = 1024
class TempoProcessor extends AudioWorkletProcessor {
  private channels: Float32Array[]
  private pipes: Stretch[]
  private input = new Float32Array(inputFrames * 2)
  private output = new Float32Array(0)
  private pending?: Play
  private disposed = false
  private cursor = 0
  private loopStart = 0
  private readEnd = 0
  private looping = false
  private remaining = 0

  constructor(options: { processorOptions: { channels: Float32Array[] } }) {
    super()
    this.channels = options.processorOptions.channels
    this.pipes = Array.from(
      { length: Math.ceil(this.channels.length / 2) },
      () => new Stretch({ sampleRate, createBuffers: true }),
    )
    this.port.onmessage = ({ data }: MessageEvent<TempoCommand>) => {
      this.pending = data.kind === 'play' ? data : undefined
      this.remaining = 0
      if (data.kind === 'dispose') {
        this.disposed = true
        this.channels = []
        this.pipes = []
        this.port.close()
      }
    }
  }
  private begin(cmd: Play) {
    const length = this.channels[0].length
    const pos = playbackPosition(
      cmd.position,
      Math.max(0, currentTime - cmd.when) * cmd.rate,
      length / sampleRate,
      cmd.loop,
      cmd.start,
      cmd.end,
    )
    this.looping = cmd.loop
    this.loopStart = Math.min(length - 1, Math.ceil(cmd.start * sampleRate))
    this.readEnd = cmd.loop
      ? Math.min(length, Math.max(this.loopStart + 1, Math.ceil(cmd.end * sampleRate)))
      : length
    this.cursor = Math.min(length, Math.floor(pos * sampleRate))
    if (cmd.loop) this.cursor = Math.max(this.cursor, this.loopStart)
    this.remaining = cmd.loop ? Infinity : Math.ceil((length - this.cursor) / cmd.rate)
    for (const pipe of this.pipes) {
      pipe.clear()
      pipe.tempo = cmd.rate
    }
  }
  private feed() {
    // Stretch consumes interleaved stereo. Each pair starts at the same source frame.
    let next = this.cursor
    for (let i = 0; i < this.pipes.length; i++) {
      const left = this.channels[2 * i]
      const right = this.channels[2 * i + 1] ?? left
      next = this.cursor
      for (let frame = 0; frame < inputFrames; frame++) {
        if (this.looping && next >= this.readEnd) next = this.loopStart
        this.input[2 * frame] = left[next] ?? 0
        this.input[2 * frame + 1] = right[next] ?? 0
        next++
      }
      const pipe = this.pipes[i]
      pipe.inputBuffer!.putSamples(this.input)
      pipe.process()
    }
    this.cursor = next
  }
  process(_inputs: Float32Array[][], outputs: Float32Array[][]) {
    if (this.disposed) return false
    if (this.pending) {
      this.begin(this.pending)
      this.pending = undefined
    }
    if (!this.remaining) return true
    const channels = outputs[0]
    const frames = Math.min(this.remaining, channels[0].length)
    while (this.pipes[0].outputBuffer!.frameCount < frames) this.feed()
    if (this.output.length < frames * 2) this.output = new Float32Array(frames * 2)
    for (let i = 0; i < this.pipes.length; i++) {
      const buffer = this.pipes[i].outputBuffer!
      buffer.extract(this.output, 0, frames)
      buffer.receive(frames)
      const left = channels[2 * i],
        right = channels[2 * i + 1]
      for (let f = 0; f < frames; f++) {
        left[f] = this.output[2 * f]
        if (right) right[f] = this.output[2 * f + 1]
      }
    }
    this.remaining -= frames
    return true
  }
}
registerProcessor('freton-backing-tempo', TempoProcessor)

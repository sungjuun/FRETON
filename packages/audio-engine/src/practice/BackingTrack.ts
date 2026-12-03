import { FileInput } from '../inputs/FileInput'
import processorUrl from './tempo.worklet.ts?worker&url'
import type { TempoCommand } from './tempo.worklet'

export const backingRates = [0.5, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 2] as const
const registrations = new WeakMap<AudioContext, Promise<void>>()
const failedLoads = new WeakMap<AudioContext, number>()

function registerTempo(ctx: AudioContext) {
  let ready = registrations.get(ctx)
  if (!ready) {
    const url = new URL(processorUrl, import.meta.url)
    const failures = failedLoads.get(ctx) ?? 0
    if (failures) url.searchParams.set('retry', String(failures))
    ready = ctx.audioWorklet.addModule(url).catch((error) => {
      registrations.delete(ctx)
      failedLoads.set(ctx, failures + 1)
      throw error
    })
    registrations.set(ctx, ready)
  }
  return ready
}

export class BackingTrack extends FileInput {
  private processor?: AudioWorkletNode
  private request = 0
  pendingRate?: number

  constructor(
    ctx: AudioContext,
    buffer: AudioBuffer,
    target: AudioNode,
    changed: () => void,
    private report: (error: unknown) => void,
  ) {
    super(ctx, buffer, target, changed)
  }
  get rate() {
    return this.speed
  }
  async setRate(rate: number) {
    if (!backingRates.some((allowed) => allowed === rate))
      throw Error('목록에서 지원하는 반주 재생 속도를 선택하세요.')
    const request = ++this.request
    this.pendingRate = undefined
    try {
      if (rate !== 1 && !this.processor) {
        this.pendingRate = rate
        this.changed()
        await registerTempo(this.context)
        if (this.request !== request) return
        const channels = Array.from({ length: this.buffer.numberOfChannels }, (_, i) =>
          this.buffer.getChannelData(i),
        )
        const processor = new AudioWorkletNode(this.context, 'freton-backing-tempo', {
          numberOfInputs: 0,
          numberOfOutputs: 1,
          outputChannelCount: [channels.length],
          processorOptions: { channels },
        })
        this.processor = processor
        processor.onprocessorerror = () => {
          const position = this.position
          this.releaseProcessor()
          this.speed = 1
          this.seek(position)
          this.report('배속 처리 오류로 반주를 원래 속도로 전환했습니다.')
        }
      }
      if (this.speed !== rate) {
        const position = this.position
        this.speed = rate
        this.seek(position)
      }
    } catch (cause) {
      if (this.request === request)
        throw new Error(
          '음높이 유지 처리를 준비하지 못했습니다. 반주 재생 속도를 다시 선택하세요.',
          { cause },
        )
    } finally {
      if (this.request === request) {
        this.pendingRate = undefined
        this.changed()
      }
    }
  }
  protected override connectSource(node: AudioBufferSourceNode) {
    // At other rates the native source tracks transport and natural end; only the stretch node is audible.
    if (this.speed === 1) super.connectSource(node)
  }
  protected override transportChanged() {
    if (this.processor) {
      this.processor.disconnect()
      if (this.playing && this.speed !== 1) {
        this.processor.port.postMessage({
          kind: 'play',
          position: this.position,
          when: this.context.currentTime,
          rate: this.speed,
          loop: this.loop,
          start: this.loopStart,
          end: this.loopEnd,
        } satisfies TempoCommand)
        this.processor.connect(this.target)
      } else {
        this.processor.port.postMessage({ kind: 'pause' })
      }
    }
    super.transportChanged()
  }
  private releaseProcessor() {
    if (!this.processor) return
    this.processor.onprocessorerror = null
    this.processor.disconnect()
    this.processor.port.postMessage({ kind: 'dispose' })
    this.processor.port.close()
    this.processor = undefined
  }
  override disconnect() {
    this.request++
    this.pendingRate = undefined
    super.disconnect()
    this.releaseProcessor()
    this.speed = 1
  }
}

import {
  assertChainOrder,
  dbToGain,
  defaultOrder,
  moduleIds,
  type ChainStage,
  type ModuleId,
  type Settings,
} from '../presets/config'
import { impulseResponse } from '../inputs/signals'
import noiseGateUrl from './noise-gate.worklet.js?url&no-inline'
export async function registerNoiseGate(ctx: BaseAudioContext) {
  if (!ctx.audioWorklet)
    throw Error('이 브라우저에서 Noise Gate의 AudioWorklet을 사용할 수 없습니다.')
  try {
    await ctx.audioWorklet.addModule(noiseGateUrl)
  } catch (cause) {
    throw Error('Noise Gate 워크릿을 불러올 수 없습니다.', { cause })
  }
}
const rampSeconds = 0.008
export const chorusBaseDelayMs = 15
export function smooth(p: AudioParam, value: number, ctx: BaseAudioContext, initial = false) {
  if (initial) {
    p.value = value
    return
  }
  const time = ctx.currentTime
  p.cancelAndHoldAtTime(time)
  p.linearRampToValueAtTime(value, time + rampSeconds)
}
export function driveCurve(hard: boolean) {
  const curve = new Float32Array(4097)
  for (let i = 0; i < curve.length; i++) {
    const x = (i / (curve.length - 1)) * 2 - 1
    curve[i] = hard ? Math.max(-0.65, Math.min(0.65, x * 1.8)) : Math.tanh(x * 2.4) / Math.tanh(2.4)
  }
  return curve
}
// The two gains are complementary so identical wet and dry signals sum to unity.
export class SwitchPath {
  readonly input: GainNode
  readonly output: GainNode
  readonly send: GainNode
  readonly receive: GainNode
  private direct: GainNode
  constructor(
    private ctx: BaseAudioContext,
    amount: number,
  ) {
    this.input = ctx.createGain()
    this.output = ctx.createGain()
    this.direct = ctx.createGain()
    this.send = ctx.createGain()
    this.receive = ctx.createGain()
    this.input.connect(this.direct).connect(this.output)
    this.input.connect(this.send)
    this.receive.connect(this.output)
    this.mix(amount, true)
  }
  mix(amount: number, initial = false) {
    smooth(this.direct.gain, 1 - amount, this.ctx, initial)
    smooth(this.receive.gain, amount, this.ctx, initial)
  }
  disconnect() {
    for (const n of [this.input, this.output, this.direct, this.send, this.receive]) n.disconnect()
  }
}
export class DspGraph {
  readonly input: GainNode
  readonly output: GainNode
  readonly nam: SwitchPath
  readonly cabinet: SwitchPath
  readonly masterInput: GainNode
  private paths: Record<ModuleId, SwitchPath>
  private main: SwitchPath
  private chainGate: GainNode
  private order: readonly ChainStage[] = []
  private requestedOrder: readonly ChainStage[]
  private transition?: ConstantSourceNode
  private nodes: AudioNode[] = []
  private gain: GainNode
  private noiseGate?: AudioWorkletNode
  private gateFailed = false
  get noiseGateReady() {
    return this.gateRegistered && !this.gateFailed
  }
  private compressor: DynamicsCompressorNode
  private shapers: Record<
    'overdrive' | 'distortion',
    { pre: GainNode; filter: BiquadFilterNode; post: GainNode }
  >
  private filters: BiquadFilterNode[]
  private chorus?: { lfo: OscillatorNode; depth: GainNode }
  private tremoloLfo?: OscillatorNode
  private echo: DelayNode
  private feedback: GainNode
  private room: ConvolverNode
  private ir: ConvolverNode
  private previous?: Settings
  constructor(
    private ctx: BaseAudioContext,
    settings: Settings,
    order: readonly ChainStage[] = defaultOrder,
    private gateRegistered = false,
    private onGateError?: (error: Error) => void,
  ) {
    assertChainOrder(order)
    const track = <T extends AudioNode>(n: T) => {
      this.nodes.push(n)
      return n
    }
    this.main = new SwitchPath(ctx, 1)
    this.input = this.main.input
    this.paths = Object.fromEntries(moduleIds.map((id) => [id, new SwitchPath(ctx, 1)])) as Record<
      ModuleId,
      SwitchPath
    >
    this.nam = new SwitchPath(ctx, 0)
    this.cabinet = new SwitchPath(ctx, 0)
    const { input, compressor, eq, delay, reverb } = this.paths
    this.chainGate = track(ctx.createGain())
    this.main.send.connect(input.input)
    this.chainGate.connect(this.main.receive)
    this.requestedOrder = order
    this.applyOrder(order)
    this.gain = track(ctx.createGain())
    input.send.connect(this.gain).connect(input.receive)
    this.compressor = track(ctx.createDynamicsCompressor())
    compressor.send.connect(this.compressor).connect(compressor.receive)
    const shape = (id: 'overdrive' | 'distortion') => {
      const path = this.paths[id],
        pre = track(ctx.createGain()),
        ws = track(ctx.createWaveShaper()),
        filter = track(ctx.createBiquadFilter()),
        post = track(ctx.createGain())
      ws.curve = driveCurve(id === 'distortion')
      ws.oversample = '2x'
      filter.type = 'lowpass'
      filter.Q.value = 0.707
      path.send.connect(pre).connect(ws).connect(filter).connect(post).connect(path.receive)
      return { pre, filter, post }
    }
    this.shapers = { overdrive: shape('overdrive'), distortion: shape('distortion') }
    this.ir = track(ctx.createConvolver())
    this.cabinet.send.connect(this.ir).connect(this.cabinet.receive)
    this.filters = (['lowshelf', 'peaking', 'highshelf'] as const).map((type, i) => {
      const f = track(ctx.createBiquadFilter())
      f.type = type
      f.frequency.value = [120, 800, 3500][i]
      f.Q.value = 0.8
      return f
    })
    eq.send
      .connect(this.filters[0])
      .connect(this.filters[1])
      .connect(this.filters[2])
      .connect(eq.receive)
    this.echo = track(ctx.createDelay(1.1))
    this.feedback = track(ctx.createGain())
    delay.send.connect(this.echo).connect(delay.receive)
    this.echo.connect(this.feedback).connect(this.echo)
    this.room = track(ctx.createConvolver())
    reverb.send.connect(this.room).connect(reverb.receive)
    this.masterInput = track(ctx.createGain())
    this.masterInput.gain.value = 0
    // Transparent below the headroom threshold; the endpoint also bounds overs.
    const guard = track(ctx.createWaveShaper())
    guard.curve = Float32Array.from({ length: 4097 }, (_, i) =>
      Math.max(-0.97, Math.min(0.97, i / 2048 - 1)),
    )
    this.output = track(ctx.createGain())
    this.main.output.connect(this.masterInput).connect(guard).connect(this.output)
    this.update(settings, true)
  }
  private stage(id: ChainStage): SwitchPath {
    return id === 'nam' || id === 'cabinet' ? this[id] : this.paths[id]
  }
  private applyOrder(order: readonly ChainStage[]) {
    // Remove every old inter-stage edge before connecting any reversed pair.
    let last = this.paths.input.output
    if (this.order.length) {
      for (const id of this.order) {
        const path = this.stage(id)
        last.disconnect(path.input)
        last = path.output
      }
      last.disconnect(this.chainGate)
    }
    last = this.paths.input.output
    for (const id of order) {
      const path = this.stage(id)
      last.connect(path.input)
      last = path.output
    }
    last.connect(this.chainGate)
    this.order = order
  }
  setOrder(order: readonly ChainStage[]) {
    if (order === this.requestedOrder) return
    assertChainOrder(order)
    this.requestedOrder = order
    if (this.transition || this.order.every((id, i) => id === order[i])) return
    if (this.ctx.state !== 'running') {
      this.applyOrder(order)
      return
    }
    // Use the audio clock so a suspended tab cannot rewire ahead of the fade.
    const clock = this.ctx.createConstantSource()
    this.transition = clock
    smooth(this.chainGate.gain, 0, this.ctx)
    clock.onended = () => {
      this.transition = undefined
      clock.onended = null
      if (!this.order.every((id, i) => id === this.requestedOrder[i]))
        this.applyOrder(this.requestedOrder)
      smooth(this.chainGate.gain, 1, this.ctx)
    }
    clock.start()
    clock.stop(this.ctx.currentTime + rampSeconds)
  }
  update(settings: Settings, initial = false) {
    const apply = (param: AudioParam, v: number) => smooth(param, v, this.ctx, initial)
    for (const id of moduleIds) {
      const m = settings[id],
        old = this.previous?.[id],
        v = m.values
      if (old === m && !initial) continue
      if (id === 'noiseGate') {
        this.updateNoiseGate(m, initial)
        continue
      }
      const wetPercent = id === 'tremolo' ? v.depth : (v.mix ?? 100)
      this.paths[id].mix(m.enabled ? wetPercent / 100 : 0, initial)
      switch (id) {
        case 'input':
          apply(this.gain.gain, dbToGain(v.gain))
          break
        case 'compressor':
          apply(this.compressor.threshold, v.threshold)
          apply(this.compressor.ratio, v.ratio)
          apply(this.compressor.attack, v.attack / 1000)
          apply(this.compressor.release, v.release / 1000)
          apply(this.compressor.knee, v.knee)
          break
        case 'overdrive':
        case 'distortion': {
          const sh = this.shapers[id]
          apply(sh.pre.gain, 1 + (id === 'overdrive' ? v.drive * 0.13 : v.gain * 0.38))
          apply(sh.filter.frequency, v.tone)
          apply(sh.post.gain, dbToGain(v.level))
          break
        }
        case 'eq':
          this.filters.forEach((f, i) => apply(f.gain, v[['bass', 'middle', 'treble'][i]]))
          break
        case 'chorus':
          if (m.enabled) this.updateChorus(v.rate, v.depth, initial)
          break
        case 'tremolo':
          if (m.enabled) this.updateTremolo(v.rate, initial)
          break
        case 'delay':
          apply(this.echo.delayTime, v.time / 1000)
          apply(this.feedback.gain, v.feedback / 100)
          break
        case 'reverb':
          if (old?.values.decay !== v.decay) this.room.buffer = impulseResponse(this.ctx, v.decay)
          break
      }
    }
    this.previous = settings
  }
  private updateNoiseGate(module: Settings['noiseGate'], initial: boolean) {
    const path = this.paths.noiseGate
    const enabled = module.enabled && this.noiseGateReady
    if (enabled && !this.noiseGate) {
      const node = new AudioWorkletNode(this.ctx, 'freton-noise-gate', {
        parameterData: module.values,
      })
      this.noiseGate = node
      path.send.connect(node).connect(path.receive)
      node.onprocessorerror = () => {
        this.gateFailed = true
        path.mix(0)
        this.onGateError?.(
          Error('Noise Gate 처리 오류로 게이트를 우회했습니다. 엔진을 재시작하세요.'),
        )
      }
    }
    if (enabled && this.noiseGate) {
      for (const [key, value] of Object.entries(module.values))
        smooth(this.noiseGate.parameters.get(key)!, value, this.ctx, initial)
    }
    path.mix(enabled ? 1 : 0, initial)
  }
  private updateChorus(rate: number, depthMs: number, initial: boolean) {
    if (!this.chorus) {
      const path = this.paths.chorus
      const delay = this.ctx.createDelay(0.05)
      delay.delayTime.value = chorusBaseDelayMs / 1000
      const lfo = this.ctx.createOscillator(),
        depth = this.ctx.createGain()
      lfo.frequency.value = rate
      depth.gain.value = depthMs / 1000
      path.send.connect(delay).connect(path.receive)
      lfo.connect(depth).connect(delay.delayTime)
      this.nodes.push(lfo, depth, delay)
      this.chorus = { lfo, depth }
      lfo.start()
      return
    }
    smooth(this.chorus.lfo.frequency, rate, this.ctx, initial)
    smooth(this.chorus.depth.gain, depthMs / 1000, this.ctx, initial)
  }
  private updateTremolo(rate: number, initial: boolean) {
    if (this.tremoloLfo) {
      smooth(this.tremoloLfo.frequency, rate, this.ctx, initial)
      return
    }
    const lfo = this.ctx.createOscillator()
    const amplitude = this.ctx.createGain(),
      wet = this.ctx.createGain()
    // The wet gain spans 0..1. Mixing it with the direct path sets the requested depth.
    amplitude.gain.value = 0.5
    wet.gain.value = 0.5
    lfo.frequency.value = rate
    lfo.connect(amplitude).connect(wet.gain)
    this.paths.tremolo.send.connect(wet).connect(this.paths.tremolo.receive)
    this.nodes.push(lfo, amplitude, wet)
    this.tremoloLfo = lfo
    lfo.start()
  }
  setIR(buffer: AudioBuffer | null, enabled: boolean, initial = false) {
    if (this.ir.buffer !== buffer) this.ir.buffer = buffer
    this.cabinet.mix(buffer && enabled ? 1 : 0, initial)
  }
  bypass(value: boolean, initial = false) {
    this.main.mix(value ? 0 : 1, initial)
  }
  monitorInstrument(audible: boolean, initial = false) {
    smooth(this.main.output.gain, audible ? 1 : 0, this.ctx, initial)
  }
  volume(db: number, muted: boolean, initial = false) {
    smooth(
      this.masterInput.gain,
      muted ? 0 : dbToGain(Math.max(-60, Math.min(0, db))),
      this.ctx,
      initial,
    )
  }
  dispose() {
    this.chorus?.lfo.stop()
    this.tremoloLfo?.stop()
    if (this.noiseGate) {
      this.noiseGate.onprocessorerror = null
      this.noiseGate.port.postMessage('stop')
      this.noiseGate.port.close()
      this.noiseGate.disconnect()
    }
    if (this.transition) {
      this.transition.onended = null
      this.transition = undefined
    }
    for (const p of [...Object.values(this.paths), this.nam, this.cabinet, this.main])
      p.disconnect()
    for (const n of this.nodes) n.disconnect()
  }
}

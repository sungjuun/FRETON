export const playbackPosition = (
  offset: number,
  elapsed: number,
  duration: number,
  loop: boolean,
  start = 0,
  end = duration,
) => {
  const position = offset + elapsed
  if (loop && end > start && position >= end) return start + ((position - end) % (end - start))
  return Math.min(duration, position)
}
export interface AudioInput {
  disconnect(): void
}
export function validLoopRange(start: number, end: number, duration: number) {
  return (
    Number.isFinite(start) && Number.isFinite(end) && start >= 0 && start < end && end <= duration
  )
}
export class FileInput implements AudioInput {
  private node?: AudioBufferSourceNode
  private offset = 0
  private started = 0
  protected speed = 1
  loop = false
  loopStart = 0
  loopEnd: number
  constructor(
    readonly context: AudioContext,
    readonly buffer: AudioBuffer,
    protected target: AudioNode,
    protected changed: () => void,
  ) {
    this.loopEnd = buffer.duration
  }
  get playing() {
    return !!this.node
  }
  get position() {
    if (!this.node) return this.offset
    return playbackPosition(
      this.offset,
      (this.context.currentTime - this.started) * this.speed,
      this.buffer.duration,
      this.loop,
      this.loopStart,
      this.loopEnd,
    )
  }
  protected connectSource(node: AudioBufferSourceNode) {
    node.connect(this.target)
  }
  protected transportChanged() {
    this.changed()
  }
  play() {
    if (this.node) return
    if (this.offset >= this.buffer.duration) this.offset = 0
    if (this.loop && (this.offset < this.loopStart || this.offset >= this.loopEnd))
      this.offset = this.loopStart
    const node = this.context.createBufferSource()
    node.buffer = this.buffer
    node.loopStart = this.loopStart
    node.loopEnd = this.loopEnd
    node.loop = this.loop
    node.playbackRate.value = this.speed
    this.connectSource(node)
    this.node = node
    this.started = this.context.currentTime
    node.onended = () => {
      if (this.node === node) {
        node.disconnect()
        this.node = undefined
        this.offset = this.buffer.duration
        this.transportChanged()
      }
    }
    node.start(0, this.offset)
    this.transportChanged()
  }
  pause() {
    this.offset = this.position
    this.detachSource()
    this.transportChanged()
  }
  stop() {
    this.detachSource()
    this.offset = 0
    this.transportChanged()
  }
  seek(time: number) {
    if (!Number.isFinite(time)) return
    const resume = this.playing
    this.detachSource()
    this.offset = Math.max(0, Math.min(time, this.buffer.duration))
    if (resume && (this.loop || this.offset < this.buffer.duration)) this.play()
    else this.transportChanged()
  }
  setLoop(value: boolean) {
    this.setLoopRange(this.loopStart, this.loopEnd, value)
  }
  private assignLoopRange(start: number, end: number, enabled: boolean) {
    if (!validLoopRange(start, end, this.buffer.duration))
      throw Error('A는 B보다 앞에, 두 지점은 반주 길이 안에 있어야 합니다.')
    this.loopStart = start
    this.loopEnd = end
    this.loop = enabled
  }
  recallLoopRange(start: number, end: number) {
    this.assignLoopRange(start, end, true)
    this.seek(start)
  }
  setLoopRange(start: number, end: number, enabled = this.loop) {
    const position = this.position
    this.assignLoopRange(start, end, enabled)
    if (enabled && (position < start || position >= end)) {
      this.seek(start)
      return
    }
    this.offset = position
    this.started = this.context.currentTime
    if (this.node) {
      this.node.loopStart = start
      this.node.loopEnd = end
      this.node.loop = enabled
    }
    this.transportChanged()
  }
  private detachSource() {
    if (this.node) {
      this.node.onended = null
      this.node.stop()
      this.node.disconnect()
      this.node = undefined
    }
  }
  disconnect() {
    this.detachSource()
  }
}

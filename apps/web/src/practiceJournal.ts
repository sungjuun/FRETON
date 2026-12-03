import { create } from 'zustand'
import { validLoopRange } from '@freton/audio-engine'
import { engine, execute } from './studio'

type Session = {
  id: string
  song: string | null
  name: string
  startedAt: number
  elapsedMs: number
}
type Timer = { entry: Session; since: number | null }
type ToneLink = { id: string; name: string }
export type SectionMarker = {
  id: string
  song: string
  name: string
  start: number
  end: number
  duration: number
}
export const markerNameLimit = 200
type Journal = {
  sessions: Record<string, Session>
  links: Record<string, ToneLink>
  markers: Record<string, SectionMarker>
  timer: Timer | null
}
export const useJournal = create<Journal>(() => ({
  sessions: {},
  links: {},
  markers: {},
  timer: null,
}))

const sessionPrefix = 'freton.practice.v1.session.'
const tonePrefix = 'freton.practice.v1.tone.'
const markerPrefix = 'freton.practice.v1.marker.'
const isHash = (value: unknown) => typeof value === 'string' && /^[\da-f]{64}$/.test(value)

function write(key: string, value: Session | ToneLink | SectionMarker | null) {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, JSON.stringify(value))
  } catch (cause) {
    throw Error('연습 데이터를 저장하지 못했습니다. 브라우저의 사이트 저장 공간을 확인하세요.', {
      cause,
    })
  }
}

function readJournal() {
  const sessions: Journal['sessions'] = {}
  const links: Journal['links'] = {}
  const markers: Journal['markers'] = {}
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i)
    if (
      !key ||
      !(key.startsWith(sessionPrefix) || key.startsWith(tonePrefix) || key.startsWith(markerPrefix))
    )
      continue
    let item
    try {
      item = JSON.parse(localStorage.getItem(key) ?? 'null')
    } catch {
      continue
    }
    if (!item || typeof item.name !== 'string' || typeof item.id !== 'string') continue
    if (key.startsWith(tonePrefix)) {
      const song = key.slice(tonePrefix.length)
      if (isHash(song)) links[song] = { id: item.id, name: item.name }
    } else if (key.startsWith(markerPrefix)) {
      if (
        key === markerPrefix + item.id &&
        /^[\da-f-]{36}$/.test(item.id) &&
        isHash(item.song) &&
        item.name.trim() &&
        item.name.length <= markerNameLimit &&
        Number.isFinite(item.duration) &&
        validLoopRange(item.start, item.end, item.duration)
      )
        markers[item.id] = item
    } else if (
      key === sessionPrefix + item.id &&
      /^[\da-f-]{36}$/.test(item.id) &&
      (item.song === null || isHash(item.song)) &&
      Number.isSafeInteger(item.startedAt) &&
      Number.isFinite(new Date(item.startedAt).getTime()) &&
      Number.isSafeInteger(item.elapsedMs) &&
      item.elapsedMs >= 0
    ) {
      sessions[item.id] = item
    }
  }
  useJournal.setState({ sessions, links, markers })
}

export function saveSectionMarker(name: string) {
  const track = engine.backing
  const song = engine.backingHash
  if (!track || !song) throw Error('반주 파일을 먼저 선택하세요.')
  const trimmed = name.trim()
  if (!trimmed || trimmed.length > markerNameLimit) throw Error('구간 이름을 1~200자로 입력하세요.')
  const marker: SectionMarker = {
    id: crypto.randomUUID(),
    song,
    name: trimmed,
    start: track.loopStart,
    end: track.loopEnd,
    duration: track.buffer.duration,
  }
  if (!validLoopRange(marker.start, marker.end, marker.duration))
    throw Error('저장할 A–B 구간을 확인하세요.')
  write(markerPrefix + marker.id, marker)
  useJournal.setState((s) => ({ markers: { ...s.markers, [marker.id]: marker } }))
}

export function removeSectionMarker(id: string) {
  write(markerPrefix + id, null)
  useJournal.setState((s) => {
    const markers = { ...s.markers }
    delete markers[id]
    return { markers }
  })
}

export function songMarkers(markers: Journal['markers'], song: string | null, duration: number) {
  return (
    Object.values(markers)
      .filter((m) => m.song === song)
      // Decoding the same file at a different rate can round the final frame differently.
      .map((m) => ({ ...m, end: m.end === m.duration ? duration : Math.min(m.end, duration) }))
      .filter((m) => validLoopRange(m.start, m.end, duration))
      .sort(
        (a, b) =>
          a.start - b.start ||
          a.end - b.end ||
          a.name.localeCompare(b.name, 'ko') ||
          a.id.localeCompare(b.id),
      )
  )
}

export function assignSongTone(song: string, tone: ToneLink | null) {
  if (!isHash(song)) throw Error('반주 파일을 먼저 선택하세요.')
  const link = tone && { id: tone.id, name: tone.name }
  write(tonePrefix + song, link)
  const links = { ...useJournal.getState().links }
  if (link) links[song] = link
  else delete links[song]
  useJournal.setState({ links })
}

export function elapsedPractice(timer: Timer) {
  return (
    timer.entry.elapsedMs +
    (timer.since === null ? 0 : Math.max(0, Math.floor(performance.now() - timer.since)))
  )
}

export function startPractice() {
  if (useJournal.getState().timer) return
  const entry: Session = {
    id: crypto.randomUUID(),
    song: engine.backingHash,
    name: engine.backingName || '자유 연습',
    startedAt: Date.now(),
    elapsedMs: 0,
  }
  write(sessionPrefix + entry.id, entry)
  useJournal.setState({ timer: { entry, since: performance.now() } })
}

function freezeTimer() {
  const timer = useJournal.getState().timer
  if (!timer) return null
  const entry = { ...timer.entry, elapsedMs: elapsedPractice(timer) }
  useJournal.setState({ timer: { entry, since: null } })
  return entry
}

export function pausePractice() {
  const entry = freezeTimer()
  if (entry) write(sessionPrefix + entry.id, entry)
}

export function resumePractice() {
  const { timer } = useJournal.getState()
  if (timer && timer.since === null && timer.entry.song === engine.backingHash)
    useJournal.setState({ timer: { entry: timer.entry, since: performance.now() } })
}

export function finishPractice() {
  const entry = freezeTimer()
  if (!entry) return
  // A failed write leaves the frozen timer available for a retry using the same key.
  write(sessionPrefix + entry.id, entry)
  useJournal.setState((s) => ({ timer: null, sessions: { ...s.sessions, [entry.id]: entry } }))
}

export function observePractice() {
  let lastSong = engine.backingHash
  const onSongChange = () => {
    if (engine.backingHash === lastSong) return
    lastSong = engine.backingHash
    execute(finishPractice)
  }
  const checkpoint = () => {
    const { timer } = useJournal.getState()
    if (!timer || timer.since === null) return
    try {
      write(sessionPrefix + timer.entry.id, { ...timer.entry, elapsedMs: elapsedPractice(timer) })
    } catch (error) {
      freezeTimer()
      engine.report(error)
    }
  }
  let interval: number | undefined
  const schedule = () => {
    const running = useJournal.getState().timer?.since != null
    if (running && interval === undefined) interval = window.setInterval(checkpoint, 5000)
    if (!running && interval !== undefined) {
      window.clearInterval(interval)
      interval = undefined
    }
  }
  const onHidden = () => {
    if (document.visibilityState === 'hidden') checkpoint()
  }
  const onExit = () => execute(finishPractice)
  engine.addEventListener('change', onSongChange)
  window.addEventListener('pagehide', onExit)
  document.addEventListener('visibilitychange', onHidden)
  const unsubscribe = useJournal.subscribe(schedule)
  schedule()
  return () => {
    engine.removeEventListener('change', onSongChange)
    window.removeEventListener('pagehide', onExit)
    document.removeEventListener('visibilitychange', onHidden)
    unsubscribe()
    window.clearInterval(interval)
  }
}

export function watchJournalStorage() {
  const refresh = () => execute(readJournal)
  const onStorage = (event: StorageEvent) => {
    if (
      event.key === null ||
      event.key.startsWith(sessionPrefix) ||
      event.key.startsWith(markerPrefix) ||
      event.key.startsWith(tonePrefix)
    )
      refresh()
  }
  refresh()
  window.addEventListener('storage', onStorage)
  return () => window.removeEventListener('storage', onStorage)
}

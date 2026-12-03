import { fingerprint } from '@freton/audio-engine'
import { localFileLibrary } from './localFileLibrary'

export type SongInfo = { name: string; sha256: string; duration: number }
const libraryName = 'freton-song-library'
const songs = localFileLibrary<SongInfo>(libraryName, 'songs')
export const listSongs = songs.list
const localUpdates = new EventTarget()

export function watchSongs(refresh: () => void) {
  const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(libraryName)
  channel?.addEventListener('message', refresh)
  localUpdates.addEventListener('change', refresh)
  window.addEventListener('focus', refresh)
  return () => {
    channel?.close()
    localUpdates.removeEventListener('change', refresh)
    window.removeEventListener('focus', refresh)
  }
}

function notifyChange() {
  if (typeof BroadcastChannel === 'undefined') {
    localUpdates.dispatchEvent(new Event('change'))
    return
  }
  const channel = new BroadcastChannel(libraryName)
  channel.postMessage('changed')
  channel.close()
}

export async function saveSong(file: File, sha256: string, duration: number) {
  // Copy the encoded bytes so a file selected from disk can later be moved or removed.
  const bytes = await file.arrayBuffer()
  if ((await fingerprint(bytes)) !== sha256)
    throw Error('처음 연 반주와 파일 내용이 다릅니다. 원본을 다시 열고 저장하세요.')
  const blob = new Blob([bytes], { type: file.type })
  const saved = await songs.add({ name: file.name, sha256, duration }, blob)
  notifyChange()
  return saved.added
}

export function readSong(song: SongInfo) {
  return songs.read(
    song,
    '저장된 반주 파일을 찾을 수 없습니다. 목록을 확인하고 원본을 다시 저장하세요.',
  )
}

export async function deleteSong(sha256: string) {
  await songs.remove(sha256)
  notifyChange()
}

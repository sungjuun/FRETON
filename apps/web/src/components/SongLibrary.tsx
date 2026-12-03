import { useEffect, useState } from 'react'
import { execute, formatTime, useEngine } from '../studio'
import {
  deleteSong,
  listSongs,
  readSong,
  saveSong,
  watchSongs,
  type SongInfo,
} from '../songLibrary'

function storageMessage(error: unknown) {
  if (error instanceof DOMException && error.name === 'QuotaExceededError')
    return '브라우저 저장 공간이 부족합니다. 사용하지 않는 곡을 삭제한 뒤 다시 저장하세요.'
  if (error instanceof Error && !(error instanceof DOMException)) return error.message
  return '곡 목록을 읽거나 변경하지 못했습니다. 브라우저의 사이트 저장 권한과 원본 파일을 확인하세요.'
}

export function SongLibrary() {
  const e = useEngine()
  const [songs, setSongs] = useState<SongInfo[]>()
  const [choice, setChoice] = useState('')
  const [confirmDelete, setConfirmDelete] = useState('')
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [listError, setListError] = useState('')
  const selected = songs?.find((song) => song.sha256 === choice) ?? songs?.[0]
  const currentSaved = songs?.some((song) => song.sha256 === e.backingHash)

  useEffect(() => {
    let latest = 0
    const refresh = async () => {
      const request = ++latest
      try {
        const list = await listSongs()
        if (request === latest) {
          setSongs(list)
          setListError('')
        }
      } catch (err) {
        if (request === latest) setListError(storageMessage(err))
      }
    }
    const stop = watchSongs(refresh)
    void refresh()
    return () => {
      latest++
      stop()
    }
  }, [])

  async function change(action: () => Promise<string>) {
    setSaving(true)
    setError('')
    setMessage('')
    setConfirmDelete('')
    try {
      setMessage(await action())
    } catch (err) {
      setError(storageMessage(err))
    } finally {
      setSaving(false)
    }
  }

  function saveCurrent() {
    const source = e.backingSource
    const duration = e.backing?.buffer.duration
    if (!source || duration === undefined) return
    void change(async () => {
      const added = await saveSong(source.file, source.sha256, duration)
      setChoice(source.sha256)
      return added ? source.file.name + ' 저장됨' : '같은 내용의 곡이 이미 저장되어 있습니다.'
    })
  }

  return (
    <fieldset className="practice-loop stack">
      <legend>연습 곡 목록</legend>
      {songs?.length ? (
        <label>
          저장한 반주
          <select
            value={selected?.sha256}
            disabled={saving}
            onChange={(ev) => {
              setChoice(ev.target.value)
              setConfirmDelete('')
              setMessage('')
            }}
          >
            {songs.map((song) => (
              <option key={song.sha256} value={song.sha256}>
                {song.name} · {formatTime(song.duration)} · {song.sha256.slice(0, 8)}
              </option>
            ))}
          </select>
        </label>
      ) : (
        songs && <small>저장한 반주가 없습니다.</small>
      )}
      <div className="actions">
        <button
          disabled={!e.backing || e.backingLoading || saving || currentSaved}
          onClick={saveCurrent}
        >
          {currentSaved ? '현재 반주 저장됨' : '현재 반주 저장'}
        </button>
        {selected && (
          <>
            <button
              disabled={!e.ctx || e.busy || saving}
              onClick={() =>
                execute(() =>
                  e.loadBacking({ sha256: selected.sha256, readFile: () => readSong(selected) }),
                )
              }
            >
              목록에서 열기
            </button>
            <button disabled={saving} onClick={() => setConfirmDelete(selected.sha256)}>
              목록에서 삭제
            </button>
          </>
        )}
      </div>
      {selected && confirmDelete === selected.sha256 && (
        <div className="stack">
          <span className="practice-filename">
            {selected.name}을 곡 목록에서 삭제할까요? 구간 마커와 연습 기록, 곡별 프리셋은
            유지됩니다.
          </span>
          <div className="actions">
            <button
              onClick={() =>
                void change(async () => {
                  await deleteSong(selected.sha256)
                  return selected.name + ' 삭제됨'
                })
              }
            >
              삭제 확인
            </button>
            <button onClick={() => setConfirmDelete('')}>취소</button>
          </div>
        </div>
      )}
      <small>저장한 반주는 다음 방문에도 이 브라우저에서 열 수 있습니다.</small>
      {(error || listError) && (
        <p className="error" role="alert">
          {error || listError}
        </p>
      )}
      {(saving || message) && (
        <small className="practice-filename" role="status">
          {saving ? '처리 중…' : message}
        </small>
      )}
    </fieldset>
  )
}

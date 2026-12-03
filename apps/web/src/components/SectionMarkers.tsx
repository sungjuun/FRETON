import { useRef, useState } from 'react'
import { Bookmark, Trash2 } from 'lucide-react'
import type { AudioEngine } from '@freton/audio-engine'
import {
  markerNameLimit,
  removeSectionMarker,
  saveSectionMarker,
  type SectionMarker,
} from '../practiceJournal'
import { execute, formatTrackTime } from '../studio'

export function SectionMarkers({
  track,
  markers,
}: {
  track: NonNullable<AudioEngine['backing']>
  markers: SectionMarker[]
}) {
  const [name, setName] = useState('')
  const [deleting, setDeleting] = useState('')
  const [message, setMessage] = useState('')
  const nameInput = useRef<HTMLInputElement>(null)

  return (
    <fieldset className="practice-loop stack">
      <legend>곡별 구간 마커</legend>
      <form
        className="marker-form actions"
        onSubmit={(event) => {
          event.preventDefault()
          execute(() => {
            saveSectionMarker(name)
            setMessage(name.trim() + ' 구간을 저장했습니다.')
            setName('')
          })
        }}
      >
        <label>
          구간 이름
          <input
            type="text"
            ref={nameInput}
            value={name}
            maxLength={markerNameLimit}
            placeholder="기타 솔로"
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        <button type="submit" disabled={!name.trim()}>
          <Bookmark />
          현재 A–B 저장
        </button>
      </form>
      {markers.length > 0 && (
        <>
          <small>구간을 선택하면 A로 이동하고 반복을 켭니다.</small>
          <ul className="marker-list" aria-label="저장한 구간">
            {markers.map((marker) => {
              const range = formatTrackTime(marker.start) + ' – ' + formatTrackTime(marker.end)
              return (
                <li key={marker.id}>
                  <button
                    className="marker-jump"
                    aria-label={marker.name + ' 구간 불러오기, ' + range}
                    onClick={() =>
                      execute(() => {
                        track.recallLoopRange(marker.start, marker.end)
                        setMessage(marker.name + ' 구간을 불러왔습니다.')
                      })
                    }
                  >
                    <span>{marker.name}</span>
                    <span>{range}</span>
                  </button>
                  <div className="actions">
                    <button
                      className={deleting === marker.id ? undefined : 'icon'}
                      aria-label={
                        marker.name + (deleting === marker.id ? ' 마커 삭제 확인' : ' 마커 삭제')
                      }
                      onClick={() => {
                        if (deleting !== marker.id) {
                          setDeleting(marker.id)
                          return
                        }
                        execute(() => {
                          removeSectionMarker(marker.id)
                          setDeleting('')
                          setMessage(marker.name + ' 마커를 삭제했습니다.')
                          nameInput.current?.focus()
                        })
                      }}
                    >
                      {deleting === marker.id ? '삭제 확인' : <Trash2 />}
                    </button>
                    {deleting === marker.id && (
                      <button
                        onClick={(event) => {
                          const trigger = event.currentTarget.previousElementSibling
                          if (trigger instanceof HTMLButtonElement) trigger.focus()
                          setDeleting('')
                        }}
                      >
                        취소
                      </button>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
        </>
      )}
      {message && <small role="status">{message}</small>}
    </fieldset>
  )
}

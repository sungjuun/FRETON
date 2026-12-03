import { useEffect, useReducer, useState } from 'react'
import { History, ListMusic } from 'lucide-react'
import { execute, formatTime, refreshPresets, useEngine, useStudio } from '../studio'
import {
  assignSongTone,
  elapsedPractice,
  finishPractice,
  pausePractice,
  resumePractice,
  startPractice,
  useJournal,
} from '../practiceJournal'

export function SongTone({ song }: { song: string }) {
  const e = useEngine()
  const { library, ready, open } = useStudio()
  const link = useJournal((s) => s.links[song])
  const saved = library.find((p) => p.id === link?.id)
  const [message, setMessage] = useState('')
  async function applyTone() {
    if (!link) return
    const track = e.backing
    const previous = e.preset
    await refreshPresets()
    if (
      e.backing !== track ||
      e.preset !== previous ||
      useJournal.getState().links[song]?.id !== link.id
    )
      return
    const latest = useStudio.getState().library.find((p) => p.id === link.id)
    if (!latest) {
      setMessage('지정한 프리셋이 삭제되었습니다. 다른 프리셋을 선택하세요.')
      return
    }
    e.setPreset(latest)
    setMessage(latest.name + ' 적용됨')
  }
  return (
    <fieldset className="practice-loop stack">
      <legend>
        <ListMusic size={15} /> 곡별 프리셋
      </legend>
      <label>
        이 곡의 프리셋
        <select
          aria-label="이 곡의 프리셋"
          value={link?.id ?? ''}
          disabled={!ready}
          onFocus={() => execute(refreshPresets)}
          onChange={(ev) => {
            const choice = library.find((p) => p.id === ev.target.value)
            execute(() => {
              assignSongTone(song, choice ?? null)
              setMessage(choice ? '이 곡에 프리셋을 지정했습니다.' : '프리셋 지정을 해제했습니다.')
            })
          }}
        >
          <option value="">지정 안 함</option>
          {link && !saved && (
            <option value={link.id}>
              {ready ? '목록에 없음 · ' : ''}
              {link.name}
            </option>
          )}
          {library.map((p) => (
            <option value={p.id} key={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      <div className="actions">
        <button disabled={!saved} onClick={() => execute(applyTone)}>
          곡 프리셋 적용
        </button>
        <button aria-haspopup="dialog" onClick={() => open('presets')}>
          프리셋 관리
        </button>
      </div>
      <small>현재 연주 톤 · {e.preset.name}</small>
      {message && <small role="status">{message}</small>}
    </fieldset>
  )
}

const displayDate = new Intl.DateTimeFormat('ko-KR', { dateStyle: 'medium', timeStyle: 'short' })

function SessionClock() {
  const timer = useJournal((s) => s.timer)
  const e = useEngine()
  const [, tick] = useReducer((n: number) => n + 1, 0)
  const running = timer?.since != null
  useEffect(() => {
    if (!running) return
    const id = window.setInterval(tick, 250)
    return () => window.clearInterval(id)
  }, [running])
  if (!timer)
    return (
      <div className="actions">
        <button onClick={() => execute(startPractice)} className="primary">
          연습 기록 시작
        </button>
        <span>{e.backingName || '자유 연습'}</span>
      </div>
    )
  return (
    <>
      <div className="row">
        <strong>{timer.entry.name}</strong>
        <span>
          {running ? '기록 중' : '일시정지'} ·{' '}
          <time aria-label="이번 연습 시간">{formatTime(elapsedPractice(timer) / 1000)}</time>
        </span>
      </div>
      <div className="actions">
        {running ? (
          <button onClick={() => execute(pausePractice)}>기록 일시정지</button>
        ) : (
          <button disabled={timer.entry.song !== e.backingHash} onClick={resumePractice}>
            기록 계속
          </button>
        )}
        <button onClick={() => execute(finishPractice)}>기록 종료·저장</button>
      </div>
    </>
  )
}

export function PracticeJournal() {
  const e = useEngine()
  const sessions = useJournal((s) => s.sessions)
  const activeId = useJournal((s) => s.timer?.entry.id)
  const [all, setAll] = useState(false)
  const list = Object.values(sessions)
    .filter((s) => s.id !== activeId && (all || !e.backingHash || s.song === e.backingHash))
    .sort((a, b) => b.startedAt - a.startedAt || b.id.localeCompare(a.id))
  const totalMs = list.reduce((sum, entry) => sum + entry.elapsedMs, 0)
  return (
    <section className="panel practice-journal" aria-label="연습 기록">
      <header className="panel-head">
        <h2>
          <History />
          연습 기록
        </h2>
      </header>
      <div className="panel-pad stack">
        <SessionClock />
        <div className="row">
          {e.backingHash ? (
            <label>
              기록 범위{' '}
              <select
                value={all ? 'all' : 'song'}
                onChange={(v) => setAll(v.target.value === 'all')}
              >
                <option value="song">현재 곡</option>
                <option value="all">전체 기록</option>
              </select>
            </label>
          ) : (
            <span>전체 기록</span>
          )}
          <span aria-label="기록 합계">
            {list.length}회 · 총 {formatTime(totalMs / 1000)}
          </span>
        </div>
        {list.length ? (
          <ul className="practice-entries" aria-label="저장된 연습">
            {list.map((entry) => (
              <li key={entry.id}>
                <span>{entry.name}</span>
                <time dateTime={new Date(entry.startedAt).toISOString()}>
                  {displayDate.format(entry.startedAt)}
                </time>
                <b>{formatTime(entry.elapsedMs / 1000)}</b>
              </li>
            ))}
          </ul>
        ) : (
          <small>저장된 연습 기록이 없습니다.</small>
        )}
      </div>
    </section>
  )
}

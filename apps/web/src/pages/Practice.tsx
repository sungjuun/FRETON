import { Fragment, useEffect, useMemo, useReducer } from 'react'
import { Guitar, Music2, Pause, Play, Repeat2, Square } from 'lucide-react'
import { backingRates, type AudioEngine } from '@freton/audio-engine'
import { FilePick, Range } from '../components/Controls'
import { FileWave } from '../components/InOut'
import { execute, formatTrackTime, sourceNames, useEngine, useStudio } from '../studio'
import { OutputControls } from './Studio'
import { MetronomePanel, TunerPanel } from '../components/PracticeTools'
import { PracticeJournal, SongTone } from '../components/PracticeJournal'
import { SongLibrary } from '../components/SongLibrary'
import { SectionMarkers } from '../components/SectionMarkers'
import {
  songMarkers,
  useJournal,
  watchJournalStorage,
  type SectionMarker,
} from '../practiceJournal'

function Transport({
  track,
  markers,
}: {
  track: NonNullable<AudioEngine['backing']>
  markers: SectionMarker[]
}) {
  const [, refresh] = useReducer((n: number) => n + 1, 0)
  const playing = track.playing
  useEffect(() => {
    if (!playing) return
    const timer = window.setInterval(refresh, 80)
    return () => window.clearInterval(timer)
  }, [playing])
  const duration = track.buffer.duration
  const position = track.position
  function seek(requested: number) {
    const seconds = Math.max(0, Math.min(duration, requested))
    if (track.loop && (seconds < track.loopStart || seconds >= track.loopEnd)) track.setLoop(false)
    track.seek(seconds)
  }
  return (
    <div className="stack">
      <div className="practice-position row">
        반주 재생 위치{' '}
        <span>
          {formatTrackTime(position)} / {formatTrackTime(duration)}
        </span>
      </div>
      <div className="practice-wave">
        <FileWave buffer={track.buffer} label="반주 파형" />
        {markers.map((marker) => (
          <span
            key={marker.id}
            className="wave-marker"
            aria-hidden="true"
            style={{
              left: (marker.start / duration) * 100 + '%',
              width: ((marker.end - marker.start) / duration) * 100 + '%',
            }}
          />
        ))}
        <div
          aria-hidden="true"
          className={'practice-region' + (track.loop ? ' active' : '')}
          style={{
            left: (track.loopStart / duration) * 100 + '%',
            right: (1 - track.loopEnd / duration) * 100 + '%',
          }}
        />
        <i
          aria-hidden="true"
          style={{ left: 'min(' + (position / duration) * 100 + '%, calc(100% - 2px))' }}
        />
        <input
          type="range"
          aria-label="반주 재생 위치"
          aria-valuetext={formatTrackTime(position)}
          min={0}
          max={duration}
          step="any"
          value={position}
          onChange={(ev) => seek(Number(ev.target.value))}
          onKeyDown={(ev) => {
            if (ev.key !== 'ArrowLeft' && ev.key !== 'ArrowRight') return
            ev.preventDefault()
            const step = ev.shiftKey ? 1 : 0.01
            seek(track.position + (ev.key === 'ArrowLeft' ? -step : step))
          }}
        />
      </div>
      <div className="actions">
        <button className="primary" onClick={() => (playing ? track.pause() : track.play())}>
          {playing ? <Pause /> : <Play />}
          {playing ? '반주 일시정지' : '반주 재생'}
        </button>
        <button onClick={() => track.stop()}>
          <Square />
          반주 정지
        </button>
        <label>
          반주 재생 속도
          <select
            value={track.pendingRate ?? track.rate}
            onChange={(ev) => execute(() => track.setRate(Number(ev.target.value)))}
          >
            {backingRates.map((rate) => (
              <option key={rate} value={rate}>
                {rate}배{rate === 1 ? ' (원래 속도)' : ''}
              </option>
            ))}
          </select>
        </label>
      </div>
      {track.pendingRate && (
        <small role="status">음높이를 유지하는 배속 재생을 준비하고 있습니다.</small>
      )}
      <fieldset className="practice-loop">
        <legend>A–B 구간 반복</legend>
        <div className="actions">
          <button
            disabled={position >= track.loopEnd}
            onClick={() => execute(() => track.setLoopRange(track.position, track.loopEnd))}
          >
            A 지정 <span>{formatTrackTime(track.loopStart)}</span>
          </button>
          <button
            disabled={position <= track.loopStart}
            onClick={() => execute(() => track.setLoopRange(track.loopStart, track.position))}
          >
            B 지정 <span>{formatTrackTime(track.loopEnd)}</span>
          </button>
          <button aria-pressed={track.loop} onClick={() => track.setLoop(!track.loop)}>
            <Repeat2 />
            구간 반복
          </button>
        </div>
        <small>
          파형에서 위치를 고른 뒤 A와 B를 지정하세요. 방향키로 0.01초씩 조절할 수 있습니다. 구간
          밖으로 이동하면 반복이 풀립니다.
        </small>
      </fieldset>
    </div>
  )
}

export function Practice() {
  const e = useEngine()
  const open = useStudio((s) => s.open)
  useEffect(watchJournalStorage, [])
  const storedMarkers = useJournal((s) => s.markers)
  const song = e.backingHash
  const duration = e.backing?.buffer.duration ?? 0
  const markers = useMemo(
    () => songMarkers(storedMarkers, song, duration),
    [storedMarkers, song, duration],
  )
  return (
    <div className="settings-grid practice-grid">
      <section className="panel" aria-labelledby="practice-backing-title">
        <header className="panel-head">
          <h2 id="practice-backing-title">
            <Music2 />
            반주 트랙
          </h2>
        </header>
        <div className="panel-pad stack">
          <div className="actions">
            <FilePick
              label="반주 파일 선택"
              accept="audio/*,.wav,.mp3,.flac,.ogg,.m4a"
              disabled={!e.ctx || e.busy}
              onFile={(file) => execute(() => e.loadBacking(file))}
            />
            {(e.backing || e.backingLoading) && (
              <button onClick={() => e.clearBacking()}>반주 해제</button>
            )}
          </div>
          {e.backingLoading && <small role="status">반주 파일을 읽는 중입니다.</small>}
          {e.backing ? (
            <>
              <strong className="practice-filename">{e.backingName}</strong>
              <Transport track={e.backing} markers={markers} />
              {song && (
                <Fragment key={song}>
                  <SectionMarkers track={e.backing} markers={markers} />
                  <SongTone song={song} />
                </Fragment>
              )}
            </>
          ) : (
            <p className="note">
              {e.ctx
                ? '연습할 오디오 파일을 선택하세요. 최대 100 MiB까지 열 수 있습니다.'
                : '상단의 엔진 시작을 누르면 로컬 반주 파일을 열 수 있습니다.'}
            </p>
          )}
          <SongLibrary />
        </div>
      </section>
      <section className="panel">
        <header className="panel-head">
          <h2>
            <Guitar />
            연주 설정
          </h2>
        </header>
        <div className="panel-pad stack">
          <div className="row">
            <span>{sourceNames[e.source]}</span>
            <button aria-haspopup="dialog" onClick={() => open('input')}>
              입력 설정
            </button>
          </div>
          <Range
            label="반주 음량"
            min={-60}
            max={0}
            step={0.5}
            value={e.backingLevel}
            unit="dB"
            change={(db) => e.setBackingLevel(db)}
          />
          <button
            disabled={!e.backing}
            aria-pressed={e.backingSolo}
            onClick={() => e.setBackingSolo(!e.backingSolo)}
          >
            반주만 듣기
          </button>
          <OutputControls />
        </div>
      </section>
      <MetronomePanel />
      <TunerPanel />
      <PracticeJournal />
    </div>
  )
}

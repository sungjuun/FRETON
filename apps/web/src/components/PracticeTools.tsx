import { useEffect, useState } from 'react'
import { Activity, Timer } from 'lucide-react'
import { barLengths, tempoRange, type Tuning } from '@freton/audio-engine'
import { execute, useEngine } from '../studio'
import { Range } from './Controls'

export function MetronomePanel() {
  const e = useEngine()
  const clock = e.metronome
  const [beat, setBeat] = useState(0)
  useEffect(() => {
    if (!clock) return
    const update = () => setBeat(Math.floor(clock.beatPosition))
    update()
    const timer = window.setInterval(update, 40)
    return () => window.clearInterval(timer)
  }, [clock])
  return (
    <section className="panel">
      <header className="panel-head">
        <h2>
          <Timer />
          메트로놈
        </h2>
      </header>
      <div className="panel-pad stack">
        <div className="beat-strip" aria-hidden="true">
          {Array.from({ length: e.beatsPerBar }, (_, n) => (
            <span key={n} className={clock && beat === n ? 'current' : ''}>
              {n + 1}
            </span>
          ))}
        </div>
        <Range
          label="템포"
          value={e.bpm}
          min={tempoRange.min}
          max={tempoRange.max}
          unit="BPM"
          change={(v) => e.setRhythm(v, e.beatsPerBar)}
        />
        <label>
          마디당 박 수
          <select
            value={e.beatsPerBar}
            onChange={(ev) => e.setRhythm(e.bpm, Number(ev.target.value))}
          >
            {barLengths.map((n) => (
              <option key={n} value={n}>
                {n}박
              </option>
            ))}
          </select>
        </label>
        <Range
          label="클릭 음량"
          value={e.clickLevel}
          min={-60}
          max={0}
          unit="dB"
          change={(v) => e.setClickLevel(v)}
        />
        <button
          disabled={!e.ctx || e.busy}
          onClick={() => execute(() => (clock ? e.stopMetronome() : e.startMetronome()))}
        >
          {clock ? '메트로놈 정지' : '메트로놈 시작'}
        </button>
      </div>
    </section>
  )
}

export function TunerPanel() {
  const e = useEngine()
  const tuner = e.tuner
  const [reading, setReading] = useState<Tuning | null>(null)
  useEffect(() => () => e.stopTuner(), [e])
  useEffect(() => {
    if (!tuner) return
    const update = () => setReading(tuner.read())
    update()
    const timer = window.setInterval(update, 100)
    return () => window.clearInterval(timer)
  }, [tuner])
  const pitch = tuner ? reading : null
  const cents = pitch ? Math.round(pitch.cents) : 0
  const direction = Math.abs(cents) <= 5 ? '조율됨' : cents < 0 ? '낮음' : '높음'
  return (
    <section className="panel">
      <header className="panel-head">
        <h2>
          <Activity />
          기타 튜너
        </h2>
        <span className="cap">A4 · 440 Hz</span>
      </header>
      <div className="panel-pad stack">
        <div className="tuner-display">
          <div className="row" role="status">
            <strong>{pitch?.note ?? '—'}</strong>
            <span>{pitch ? direction : tuner ? '단음 입력 대기' : '튜너 꺼짐'}</span>
          </div>
          <div className="tuner-scale" aria-hidden="true">
            {pitch && <i style={{ left: 50 + cents + '%' }} />}
          </div>
          <div className="row">
            <span>{pitch ? pitch.hz.toFixed(1) + ' Hz' : '— Hz'}</span>
            <span>{pitch ? (cents > 0 ? '+' : '') + cents + ' cent' : '— cent'}</span>
          </div>
        </div>
        <small>
          표준 튜닝은 6번 줄부터 E2 · A2 · D3 · G3 · B3 · E4입니다. 선택한 연주 입력에서 한 줄씩
          튕기세요.
        </small>
        <button
          disabled={!e.ctx || e.busy}
          onClick={() => execute(() => (tuner ? e.stopTuner() : e.startTuner()))}
        >
          {tuner ? '튜너 끄기' : '튜너 켜기'}
        </button>
      </div>
    </section>
  )
}

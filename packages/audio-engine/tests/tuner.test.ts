import { expect, it } from 'vitest'
import { seededRandom } from '../src/inputs/signals'
import { detectTuning } from '../src/practice/tuner'
import { validateRhythm } from '../src/practice/metronome'

it.each([44100, 48000, 96000])('표준 개방현의 배음과 ±20센트를 %i Hz 입력에서 구분한다', (rate) => {
  const strings = [
    [40, 'E2'],
    [45, 'A2'],
    [50, 'D3'],
    [55, 'G3'],
    [59, 'B3'],
    [64, 'E4'],
  ] as const
  for (const [midi, note] of strings) {
    for (const cents of [-20, 0, 20]) {
      const hz = 440 * 2 ** ((midi - 69 + cents / 100) / 12)
      const samples = Float32Array.from({ length: Math.ceil(rate * 0.08) }, (_, i) => {
        const phase = (2 * Math.PI * hz * i) / rate
        return (
          (0.18 * Math.sin(phase) + 0.3 * Math.sin(2 * phase) + 0.1 * Math.sin(3 * phase)) *
          Math.exp((-3 * i) / rate)
        )
      })
      const result = detectTuning(samples, rate)
      expect(result?.note).toBe(note)
      expect(Math.abs(result!.cents - cents)).toBeLessThan(2)
    }
  }
})

it('무음·DC·약한 입력·비주기 잡음에서 음정을 표시하지 않는다', () => {
  const random = seededRandom()
  const samples = new Float32Array(4096)
  for (const generate of [
    () => 0,
    () => 0.5,
    (i: number) => 0.0001 * Math.sin(i / 16),
    () => random() - 0.5,
  ]) {
    expect(
      detectTuning(
        samples.map((_, i) => generate(i)),
        48000,
      ),
    ).toBeNull()
  }
})

it('높은 프렛의 E6를 조율 범위 안에서 읽고 범위 밖의 단음은 보류한다', () => {
  for (const rate of [44100, 48000, 96000]) {
    const tone = (hz: number) =>
      Float32Array.from({ length: Math.ceil(rate * 0.08) }, (_, i) =>
        Math.sin((2 * Math.PI * hz * i) / rate),
      )
    const high = detectTuning(tone(440 * 2 ** (19 / 12)), rate)
    expect(high?.note).toBe('E6')
    expect(Math.abs(high!.cents)).toBeLessThan(2)
    for (const hz of [40, 1800]) expect(detectTuning(tone(hz), rate)).toBeNull()
  }
})

it('지원하는 템포와 박자만 허용한다', () => {
  for (const bpm of [40, 120, 240])
    for (const beats of [2, 3, 4, 6]) expect(() => validateRhythm(bpm, beats)).not.toThrow()
  for (const bpm of [NaN, Infinity, 39, 99.5, 241]) expect(() => validateRhythm(bpm, 4)).toThrow()
  expect(() => validateRhythm(100, 0)).toThrow()
})

import { expect, test } from '@playwright/test'
import type { AudioEngine } from '../packages/audio-engine/src/core/AudioEngine'
import { audioWav } from './audio-wav'

test('반주 배속을 바꾸면 출력의 반복 주기가 변하고 기타 음높이와 원곡 위치는 이어진다', async ({
  page,
}) => {
  const wav = audioWav(48000, 1, 750, 1)
  wav.fill(0, 44 + 48000) // Second half of the one-second loop is silent.
  await page.goto('/practice')
  await page.getByRole('button', { name: '엔진 시작', exact: true }).click()
  await page
    .getByLabel('반주 파일 선택')
    .setInputFiles({ name: '750Hz.wav', mimeType: 'audio/wav', buffer: wav })
  const speed = page.getByRole('combobox', { name: '반주 재생 속도' })
  await expect(speed).toHaveValue('1')
  await page.getByRole('button', { name: '구간 반복', exact: true }).click()
  await page.getByRole('button', { name: '반주만 듣기' }).click()
  await speed.selectOption('0.5')
  await expect(page.getByText('음높이를 유지하는 배속 재생을 준비하고 있습니다.')).toHaveCount(0)
  await expect(speed).toHaveValue('0.5')
  await page.getByRole('button', { name: '반주 재생', exact: true }).click()
  const observations = await page.evaluate(async () => {
    const e: AudioEngine = (await import(/* @vite-ignore */ '/src/studio.ts' as string)).engine
    const track = e.backing!
    const ctx = e.ctx!
    e.selectSource('live')
    e.setBackingLevel(-3)
    e.setMaster(-12)
    const meter = e.outputMeter!
    meter.smoothingTimeConstant = 0
    const bins = new Float32Array(meter.frequencyBinCount)
    async function measure() {
      const starts: number[] = []
      const pitches: number[] = []
      let lastSound = true
      let quietSince = ctx.currentTime
      const from = ctx.currentTime
      while (ctx.currentTime - from < 7 && starts.length < 2) {
        await new Promise((r) => setTimeout(r, 15))
        meter.getFloatFrequencyData(bins)
        const peak = Math.max(...bins)
        const audible = peak > -75
        if (lastSound && !audible) quietSince = ctx.currentTime
        if (!lastSound && audible && ctx.currentTime - quietSince > 0.1)
          starts.push(ctx.currentTime)
        if (peak > -65) pitches.push((bins.indexOf(peak) * ctx.sampleRate) / meter.fftSize)
        lastSound = audible
      }
      return {
        rate: track.rate,
        period: starts[1] - starts[0],
        pitch: pitches.sort((a, b) => a - b)[Math.floor(pitches.length / 2)],
      }
    }
    const slow = await measure()
    track.pause()
    track.seek(0.23)
    track.play()
    await track.setRate(2)
    const afterSwitch = track.position
    const fast = await measure()
    return { slow, fast, afterSwitch, errors: e.errors }
  })
  console.log('반주 배속 · Master 출력', observations)
  expect(observations.slow.period).toBeCloseTo(2, 0)
  expect(observations.fast.period).toBeCloseTo(0.5, 1)
  expect(observations.slow.pitch).toBeCloseTo(750, -1)
  expect(observations.fast.pitch).toBeCloseTo(750, -1)
  expect(observations.afterSwitch).toBeCloseTo(0.23, 1)
  expect(observations.errors).toEqual([])
  await expect(speed).toHaveValue('2')
  await page.getByRole('button', { name: '반주 일시정지' }).click()
  const position = page.getByRole('slider', { name: '반주 재생 위치' })
  const paused = await position.inputValue()
  await speed.selectOption('0.75')
  await expect(position).toHaveValue(paused)
  await page.getByRole('button', { name: '반주 정지' }).click()
  await expect(speed).toHaveValue('0.75')
  await expect(position).toHaveValue('0')
  await page
    .getByLabel('반주 파일 선택')
    .setInputFiles({ name: '다른 곡.wav', mimeType: 'audio/wav', buffer: audioWav() })
  await expect(speed).toHaveValue('1')
})

test('배속 모듈을 다시 불러올 수 있고 이전 곡의 요청이 새 곡에 적용되지 않는다', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const add = Worklet.prototype.addModule
    let attempt = 0
    Worklet.prototype.addModule = async function (url, options) {
      if (String(url).includes('tempo.worklet')) {
        attempt++
        if (attempt === 1) throw Error('모듈 로딩 실패 대역')
        if (attempt === 2)
          await new Promise<void>((resolve) =>
            window.addEventListener('resume-tempo-test', () => resolve(), { once: true }),
          )
      }
      return add.call(this, url, options)
    }
  })
  await page.goto('/practice')
  await page.getByRole('button', { name: '엔진 시작', exact: true }).click()
  const pick = page.getByLabel('반주 파일 선택')
  const file = { name: '첫 곡.wav', mimeType: 'audio/wav', buffer: audioWav() }
  await pick.setInputFiles(file)
  const speed = page.getByRole('combobox', { name: '반주 재생 속도' })
  await page.getByRole('button', { name: '구간 반복', exact: true }).click()
  await page.getByRole('button', { name: '반주 재생', exact: true }).click()
  await speed.selectOption('0.75')
  await expect(page.getByRole('alert')).toContainText('음높이 유지 처리를 준비하지 못했습니다.')
  await expect(speed).toHaveValue('1')
  await expect(page.getByRole('button', { name: '반주 일시정지' })).toBeVisible()

  await speed.selectOption('0.5')
  await expect(page.getByText('음높이를 유지하는 배속 재생을 준비하고 있습니다.')).toBeVisible()
  await pick.setInputFiles({ ...file, name: '두 번째 곡.wav' })
  await expect(
    page.getByRole('region', { name: '반주 트랙' }).getByText('두 번째 곡.wav', { exact: true }),
  ).toBeVisible()
  await page.evaluate(() => window.dispatchEvent(new Event('resume-tempo-test')))
  await speed.selectOption('1.5')
  await expect(page.getByText('음높이를 유지하는 배속 재생을 준비하고 있습니다.')).toHaveCount(0)
  await expect(speed).toHaveValue('1.5')
  await expect(page.getByRole('button', { name: '반주 재생', exact: true })).toBeVisible()
  const invalid = await page.evaluate(async () => {
    const e: AudioEngine = (await import(/* @vite-ignore */ '/src/studio.ts' as string)).engine
    const outcomes = await Promise.allSettled(
      [NaN, Infinity, 0, 3].map((rate) => e.backing!.setRate(rate)),
    )
    return outcomes.every((o) => o.status === 'rejected') && e.backing?.rate === 1.5
  })
  expect(invalid).toBe(true)
})

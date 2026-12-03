import { expect, test, type Page } from '@playwright/test'
import type { AudioEngine } from '../packages/audio-engine/src/core/AudioEngine'
import { audioWav } from './audio-wav'

async function startPractice(page: Page) {
  await page.goto('/practice')
  await expect(page.getByLabel('반주 파일 선택')).toBeDisabled()
  await page.getByRole('button', { name: '엔진 시작', exact: true }).click()
  await expect(page.getByLabel('반주 파일 선택')).toBeEnabled()
}

test('파형에서 선택한 A–B 구간의 소리만 반복하고 해제 후 자연 종료한다', async ({ page }) => {
  await startPractice(page)
  const file = audioWav(48000)
  const frames = (file.length - 44) / 2
  // The middle half is silent. A full-file loop would produce sound repeatedly.
  file.fill(0, 44 + (frames / 4) * 2, 44 + ((3 * frames) / 4) * 2)
  await page
    .getByLabel('반주 파일 선택')
    .setInputFiles({ name: '구간.wav', mimeType: 'audio/wav', buffer: file })
  const seek = page.getByRole('slider', { name: '반주 재생 위치' })
  await expect(page.getByLabel('반주 파형')).toBeVisible()
  await expect(page.getByRole('button', { name: /^B 지정/ })).toBeDisabled()
  const box = (await seek.boundingBox())!
  await seek.click({ position: { x: box.width * 0.35, y: box.height / 2 } })
  const a = Number(await seek.inputValue())
  await page.getByRole('button', { name: /^A 지정/ }).click()
  await seek.click({ position: { x: box.width * 0.65, y: box.height / 2 } })
  const b = Number(await seek.inputValue())
  expect(a).toBeGreaterThan(0.125)
  expect(b).toBeLessThan(0.375)
  await page.getByRole('button', { name: /^B 지정/ }).click()
  const loop = page.getByRole('button', { name: '구간 반복', exact: true })
  await loop.click()
  await page.getByRole('button', { name: '반주만 듣기' }).click()
  const speed = page.getByRole('combobox', { name: '반주 재생 속도' })
  await speed.selectOption('1.25')
  await expect(page.getByText('음높이를 유지하는 배속 재생을 준비하고 있습니다.')).toHaveCount(0)
  await page.getByRole('button', { name: '반주 재생', exact: true }).click()
  const observed = await page.evaluate(async () => {
    const e: AudioEngine = (await import(/* @vite-ignore */ '/src/studio.ts' as string)).engine
    const samples = new Float32Array(2048)
    const observations = []
    for (let i = 0; i < 12; i++) {
      await new Promise((resolve) => setTimeout(resolve, 70))
      e.outputMeter!.getFloatTimeDomainData(samples)
      observations.push({ position: e.backing!.position, peak: Math.max(...samples.map(Math.abs)) })
    }
    return observations
  })
  for (const { position, peak } of observed) {
    expect(position).toBeGreaterThanOrEqual(a - 0.000001)
    expect(position).toBeLessThan(b + 0.000001)
    expect(peak).toBeLessThan(0.00001)
  }
  await page.getByRole('button', { name: '반주 일시정지' }).click()
  await seek.focus()
  await seek.press('Home')
  await expect(loop).toHaveAttribute('aria-pressed', 'false')
  await expect(seek).toHaveValue('0')
  await seek.press('ArrowRight')
  await expect(seek).toHaveValue('0.01')
  await page.getByRole('button', { name: '반주 재생', exact: true }).click()
  await expect(seek).toHaveValue('0.5')
  await expect(page.getByRole('button', { name: '반주 재생', exact: true })).toBeVisible()
  await page.getByRole('button', { name: '반주 정지' }).click()
  await expect(seek).toHaveValue('0')
  await expect(speed).toHaveValue('1.25')
  await page.setViewportSize({ width: 390, height: 844 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})

test('기타와 반주를 독립적으로 합산하고 Master와 음소거를 함께 적용한다', async ({ page }) => {
  await startPractice(page)
  await page
    .getByLabel('반주 파일 선택')
    .setInputFiles({ name: '반주.wav', mimeType: 'audio/wav', buffer: audioWav(48000, 1, 1500) })
  await page.getByRole('button', { name: '구간 반복', exact: true }).click()
  await page.getByRole('button', { name: '반주 재생', exact: true }).click()
  await page.getByRole('link', { name: 'Virtual Rig', exact: true }).click()
  await expect(page.getByRole('link', { name: '반주 재생 중' })).toBeVisible()
  const levels = await page.evaluate(async () => {
    const e: AudioEngine = (await import(/* @vite-ignore */ '/src/studio.ts' as string)).engine
    e.selectSource('test')
    e.setSignal('sine', 375)
    e.setDry(true)
    const analyser = e.outputMeter!
    analyser.smoothingTimeConstant = 0
    const read = async () => {
      await new Promise((resolve) => setTimeout(resolve, 130))
      const data = new Float32Array(analyser.frequencyBinCount)
      analyser.getFloatFrequencyData(data)
      const band = (hz: number) => data[Math.round((hz * analyser.fftSize) / e.ctx!.sampleRate)]
      return { guitar: band(375), backing: band(1500) }
    }
    const mix = await read()
    e.setBackingSolo(true)
    const solo = await read()
    e.setBackingLevel(e.backingLevel - 6)
    const quieter = await read()
    e.setBackingSolo(false)
    e.selectSource('live')
    const unmonitored = await read()
    e.setMaster(e.master - 6)
    const master = await read()
    e.setMute(true)
    const muted = await read()
    return { mix, solo, quieter, unmonitored, master, muted }
  })
  expect(levels.mix.guitar).toBeGreaterThan(-80)
  expect(levels.mix.backing).toBeGreaterThan(-80)
  expect(levels.solo.guitar).toBeLessThan(-110)
  expect(levels.solo.backing).toBeCloseTo(levels.mix.backing, 0)
  expect(levels.solo.backing - levels.quieter.backing).toBeCloseTo(6, 0)
  expect(levels.unmonitored.backing).toBeCloseTo(levels.quieter.backing, 0)
  expect(levels.unmonitored.guitar).toBeLessThan(-110)
  expect(levels.unmonitored.backing - levels.master.backing).toBeCloseTo(6, 0)
  expect(levels.muted.backing).toBeLessThan(-110)
  await page.getByRole('link', { name: '반주 재생 중' }).click()
  await expect(page.getByRole('button', { name: '반주 일시정지' })).toBeVisible()
  await page.getByRole('button', { name: '엔진 중지', exact: true }).click()
  await expect(page.getByLabel('반주 파형')).toHaveCount(0)
})

test('반주 교체 실패와 늦은 파일 읽기 완료가 현재 연주 상태를 덮어쓰지 않는다', async ({
  page,
}) => {
  await startPractice(page)
  const pick = page.getByLabel('반주 파일 선택')
  await pick.setInputFiles({ name: '기존.wav', mimeType: 'audio/wav', buffer: audioWav() })
  await page.getByRole('button', { name: '구간 반복', exact: true }).click()
  await page.getByRole('button', { name: '반주 재생', exact: true }).click()
  await pick.setInputFiles({ name: '손상.wav', mimeType: 'audio/wav', buffer: Buffer.from('bad') })
  await expect(page.getByRole('alert')).toContainText('반주 파일을 읽을 수 없습니다')
  await expect(
    page.getByRole('region', { name: '반주 트랙' }).getByText('기존.wav', { exact: true }),
  ).toBeVisible()
  await expect(page.getByRole('button', { name: '반주 일시정지' })).toBeVisible()
  const result = await page.evaluate(
    async (bytes) => {
      const e: AudioEngine = (await import(/* @vite-ignore */ '/src/studio.ts' as string)).engine
      const wav = Uint8Array.from(bytes).buffer
      function delayed() {
        let finish!: (buffer: ArrayBuffer) => void
        const file = new File([], '지연.wav')
        file.arrayBuffer = () =>
          new Promise((resolve) => {
            finish = resolve
          })
        return { load: e.loadBacking(file), finish }
      }
      const old = delayed()
      await e.loadBacking(new File([wav], '교체.wav'))
      old.finish(new ArrayBuffer(0))
      await old.load
      const name = e.backingName
      const playing = e.backing?.playing
      const cleared = delayed()
      e.clearBacking()
      cleared.finish(wav.slice(0))
      await cleared.load
      const afterClear = !!e.backing
      const stopped = delayed()
      await e.stop()
      await e.start()
      stopped.finish(wav.slice(0))
      await stopped.load
      return { name, playing, afterClear, afterRestart: !!e.backing, loading: e.backingLoading }
    },
    [...audioWav(8000)],
  )
  expect(result).toEqual({
    name: '교체.wav',
    playing: false,
    afterClear: false,
    afterRestart: false,
    loading: false,
  })
})

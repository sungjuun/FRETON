import { expect, test } from '@playwright/test'
import type { AudioEngine } from '../packages/audio-engine/src/core/AudioEngine'
import { audioWav } from './audio-wav'

test('실제 Master 출력에서 클릭 간격과 마디 강세를 확인하고 정지·재시작한다', async ({ page }) => {
  await page.goto('/practice')
  const start = page.getByRole('button', { name: '메트로놈 시작' })
  await expect(start).toBeDisabled()
  await page.getByRole('slider', { name: '템포' }).press('End')
  await page.getByLabel('마디당 박 수').selectOption('3')
  await page.getByRole('button', { name: '엔진 시작', exact: true }).click()
  await page.evaluate(async () => {
    const e: AudioEngine = (await import(/* @vite-ignore */ '/src/studio.ts' as string)).engine
    // An unmonitored input also silences the guitar reverb tail before the click probe starts.
    e.selectSource('live')
  })
  await start.click()
  const measured = await page.evaluate(async () => {
    const e: AudioEngine = (await import(/* @vite-ignore */ '/src/studio.ts' as string)).engine
    const ctx = e.ctx!
    // Observe PCM at the real, post-Master output. Timestamp events in render frames.
    const url = URL.createObjectURL(
      new Blob(
        [
          `
      class ClickProbe extends AudioWorkletProcessor {
        first = -1
        peak = 0
        process(inputs) {
          const data = inputs[0][0]
          if (!data) return true
          for (let i = 0; i < data.length; i++) {
            const frame = currentFrame + i
            const amplitude = Math.abs(data[i])
            if (this.first < 0 && amplitude > 0.00005) this.first = frame
            if (this.first >= 0) {
              this.peak = Math.max(this.peak, amplitude)
              if (frame - this.first >= sampleRate * 0.04) {
                this.port.postMessage({frame: this.first, peak: this.peak})
                this.first = -1
                this.peak = 0
              }
            }
          }
          return true
        }
      }
      registerProcessor('click-probe', ClickProbe)
    `,
        ],
        { type: 'text/javascript' },
      ),
    )
    try {
      await ctx.audioWorklet.addModule(url)
    } finally {
      URL.revokeObjectURL(url)
    }
    const probe = new AudioWorkletNode(ctx, 'click-probe')
    e.outputMeter!.connect(probe).connect(ctx.destination)
    try {
      const events = await new Promise<{ frame: number; peak: number }[]>((resolve, reject) => {
        const beats: { frame: number; peak: number }[] = []
        const timer = window.setTimeout(
          () => reject(Error('클릭 신호를 수집하지 못했습니다.')),
          5000,
        )
        probe.port.onmessage = ({ data }) => {
          beats.push(data)
          if (beats.length === 8) {
            clearTimeout(timer)
            resolve(beats.slice(1))
          }
        }
      })
      return { events, rate: ctx.sampleRate }
    } finally {
      e.outputMeter!.disconnect(probe)
      probe.disconnect()
      probe.port.close()
    }
  })
  const beats = measured.events
  const intervals = beats.slice(1).map((v, i) => (v.frame - beats[i].frame) / measured.rate)
  for (const dt of intervals) expect(Math.abs(dt - 0.25)).toBeLessThan(0.0002)
  const low = Math.min(...beats.map((v) => v.peak))
  const accents = beats.map((v) => v.peak > low * 1.3)
  for (let i = 0; i <= accents.length - 3; i++)
    expect(accents.slice(i, i + 3).filter(Boolean)).toHaveLength(1)
  console.log('240 BPM · 3박', {
    sampleRate: measured.rate,
    intervalsMs: intervals.map((v) => v * 1000),
  })
  await page.getByRole('slider', { name: '템포' }).press('Home')
  await page.getByLabel('마디당 박 수').selectOption('6')
  await expect(page.locator('.beat-strip span')).toHaveCount(6)
  await page.getByRole('link', { name: 'Virtual Rig', exact: true }).click()
  await page.getByRole('link', { name: '메트로놈 재생 중' }).click()
  await page.getByRole('button', { name: '메트로놈 정지' }).click()
  await expect(start).toBeEnabled()
  await start.click()
  await page.getByRole('button', { name: '엔진 중지', exact: true }).click()
  await expect(start).toBeDisabled()
  await page.getByRole('button', { name: '엔진 시작', exact: true }).click()
  await expect(start).toBeEnabled()
})

test('튜너가 모니터를 끈 연주 입력의 단음을 읽고 반주와 클릭을 제외한다', async ({ page }) => {
  await page.goto('/practice')
  const on = page.getByRole('button', { name: '튜너 켜기' })
  await expect(on).toBeDisabled()
  await page.getByRole('button', { name: '엔진 시작', exact: true }).click()
  await page.evaluate(async () => {
    const e: AudioEngine = (await import(/* @vite-ignore */ '/src/studio.ts' as string)).engine
    e.selectSource('live')
  })
  await page
    .getByLabel('반주 파일 선택')
    .setInputFiles({ name: '반주.wav', mimeType: 'audio/wav', buffer: audioWav(48000, 1, 330) })
  await page.getByRole('button', { name: '구간 반복', exact: true }).click()
  await page.getByRole('button', { name: '반주 재생', exact: true }).click()
  await page.getByRole('button', { name: '메트로놈 시작' }).click()
  await on.click()
  await expect(page.locator('.tuner-display')).toContainText('단음 입력 대기')
  const results = await page.evaluate(async () => {
    const e: AudioEngine = (await import(/* @vite-ignore */ '/src/studio.ts' as string)).engine
    const silent = []
    for (let i = 0; i < 8; i++) {
      await new Promise((resolve) => setTimeout(resolve, 90))
      silent.push(e.tuner!.read())
    }
    const ctx = e.ctx!
    const stream = ctx.createMediaStreamDestination()
    const oscillator = ctx.createOscillator()
    oscillator.frequency.value = 110 * 2 ** (-20 / 1200)
    oscillator.connect(stream)
    oscillator.start()
    // Only substitute acquisition of a device. The stream and pitch analysis run in Web Audio.
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
      value: async () => stream.stream,
    })
    await e.connectLive('')
    return { silent, monitor: e.monitor }
  })
  expect(results.silent.every((reading) => reading === null)).toBe(true)
  expect(results.monitor).toBe(false)
  await expect(page.locator('.tuner-display')).toContainText('A2')
  await expect(page.locator('.tuner-display')).toContainText('낮음')
  await expect(page.locator('.tuner-display')).toContainText(/-(19|20|21) cent/)
  await page.getByRole('link', { name: 'Virtual Rig', exact: true }).click()
  await page.getByRole('link', { name: 'Practice Room', exact: true }).click()
  await expect(on).toBeEnabled()
  await on.click()
  await expect(page.locator('.tuner-display')).toContainText('A2')
  await page.getByRole('button', { name: '엔진 중지', exact: true }).click()
  await expect(on).toBeDisabled()
  await expect(page.locator('.tuner-display')).toContainText('튜너 꺼짐')
})

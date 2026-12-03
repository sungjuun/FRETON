import { expect, test } from '@playwright/test'
import type { AudioEngine } from '../packages/audio-engine/src/core/AudioEngine'
import { audioWav } from './audio-wav'

const track = { name: '연습.wav', mimeType: 'audio/wav', buffer: audioWav() }

test('같은 내용의 곡을 한 번만 등록하고 두 탭에서 동명 곡을 구분한다', async ({
  page,
  context,
}) => {
  await page.goto('/practice')
  const other = await context.newPage()
  await other.goto('/practice')
  await expect(other.getByText('저장한 반주가 없습니다.')).toBeVisible()
  await page.getByRole('button', { name: '엔진 시작', exact: true }).click()
  const pick = page.getByLabel('반주 파일 선택')
  const list = page.getByRole('combobox', { name: '저장한 반주', exact: true })
  const save = page.getByRole('button', { name: '현재 반주 저장', exact: true })
  await pick.setInputFiles(track)
  await expect(save).toBeEnabled()
  await expect(list).toHaveCount(0)
  await save.click()
  await expect(list.locator('option')).toHaveCount(1)
  const original = await list.inputValue()
  await pick.setInputFiles({ ...track, name: '개명.wav' })
  await expect(page.locator('.practice-filename').filter({ hasText: /^개명\.wav$/ })).toBeVisible()
  await expect(page.getByRole('button', { name: '현재 반주 저장됨' })).toBeDisabled()
  await expect(list.locator('option:checked')).toContainText('연습.wav')

  await pick.setInputFiles({ ...track, buffer: audioWav(44100, 1, 330) })
  await save.click()
  const otherList = other.getByRole('combobox', { name: '저장한 반주', exact: true })
  await expect(otherList.locator('option')).toHaveCount(2)
  await expect(list).not.toHaveValue(original)
  const current = await list.inputValue()
  expect(current).not.toBe(original)
  await otherList.selectOption(current)
  await expect(other.getByRole('button', { name: '목록에서 열기' })).toBeDisabled()
  await page.getByRole('button', { name: '구간 반복', exact: true }).click()
  await page.getByRole('button', { name: '반주 재생', exact: true }).click()
  await page.getByLabel('이 곡의 프리셋').selectOption({ label: 'British Crunch' })
  await page.getByRole('button', { name: '연습 기록 시작' }).click()
  await other.getByRole('button', { name: '목록에서 삭제' }).click()
  await other.getByRole('button', { name: '취소', exact: true }).click()
  await expect(otherList.locator('option')).toHaveCount(2)
  await other.getByRole('button', { name: '목록에서 삭제' }).click()
  await other.getByRole('button', { name: '삭제 확인' }).click()
  await expect(list.locator('option')).toHaveCount(1)
  await expect(list).toHaveValue(original)
  await expect(page.getByRole('button', { name: '반주 일시정지' })).toBeVisible()
  await expect(page.getByRole('button', { name: '기록 종료·저장' })).toBeVisible()
  await expect(page.getByLabel('이 곡의 프리셋').locator('option:checked')).toHaveText(
    'British Crunch',
  )
})

test('곡 저장 트랜잭션이 중단되면 빈 목록에서 다시 저장할 수 있다', async ({ page }) => {
  await page.goto('/practice')
  await page.getByRole('button', { name: '엔진 시작', exact: true }).click()
  await page.getByLabel('반주 파일 선택').setInputFiles(track)
  await page.evaluate(() => {
    const add = IDBObjectStore.prototype.add
    IDBObjectStore.prototype.add = function (...args) {
      const request = add.apply(this, args)
      if (this.transaction.db.name === 'freton-song-library' && this.name === 'files') {
        IDBObjectStore.prototype.add = add
        this.transaction.abort()
      }
      return request
    }
  })
  const save = page.getByRole('button', { name: '현재 반주 저장', exact: true })
  await save.click()
  await expect(page.getByRole('alert')).toBeVisible()
  await expect(page.getByText('저장한 반주가 없습니다.')).toBeVisible()
  await save.click()
  await expect(
    page.getByRole('combobox', { name: '저장한 반주', exact: true }).locator('option'),
  ).toHaveCount(1)
  await page.reload()
  await page.getByRole('button', { name: '엔진 시작', exact: true }).click()
  await page.getByRole('button', { name: '목록에서 열기' }).click()
  await expect(page.getByLabel('반주 파형')).toBeVisible()
})

test('늦은 저장소 응답과 지문 불일치는 현재 반주를 교체하지 않는다', async ({ page }) => {
  await page.goto('/practice')
  await page.getByRole('button', { name: '엔진 시작', exact: true }).click()
  await page.getByLabel('반주 파일 선택').setInputFiles(track)
  await expect(page.getByLabel('반주 파형')).toBeVisible()
  const result = await page.evaluate(async () => {
    const e: AudioEngine = (await import(/* @vite-ignore */ '/src/studio.ts' as string)).engine
    const { file, sha256 } = e.backingSource!
    const replacement = new File([file], '새 반주.wav')
    let resolve!: (file: File) => void
    const slow = e.loadBacking({
      sha256,
      readFile: () =>
        new Promise((done) => {
          resolve = done
        }),
    })
    await e.loadBacking(replacement)
    resolve(file)
    await slow
    let mismatch = ''
    try {
      await e.loadBacking({ sha256: '0'.repeat(64), readFile: async () => file })
    } catch (err) {
      mismatch = (err as Error).message
    }
    const current = e.backingName
    let reject!: (err: Error) => void
    const cancelled = e.loadBacking({
      sha256,
      readFile: () =>
        new Promise((_, fail) => {
          reject = fail
        }),
    })
    e.clearBacking()
    reject(Error('늦은 저장소 오류'))
    await cancelled
    return { current, mismatch, cleared: !e.backingSource && !e.backing && !e.backingLoading }
  })
  expect(result.current).toBe('새 반주.wav')
  expect(result.mismatch).toContain('등록한 파일과 다릅니다')
  expect(result.cleared).toBe(true)
})

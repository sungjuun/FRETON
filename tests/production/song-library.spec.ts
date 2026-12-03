import { mkdir, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { expect, test } from '@playwright/test'
import { audioWav } from '../audio-wav'

test('원본을 옮긴 뒤 새 세션에서 목록으로 반주와 기록·지정 톤을 다시 연다', async ({
  page,
}, info) => {
  await mkdir(info.outputDir, { recursive: true })
  const name = '긴 제목의 연습곡 '.repeat(6) + '.wav'
  const source = path.join(info.outputDir, name)
  await writeFile(source, audioWav())
  await page.goto('/practice')
  const start = page.getByRole('button', { name: '엔진 시작', exact: true })
  await start.click()
  await expect(page.getByLabel('반주 파일 선택')).toBeEnabled()
  await page.getByLabel('반주 파일 선택').setInputFiles(source)
  await page.getByRole('button', { name: '현재 반주 저장', exact: true }).click()
  await expect(page.getByRole('button', { name: '현재 반주 저장됨' })).toBeVisible()
  await rename(source, path.join(info.outputDir, '이동.wav'))
  const seek = page.getByRole('slider', { name: '반주 재생 위치' })
  await seek.press('ArrowRight')
  await page.getByRole('button', { name: /^A 지정/ }).click()
  await page.getByRole('textbox', { name: '구간 이름' }).fill('솔로')
  await page.getByRole('button', { name: '현재 A–B 저장' }).click()
  const tone = page.getByLabel('이 곡의 프리셋')
  await tone.selectOption({ label: 'British Crunch' })
  await page.getByRole('button', { name: '연습 기록 시작' }).click()
  await expect(page.getByLabel('이번 연습 시간')).not.toHaveText('0:00')
  await page.getByRole('button', { name: '기록 종료·저장' }).click()
  await page.reload()
  const list = page.getByRole('combobox', { name: '저장한 반주', exact: true })
  await expect(list.locator('option:checked')).toContainText(name)
  const open = page.getByRole('button', { name: '목록에서 열기' })
  await expect(open).toBeDisabled()
  await expect(page.getByLabel('반주 파형')).toHaveCount(0)
  await start.click()
  await open.click()
  await expect(page.getByRole('slider', { name: '반주 재생 위치' })).toHaveValue('0')
  await expect(tone.locator('option:checked')).toHaveText('British Crunch')
  await expect(page.getByLabel('저장된 연습')).toContainText(name)
  const speed = page.getByRole('combobox', { name: '반주 재생 속도' })
  await speed.selectOption('0.75')
  await expect(page.getByText('음높이를 유지하는 배속 재생을 준비하고 있습니다.')).toHaveCount(0)
  await page.getByRole('button', { name: '솔로 구간 불러오기, 0:00.01 – 0:00.50' }).click()
  await expect(seek).toHaveValue('0.01')
  await expect(page.getByRole('button', { name: '구간 반복', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await page.getByRole('button', { name: '반주 재생', exact: true }).click()
  await expect(page.getByRole('button', { name: '반주 일시정지' })).toBeVisible()
  await page.getByRole('link', { name: 'Virtual Rig', exact: true }).click()
  await page.getByRole('link', { name: '반주 재생 중' }).click()
  await expect(speed).toHaveValue('0.75')
  await expect(page.getByRole('alert')).toHaveCount(0)
  await page.setViewportSize({ width: 390, height: 844 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})

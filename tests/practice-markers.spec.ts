import { expect, test, type Page } from '@playwright/test'
import { audioWav } from './audio-wav'

const backing = { name: '연습.wav', mimeType: 'audio/wav', buffer: audioWav(48000, 1, 375, 4) }
const markers = (page: Page) => page.getByRole('group', { name: '곡별 구간 마커' })

async function openTrack(page: Page, file = backing) {
  await page.goto('/practice')
  await page.getByRole('button', { name: '엔진 시작', exact: true }).click()
  await expect(page.getByLabel('반주 파일 선택')).toBeEnabled()
  await page.getByLabel('반주 파일 선택').setInputFiles(file)
  await expect(markers(page)).toBeVisible()
}

async function saveMarker(page: Page, name: string) {
  await markers(page).getByRole('textbox', { name: '구간 이름' }).fill(name)
  await markers(page).getByRole('button', { name: '현재 A–B 저장' }).click()
}

test('저장한 구간을 시작순으로 표시하고 정지·재생 상태와 배속을 유지하며 A에서 반복한다', async ({
  page,
}) => {
  await openTrack(page)
  const panel = markers(page)
  const seek = page.getByRole('slider', { name: '반주 재생 위치' })
  const speed = page.getByRole('combobox', { name: '반주 재생 속도' })
  await seek.press('Shift+ArrowRight')
  await page.getByRole('button', { name: /^A 지정/ }).click()
  await seek.press('Shift+ArrowRight')
  await page.getByRole('button', { name: /^B 지정/ }).click()
  await saveMarker(page, '  솔로  ')
  const solo = panel.getByRole('button', { name: '솔로 구간 불러오기, 0:01.00 – 0:02.00' })
  await expect(solo).toBeVisible()
  await seek.press('Home')
  await page.getByRole('button', { name: /^A 지정/ }).click()
  await seek.press('Shift+ArrowRight')
  await page.getByRole('button', { name: /^B 지정/ }).click()
  await saveMarker(page, '인트로')
  const intro = panel.getByRole('button', { name: '인트로 구간 불러오기, 0:00.00 – 0:01.00' })
  await expect(panel.getByRole('listitem').first()).toContainText('인트로')
  await expect(page.locator('.wave-marker')).toHaveCount(2)
  await seek.press('ArrowRight') // Inside the saved solo; recall must still jump to A.
  await speed.selectOption('0.75')
  await solo.click()
  await expect(seek).toHaveValue('1')
  await expect(page.getByRole('button', { name: '반주 재생', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '구간 반복', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await page.getByRole('button', { name: '반주 재생', exact: true }).click()
  await intro.click()
  await expect(page.getByRole('button', { name: '반주 일시정지' })).toBeVisible()
  await expect(speed).toHaveValue('0.75')
  await expect(page.getByRole('button', { name: /^B 지정/ })).toContainText('0:01.00')
  await expect.poll(async () => Number(await seek.inputValue())).toBeGreaterThan(0.05)
  expect(Number(await seek.inputValue())).toBeLessThan(1)

  const pick = page.getByLabel('반주 파일 선택')
  await pick.setInputFiles({ ...backing, buffer: audioWav(48000, 1, 660, 4) })
  await expect(panel.getByRole('listitem')).toHaveCount(0)
  await pick.setInputFiles({ ...backing, name: '개명.wav' })
  await expect(solo).toBeVisible()
  await expect(intro).toBeVisible()
  await expect(seek).toHaveValue('0')
  await expect(page.getByRole('button', { name: '구간 반복', exact: true })).toHaveAttribute(
    'aria-pressed',
    'false',
  )
})

test('저장 실패 후 재시도하고 다른 탭에서 마커를 더하거나 삭제해도 나머지 구간을 보존한다', async ({
  page,
  context,
}) => {
  await openTrack(page)
  const other = await context.newPage()
  await openTrack(other, { ...backing, name: '같은 반주.wav' })
  const panel = markers(page)
  await page.evaluate(() => {
    const set = Storage.prototype.setItem
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith('freton.practice.v1.marker.')) {
        Storage.prototype.setItem = set
        throw new DOMException('full', 'QuotaExceededError')
      }
      set.call(this, key, value)
    }
  })
  await saveMarker(page, '첫 구간')
  await expect(page.getByRole('alert')).toContainText('저장하지 못했습니다')
  await expect(panel.getByRole('textbox')).toHaveValue('첫 구간')
  await expect(panel.getByRole('listitem')).toHaveCount(0)
  await Promise.all([
    panel.getByRole('button', { name: '현재 A–B 저장' }).click(),
    saveMarker(other, '둘째 구간'),
  ])
  for (const tab of [page, other]) await expect(markers(tab).getByRole('listitem')).toHaveCount(2)
  await panel.getByRole('button', { name: /첫 구간 구간 불러오기/ }).click()
  const remove = markers(other).getByRole('button', { name: '첫 구간 마커 삭제', exact: true })
  await remove.click()
  await markers(other).getByRole('button', { name: '취소', exact: true }).click()
  await expect(panel.getByRole('listitem')).toHaveCount(2)
  await remove.click()
  await markers(other).getByRole('button', { name: '첫 구간 마커 삭제 확인' }).click()
  await expect(panel.getByRole('listitem')).toHaveCount(1)
  await expect(panel.getByRole('listitem')).toContainText('둘째 구간')
  await expect(page.getByRole('button', { name: '구간 반복', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await page.evaluate(() => {
    const prefix = 'freton.practice.v1.marker.'
    const existing = Object.keys(localStorage).find((key) => key.startsWith(prefix))!
    const marker = JSON.parse(localStorage.getItem(existing)!)
    const id = crypto.randomUUID()
    localStorage.setItem(prefix + id, JSON.stringify({ ...marker, id, start: 2, end: 1 }))
    localStorage.setItem(prefix + crypto.randomUUID(), '{')
  })
  await openTrack(page)
  await expect(panel.getByRole('listitem')).toHaveCount(1)
  await expect(panel.getByRole('listitem')).toContainText('둘째 구간')
})

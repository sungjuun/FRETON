import { expect, test } from '@playwright/test'
import { audioWav } from './audio-wav'

test('자유 연습의 정지 시간을 제외하고 화면 이동과 동시 탭의 기록을 보존한다', async ({
  page,
  context,
}) => {
  await page.goto('/practice')
  await page.getByRole('button', { name: '연습 기록 시작' }).click()
  await expect(page.getByLabel('이번 연습 시간')).not.toHaveText('0:00')
  await page.getByRole('button', { name: '기록 일시정지' }).click()
  const paused = await page.getByLabel('이번 연습 시간').innerText()
  const other = await context.newPage()
  await other.goto('/practice')
  await other.getByRole('button', { name: '연습 기록 시작' }).click()
  await expect(other.getByLabel('이번 연습 시간')).not.toHaveText('0:00')
  await other.getByRole('button', { name: '기록 종료·저장' }).click()
  await expect(page.getByLabel('이번 연습 시간')).toHaveText(paused)
  await page.getByRole('button', { name: '기록 계속' }).click()
  await page.getByRole('link', { name: 'Virtual Rig', exact: true }).click()
  await page.getByRole('link', { name: '연습 기록 중' }).click()
  await expect(page.getByLabel('이번 연습 시간')).not.toHaveText(paused)
  await page.getByRole('button', { name: '기록 종료·저장' }).click()
  for (const tab of [page, other]) {
    await expect(tab.getByLabel('저장된 연습').getByRole('listitem')).toHaveCount(2)
    await expect(tab.getByLabel('기록 합계')).toContainText('2회')
    await expect(tab.getByRole('button', { name: '엔진 시작', exact: true })).toBeVisible()
  }
})

test('곡 내용으로 기록을 나누고 개인 프리셋의 이름 변경과 삭제를 반영한다', async ({ page }) => {
  await page.goto('/practice')
  await page.getByRole('button', { name: '엔진 시작', exact: true }).click()
  const pick = page.getByLabel('반주 파일 선택')
  const first = { name: '같은 이름.wav', mimeType: 'audio/wav', buffer: audioWav() }
  await pick.setInputFiles(first)
  await page.getByRole('button', { name: '프리셋 관리' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('textbox').fill('곡 전용 톤')
  await dialog.getByRole('button', { name: '저장', exact: true }).click()
  await expect(dialog.getByLabel('현재 프리셋').locator('option:checked')).toHaveText('곡 전용 톤')
  await dialog.getByRole('button', { name: '닫기' }).click()
  const tone = page.getByLabel('이 곡의 프리셋')
  await tone.selectOption({ label: '곡 전용 톤' })
  await page.getByRole('button', { name: '연습 기록 시작' }).click()
  await pick.setInputFiles({ ...first, buffer: Buffer.from('invalid') })
  await expect(page.getByRole('alert')).toContainText('반주 파일을 읽을 수 없습니다')
  await expect(page.getByRole('button', { name: '기록 일시정지' })).toBeVisible()
  await pick.setInputFiles({ ...first, buffer: audioWav(44100, 1, 330) })
  await expect(page.getByRole('button', { name: '연습 기록 시작' })).toBeVisible()
  await expect(tone).toHaveValue('')
  await expect(page.getByLabel('기록 합계')).toContainText('0회')
  await page.getByLabel('기록 범위').selectOption('all')
  await expect(page.getByLabel('기록 합계')).toContainText('1회')
  await page.getByLabel('기록 범위').selectOption('song')
  await pick.setInputFiles({ ...first, name: '바뀐 이름.wav' })
  await expect(tone.locator('option:checked')).toHaveText('곡 전용 톤')
  await expect(page.getByLabel('저장된 연습')).toContainText('같은 이름.wav')
  await page.getByRole('button', { name: '프리셋 관리' }).click()
  await dialog.getByRole('textbox').fill('바뀐 톤')
  await dialog.getByRole('button', { name: '저장', exact: true }).click()
  await expect(dialog.getByLabel('현재 프리셋').locator('option:checked')).toHaveText('바뀐 톤')
  await dialog.getByRole('button', { name: '닫기' }).click()
  await expect(tone.locator('option:checked')).toHaveText('바뀐 톤')
  const peer = await page.context().newPage()
  await peer.goto('/rig')
  await peer.getByLabel('현재 프리셋').selectOption({ label: '바뀐 톤' })
  await peer.getByRole('button', { name: '프리셋 관리' }).click()
  const peerDialog = peer.getByRole('dialog')
  await peerDialog.getByRole('button', { name: '삭제', exact: true }).click()
  await peerDialog.getByRole('button', { name: '삭제 확인' }).click()
  await expect(peerDialog.getByRole('textbox')).toHaveValue('Studio Clean')
  await page.getByRole('button', { name: '곡 프리셋 적용' }).click()
  await expect(tone.locator('option:checked')).toContainText('목록에 없음')
  await expect(page.getByRole('button', { name: '곡 프리셋 적용' })).toBeDisabled()
  await tone.selectOption('')
  await expect(tone.locator('option:checked')).toHaveText('지정 안 함')
})

test('저장 공간 오류 뒤 쌓인 시간을 유지하고 한 번만 저장한다', async ({ page }) => {
  await page.goto('/practice')
  await page.getByRole('button', { name: '연습 기록 시작' }).click()
  await expect(page.getByLabel('이번 연습 시간')).not.toHaveText('0:00')
  await page.evaluate(() => {
    const write = Storage.prototype.setItem
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith('freton.practice.')) {
        Storage.prototype.setItem = write
        throw new DOMException('공간 부족', 'QuotaExceededError')
      }
      return write.call(this, key, value)
    }
  })
  await page.getByRole('button', { name: '기록 종료·저장' }).click()
  await expect(page.getByRole('alert')).toContainText('연습 데이터를 저장하지 못했습니다')
  const elapsed = await page.getByLabel('이번 연습 시간').innerText()
  await page.getByRole('button', { name: '기록 종료·저장' }).click()
  await expect(page.getByLabel('저장된 연습').getByRole('listitem')).toHaveCount(1)
  await expect(page.getByLabel('기록 합계')).toContainText(elapsed)
})

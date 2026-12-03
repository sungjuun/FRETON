import { expect, test } from '@playwright/test'

test('빌드본의 연습 화면에서 테스트 입력을 조율하고 클릭을 함께 재생한다', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/practice')
  await page.getByRole('button', { name: '엔진 시작', exact: true }).click()
  await page.getByRole('button', { name: '입력 설정', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: '테스트 신호', exact: true }).click()
  await dialog.getByLabel('테스트 파형').selectOption('sine')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: '메트로놈 시작' }).click()
  await page.getByRole('button', { name: '튜너 켜기' }).click()
  await expect(page.locator('.tuner-display')).toContainText('A3')
  await expect(page.locator('.tuner-display')).toContainText('조율됨')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await page.getByRole('button', { name: '엔진 중지', exact: true }).click()
  await expect(page.getByRole('button', { name: '메트로놈 시작' })).toBeDisabled()
})

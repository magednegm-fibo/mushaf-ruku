// Required CI smoke tests: verify the core reading journey only.
// Extended browser, permissions, storage-pressure and offline diagnostics remain
// available in the full E2E suite and are not part of the push-blocking job.
const { test, expect } = require('@playwright/test');
const { waitForAppReady, openReader } = require('./helpers');

test.describe('Critical user journey', () => {
  test('application launches and exposes the main entry points', async ({ page }) => {
    await waitForAppReady(page);
    await expect(page.locator('#homeScreen')).toBeVisible();
    await expect(page.locator('h1')).toContainText('مصحف الركوع');
    await expect(page.locator('#btnContinue')).toBeVisible();
    await expect(page.locator('#tileSurah')).toBeVisible();
    await expect(page.locator('#tileSearch')).toBeVisible();
  });

  test('reader opens and displays Quran text', async ({ page }) => {
    await waitForAppReady(page);
    await openReader(page);
    await expect(page.locator('#readerScreen')).toBeVisible();
    await expect(page.locator('#ayahFlow')).toBeVisible();
    const quranText = (await page.locator('#ayahFlow').innerText()).trim();
    expect(quranText.length).toBeGreaterThan(20);
    await expect(page.locator('#pageIndicator')).toBeVisible();
  });

  test('reader navigation moves forward and returns to the original position', async ({ page }) => {
    await waitForAppReady(page);
    await openReader(page);
    const before = (await page.locator('#pageIndicator').innerText()).trim();
    await page.locator('#btnNext').click();
    await expect.poll(async () => (await page.locator('#pageIndicator').innerText()).trim()).not.toBe(before);
    await page.locator('#btnPrev').click();
    await expect.poll(async () => (await page.locator('#pageIndicator').innerText()).trim()).toBe(before);
  });
});

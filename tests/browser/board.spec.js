// Baseline browser tests of EXISTING board behaviour. Not spec tests: no SPEC/AC titles.
import { test, expect } from '@playwright/test';

// Start every test on a fresh board.
test.beforeEach(async ({ page }) => {
  await page.goto('/');
});

test('board shows 3 columns and 5 cards', async ({ page }) => {
  await expect(page.locator('#board .column')).toHaveCount(3);
  await expect(page.locator('#board .card')).toHaveCount(5);
});

test('clicking a card opens the edit window with its title', async ({ page }) => {
  await page.getByRole('button', { name: 'Fix login typo' }).click();
  await expect(page.locator('#edit-window')).toBeVisible();
  await expect(page.locator('#edit-title')).toHaveValue('Fix login typo');
});

test('editing the title and saving updates the card', async ({ page }) => {
  await page.getByRole('button', { name: 'Fix login typo' }).click();
  await page.locator('#edit-title').fill('Fix login typo (done)');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('#edit-window')).toBeHidden();
  await expect(page.getByRole('button', { name: 'Fix login typo (done)' })).toBeVisible();
  await expect(page.locator('#board .card')).toHaveCount(5);
});

// The input is `required`, so a truly empty title is stopped by the browser.
// A whitespace-only title passes that check and hits the app's own error.
test('a blank title shows an error and keeps the window open', async ({ page }) => {
  await page.getByRole('button', { name: 'Fix login typo' }).click();
  await page.locator('#edit-title').fill('   ');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('#edit-error')).toHaveText('Title is required');
  await expect(page.locator('#edit-window')).toBeVisible();
});

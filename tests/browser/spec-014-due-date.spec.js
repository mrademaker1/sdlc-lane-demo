// Browser tests for SPEC-014 (due date). Chromium, via the dev server.
import { test, expect } from '@playwright/test';

// Start every test on a fresh board.
test.beforeEach(async ({ page }) => {
  await page.goto('/');
});

test('SPEC-014 AC-1: edit window has an empty date input labelled "Due date"', async ({ page }) => {
  await page.getByRole('button', { name: 'Fix login typo' }).click();
  const input = page.getByLabel('Due date');
  await expect(input).toBeVisible();
  await expect(input).toHaveAttribute('type', 'date');
  await expect(input).toHaveValue('');
});

test('SPEC-014 AC-2: saving 2026-12-03 shows "<title> Due 3 Dec" on the card', async ({ page }) => {
  await page.getByRole('button', { name: 'Fix login typo' }).click();
  await page.getByLabel('Due date').fill('2026-12-03');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('#edit-window')).toBeHidden();
  await expect(page.getByRole('button', { name: 'Fix login typo Due 3 Dec' })).toBeVisible();
});

test('SPEC-014 AC-2: reopening the card shows the saved date unshifted', async ({ page }) => {
  await page.getByRole('button', { name: 'Fix login typo' }).click();
  await page.getByLabel('Due date').fill('2026-12-03');
  await page.getByRole('button', { name: 'Save' }).click();
  await page.getByRole('button', { name: 'Fix login typo Due 3 Dec' }).click();
  await expect(page.getByLabel('Due date')).toHaveValue('2026-12-03');
});

test('SPEC-014 AC-3: clearing the field and saving removes the "Due" text', async ({ page }) => {
  await page.getByRole('button', { name: 'Fix login typo' }).click();
  await page.getByLabel('Due date').fill('2026-12-03');
  await page.getByRole('button', { name: 'Save' }).click();
  await page.getByRole('button', { name: 'Fix login typo Due 3 Dec' }).click();
  await page.getByLabel('Due date').fill('');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('#edit-window')).toBeHidden();
  const card = page.getByRole('button', { name: 'Fix login typo' });
  await expect(card).toBeVisible();
  await expect(card).not.toContainText('Due');
  await page.getByRole('button', { name: 'Fix login typo' }).click();
  await expect(page.getByLabel('Due date')).toHaveValue('');
});

test('SPEC-014 AC-4: the version label reads "v1.1"', async ({ page }) => {
  await expect(page.locator('#version')).toHaveText('v1.1');
});

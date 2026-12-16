// Browser tests for SPEC-014 (due date). Run on CI at lane step 8.
import { test, expect } from '@playwright/test';

const TITLE = 'Fix login typo';

// Start every test on a fresh board.
test.beforeEach(async ({ page }) => {
  await page.goto('/');
});

test('SPEC-014 AC-1: the edit window has an empty date input labelled "Due date"', async ({ page }) => {
  await page.getByRole('button', { name: TITLE }).click();
  const due = page.getByLabel('Due date');
  await expect(due).toBeVisible();
  await expect(due).toHaveAttribute('type', 'date');
  await expect(due).toHaveValue('');
});

test('SPEC-014 AC-2: saving 2026-12-03 shows "<title> Due 3 Dec" on the card', async ({ page }) => {
  await page.getByRole('button', { name: TITLE }).click();
  await page.getByLabel('Due date').fill('2026-12-03');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('#edit-window')).toBeHidden();
  await expect(page.getByRole('button', { name: `${TITLE} Due 3 Dec` })).toBeVisible();
});

test('SPEC-014 AC-3: clearing the date and saving removes the card "Due" text', async ({ page }) => {
  await page.getByRole('button', { name: TITLE }).click();
  await page.getByLabel('Due date').fill('2026-12-03');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('button', { name: `${TITLE} Due 3 Dec` })).toBeVisible();

  await page.getByRole('button', { name: `${TITLE} Due 3 Dec` }).click();
  await expect(page.getByLabel('Due date')).toHaveValue('2026-12-03');
  await page.getByLabel('Due date').fill('');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('#edit-window')).toBeHidden();

  const card = page.locator('#board .card').filter({ hasText: TITLE });
  await expect(card).toHaveCount(1);
  await expect(card).not.toContainText('Due');

  // Reopening shows the field empty again (dueDate is gone, not just hidden).
  await page.getByRole('button', { name: TITLE }).click();
  await expect(page.getByLabel('Due date')).toHaveValue('');
});

test('SPEC-014 AC-4: the version label reads "v1.1"', async ({ page }) => {
  await expect(page.locator('#version')).toHaveText('v1.1');
});

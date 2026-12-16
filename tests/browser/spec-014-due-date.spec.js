// Browser tests for SPEC-014 (due date on a card). Runs on CI at lane step 8.
import { test, expect } from '@playwright/test';

// Start every test on a fresh board.
test.beforeEach(async ({ page }) => {
  await page.goto('/');
});

// Opens the edit window for the card whose button text starts with the given title.
async function openCard(page, title) {
  await page.getByRole('button', { name: new RegExp(`^${title}`) }).click();
  await expect(page.locator('#edit-window')).toBeVisible();
}

test('SPEC-014 AC-1: the edit window has an empty date input labelled "Due date"', async ({ page }) => {
  await openCard(page, 'Fix login typo');
  const due = page.locator('#edit-window').getByLabel('Due date');
  await expect(due).toHaveCount(1);
  await expect(due).toHaveAttribute('type', 'date');
  await expect(due).toHaveValue('');
});

test('SPEC-014 AC-2: after saving 2026-12-03 the card button reads "<title> Due 3 Dec"', async ({ page }) => {
  await openCard(page, 'Fix login typo');
  await page.locator('#edit-window').getByLabel('Due date').fill('2026-12-03');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('#edit-window')).toBeHidden();
  await expect(page.getByRole('button', { name: /^Fix login typo\s+Due 3 Dec$/ })).toBeVisible();
});

// Time-zone clause of AC-2. The browser runs behind UTC (Los Angeles), so a date
// shifted by time zone would show "2 Dec" and fail. A UTC runner could not catch that.
test.describe('SPEC-014 AC-2 time zone', () => {
  test.use({ timezoneId: 'America/Los_Angeles' });

  test('SPEC-014 AC-2: in a time zone behind UTC, 2026-12-03 still shows "Due 3 Dec", not "Due 2 Dec"', async ({ page }) => {
    await openCard(page, 'Fix login typo');
    await page.locator('#edit-window').getByLabel('Due date').fill('2026-12-03');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.locator('#edit-window')).toBeHidden();
    await expect(page.getByRole('button', { name: /^Fix login typo\s+Due 3 Dec$/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /Due 2 Dec/ })).toHaveCount(0);
  });
});

test('SPEC-014 AC-3: clearing the field and saving removes the card\'s "Due" text', async ({ page }) => {
  await openCard(page, 'Fix login typo');
  await page.locator('#edit-window').getByLabel('Due date').fill('2026-12-03');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('button', { name: /^Fix login typo\s+Due 3 Dec$/ })).toBeVisible();

  // Reopen, clear the date, save.
  await openCard(page, 'Fix login typo');
  await expect(page.locator('#edit-window').getByLabel('Due date')).toHaveValue('2026-12-03');
  await page.locator('#edit-window').getByLabel('Due date').fill('');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('#edit-window')).toBeHidden();
  await expect(page.getByRole('button', { name: /^Fix login typo$/ })).toBeVisible();
  await expect(page.locator('#board .card', { hasText: 'Due' })).toHaveCount(0);
});

test('SPEC-014 AC-4: the version label reads "v1.1"', async ({ page }) => {
  await expect(page.locator('#version')).toHaveText('v1.1');
});

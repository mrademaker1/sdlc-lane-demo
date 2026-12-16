// Browser tests for SPEC-014 (due date). Runs on CI at lane step 8.
import { test, expect } from '@playwright/test';

// Start every test on a fresh board.
test.beforeEach(async ({ page }) => {
  await page.goto('/');
});

test('SPEC-014 AC-1: the edit window has a date input labelled "Due date", empty by default', async ({ page }) => {
  await page.getByRole('button', { name: 'Fix login typo' }).click();
  await expect(page.locator('#edit-window')).toBeVisible();
  const due = page.getByLabel('Due date');
  await expect(due).toHaveCount(1);
  await expect(due).toHaveAttribute('type', 'date');
  await expect(due).toHaveValue('');
});

// Two zones far apart, to catch a "new Date('YYYY-MM-DD')" style day shift in either direction.
for (const timezoneId of ['Pacific/Honolulu', 'Pacific/Auckland']) {
  test.describe(`time zone ${timezoneId}`, () => {
    test.use({ timezoneId });

    test(`SPEC-014 AC-2: saving 2026-12-03 shows "<title> Due 3 Dec" on the card (${timezoneId})`, async ({ page }) => {
      await page.getByRole('button', { name: 'Fix login typo' }).click();
      await page.getByLabel('Due date').fill('2026-12-03');
      await page.getByRole('button', { name: 'Save' }).click();
      await expect(page.locator('#edit-window')).toBeHidden();
      await expect(page.getByRole('button', { name: 'Fix login typo Due 3 Dec', exact: true })).toBeVisible();
    });
  });
}

test('SPEC-014 AC-3: clearing the due date and saving removes the "Due" text from the card', async ({ page }) => {
  // Set a date first.
  await page.getByRole('button', { name: 'Fix login typo' }).click();
  await page.getByLabel('Due date').fill('2026-12-03');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('button', { name: 'Fix login typo Due 3 Dec', exact: true })).toBeVisible();

  // Re-open, clear, save.
  await page.getByRole('button', { name: 'Fix login typo Due 3 Dec', exact: true }).click();
  await expect(page.getByLabel('Due date')).toHaveValue('2026-12-03');
  await page.getByLabel('Due date').fill('');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('#edit-window')).toBeHidden();

  const card = page.getByRole('button', { name: 'Fix login typo', exact: true });
  await expect(card).toBeVisible();
  await expect(card).not.toContainText('Due');
  await expect(page.getByRole('button', { name: /Due 3 Dec/ })).toHaveCount(0);
});

test('SPEC-014 AC-4: the version label reads "v1.1"', async ({ page }) => {
  await expect(page.locator('#version')).toHaveText('v1.1');
});

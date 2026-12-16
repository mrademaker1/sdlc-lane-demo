// Browser tests for SPEC-014 (due date on a card). Run on CI (lane step 8).
import { test, expect } from '@playwright/test';

// Start every test on a fresh board.
test.beforeEach(async ({ page }) => {
  await page.goto('/');
});

test('SPEC-014 AC-1: the edit window has an empty date input labelled "Due date"', async ({ page }) => {
  await page.getByRole('button', { name: 'Fix login typo' }).click();
  const due = page.locator('#edit-window').getByLabel('Due date');
  await expect(due).toBeVisible();
  await expect(due).toHaveAttribute('type', 'date');
  await expect(due).toHaveValue('');
});

// Two zones either side of UTC: a time-zone shift would move the day in one of them.
for (const timezoneId of ['Pacific/Auckland', 'America/Los_Angeles']) {
  test.describe(`time zone ${timezoneId}`, () => {
    test.use({ timezoneId });

    test(`SPEC-014 AC-2: saving 2026-12-03 shows "Due 3 Dec" on the card (${timezoneId})`, async ({ page }) => {
      await page.getByRole('button', { name: 'Fix login typo' }).click();
      await page.locator('#edit-window').getByLabel('Due date').fill('2026-12-03');
      await page.getByRole('button', { name: 'Save' }).click();
      await expect(page.locator('#edit-window')).toBeHidden();
      await expect(
        page.getByRole('button', { name: 'Fix login typo Due 3 Dec', exact: true }),
      ).toBeVisible();
    });
  });
}

test('SPEC-014 AC-3: clearing the due date and saving removes the "Due" text', async ({ page }) => {
  // Set a date first.
  await page.getByRole('button', { name: 'Fix login typo' }).click();
  await page.locator('#edit-window').getByLabel('Due date').fill('2026-12-03');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(
    page.getByRole('button', { name: 'Fix login typo Due 3 Dec', exact: true }),
  ).toBeVisible();

  // Reopen, clear, save.
  await page.getByRole('button', { name: 'Fix login typo Due 3 Dec', exact: true }).click();
  await page.locator('#edit-window').getByLabel('Due date').fill('');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('#edit-window')).toBeHidden();

  await expect(page.getByRole('button', { name: 'Fix login typo', exact: true })).toBeVisible();
  await expect(page.locator('#board').getByText('Due 3 Dec')).toHaveCount(0);
});

test('SPEC-014 AC-4: the version label reads "v1.1"', async ({ page }) => {
  await expect(page.locator('#version')).toHaveText('v1.1');
});

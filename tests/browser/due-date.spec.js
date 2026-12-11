// Browser tests for SPEC-014 (due date), written from the spec only.
import { test, expect } from '@playwright/test';

const TITLE = 'Fix login typo';

// Start every test on a fresh board with the edit window open on one card.
test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: TITLE }).click();
  await expect(page.locator('#edit-window')).toBeVisible();
});

// Set a date, save, and wait for the window to close.
async function saveDate(page, value) {
  await page.getByLabel('Due date').fill(value);
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('#edit-window')).toBeHidden();
}

test('SPEC-014 AC-1: edit window has an empty date input labelled "Due date"', async ({ page }) => {
  const input = page.getByLabel('Due date');
  await expect(input).toBeVisible();
  await expect(input).toHaveAttribute('type', 'date');
  await expect(input).toHaveValue('');
});

test('SPEC-014 AC-2: saving 2026-12-03 shows "<title> Due 3 Dec" on the card', async ({ page }) => {
  await saveDate(page, '2026-12-03');
  await expect(page.getByRole('button', { name: `${TITLE} Due 3 Dec` })).toBeVisible();
});

test('SPEC-014 AC-2: the saved date is stored and shown again when the card is reopened', async ({ page }) => {
  await saveDate(page, '2026-12-03');
  await page.getByRole('button', { name: `${TITLE} Due 3 Dec` }).click();
  await expect(page.getByLabel('Due date')).toHaveValue('2026-12-03');
});

// No time-zone shift: the day must read the same in zones behind and ahead of UTC.
for (const timezoneId of ['America/Los_Angeles', 'Pacific/Auckland']) {
  test.describe(`time zone ${timezoneId}`, () => {
    test.use({ timezoneId });
    test(`SPEC-014 AC-2: 2026-12-03 reads "Due 3 Dec" in ${timezoneId}`, async ({ page }) => {
      await saveDate(page, '2026-12-03');
      await expect(page.getByRole('button', { name: `${TITLE} Due 3 Dec` })).toBeVisible();
    });
  });
}

test('SPEC-014 AC-3: clearing the field and saving removes the "Due" text', async ({ page }) => {
  await saveDate(page, '2026-12-03');
  await page.getByRole('button', { name: `${TITLE} Due 3 Dec` }).click();
  await page.getByLabel('Due date').fill('');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('#edit-window')).toBeHidden();
  const card = page.locator('#board .card').filter({ hasText: TITLE });
  await expect(card).not.toContainText('Due');
  await expect(page.getByRole('button', { name: TITLE, exact: true })).toBeVisible();
});

test('SPEC-014 AC-3: after clearing, the reopened date input is empty', async ({ page }) => {
  await saveDate(page, '2026-12-03');
  await page.getByRole('button', { name: `${TITLE} Due 3 Dec` }).click();
  await page.getByLabel('Due date').fill('');
  await page.getByRole('button', { name: 'Save' }).click();
  await page.getByRole('button', { name: TITLE, exact: true }).click();
  await expect(page.getByLabel('Due date')).toHaveValue('');
});

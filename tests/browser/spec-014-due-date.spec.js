// Browser tests for SPEC-014 (due date on a card).
import { test, expect } from '@playwright/test';

const TITLE = 'Fix login typo';

// Start every test on a fresh board.
test.beforeEach(async ({ page }) => {
  await page.goto('/');
});

// Open the edit window for the test card.
async function openCard(page) {
  await page.getByRole('button', { name: TITLE }).click();
  await expect(page.locator('#edit-window')).toBeVisible();
}

test('SPEC-014 AC-1: the edit window has an empty date input labelled "Due date"', async ({ page }) => {
  await openCard(page);
  const due = page.locator('#edit-window').getByLabel('Due date');
  await expect(due).toBeVisible();
  await expect(due).toHaveAttribute('type', 'date');
  await expect(due).toHaveValue('');
});

test('SPEC-014 AC-2: saving 2026-12-03 shows "<title> Due 3 Dec" on the card', async ({ page }) => {
  await openCard(page);
  await page.getByLabel('Due date').fill('2026-12-03');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('#edit-window')).toBeHidden();
  await expect(page.getByRole('button', { name: TITLE })).toHaveText(`${TITLE} Due 3 Dec`);
});

test('SPEC-014 AC-2: the saved date reopens as 2026-12-03 in the input', async ({ page }) => {
  await openCard(page);
  await page.getByLabel('Due date').fill('2026-12-03');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('#edit-window')).toBeHidden();
  await page.getByRole('button', { name: TITLE }).click();
  await expect(page.getByLabel('Due date')).toHaveValue('2026-12-03');
});

// No time-zone shift: the day shown must be 3 Dec in zones on both sides of UTC.
for (const timezoneId of ['Pacific/Auckland', 'America/Los_Angeles']) {
  test.describe(`time zone ${timezoneId}`, () => {
    test.use({ timezoneId });
    test(`SPEC-014 AC-2: 2026-12-03 still shows "Due 3 Dec" in ${timezoneId}`, async ({ page }) => {
      await openCard(page);
      await page.getByLabel('Due date').fill('2026-12-03');
      await page.getByRole('button', { name: 'Save' }).click();
      await expect(page.locator('#edit-window')).toBeHidden();
      await expect(page.getByRole('button', { name: TITLE })).toHaveText(`${TITLE} Due 3 Dec`);
    });
  });
}

test('SPEC-014 AC-3: clearing the field and saving removes the "Due" text', async ({ page }) => {
  // Set a date first.
  await openCard(page);
  await page.getByLabel('Due date').fill('2026-12-03');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('button', { name: TITLE })).toHaveText(`${TITLE} Due 3 Dec`);

  // Reopen, clear, save.
  await page.getByRole('button', { name: TITLE }).click();
  await page.getByLabel('Due date').fill('');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('#edit-window')).toBeHidden();

  const card = page.getByRole('button', { name: TITLE });
  await expect(card).not.toContainText('Due');
  await expect(card).toHaveText(TITLE);

  // The cleared value stays cleared when the card is reopened.
  await card.click();
  await expect(page.getByLabel('Due date')).toHaveValue('');
});

test('SPEC-014 AC-4: the version label reads "v1.1"', async ({ page }) => {
  await expect(page.locator('#version')).toHaveText('v1.1');
});

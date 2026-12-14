// SPEC-014 browser tests: due date in the edit window and on the card.
import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.goto('/');
});

async function openCard(page, name) {
  await page.getByRole('button', { name }).click();
  await expect(page.locator('#edit-window')).toBeVisible();
}

test('SPEC-014 AC-1: edit window has an empty date input labelled "Due date"', async ({ page }) => {
  await openCard(page, 'Fix login typo');
  const input = page.getByLabel('Due date');
  await expect(input).toBeVisible();
  await expect(input).toHaveAttribute('type', 'date');
  await expect(input).toHaveValue('');
});

test('SPEC-014 AC-2: saving 2026-12-03 shows "Due 3 Dec" on the card', async ({ page }) => {
  await openCard(page, 'Fix login typo');
  await page.getByLabel('Due date').fill('2026-12-03');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('#edit-window')).toBeHidden();
  await expect(page.getByRole('button', { name: 'Fix login typo Due 3 Dec', exact: true })).toBeVisible();
});

// West of UTC, a date-only string parsed as UTC shifts back a day. Pin a west zone.
test.describe('time zone west of UTC', () => {
  test.use({ timezoneId: 'America/Los_Angeles' });

  test('SPEC-014 AC-2: saving 2026-12-03 reads exactly "Fix login typo Due 3 Dec" in a zone west of UTC', async ({ page }) => {
    await openCard(page, 'Fix login typo');
    await page.getByLabel('Due date').fill('2026-12-03');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.locator('#edit-window')).toBeHidden();
    await expect(page.getByRole('button', { name: 'Fix login typo Due 3 Dec', exact: true })).toBeVisible();
  });
});

test('SPEC-014 AC-3: clearing the field and saving removes the "Due" text', async ({ page }) => {
  await openCard(page, 'Fix login typo');
  await page.getByLabel('Due date').fill('2026-12-03');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('button', { name: 'Fix login typo Due 3 Dec' })).toBeVisible();

  await openCard(page, 'Fix login typo Due 3 Dec');
  await page.getByLabel('Due date').fill('');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('#edit-window')).toBeHidden();
  await expect(page.getByRole('button', { name: 'Fix login typo' })).toBeVisible();
  await expect(page.locator('#board .card', { hasText: 'Due' })).toHaveCount(0);
});

test('SPEC-014 AC-4: the version label reads v1.1', async ({ page }) => {
  await expect(page.locator('#version')).toHaveText('v1.1');
});

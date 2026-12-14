// Browser tests for SPEC-014 (due date). Chromium, dev server on 127.0.0.1:4173.
import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.goto('/');
});

test('SPEC-014 AC-1: edit window has a "Due date" date input, empty by default', async ({ page }) => {
  await page.getByRole('button', { name: 'Fix login typo' }).click();
  const due = page.getByLabel('Due date');
  await expect(due).toBeVisible();
  await expect(due).toHaveAttribute('type', 'date');
  await expect(due).toHaveValue('');
});

test('SPEC-014 AC-2: saving 2026-12-03 shows "Due 3 Dec" on the card', async ({ page }) => {
  await page.getByRole('button', { name: 'Fix login typo' }).click();
  await page.getByLabel('Due date').fill('2026-12-03');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('#edit-window')).toBeHidden();
  await expect(page.locator('#board .card', { hasText: 'Fix login typo' })).toHaveText(
    /^\s*Fix login typo\s+Due 3 Dec\s*$/,
  );
});

test('SPEC-014 AC-2: the date shows again when the card is reopened', async ({ page }) => {
  await page.getByRole('button', { name: 'Fix login typo' }).click();
  await page.getByLabel('Due date').fill('2026-12-03');
  await page.getByRole('button', { name: 'Save' }).click();
  await page.getByRole('button', { name: /Fix login typo/ }).click();
  await expect(page.getByLabel('Due date')).toHaveValue('2026-12-03');
});

test.describe('west of UTC', () => {
  test.use({ timezoneId: 'America/Los_Angeles' });

  test('SPEC-014 AC-2: in America/Los_Angeles, 2026-12-03 still reads "Fix login typo Due 3 Dec"', async ({ page }) => {
    await page.getByRole('button', { name: 'Fix login typo' }).click();
    await page.getByLabel('Due date').fill('2026-12-03');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.locator('#edit-window')).toBeHidden();
    await expect(page.locator('#board .card', { hasText: 'Fix login typo' })).toHaveText(
      /^\s*Fix login typo\s+Due 3 Dec\s*$/,
    );
  });
});

test('SPEC-014 AC-3: clearing the field and saving removes the Due text', async ({ page }) => {
  await page.getByRole('button', { name: 'Fix login typo' }).click();
  await page.getByLabel('Due date').fill('2026-12-03');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('button', { name: /Due 3 Dec/ })).toBeVisible();

  await page.getByRole('button', { name: /Fix login typo/ }).click();
  await page.getByLabel('Due date').fill('');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('#edit-window')).toBeHidden();
  const card = page.locator('#board .card', { hasText: 'Fix login typo' });
  await expect(card).not.toContainText('Due');
  await expect(card).toHaveText(/^\s*Fix login typo\s*$/);
});

test('SPEC-014 AC-4: the version label reads v1.1', async ({ page }) => {
  await expect(page.locator('#version')).toHaveText('v1.1');
});

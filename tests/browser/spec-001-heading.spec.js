// SPEC-001: page heading reads "Team task board".
import { test, expect } from '@playwright/test';

test('SPEC-001 AC-1: the page has exactly one h1 and it reads exactly "Team task board"', async ({ page }) => {
  await page.goto('/');
  // Exactly one level-1 heading, so the check cannot pass on a stray h1.
  await expect(page.locator('h1')).toHaveCount(1);
  // Full-string match: toHaveText with a string trims and normalises whitespace, but is not a substring match.
  await expect(page.locator('h1')).toHaveText('Team task board');
});

test('SPEC-001 AC-1: the old heading "Task board" is no longer the h1', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Task board', exact: true })).toHaveCount(0);
});

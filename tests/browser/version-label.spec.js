// Baseline browser test of the board's version label. Not a spec test: no SPEC/AC titles.
// It checks the label's form, not its value, so a feature that bumps the version does not break it.
import { test, expect } from '@playwright/test';

test('the board shows a version label like "v1.0" beside the title', async ({ page }) => {
  await page.goto('/');
  const label = page.locator('#version');
  await expect(label).toBeVisible();
  await expect(label).toHaveText(/^v\d+\.\d+$/);
  // The label stays outside the h1, so the heading text is unchanged.
  await expect(page.locator('h1 #version')).toHaveCount(0);
});

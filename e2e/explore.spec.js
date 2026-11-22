import { test, expect } from '@playwright/test';
import { trackErrors, freshHome } from './helpers.js';

test('library: the start screen and My Worlds work without 3D graphics', async ({ page, isMobile }, info) => {
  test.skip(isMobile, 'desktop');
  const errors = trackErrors(page);
  await freshHome(page);
  await page.goto('/?nowebgl');
  await expect(page.getByTestId('no-webgl')).toContainText('3D graphics couldn’t start');
  await expect(page.getByTestId('home-explore')).toBeDisabled();
  await expect(page.getByTestId('home-worlds')).toBeEnabled();
  await page.screenshot({ path: info.outputPath('no-webgl.png') });
  await page.getByTestId('home-worlds').click();
  await page.getByTestId('new-seed').fill('amber-lane-101');
  await page.getByTestId('new-world').click();
  await expect(page.getByTestId('world-card')).toHaveCount(1);
  await expect(page.getByTestId('world-open')).toBeDisabled();
  await page.getByTestId('world-rename').click();
  await page.getByTestId('rename-input').fill('Amber');
  await page.getByTestId('prompt-ok').click();
  await expect(page.getByTestId('world-card')).toContainText('Amber');
  await page.getByTestId('world-duplicate').click();
  await expect(page.getByTestId('world-card')).toHaveCount(2);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByTestId('world-export').first().click()]);
  expect(dl.suggestedFilename()).toMatch(/\.uniseed-world\.json$/);
  // malformed import is refused with a reason and changes nothing
  await page.getByTestId('import-input').setInputFiles({ name: 'broken.json', mimeType: 'application/json', buffer: Buffer.from('{"format":"uniseed-map","version":9}') });
  await expect(page.getByTestId('library-message')).toContainText('newer version');
  await page.getByTestId('import-input').setInputFiles({ name: 'junk.json', mimeType: 'application/json', buffer: Buffer.from('not json at all') });
  await expect(page.getByTestId('library-message')).toContainText('not valid JSON');
  await expect(page.getByTestId('world-card')).toHaveCount(2);
  // delete asks first
  await page.getByTestId('world-delete').first().click();
  await expect(page.getByRole('alertdialog')).toContainText('cannot be undone');
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByTestId('world-card')).toHaveCount(2);
  await page.getByTestId('world-delete').first().click();
  await page.getByRole('button', { name: 'Delete world' }).click();
  await expect(page.getByTestId('world-card')).toHaveCount(1);
  await page.screenshot({ path: info.outputPath('library.png') });
  expect(errors).toEqual([]);
});


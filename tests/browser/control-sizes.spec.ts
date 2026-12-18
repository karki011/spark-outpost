import { openDestination } from './command-menu.ts';
import { expect, test, type Page } from '@playwright/test';
import { resetTestDatabase } from './database.ts';
import { openChats } from './navigation.ts';
import { clickSettings } from './command-menu.ts';

const SIZES: Record<string, number[]> = {
  '.btn:not(.wrap, .sm, .xs)': [40],
  '.btn.sm:not(.wrap)': [32],
  '.btn.xs:not(.wrap)': [28],
  '.seg': [32],
  '.seg > button': [28],
  '.field-button:not(.xs)': [32],
  '.field-button.xs': [28],
  'input.inp:not(.big)': [32],
  '.mbtn': [32],
  '.tabs': [32],
  '.tabs > button': [28],
};

interface Measured {
  selector: string;
  name: string;
  height: number;
}

async function measure(page: Page): Promise<Measured[]> {
  return page.evaluate((selectors) => {
    const found: Measured[] = [];
    for (const selector of selectors) {
      for (const element of Array.from(document.querySelectorAll(selector))) {
        const box = element.getBoundingClientRect();
        if (box.width === 0 || box.height === 0) continue;
        const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
        if (!hit || !(hit === element || element.contains(hit) || hit.contains(element))) continue;
        const name = (element.getAttribute('aria-label') || element.textContent || '').trim();
        found.push({
          selector,
          name: name.slice(0, 40),
          height: Math.round(parseFloat(getComputedStyle(element).height) * 100) / 100,
        });
      }
    }
    return found;
  }, Object.keys(SIZES));
}

async function mixedRows(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const rows = new Map<Element, { name: string; height: number }[]>();
    for (const button of Array.from(document.querySelectorAll('.btn:not(.wrap)'))) {
      const box = button.getBoundingClientRect();
      if (box.width === 0 || box.height === 0 || !button.parentElement) continue;
      const height = parseFloat(getComputedStyle(button).height);
      const name = (button.textContent || '').trim().slice(0, 30);
      rows.set(button.parentElement, [...(rows.get(button.parentElement) ?? []), { name, height }]);
    }
    return [...rows.values()]
      .filter((row) => new Set(row.map((button) => button.height)).size > 1)
      .map((row) => row.map((button) => `${button.name} ${button.height}px`).join(' | '));
  });
}

async function expectSizes(page: Page, screen: string) {
  const measured = await measure(page);
  expect(measured.length, `no shared controls on ${screen}`).toBeGreaterThan(0);
  const wrong = measured.filter((control) => !SIZES[control.selector]!.includes(control.height));
  expect(wrong, `controls off the shared sizes on ${screen}`).toEqual([]);
  expect(await mixedRows(page), `buttons of different sizes side by side on ${screen}`).toEqual([]);
}

async function openSettingsTab(page: Page, screen: string) {
  await page.goto('/');
  await clickSettings(page);
  await expect(page.getByRole('dialog', { name: 'General' })).toBeVisible();
  if (screen === 'General') return;
  await page.getByRole('tab', { name: screen, exact: true }).click();
  await expect(page.getByRole('dialog', { name: screen })).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  await resetTestDatabase({ onboarded: true, connected: ['claude'] });
  await page.setViewportSize({ width: 1280, height: 800 });
});

test('the message box and chat list use the shared control sizes', async ({ page }) => {
  await page.goto('/');
  await openDestination(page, 'Home');
  await expect(page.locator('#home-title')).toBeVisible();
  await expectSizes(page, 'Home');
  await openChats(page);
  await page.getByRole('button', { name: 'New chat' }).first().click();
  await expect(page.getByText('What would you like to work on?')).toBeVisible();
  await expectSizes(page, 'New chat');
});

for (const [screen, ready] of [
  ['General', 'Friendly'],
  ['Chats & autonomy', 'Full auto → PR'],
  ['Spark rules', 'Use recommended rules'],
  ['Camps', 'Add folder…'],
] as const) {
  test(`Settings ${screen} uses the shared control sizes`, async ({ page }) => {
    await openSettingsTab(page, screen);
    const dialog = page.getByRole('dialog', { name: screen });
    const control = dialog
      .getByRole('radio', { name: ready })
      .or(dialog.getByRole('button', { name: ready }));
    await expect(control.first()).toBeVisible();
    await expectSizes(page, `Settings ${screen}`);
  });
}

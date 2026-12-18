import type { Page } from '@playwright/test';
import { openDestination } from './command-menu.ts';

export async function openChats(page: Page, path = '/'): Promise<void> {
  await page.goto(path);
  await openDestination(page, 'Camps');
}

export async function openFromMore(page: Page, place: 'Sparks' | 'Map'): Promise<void> {
  await openDestination(page, place);
}

export async function chooseSessionType(page: Page, type: 'Chat' | 'Terminal'): Promise<void> {
  await page.getByRole('button', { name: /^Session type: / }).click();
  await page
    .getByRole('menu', { name: 'Session type' })
    .getByRole('menuitemradio', { name: new RegExp(`^${type}`) })
    .click();
}

export async function openSidebarFilter(page: Page): Promise<void> {
  await page
    .getByRole('navigation', { name: 'Camps' })
    .getByRole('button', { name: 'Group sessions' })
    .click();
  await page.getByRole('menuitem', { name: 'Filter chats' }).click();
}

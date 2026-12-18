import { fetchFresh } from './fresh-fetch.ts';
import { mkdirSync, writeFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import type { ConversationDetail } from '../../packages/contracts/src/conversations.ts';
import {
  BUILD_REQUEST,
  chatRepo,
  type ChatRepo,
  projectChat,
  resetWithAgents,
  send,
  turnDone,
} from './project-chat-kit.ts';
import { resetTestDatabase } from './database.ts';
import { animationsSettled } from './settle.ts';
import { useSystemTheme } from './docs-seed.ts';
import { openChats } from './navigation.ts';
import { seedPrFollowUp } from './pr-follow-up-seed.ts';
import {
  COLUMN,
  LONG_TASKS,
  PROMPTS,
  SHOTS,
  WIDE,
  ask,
  header,
  longChat,
  outline,
  pageScroll,
  rail,
  shoot,
  turns,
  workPanel,
} from './chat-rail-kit.ts';
import { clickSettings } from './command-menu.ts';

async function setWideWindows(page: Page, choice: string) {
  await clickSettings(page);
  await page
    .getByRole('dialog', { name: 'General' })
    .getByRole('tab', { name: 'Chats & autonomy' })
    .click();
  const group = page
    .getByRole('dialog', { name: 'Chats & autonomy' })
    .getByRole('radiogroup', { name: 'On wide windows' });
  const saved = page.waitForResponse(
    (response) => response.url().endsWith('/api/profile') && response.ok(),
  );
  await group.getByRole('radio', { name: choice }).click();
  await saved;
  await expect(group.getByRole('radio', { name: choice })).toBeChecked();
  await page.keyboard.press('Escape');
}

const RAIL_SHOTS = process.env.RAIL_SHOTS ?? '';

test.beforeAll(() => {
  mkdirSync(SHOTS, { recursive: true });
});

test.describe('plain chats', () => {
  test.beforeEach(async ({ page }) => {
    await resetTestDatabase({ onboarded: true, catalog: true });
    await useSystemTheme(page);
    await page.emulateMedia({ colorScheme: 'light' });
  });

  test('the rail shows beside a wide chat, never squeezes the column and hides when narrow', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await page.setViewportSize(WIDE);
    await openChats(page);
    await page.getByRole('button', { name: 'New chat' }).first().click();
    await expect(rail(page)).toHaveCount(0);
    await shoot(page, 'empty-2000');
    await ask(page, PROMPTS.slice(0, 1));

    await expect(rail(page)).toBeVisible();
    await expect(workPanel(page)).toBeHidden();
    const rows = rail(page).getByRole('list', { name: 'This chat' });
    await expect(rows.getByRole('button', { name: 'Not linked. Choose camp' })).toBeVisible();
    await expect(rows.locator('[data-row="agent"] .crail-main')).toHaveText('Opus 5.5');
    await expect(rows.locator('[data-row="usage"]')).toBeVisible();
    await expect(outline(page)).toHaveCount(0);
    await shoot(page, 'short-2000');

    const column = (await page.locator('.col').boundingBox())!;
    const railBox = (await rail(page).boundingBox())!;
    const thread = (await page.locator('.thread').boundingBox())!;
    expect(Math.abs(column.width - COLUMN)).toBeLessThan(1);
    expect(railBox.x).toBeGreaterThan(column.x + column.width + 16);
    expect(railBox.x + railBox.width).toBeLessThanOrEqual(thread.x + thread.width);
    expect(thread.x + thread.width - (railBox.x + railBox.width)).toBeLessThanOrEqual(40);
    expect(railBox.width).toBeGreaterThanOrEqual(280);
    const leftGutter = column.x - thread.x;
    const rightGutter = railBox.x - 16 - (column.x + column.width);
    expect(Math.abs(leftGutter - rightGutter)).toBeLessThan(24);
    expect(await pageScroll(page)).toBe(0);
    const reach = await page.evaluate(() => {
      const slot = document.querySelector('.crail-slot')!.getBoundingClientRect();
      const composer = document.querySelector('.composer-wrap')!.getBoundingClientRect();
      return {
        slotBottom: slot.bottom,
        composerTop: composer.top,
        composerBottom: composer.bottom,
      };
    });
    expect(reach.slotBottom).toBeGreaterThan(reach.composerTop);
    expect(reach.slotBottom).toBeLessThanOrEqual(reach.composerBottom);

    await rows.getByRole('button', { name: 'Not linked. Choose camp' }).click();
    await expect(page.getByRole('dialog', { name: 'Camp folders' })).toBeVisible();
    await page.keyboard.press('Escape');

    await rows.getByRole('button', { name: /tokens/ }).click();
    await expect(workPanel(page).getByRole('button', { name: /^Cost(?: ·|$)/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(rail(page)).toHaveCount(0);
    await header(page).getByRole('button', { name: 'Hide work panel' }).click();
    await expect(rail(page)).toBeVisible();

    for (const width of [1280, 700]) {
      await page.setViewportSize({ width, height: 900 });
      await expect(rail(page)).toHaveCount(0);
      expect(await pageScroll(page)).toBe(0);
    }
    await page.setViewportSize(WIDE);
    await expect(rail(page)).toBeVisible();
  });

  test('the rail shows at laptop widths whenever the work panel is closed, and hides when it opens or the window is small', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await longChat(page, PROMPTS.slice(0, 1));
    const showPanel = header(page).getByRole('button', { name: 'Show work panel' });
    const hidePanel = header(page).getByRole('button', { name: 'Hide work panel' });

    for (const width of [1728, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await expect(rail(page)).toBeVisible();
      await expect
        .poll(async () => {
          const [column, composer] = await Promise.all([
            page.locator('.col').boundingBox(),
            page.locator('.composer').boundingBox(),
          ]);
          return Math.abs(column!.x - composer!.x) + Math.abs(column!.width - composer!.width);
        })
        .toBeLessThan(1);
      await expect
        .poll(async () => (await page.locator('.col').boundingBox())!.width)
        .toBeGreaterThanOrEqual(680);
      const column = (await page.locator('.col').boundingBox())!;
      const railBox = (await rail(page).boundingBox())!;
      const thread = (await page.locator('.thread').boundingBox())!;
      expect(railBox.x).toBeGreaterThanOrEqual(column.x + column.width + 16);
      expect(railBox.x + railBox.width).toBeLessThanOrEqual(thread.x + thread.width);
      expect(thread.x + thread.width - (railBox.x + railBox.width)).toBeLessThanOrEqual(40);
      expect(railBox.width).toBeGreaterThanOrEqual(216);
      expect(await pageScroll(page)).toBe(0);
      await shoot(page, `laptop-${width}`);

      await showPanel.click();
      await expect(workPanel(page)).toBeVisible();
      await expect(rail(page)).toHaveCount(0);
      expect(await pageScroll(page)).toBe(0);
      await hidePanel.click();
      await expect(rail(page)).toBeVisible();
    }

    await page.setViewportSize({ width: 1280, height: 900 });
    await expect(rail(page)).toHaveCount(0);
    await showPanel.click();
    await expect(workPanel(page)).toBeVisible();
    await expect(rail(page)).toHaveCount(0);
    await hidePanel.click();
    await expect(workPanel(page)).toBeHidden();
    await expect(rail(page)).toHaveCount(0);
    const columnWidth = async () => (await page.locator('.col').boundingBox())!.width;
    await expect.poll(columnWidth).toBeGreaterThanOrEqual(680);
    expect(await columnWidth()).toBeLessThanOrEqual(COLUMN + 1);

    await page.getByRole('button', { name: 'Hide sidebar' }).click();
    await expect(rail(page)).toBeVisible();
    await expect.poll(columnWidth).toBeGreaterThanOrEqual(680);
    expect(await columnWidth()).toBeLessThanOrEqual(COLUMN + 1);
  });

  test('the rail collapses to a small toggle and stays collapsed after a reload', async ({
    page,
  }) => {
    await longChat(page, PROMPTS.slice(0, 1));
    const wideColumn = (await page.locator('.col').boundingBox())!;
    await rail(page).getByRole('button', { name: 'Hide context rail' }).click();
    await expect(rail(page)).toHaveCount(0);
    const show = page.getByRole('button', { name: 'Show context rail' });
    await expect(show).toHaveAttribute('aria-expanded', 'false');
    expect((await page.locator('.col').boundingBox())!.width).toBe(wideColumn.width);
    await page.reload();
    await expect(show).toBeVisible();
    await expect(rail(page)).toHaveCount(0);
    await show.click();
    await expect(rail(page)).toBeVisible();
  });

  test('a chat too narrow for the rail floats it over the thread and closes it again', async ({
    page,
  }) => {
    await longChat(page, PROMPTS.slice(0, 1));
    await page.setViewportSize({ width: 1280, height: 900 });
    await expect(rail(page)).toHaveCount(0);
    await expect(workPanel(page)).toBeVisible();
    await header(page).getByRole('button', { name: 'Hide work panel' }).click();
    await expect(workPanel(page)).toBeHidden();
    const columnWidth = (await page.locator('.col').boundingBox())!.width;
    const show = page.getByRole('button', { name: 'Show context rail' });
    await show.click();
    await expect(rail(page)).toBeVisible();
    await expect(rail(page)).toBeFocused();
    expect((await page.locator('.col').boundingBox())!.width).toBe(columnWidth);
    const tools = rail(page).getByRole('region', { name: 'Tools' });
    const mcp = tools.getByRole('button', { name: /^MCP servers/ });
    await expect(mcp).toHaveAttribute('aria-expanded', 'false');
    await expect(tools.getByRole('button', { name: /^Connectors/ })).toBeVisible();
    await expect(tools.getByRole('heading', { name: 'Tools' })).toBeVisible();
    const axe = await new AxeBuilder({ page })
      .include('.crail')
      .disableRules(['heading-order'])
      .analyze();
    expect(axe.violations).toEqual([]);

    await page.keyboard.press('Escape');
    await expect(rail(page)).toHaveCount(0);
    await expect(show).toBeFocused();
    await expect(turns(page)).toHaveCount(1);

    await show.click();
    await expect(rail(page)).toBeVisible();
    await page.locator('.col').click({ position: { x: 10, y: 10 } });
    await expect(rail(page)).toHaveCount(0);

    await header(page).getByRole('button', { name: 'Show work panel' }).click();
    await expect(workPanel(page)).toBeVisible();
    await expect(show).toHaveCount(0);
    await workPanel(page).getByRole('tab', { name: 'Resources' }).click();
    const panelTools = workPanel(page).getByRole('region', { name: 'Tools' });
    const panelMcp = panelTools.getByRole('button', { name: /^MCP servers/ });
    await shoot(page, 'resources-1280-work-panel');
    await panelMcp.click();
    await expect(panelMcp).toHaveAttribute('aria-expanded', 'true');
    await expect(panelTools.getByText('Changes apply to the next message.')).toBeVisible();
    await panelMcp.click();
    await expect(panelMcp).toHaveAttribute('aria-expanded', 'false');
    await expect(page.getByRole('dialog', { name: 'Tools in this chat' })).toHaveCount(0);
  });

  test('On wide windows picks the rail, the work panel or an empty margin', async ({ page }) => {
    test.setTimeout(90_000);
    await longChat(page, PROMPTS.slice(0, 1));
    await expect(rail(page)).toBeVisible();

    await setWideWindows(page, 'Work panel');
    await expect(workPanel(page)).toBeVisible();
    await expect(rail(page)).toHaveCount(0);
    const setup = await (await page.request.get('/api/setup')).json();
    expect(setup.profile.wideWindow).toBe('panel');

    await header(page).getByRole('button', { name: 'Hide work panel' }).click();
    await expect(workPanel(page)).toBeHidden();
    await page.reload();
    await expect(turns(page)).toHaveCount(1);
    await expect(workPanel(page)).toBeHidden();
    await expect(rail(page)).toHaveCount(0);

    await setWideWindows(page, 'Empty margin');
    await expect(workPanel(page)).toBeHidden();
    await expect(rail(page)).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Show context rail' })).toHaveCount(0);
    await shoot(page, 'empty-margin-2000');

    await setWideWindows(page, 'Context rail');
    await expect(rail(page)).toBeVisible();
  });
});

test.describe('working chats', () => {
  let repo: ChatRepo | null = null;

  test.afterEach(() => {
    repo?.remove();
    repo = null;
  });

  test('the rail lists the agent while a turn runs, opens Agent TV from its card and keeps it listed when it ends', async ({
    page,
  }) => {
    test.setTimeout(180_000);
    await resetWithAgents();
    await useSystemTheme(page);
    await page.emulateMedia({ colorScheme: 'light' });
    repo = chatRepo();
    await page.setViewportSize(WIDE);
    await projectChat(page, repo, 'Full auto');
    await send(page, `${BUILD_REQUEST} #build`);
    await turnDone(page);
    const gate = `${repo.root}/.git/agent-tv-release`;
    const script = JSON.stringify([
      { say: 'Working on the notes.' },
      { waitFor: gate },
      { say: 'All done.' },
    ]);
    await send(page, `${BUILD_REQUEST} #build #sparkscript ${script}`);

    const tv = page.getByRole('dialog', { name: 'Agent TV' });
    const crew = rail(page).getByRole('region', { name: 'Agent' });
    let before!: { x: number; width: number };
    try {
      await expect(crew.getByRole('listitem')).toContainText('Claude', { timeout: 30_000 });
      await expect(crew.locator('.crail-agent-state.active')).toHaveCount(0);
      await expect(rail(page).locator('.tv-stage, .tv-n')).toHaveCount(0);
      await expect(rail(page).getByRole('list', { name: 'This chat' })).toContainText(
        'Full auto → PR',
      );
      await expect(
        rail(page)
          .getByRole('list', { name: 'This chat' })
          .getByRole('button', { name: /· worktree$/ }),
      ).toBeVisible();
      await shoot(page, 'agent-run-2000');

      before = (await page.locator('.col').boundingBox())!;
      await crew.getByRole('button', { name: 'Open Agent TV' }).click();
      await expect(tv).toBeVisible();
      await tv.getByRole('button', { name: 'Close Agent TV' }).click();
      await expect(tv).toBeHidden();
    } finally {
      writeFileSync(gate, '');
      await expect(page.getByRole('button', { name: 'Stop', exact: true })).toHaveCount(0, {
        timeout: 120_000,
      });
    }
    const after = (await page.locator('.col').boundingBox())!;
    expect(after.x).toBe(before.x);
    expect(after.width).toBe(before.width);
    await expect(crew.getByRole('heading')).toHaveText(/^Claude · /);
    const members = crew.getByRole('list', { name: 'Agent' }).getByRole('listitem');
    await expect(members).toHaveCount(1);
    await expect(members).toContainText('Claude');
    await expect(members).toContainText('Done');
    await expect(members).not.toContainText('—');
    await expect(members.locator('.crail-agent-usage')).toHaveText(
      /^[\d.,KM]+ tok · [^·]+ · [\d.ms ]+$/,
    );
    expect(
      await crew.evaluate(
        (section) =>
          section.getAnimations({ subtree: true }).filter((animation) => {
            const timing = animation.effect?.getComputedTiming();
            return animation.playState === 'running' && timing?.iterations === Infinity;
          }).length,
      ),
    ).toBe(0);
    const fits = await members.evaluateAll((rows) =>
      rows.every((row) => row.scrollWidth <= row.clientWidth),
    );
    expect(fits).toBe(true);
    await shoot(page, 'agent-done-2000');
    if (RAIL_SHOTS) await page.screenshot({ path: `${RAIL_SHOTS}/rail-finished-agent-light.png` });
    await crew.getByRole('button', { name: 'Open Agent TV' }).click();
    await expect(tv).toBeVisible();
    await tv.getByRole('button', { name: 'Close Agent TV' }).click();
    await page.reload();
    await expect(members).toHaveCount(1);
  });

  test("the agent's to-do reads as a plain list: one row per item with its state, the current one marked, no filled rows", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await resetTestDatabase({ onboarded: true, catalog: true });
    await useSystemTheme(page);
    await page.emulateMedia({ colorScheme: 'light' });
    await page.setViewportSize({ width: 1440, height: 900 });
    await openChats(page);
    await page.getByRole('button', { name: 'New chat' }).first().click();
    await send(page, 'Fix the divider #plan #slow');

    const todo = rail(page).getByRole('region', { name: 'To-do' });
    await expect(todo.getByRole('button', { name: /^1 of 3 to-do items done/ })).toHaveText(
      '1 of 3',
      { timeout: 30_000 },
    );
    const steps = todo.getByRole('list', { name: 'To-do items' });
    const rows = steps.getByRole('listitem');
    await expect(rows).toHaveCount(3);
    await expect(rows.first()).toHaveText(/^Done: /);
    await expect(rows.first()).not.toHaveAttribute('aria-current');
    const current = steps.locator('li[aria-current="step"]');
    await expect(current).toHaveText('In progress: Look through the code');

    const layout = await steps.evaluate((list) =>
      [...list.querySelectorAll('li')].map((row) => {
        const box = row.getBoundingClientRect();
        const mark = row.querySelector('.crail-task-mark')!.getBoundingClientRect();
        const label = row.querySelector('.crail-task-label')!.getBoundingClientRect();
        return {
          top: box.top,
          bottom: box.bottom,
          mark: Math.round(mark.left - box.left),
          label: Math.round(label.left - box.left),
          fill: getComputedStyle(row).backgroundColor,
          weight: getComputedStyle(row).fontWeight,
          current: row.hasAttribute('aria-current'),
        };
      }),
    );
    expect(new Set(layout.map((row) => row.fill))).toEqual(new Set(['rgba(0, 0, 0, 0)']));
    expect(new Set(layout.map((row) => row.mark)).size).toBe(1);
    expect(new Set(layout.map((row) => row.label)).size).toBe(1);
    expect(layout[0]!.label).toBeGreaterThan(layout[0]!.mark);
    for (const [index, row] of layout.entries()) {
      expect(row.weight).toBe(row.current ? '500' : '400');
      if (index > 0) expect(row.top - layout[index - 1]!.bottom).toBe(2);
    }
    await page.route(/\/api\/conversations\/[0-9a-f-]{36}$/, async (route) => {
      if (route.request().method() !== 'GET') return route.continue();
      const response = await fetchFresh(route);
      const detail = (await response.json()) as ConversationDetail;
      const tasks = detail.tasks.map((task) => ({
        ...task,
        todo: Array.from({ length: 12 }, (_, index) => ({
          ...task.todo[index % task.todo.length]!,
          id: `long-${index}`,
          label: LONG_TASKS[index % LONG_TASKS.length]!,
        })),
      }));
      await route.fulfill({ response, json: { ...detail, tasks } });
    });
    for (const [width, height] of [
      [1440, 900],
      [1440, 520],
      [2000, 900],
    ] as const) {
      await page.setViewportSize({ width, height });
      await page.reload();
      await expect(rows).toHaveCount(12);
      const boxes = await rows.evaluateAll((all) =>
        all.map((row) => {
          const box = row.getBoundingClientRect();
          const label = row.querySelector('.crail-task-label')!.getBoundingClientRect();
          return { top: box.top, bottom: box.bottom, labelBottom: label.bottom };
        }),
      );
      for (const [index, box] of boxes.entries()) {
        expect(box.labelBottom).toBeLessThanOrEqual(box.bottom);
        if (index > 0) expect(box.top).toBeGreaterThanOrEqual(boxes[index - 1]!.bottom);
      }
    }
    await shoot(page, 'tasks-list-2000');
    await animationsSettled(page);
    const axe = await new AxeBuilder({ page }).include('.crail-tasks').analyze();
    expect(axe.violations).toEqual([]);
  });

  test('a chat with a pull request shows its checks and links the PR', async ({ page }) => {
    await resetTestDatabase({ onboarded: true });
    await useSystemTheme(page);
    await page.emulateMedia({ colorScheme: 'light' });
    await seedPrFollowUp();
    await page.setViewportSize(WIDE);
    await openChats(page);
    await page
      .getByRole('navigation', { name: 'Camps' })
      .getByRole('button', { name: /Fix the cents/ })
      .first()
      .click();
    const rows = rail(page).getByRole('list', { name: 'This chat' });
    await expect(rows).toContainText('Checks failing');
    const link = rows.getByRole('link', { name: /^Pull request acme\/widgets#7, Open/ });
    await expect(link).toHaveAttribute('href', /acme\/widgets\/pull\/7$/);
    const card = (await page.locator('.prc').boundingBox())!;
    const composer = (await page.locator('.composer').boundingBox())!;
    expect(card.y + card.height).toBeLessThanOrEqual(composer.y);
    const item = (await page.locator('.prc-item').boundingBox())!;
    expect(Math.abs(item.width - (composer.width - 24))).toBeLessThan(2);
    await shoot(page, 'pr-2000');
  });
});

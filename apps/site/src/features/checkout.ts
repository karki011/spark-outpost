import { button, el } from '../dom.ts';
import { sparks } from './field.ts';

const tasks = [
  {
    model: 'Claude Code',
    name: 'Orders API',
    project: 'orders-api',
    branch: 'retry',
    goal: 'Reuse the order when the same request arrives twice.',
    report:
      'The first request succeeds before the response times out. I added an idempotency key to catch retries.',
    file: 'orders.ts',
    before: 'return create(cart)',
    after: 'return createOnce(key, cart)',
  },
  {
    model: 'Codex',
    name: 'Checkout UI',
    project: 'checkout-web',
    branch: 'checkout',
    goal: 'Keep the same key across retries.',
    report:
      'Checkout generated a new key on every click. It now keeps one key until the order is confirmed.',
    file: 'checkout.ts',
    before: 'submit(cart, uuid())',
    after: 'submit(cart, checkout.key)',
  },
  {
    model: 'Codex',
    name: 'Regression tests',
    project: 'checkout-web',
    branch: 'timeout-test',
    goal: 'Wait for the UI fix, then test a delayed response.',
    report:
      'I delayed the first response by five seconds. Both attempts returned the same order ID.',
    file: 'checkout.test.ts',
    before: '',
    after: 'expect(orders).toHaveLength(1)',
  },
];

const outputs = [
  'The key is scoped to one customer. No duplicate write found.',
  'Slow connection and double-click tests passed.',
  'Retrying checkout after a timeout now returns the original order.',
];
const stages = ['Plan', 'Threads', 'Browser', 'Workflow', 'Review'];
const hints = [
  'Start the plan or jump to any step.',
  'Choose a thread to read its report.',
  'Place an order, then retry after the timeout.',
  'Run a sample review.',
  'Inspect each diff before you merge.',
];

function group(cls: string, ...nodes: (Node | string)[]) {
  const div = el('div', cls);
  div.append(...nodes);
  return div;
}

function face(index: number) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('width', '18');
  svg.setAttribute('height', '18');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', '#crew-' + index);
  svg.append(use);
  return svg;
}

function rail() {
  const scout = el('img');
  scout.src = '/scout.svg';
  scout.alt = '';
  const root = group('app-rail', scout);
  root.setAttribute('aria-hidden', 'true');
  const paths = {
    Home: 'M3 10 12 3 21 10V21H15V14H9V21H3Z',
    Chats: 'M3 21 5 16 A9 8 0 1 1 9 19Z',
    Browser: 'M3 12a9 9 0 1 0 18 0a9 9 0 1 0-18 0M3 12H21M12 3Q4 12 12 21Q20 12 12 3',
    Today: 'M3 5H21V21H3ZM3 10H21M8 3V7M16 3V7',
    Tickets: 'M3 5H21V10A2 2 0 0 0 21 14V19H3V14A2 2 0 0 0 3 10ZM10 9V15',
    More: 'M4 12H5M12 12H13M20 12H21',
  };
  for (const [name, d] of Object.entries(paths)) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', d);
    svg.append(path);
    root.append(group(name === 'Chats' ? 'current' : '', svg, name));
  }
  return root;
}

function row(title: string, value: string, cls = '') {
  return group('task-row', title, el('span', cls, value));
}

export function setupCheckout() {
  const tour = document.getElementById('tour');
  if (!tour) throw new Error('Missing tour section');
  let team = sparks;
  let person = 0,
    stage = 0,
    thread = 0,
    tries = 0,
    step = -1;
  let reviewed = false,
    selected = false;
  let clock: number | undefined;
  const tabs = group('stage-list');
  tabs.setAttribute('role', 'group');
  tabs.setAttribute('aria-label', 'Example stages');
  const picker = group('thread-list');
  const search = el('input');
  search.type = 'search';
  search.placeholder = 'Search threads';
  search.setAttribute('aria-label', 'Search example threads');
  const empty = el('small', '', 'No matching threads');
  empty.hidden = true;
  function filterThreads() {
    const query = search.value.trim().toLowerCase();
    const items = picker.querySelectorAll('button');
    items.forEach((item) => {
      item.classList.toggle('filtered', !item.textContent.toLowerCase().includes(query));
    });
    empty.hidden = Array.from(items).some((item) => !item.classList.contains('filtered'));
  }
  search.addEventListener('input', filterThreads);
  const sidebar = group(
    'thread-sidebar',
    el('b', '', 'Chats'),
    search,
    el('small', '', '⌄  checkout-web'),
    group('camp', '⚑  Fix duplicate orders'),
    el('small', '', 'Threads'),
    picker,
    empty,
  );
  const view = el('article', 'task-view');
  const context = el('aside', 'task-context');
  const hint = el('p', 'task-hint');
  const status = el('div', 'sr-only');
  status.setAttribute('role', 'status');
  const app = group(
    'checkout-app',
    group(
      'title-bar',
      el('span', '', 'ACME-248  /  Fix duplicate orders'),
      button('restart', '↺ Restart', reset),
    ),
    group('workspace', rail(), sidebar, view, context),
  );

  tour.append(
    group(
      'wrap',
      group('tour-header', el('h2', 'label', 'Interactive example'), tabs),
      app,
      hint,
      status,
    ),
  );

  function go(next: number) {
    stage = next;
    render();
  }
  stages.forEach((name, index) => tabs.append(button('', name, () => go(index))));
  tasks.forEach((task, index) => {
    const item = button('', task.name, () => {
      thread = index;
      go(stage === 4 ? 4 : 1);
    });
    item.prepend(face(index));
    picker.append(item);
  });

  function stop() {
    window.clearInterval(clock);
    step = -1;
  }
  function reset() {
    stop();
    search.value = '';
    filterThreads();
    thread = tries = 0;
    selected = reviewed = false;
    go(0);
  }
  function run() {
    step = 0;
    clock = window.setInterval(() => {
      step++;
      if (step === team.length) window.clearInterval(clock);
      if (stage === 3) render();
    }, 850);
    render();
  }

  function plan() {
    view.append(
      group(
        'prompt',
        'A customer retries checkout after a timeout and gets two orders. Split this fix into threads.',
      ),
      group('agent-line', face(0), 'Claude Code · Lead'),
      el(
        'p',
        '',
        'I’ll start the API and checkout fixes in parallel. The retry test will build on the checkout branch.',
      ),
      ...tasks.map((task, index) => row(task.name, index === 2 ? 'Stacked on UI' : 'New branch')),
      group(
        'composer',
        group('agent-line', face(0), 'Claude Code', el('span', '', '· Lead')),
        button('next', 'Start 3 threads ↑', () => go(1)),
      ),
    );
    context.append(
      el('b', '', 'Plan'),
      row('Repositories', '2'),
      row('Worktrees', '3'),
      row('Pull requests', '3'),
      el(
        'p',
        '',
        'Each thread has its own branch. You can change its model or permissions in Spark before you start.',
      ),
    );
  }

  function browser() {
    const place = button(selected ? 'target' : '', tries ? 'Retry order' : 'Place order', () => {
      tries++;
      render();
    });
    const select = button('select', selected ? '✓ Button selected' : '⌖ Select button', () => {
      selected = !selected;
      render();
    });
    select.setAttribute('aria-pressed', String(selected));
    const result =
      tries > 1
        ? 'Retry returned order #410. Only one order exists.'
        : tries
          ? 'Response timed out. Retry to see if the fix holds.'
          : selected
            ? 'Attached to chat · button.submit. Try placing an order.'
            : 'Try placing an order over a slow connection.';
    view.append(
      el('small', '', 'Browser  /  localhost:8080'),
      group('store', el('b', '', 'Field Supply'), row('Trail notebook × 1', '$12.00'), place),
      group('request', select, 'Orders created · ' + Math.min(tries, 1)),
      el('p', '', result),
      button('next', 'Open workflow →', () => go(3)),
    );
    context.append(el('b', '', 'Network'));
    if (!tries) context.append(el('p', '', 'No requests yet'));
    else {
      context.append(group('log', 'POST /orders', el('div', 'ok', '201 · Created #410')));
      if (tries === 1) context.append(el('p', '', 'Waiting for retry'));
      else context.append(group('log', 'POST /orders', el('div', 'ok', '200 · Reused #410')));
    }
    status.textContent = result;
  }

  function workflow() {
    view.append(
      el('b', '', 'Before publish · Checkout review'),
      el('p', '', 'Run three reusable Sparks against this change. Customize the team below.'),
    );
    team.forEach(({ name, role }, index) => {
      const line = row(
        name + ' · ' + role,
        step > index ? '✓ Passed' : step === index ? 'Running…' : 'Waiting',
        step >= index ? 'ok' : '',
      );
      line.prepend(face(index));
      view.append(line);
    });
    view.append(
      step === team.length
        ? button('next', 'Review changes →', () => go(4))
        : step < 0
          ? button('next', 'Run workflow →', run)
          : button('next', 'Stop workflow', () => {
              stop();
              render();
            }),
    );
    context.append(el('b', '', 'Step output'));
    if (step < 0) context.append(el('p', '', 'Run the workflow to see reports from your team.'));
    outputs
      .slice(0, Math.max(step, 0))
      .forEach((output, index) =>
        context.append(group('log', el('strong', 'ok', team[index]?.name), el('div', '', output))),
      );
    const active = step < 0 ? person : step;
    if (active < team.length)
      context.append(
        group('log', el('strong', '', team[active]?.name), el('div', '', team[active]?.note)),
      );
    status.textContent =
      step < 0
        ? 'Ready to run workflow'
        : step === team.length
          ? 'All three steps passed'
          : team[step]?.name + ' running';
  }

  function report() {
    const t = tasks[thread]!;
    view.append(group('agent-line', face(thread), t.model + ' · ' + t.name));
    if (stage === 1) {
      view.append(
        el('p', '', t.report),
        row('Project', t.project),
        row('Branch', 'fix/' + t.branch),
        row('Pull request', '#' + (182 + thread), 'ok'),
        button('next', 'Test in browser →', () => go(2)),
      );
      context.append(
        el('b', '', 'Thread report'),
        el('p', '', t.goal),
        el('p', 'ok', '✓ Reported to lead'),
        el('p', '', 'Choose a thread to inspect its work.'),
      );
    } else {
      const diff = group('changes');
      if (t.before) diff.append(el('code', 'removed', '− ' + t.before));
      diff.append(el('code', 'ok', '+ ' + t.after));
      view.append(
        el('p', '', 'PR #' + (182 + thread) + ' · ' + t.file),
        diff,
        el(
          'p',
          '',
          reviewed
            ? 'Review complete. All three pull requests are ready for a human merge.'
            : 'Review comment · Can we confirm that a slow response won’t create two orders?',
        ),
        reviewed
          ? button('next', 'Replay example ↺', reset)
          : button('next', 'Address feedback →', () => {
              reviewed = true;
              render();
            }),
      );
      context.append(
        el('b', '', 'Pull requests'),
        row('API', '#182'),
        row('Checkout', '#183'),
        row('Tests', '#184 → #183'),
        el(
          'p',
          reviewed ? 'ok' : 'attention',
          reviewed ? '✓ Comment resolved · Checks passed' : '1 comment needs attention',
        ),
      );
    }
    status.textContent =
      t.name + ' · ' + (reviewed && stage === 4 ? 'Comment resolved' : stages[stage]);
  }

  function render() {
    const active = document.activeElement;
    const focus = Array.from(view.querySelectorAll('button')).findIndex((b) => b === active);
    Array.from(tabs.children).forEach((tab, index) =>
      tab.setAttribute('aria-pressed', String(index === stage)),
    );
    Array.from(picker.children).forEach((item, index) =>
      item.setAttribute('aria-pressed', String((stage === 1 || stage === 4) && index === thread)),
    );
    sidebar.classList.toggle('choose', stage === 1 || stage === 4);
    view.replaceChildren();
    context.replaceChildren();
    status.textContent = hints[stage]!;
    hint.textContent = hints[stage]!;
    if (stage === 0) plan();
    else if (stage === 2) browser();
    else if (stage === 3) workflow();
    else report();
    if (focus >= 0) {
      const buttons = view.querySelectorAll('button');
      buttons[Math.min(focus, buttons.length - 1)]?.focus({ preventScroll: true });
    }
  }

  render();
  return (saved: typeof sparks, selectedMember: number) => {
    team = saved;
    person = selectedMember;
    stop();
    go(3);
  };
}

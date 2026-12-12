export const sparks = [
  {
    name: 'Pip',
    role: 'Code reviewer',
    note: 'Flag duplicate writes and missing authorization checks.',
  },
  { name: 'Fern', role: 'Test engineer', note: 'Check slow connections and retries on mobile.' },
  {
    name: 'Kit',
    role: 'Release writer',
    note: 'Summarize what changed for a customer in one sentence.',
  },
];

type SaveTeam = (team: typeof sparks, selected: number) => void;

function setupCrew(section: HTMLElement, save: SaveTeam): void {
  const form = section.querySelector('form');
  const name = section.querySelector('input');
  const note = section.querySelector('textarea');
  const role = section.querySelector('#crew-role');
  const saved = section.querySelector('#crew-saved');
  const link = section.querySelector('a');
  const buttons = section.querySelectorAll<HTMLButtonElement>('#faces button');
  if (!form || !name || !note || !role || !saved || !link) return;
  const team = sparks.map((spark) => ({ ...spark }));
  const drafts = sparks.map((spark) => ({ ...spark }));
  let selected = 0;
  const clearStatus = () => {
    saved.textContent = '';
    link.hidden = true;
    name.setCustomValidity('');
    note.setCustomValidity('');
  };
  const select = (index: number) => {
    const draft = drafts[index];
    if (!draft) return;
    selected = index;
    buttons.forEach((button, i) => button.setAttribute('aria-pressed', String(i === index)));
    role.textContent = draft.role;
    name.value = draft.name;
    note.value = draft.note;
    clearStatus();
  };
  buttons.forEach((button, index) => button.addEventListener('click', () => select(index)));
  form.addEventListener('input', () => {
    const draft = drafts[selected];
    if (!draft) return;
    draft.name = name.value;
    draft.note = note.value;
    clearStatus();
  });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const member = team[selected];
    const label = buttons[selected]?.querySelector('span');
    if (!member || !label) return;
    const next = name.value.trim();
    if (!next) name.setCustomValidity('Enter a name.');
    else if (
      team.some(
        (spark, index) => index !== selected && spark.name.toLowerCase() === next.toLowerCase(),
      )
    )
      name.setCustomValidity('Choose a different name for each Spark.');
    if (!note.value.trim()) note.setCustomValidity('Add instructions for this Spark.');
    if (!form.reportValidity()) return;
    member.name = next;
    member.note = note.value.trim();
    drafts[selected] = { ...member };
    label.textContent = member.name;
    select(selected);
    saved.textContent = 'Saved';
    link.hidden = false;
    save(team, selected);
  });
  select(0);
}

function setupAway(section: HTMLElement): void {
  const options = section.querySelectorAll<HTMLButtonElement>('.field-options button');
  const scene = section.querySelector<HTMLElement>('.field-scene');
  const action = scene?.querySelector('button');
  const intro = section.querySelector('.field-intro');
  const message = scene?.querySelector('p');
  if (!action || !scene || !intro || !message) return;
  const examples = [
    [
      'Answer a request at the top of your screen without leaving the app you’re in.',
      'Claude wants to run the checkout tests.',
      'Allow once',
      'Running checkout tests on your Mac.',
    ],
    [
      'Pair your phone to follow a thread and send a message while your Mac keeps working.',
      'Codex reproduced the issue with a slow connection.',
      'Ask for a retry test',
      'You sent “Add a test for retries on slow connections.”',
    ],
    [
      'Start a cloud chat on your team’s hosted Spark. It keeps working even when your Mac sleeps.',
      'The checkout tests are running on your team’s Spark.',
      'Put demo Mac to sleep',
      'Mac asleep. The hosted run finished with 12 tests passing.',
    ],
  ] as const;
  let selected = 0;
  const done = new Set<number>();
  const render = () => {
    const example = examples[selected];
    if (!example) return;
    const [description, pending, label, result] = example;
    options.forEach((button, index) =>
      button.setAttribute('aria-pressed', String(index === selected)),
    );
    scene.dataset.device = String(selected);
    intro.textContent = description;
    message.textContent = done.has(selected) ? result : pending;
    action.textContent = done.has(selected) ? 'Reset example' : label;
  };
  options.forEach((button, index) =>
    button.addEventListener('click', () => {
      selected = index;
      render();
    }),
  );
  action.addEventListener('click', () => {
    if (!done.delete(selected)) done.add(selected);
    render();
  });
}

export function setupField(save: SaveTeam): void {
  const crew = document.getElementById('crew');
  const away = document.getElementById('away');
  if (crew) setupCrew(crew, save);
  if (away) setupAway(away);
}

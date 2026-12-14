# Home is your main bot and your Sparks: plan

Status: proposal, revised after two reviews on Dec 13, 2026. Not built. Decisions below are proposed until the owner settles them. Design target: the owner's interactive prototype (34 screens), with the changes listed under Prototype changes. Earlier static mock: `docs/design/mocks/spark-home-mock.html`.

## What changes for the user

- **Today's Home is replaced.** Home opens on a named main bot and a strip of your Sparks. Selecting a Spark shows that Spark's page in the same layout.
- **The main bot is Ask Spark with a name and face you choose.** It keeps every rule Ask Spark has today and gains one action: hand a job to a Spark.
- **A Spark's face tells the truth.** Its state counts jobs handed to it from other chats and its scheduled checks, and agrees with what Needs you shows.
- **Needs you stays global** and keeps each card's own actions: **Allow** and **Deny** where a card has them today, **Answer** or **Open** otherwise.
- **Working now** lists running Sparks, with where each job runs, and running chats that have no Spark.
- **Checks** shows each Spark that checks on a schedule, with its last result and next time.
- **The message box has a target**: the main bot, or a new chat. `@Spark` sends that Spark a job.
- **The daily brief stays**, as an optional section that starts collapsed.
- Later: a camp can be led by a Spark, and a Spark keeps a short list of remembered lines.

Unchanged: authority (nothing the main bot, a Spark, a schedule or a workflow writes is the user's message), the attention state and its closed list of kinds, the gate, modes, publish rules, no caps, budgets or timers, and Scout as the app's logo.

## Where things stand (as of `653b52c3c`)

| Capability                                          | Status                                                     | Where                                                    |
| --------------------------------------------------- | ---------------------------------------------------------- | -------------------------------------------------------- |
| Named Sparks and faces                              | Built                                                      | `teammates`, `teammates/TeammateFace.tsx`                |
| Spark jobs from a chat (`@Spark`, `spark_workflow`) | Built                                                      | `orchestration/spark-handoff.ts`                         |
| Scheduled checks, quiet when clean                  | Built                                                      | `sparks-page/SparkCheckDialog.tsx`, `SPARK_HEARTBEAT.md` |
| Attention state                                     | Built                                                      | `persistence/attention-items.ts`                         |
| Camp conversations and threads                      | Built                                                      | `persistence/camp-conversations.ts`, `threads/`          |
| Spark activity and usage                            | Partial: no requester, agent or model on a row             | `persistence/spark-usage.ts` (`ActivityRow`)             |
| Spark working state                                 | Partial: reads only chats linked to the Spark              | `persistence/teammates.ts` (`chatSignals`)               |
| Named main bot                                      | Partial: Ask Spark exists, with no name or face of its own | AGENTS.md, Ask Spark paragraph                           |
| Main bot handing a job to a Spark                   | Missing: the handoff skips Ask Spark's turns               | `spark-handoff.ts:114` (`input.assistant`)               |
| Leading a started chat with a Spark                 | Missing: linking needs an unstarted chat                   | `persistence/teammate-chats.ts` (`assertUnstarted`)      |
| Spark-specific memory                               | Missing                                                    |                                                          |

## The model

| Actor                 | What it is                                                   | Where it runs                                                                   |
| --------------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------------- |
| **Main bot**          | Today's Ask Spark, with a name and face the user chooses     | One hidden chat, read-only; acts through cards                                  |
| **Spark**             | A named specialist with instructions, skills, model and mode | In chats linked to it, in jobs handed to it, in workflow steps, on its schedule |
| **Camp conversation** | The lead chat of a camp, which starts threads                | An ordinary chat; later a camp can name a Spark as its leader                   |

The main bot coordinates and never edits files. Sparks and camp conversations do the work.

## What Home shows

- **Strip:** the main bot first, then Sparks grouped by section, each with a face and a state word. Sparks with no activity today fold behind **N more**.
- **Left column:** the selected one's face, name, a one-line status, counts, and what it is allowed to do.
- **Message box:** a target switch between the main bot and **New chat**. `@Spark` sends that Spark a job.
- **Needs you:** every waiting item from every chat and Spark, each with the actions its card has today.
- **Working now:** each running Spark with where it is working, plus running chats that have no Spark.
- **Checks:** each Spark on a schedule, with its last result and next time.
- **Daily brief:** collapsed by default; the user's choice to open it is kept.
- **Activity:** what the selected bot or Spark did, with who asked.

Selecting a Spark swaps the left column and the activity to that Spark. Needs you and Working now stay global.

## How each part works

- **Talking to the main bot.** It reads chats, tickets, calendar and spend at once. For anything that acts (start a chat, message or stop one, answer a card the user names, hand a job to a Spark) it shows a card first, unless **When Ask Spark acts** is **Act**. What it sends is marked as from the bot (run source `assistant`), never as the user's message.
- **Handing work to a Spark.** The main bot hands it a job; the user types `@Spark` in any chat; or a chat's agent, a workflow step, a trigger or a schedule calls it. Each job is a separate read-only run with a fresh session.
- **What a handed-off job receives.** Exactly what `spark-handoff.ts` (`jobContext`) sends today, and nothing else: the request, the Spark's instructions, skills list and remembered lines, the chat's open task, its linked tickets, and the asking agent's last reply, shortened. No other chat history. A job the main bot hands off gets the request, the Spark's own files and the tickets of the chat it runs in; it does not get the bot's last reply, which may summarise other chats.
- **Where a handed-off job runs.** The confirm names both ends: the camp or chat the job runs in, and where the result returns (the conversation that asked).
- **A Spark's state.** One primary state, in this order: Needs you, Working, Failed, Done, Idle (the order `teammateState` already uses). Other running work shows beside it: "Needs you · 2 running". Needs you and Done come from the attention state; Working is true while any chat linked to it, or any job handed to it, is running.
- **Who owns an attention item.** An item belongs to at most one Spark: the Spark whose child run raised it, else the Spark linked to the item's chat, else none. It is counted once, on that Spark's face and once in Needs you.
- **Status lines.** Filled from run records by template, with no model call.
- **A Spark leading a camp.** The camp names its leader. The camp conversation keeps its camps, messages and threads. A change applies from the next turn and never stops a running turn or a working thread. Same agent: the session reopens with resume. Different agent (Claude to Codex): the old session can't be resumed, so the new one starts from Spark's summary of the conversation plus the open-thread lines the camp conversation already carries, and the chat shows one line saying so.
- **Memory.** Two destinations, never guessed: a line about the user goes to About me, as today; a line for one Spark goes to that Spark only when the user addresses it by name ("Juniper, remember …") or edits its list on its page.

## Proposed decisions

| #   | Question                         | Proposal                                                                                                                                                                                                                                                                                                                                                                                    |
| --- | -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| H1  | Replace Home or add to it?       | Replace, after delegation works (phase 4)                                                                                                                                                                                                                                                                                                                                                   |
| H2  | What opens first?                | The main bot. A Spark's page opens when the user selects it                                                                                                                                                                                                                                                                                                                                 |
| H3  | What is the main bot?            | Ask Spark, renamed. One hidden chat, read-only provider mode, **When Ask Spark acts** as now                                                                                                                                                                                                                                                                                                |
| H4  | Can the user name it?            | Yes: a name and a face, stored on the profile. Scout stays the default and the logo                                                                                                                                                                                                                                                                                                         |
| H5  | States and looks                 | Five states: idle, working, needs you, done, failed. Two looks on top that are not states: found something and listening (see A Spark's page)                                                                                                                                                                                                                                               |
| H6  | Where does face state come from? | Attention items for needs you and done; running runs for working                                                                                                                                                                                                                                                                                                                            |
| H7  | Status lines                     | Templates over run records. First person for what the Spark did; plain facts for gaps                                                                                                                                                                                                                                                                                                       |
| H8  | Message box default              | The main bot with no camp picked; **New chat** once a camp is picked                                                                                                                                                                                                                                                                                                                        |
| H9  | Chats with no Spark              | Shown in Working now, marked "no Spark"                                                                                                                                                                                                                                                                                                                                                     |
| H10 | No Sparks yet                    | Home shows the main bot alone, with **New Spark** in the strip                                                                                                                                                                                                                                                                                                                              |
| H11 | Many Sparks                      | The strip groups by section, shows Sparks with activity today, folds the rest behind **N more**                                                                                                                                                                                                                                                                                             |
| H12 | Paired devices                   | Read Home; naming the bot, assigning a camp leader and editing remembered lines stay on the Mac                                                                                                                                                                                                                                                                                             |
| H13 | Remembered lines                 | Amended by `SPARK_MEMORY_PLAN.md` (D1): lines live in PostgreSQL (`teammate_memory_lines`), not in `SPARK.md`, which stays the authored instructions; no mirrored file and no sync. Written only by the user's own named command or their edit of the list. A model may propose a candidate (later phases) but never writes a line, no tool writes it, and rules and approvals always apply |
| H14 | Buttons and colour               | One filled primary on Home: send. Allow is secondary, Deny, Details, Answer and Open are ghost. Accent colour is for status marks, not chrome                                                                                                                                                                                                                                               |
| H15 | Card actions on Home             | Unchanged from today: a quick answer only for ordinary permission cards (`home/row-answer.ts`); every other card keeps **Answer** or **Open**                                                                                                                                                                                                                                               |
| H16 | How the main bot delegates       | A new Ask Spark action that starts a `spark-job` run in a chat the user names or a new one. Its reply stays in the run (Sparks → Runs): no report goes to the chat's agent. A card in Manual. The `@Name` shortcut in Ask Spark's own chat stays off                                                                                                                                        |
| H17 | Camp leader                      | `projects.camp_leader_teammate_id`, separate from **Talk to…**. It never replaces the chat's camps and works on a started chat                                                                                                                                                                                                                                                              |
| H18 | Attention ownership              | One owner per item (child run's Spark, else the chat's Spark, else none); never counted twice                                                                                                                                                                                                                                                                                               |
| H20 | Handoff from Home                | Typing `@Spark` in the main bot's box opens **Confirm handoff**. The server runs it as the bot's delegate action (H16), not by parsing the mention                                                                                                                                                                                                                                          |
| H21 | The main bot's conversation      | Opens as a full view from Home, as well as in the island's Ask tab. It stays one chat, hidden from chat lists                                                                                                                                                                                                                                                                               |
| H22 | Context of a handed-off job      | As `jobContext` sends today; the bot's own last reply is left out                                                                                                                                                                                                                                                                                                                           |
| H23 | State priority                   | Needs you, Working, Failed, Done, Idle, with a count of other running work beside it                                                                                                                                                                                                                                                                                                        |
| H24 | Handoff confirm                  | Names the Spark, the request, the camp or chat it runs in, where the result stays (the run), and "Read-only job"                                                                                                                                                                                                                                                                            |
| H25 | Leader on another agent          | History kept, context rebuilt from the summary, running work untouched                                                                                                                                                                                                                                                                                                                      |
| H26 | Responsiveness                   | The acceptance criteria below are required for phases 2 and 4                                                                                                                                                                                                                                                                                                                               |
| H19 | Daily brief                      | Kept on Home as a collapsed section. The recap card and Working set go                                                                                                                                                                                                                                                                                                                      |

## Responsiveness: acceptance criteria

Required before phases 2 and 4 merge, each with a test.

- Switching Sparks in the strip keeps the message box's draft, focus and scroll position.
- Home takes live updates in place: no section remounts when a run, card or check changes.
- One request loads the strip. No usage request per Spark on first load; a Spark's activity loads when its page opens.
- Background updates never move focus or the caret while the user types.
- Measured with 50 Sparks, 10 running jobs and several waiting cards, on a production build (`SPARK_WEB_BUILD=1`): no task over 50 ms while switching Sparks or typing, the bar the map perf spec already holds.

## Prototype changes

Changes to make against the owner's prototype before it is the spec.

| Screen        | Change                                                                                                                                                                |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Rail          | Home, Camps, Threads, Reviews, Today, More. No Chats, Island or Settings items; Scout as the logo                                                                     |
| Home          | Daily brief stays as a collapsed row whose open state is kept                                                                                                         |
| Handoff       | Confirm shows where the job runs and where the result stays (H24)                                                                                                     |
| Spark profile | Primary state with other running work beside it (H23)                                                                                                                 |
| Spark setup   | Modes use the agent's own names, not "Read only / Ask before edits"                                                                                                   |
| Memory        | Two destinations, About me and the Spark, named in the confirmation line (H13)                                                                                        |
| Camp          | Leader is set on the camp, worded apart from **Talk to…**; **New thread**, not "New chat in camp"                                                                     |
| Paired device | Keeps what a device can do today (answer ordinary cards, start a chat behind its switches); naming the bot, camp leader and remembered lines say "Manage on your Mac" |
| Main bot card | **Manual** and **Act**, not "Ask first"; say "Can't edit files" in place of "Workspace: Read only"                                                                    |
| Sizes         | No text under 12px; **All runs**, **Manage**, **See all** at least 28px tall                                                                                          |
| Run details   | Drop "Simulate completion"                                                                                                                                            |

## Phases

Each phase is one pull request and ships on its own.

### 1. Accurate state, attention ownership and activity data (server)

- `chatSignals` also reads running Spark child runs (`route.spark.id`).
- Attention items resolve one owning Spark (H18). `TeammateView` gains `workingIn` (chat, camp, workflow name) and counts that never double count a child run and its parent turn.
- `ActivityRow` and the usage contract gain who asked (user, a Spark, the main bot, a trigger, a schedule) and the agent and model the run used, which may differ from the Spark's own after workflow overrides.
- State priority and the running count (H23).
- No new state. Tests: needs you with two jobs running, handed-off job, scheduled check, two jobs at once, a card on a child run, a card set aside, a read finished turn, restart mid-job.

### 2. A Spark's page and check summaries

- Face, state word, status line, **Talk to**, **Check now** when it has a schedule, the schedule with its last result.
- Activity with where, who asked, agent and model.
- Setup, Instructions and skills, and Files are editors behind the page's **···** menu (decided with the design sheet, replacing "stay as tabs"); see the next section.
- Browser specs: keyboard, focus, VoiceOver names, Reduce Motion.

#### Page layout and looks (built after the design sheet)

- The page opens on who the Spark is and what it did. An identity column on the left holds the large face, the name, role · agent · model, the state chip (an icon and a word), a first-person status line in a speech bubble, **Talk to <name>** (the page's one primary button), **Check now** (secondary, only when the Spark has exactly one scheduled check; with several, each row under Checks keeps its own) and the **···** menu. Working in, Checks, the counts and Recent sit to its right. Under 860 px of page width it is one column, identity first.
- **···** (`SparkMenu.tsx`, the shared `MenuShell`) opens **Setup**, **Instructions and skills** and **Files** as views of the same page, with the same components, save paths, per-field edit tracking, drafts and remembered scroll as before; it also holds **Try it** and **Ask an agent**. An editor's title takes focus when it opens, **Back to <name>** returns focus to **···**, and a Spark comes back on the view it was left on. A Spark opened from the list lands on its page; a new Spark and a Spark opened from **Used in** land on Setup; **Try it** opens Setup with its panel.
- **Found something** is a look, not a state. `TeammateView.foundSomething` counts the Spark's scheduled checks with quiet reporting whose latest run (scheduled, catch-up or **Check now**) sent a report the user has not read and in which that Spark's own step marked a finding (a skipped or clean step earns nothing). It is derived on read (`persistence/spark-findings.ts`) from `workflow_runs`, the chat's `seen_at` and the existing `attention_marks` rows for that chat's `run-done` items; nothing is stored and there is no second attention system. Opening the chat, reading, setting aside or dismissing its update, or a later clean run clears it. The face shows the look and a count badge in the amber of the Checks row's **Found something**, and the chip reads "<state word> · found something". It never changes `teammateState`, never counts as Needs you and never chimes or pushes; the Needs you, Working and Failed looks win.
- **Listening** is a look the web app alone knows: the face in a chat's header shows it while the user types in the message box of a chat linked to that Spark (focused, with text). Nothing is sent or stored. Other places a message is addressed to a Spark (`@Name` in a draft, **Talk to…** on an unsent chat, the island) do not show it yet.
- `face-style.ts` (`sparkLook`) maps each state and look to one expression (`face-looks.ts`): Idle is drawn awake, with the word Idle. With Reduce Motion every face is a still image and the ring stops; the word stays. Faces are `aria-hidden`; the state is always a word beside them.

### 3. Named main bot and safe delegation

- Name and face on the profile; shown in the island's Ask tab and on cards it raises ("Answered by <name>").
- The handoff confirm (H24) and the job's context (H22).
- The delegate action (H16): the server picks the Spark by name, refuses a Spark that does not exist, runs the job read-only, keeps its reply in the run (no report to the chat's agent), records run source `assistant`, audits it naming the bot, and shows a card in Manual. It never runs a workflow and never starts threads.
- A question that @-mentioned Browser view tabs still gets a card even in Act; a spoken question follows the same confirm as a typed one.
- Tests: Manual and Act, a paired device's switches, a spoken question, a missing Spark, the audit entry.

### 4. New Home

- `apps/web/src/home/` is replaced: strip, selected page, message box with target, Needs you with today's card actions (H15), Working now, Checks, collapsed daily brief.
- Carried over: the meeting line, provider notice, Slack mentions.
- Removed: Scout's headline sentence, Working set, the recap card. `docs/guide/home.md` is rewritten.
- Phone: one column, Needs you first.

### 5. Spark-led camps

- The camp leader assignment (H17), set on the camp, Mac only. The camp conversation's agent session reopens, with resume, on its next turn.
- The camp header and thread rows show the leader's face.
- A leader on another agent follows H25.
- Tests: assign on a started camp conversation, change leader mid-work, change to a leader on another agent with a turn running, delete the Spark, a camp with no leader.

### 6. Spark-specific memory

- H13 and the two destinations. Read-only in jobs a chat, workflow or schedule started. The chat says where a line was saved, with **Undo**.

## Order and risk

1 → 2 → 3 → 4, then 5 and 6 in either order. Delegation ships before Home, so the new Home never shows a main bot that cannot hand work to a Spark. Phase 4 is the largest and the only one that removes something. Every phase is tested in the real dev app with real Claude chats.

## Risks

- In Manual, asking the main bot to start work adds a confirm. The **New chat** target avoids it.
- A job has no chat history: a Spark handed a job knows its instructions and remembered lines, not what was said to it elsewhere.
- Changing a camp's leader mid-work changes the instructions the next turn runs with; the chat shows one line saying so.
- Nothing runs while the Mac sleeps. Missed checks follow the schedule's skip or catch-up setting.
- An outlined **Allow** is quieter than today's filled one.

## Not verified

Confirmed in code: Spark state ignores handed-off jobs; the handoff skips Ask Spark's turns; linking a Spark needs an unstarted chat; Home's quick answer covers only ordinary permission cards; activity rows carry no requester, agent or model; the daily brief and recap are on Home today. Also confirmed: linking a Spark replaces the chat's camps (`teammate-chats.ts`, `attach`), a handed-off job gets the open task, linked tickets and the last reply (`jobContext`), and state priority is already needs you, working, failed or done, idle. Not read in full: the Runs tab, the scheduled-check code and the rest of Ask Spark's action code.

## Later

From the design sheet, each a separate follow-up and not built: an Asleep state (with "woke up" and missed-check lines), the 24-hour rhythm bar, and a dated activity feed with filters and inline Allow and Deny on a Spark's page.

## Not in scope

A second attention system, a "found something" state (it is a look, above), an "asleep" state, a 24-hour rhythm strip, automatic session rotation, a decisions log, model-written personality lines, Sparks messaging Sparks outside workflows, Slack or GitHub identities for a Spark.

# Threads

> **Status: built (November 20, 2026).** Threads replaced outposts, and this document replaced `A2A_CHATS.md`. It describes the code as it is; section 13 lists the decisions taken while building and section 14 what is not built. The approved mock is `docs/design/mocks/threads-mock.html`; where the mock and this document differ, this document wins (the mock still draws a needs-you queue above the message box, which is not built).

## 1. What it is

The chat whose agent splits a job is a camp's **camp conversation**. Each piece is a **thread**: an ordinary chat with its own worktree, `spark/*` branch and pull request, linked to the camp conversation and shown in its camp. There is no room, no handle, no request card and no second composer.

Six words cover the feature:

| Word              | Meaning                                                                                                          |
| ----------------- | ---------------------------------------------------------------------------------------------------------------- |
| Camp conversation | The camp's pinned chat, the one that starts threads. A thread cannot be one.                                     |
| Thread            | An ordinary chat a camp conversation's agent started. One level only.                                            |
| Plan              | The set of threads of one camp conversation, shown in the **Threads** tab of the camp conversation's Work panel. |
| Task              | The first message a thread gets. The camp conversation's agent wrote it; it is never the user's message.         |
| Report            | What Spark sends the camp conversation when a thread's task turn ends.                                           |
| Message           | Text one chat's agent sends another chat with `spark_send_to_chat`, optionally asking for a reply.               |

One status vocabulary is used in the sidebar (a mark on each row, the word in its tooltip and in the roll-ups), the Threads tab, the report and `spark_chats`: **Needs you, Working, Held, Ready for review, Done** (section 9).

### Owner decisions

- Outposts are deleted with no deprecation. Former member chats stay as plain chats.
- Only the camp conversation's agent starts threads that report back (Dec 11, 2026; `CAMPS_PLAN.md`). There is no menu item, no manual add and no way to pull an existing chat in. The user steers with their own words ("split this", "don't split") or starts a suggested thread with **Start thread**. A chat the user starts in a camp with **New chat** is not a thread and reports to no one (D3, Camps Phase 3).
- One level: a thread cannot start threads. No cap on how many threads a camp conversation starts, and no budgets or timers anywhere; the one count is the completion nudge, at most two per task (Dec 20, 2026).
- Each thread opens its own pull request. Spark never merges. There is no "one pull request" mode.
- Text the user did not type is never the user's message.

## 2. What the user sees

### Sidebar

The side panel is **Camps** (Camps Phase 3). Each camp is one card: its header (name, a roll-up such as "1 needs you · 1 working · 1 held", and its chat count, which leaves out threads with no row), then the pinned camp conversation, then every other chat in the camp (`camp-groups.ts` groups the camp). A thread has no row of its own while its parent chat is in the loaded list and not archived (`hiddenThreadIds` in `thread-parents.ts`): it lives in that conversation. Its parent's row shows the needs-you mark and says how many threads need the user (`threadsNeedingYou`), and reads as current while a hidden thread is on screen (`currentRowIds`). A thread whose parent is missing, archived or deleted keeps its row and is never dropped, and so does one the user pinned; Search, filters and History list every thread. The camp header's roll-up still counts them all. The camp conversation row shows "Camp conversation" while its title is the one Spark gave it, is not draggable and takes the first ⌘ number; a camp with none shows **Open camp conversation**, which creates or reopens it; the camp's ··· menu uses the same label. Where the camp is already shown (the chat's breadcrumb, Home's working rows) the camp conversation's own title drops its "· <camp>" suffix. A chat that has threads of its own is a lead: `campView` collects the leads of a camp in `Camp.leads`, so a lead keeps the camp conversation's leading status mark, shows no trailing one and never tucks into the done fold. Every row in a camp, the camp conversation included, is given a thread status by `asCampThread`, so one vocabulary describes them all and a lead reads **Working** rather than **Running**. Lead-ness is emergent, and the camp conversation is simply the lead that is also pinned. Every chat with no threads of its own is a thread row with its status mark before the title and its status word after it (the word is hidden from the accessible name, which carries it in the description). A thread in the `threads` table uses its own status; a chat the user started takes one from its summary through the same `threadStatus` rules (`campThreadStatus` in `row-mark.ts`: its last run, needs input and pull request; queued tasks and kept changes aren't on the summary, so a finished chat with only kept changes reads Done). Done threads tuck into one row per camp, "N done" with **Show** (then **Hide**), remembered per camp; a Done thread that is the open or focused chat, unread, needs the user or is pinned stays shown, fewer than two are not tucked, and a camp whose unpinned threads are all Done shows them all (`tuckDone`). Tucked threads leave the drag layout too. Rows inside a camp carry no **↳** mark. A folded camp's list of busy chats includes the camp conversation, and names a parent rather than its hidden thread that needs the user; the header count does not. **New chat** (⌘⇧O) starts a chat in the open chat's camp, or with no camp; a camp's **+** starts one in that camp.

Where the tree is flattened (History, search results, filtered lists, Home, the island, pushes), a thread row reads `<title> ↳ <camp conversation title>`. When the camp conversation is deleted the thread stays as a top-level chat and reads `<title> · was part of <camp conversation title>`. The rows read that way from the moment the user confirms the delete, through the Undo window (`leavingDeletedParents` in `thread-tree.ts`); Undo puts them back under the camp conversation. When the delete finishes, the same function rewrites the cached chat list, the older-chats pages and every cached search (`dropDeletedChat` in `deleted-chat-cache.ts`): the camp conversation goes and its threads carry `formerParent` instead of `parent`, so no row points at the deleted camp conversation while the lists refetch, and the older-chats pages, which no event refetches, stay right.

### Camp conversation

Provider workers have a separate **Agent chat** inside the current turn. **Send** targets the working row in that run. Claude receives the message through a child-specific tool or stop hook. Its receipt means the hook picked up the message. Codex accepts steering through the lead, who forwards the message to the named worker and waits for its reply. **Sent for relay** confirms only that Spark queued the request. The worker’s report is the evidence of a response. Neither path requires the user to forward results.

- A reply line under the turn that started them: "N threads" and the live counts, most urgent first ("1 needs you · 2 working · 2 ready"), or one thread's title, status and pull request. It is a button that unfolds the threads in place. A thread opens beside the conversation in the split chat (full screen at a narrow width), where the user can message its agent directly.
- The Work panel has a **Threads** tab, shown only for a chat that has (or had) threads. The existing **Plan** tab (the agent's agreed plan) keeps its name. A camp conversation with no task of its own has no tab strip, so the same rows show under a **Threads** heading. One row per thread, grouped **Needs you / Ready for review / Working / Held / Done**; an empty group is not shown. A row shows the title, status, branch, pull request and its checks, model, **stacked on X** or **Starts after X, Y**, and **Started by this chat**. A Needs you row shows why (the question or card title) with **Open ›**. A Held row says what it waits for and has **Start anyway**. The footer reads "Spark never merges. Each thread publishes under its own mode and autonomy."
- Reports appear in the transcript as a compact card with the thread's status, pull request and check verdict, **View thread**, and the fixed fields (section 7) folded.
- A camp may have a Spark as its leader (`projects.camp_leader_teammate_id`, set by the user on the Mac from the camp menu's **Camp leader**; see TEAMMATES.md, Camp leader). The leader's instructions, and its agent, model, effort and mode when it names them, apply to the camp conversation from its next turn. The camp line, the camp conversation's row and its threads' rows show the leader's face and **Led by** its name. Nothing else about threads changes: who may start them, what they copy and their authority are as below.
- There is no needs-you queue above the message box. Approvals and questions are answered in the thread and surface through the existing attention state (island, Dock badge, sidebar count, pushes).

### Plan card (only when the agent's mode asks first)

One card: **Start N threads?** with **Start**, **Edit** and **Discard**. Each row shows the piece number, title, **New branch** / **Stacked on 2** / **Starts after 1, 2, 3**, and its agent, model and effort (**Same as this chat** when inherited). **Edit** turns each row's model and effort into pickers. **Show each task ›** expands the task texts. Nothing else is editable on the card: titles, tasks, order and modes are the agent's proposal, and the user changes a thread's mode in the thread afterwards.

In Auto, Bypass permissions, Auto review and Full access there is no card; the user sees only the reply line.

### Thread

- The header has a breadcrumb **‹ <camp conversation>** / **<thread>**, an "N of M" switcher over its sibling threads, and the status, a menu with **Settle** or **Reopen**.
- The first item is a **Task from <camp conversation>** card: "Started by that chat · not your message", the task text, and "Started with <model> · <effort> effort · <mode> · branch `spark/…`".
- Everything else is an ordinary chat. What the user types is the user's own message to that chat.

### Lines for messages between chats

One line in each chat, under the turn it belongs to:

- Sender: **Asked <chat>: <first line> · Waiting / Replied / No reply** (or **Sent to <chat>: …** when no reply was asked for).
- Receiver: **From <chat>: <first line>** with "not your message". A turn another chat's message started has that message as its header (the task card, the report block, or a "From <chat> · not your message" fold) instead of a user bubble, and offers no Retry as the user.
- Two or more exchanges with the same chat inside one turn collapse into **N exchanges with <chat>**, which expands. Tasks, reports and replies a chat sent get no line of their own in that chat.
- A queued message from another chat shows in the receiving chat's queue strip tagged "From <chat>"; the user can remove it, not edit it, and not send it now.

## 3. Agent tools

Tool availability is decided in three places:

- `apps/server/src/spark-mcp/server.ts`: `offeredTo` (`assistantOnly`, `CHAT_TURN_ONLY`, `acts` versus `readOnly`, review runs) and `sparkToolsFor`, which also drops a tool whose `needs` is not available.
- `apps/server/src/spark-mcp/availability.ts`: `sparkAvailability` computes each `SparkToolNeed` per session and takes `threads`, `thread_stop` and `chat_messages` from `apps/server/src/threads/availability.ts`.
- `apps/server/src/agents/acp/spark-tools.ts`: whether a provider gets Spark tools at all; `apps/server/src/crew-flows/held-sends.ts` holds `acts` tools in a test run.

A chat agent's actions follow its mode (`actionPath` in `actions/action-policy.ts`: perform in `auto` and `full_access` postures, in `edits` when the user's message asked, otherwise a card). Ask Spark's follow **When Ask Spark acts** (`assistantPath` in `actions/ask-spark-limits.ts`). `spark_start_chat` stays Ask Spark's only; `spark_chats`, `spark_chat` and `spark_chat_history` are read tools every session gets.

### `spark_threads`

One call carries the whole plan:

```
pieces: [{
  title, task,
  project?,            // name or id; default: the camp conversation's camp
  agent?, model?, effort?,
  mode?, autonomy?,
  stackedOn?,          // title of another piece in this call
  startsAfter?: [],    // titles of other pieces in this call
  doneWhen, proof,     // required: a pass or fail check and the evidence its report must show
}]
```

`doneWhen` and `proof` are fields of the tool only: Spark appends them to the task as two lines, `Done when: …` and `Proof: …`, and refuses a task that leaves no room for them under 20,000 characters, so the stored task, the plan card's **Show each task ›** and the thread's task card carry them and nothing else stores them. A thread the user starts from a suggestion has no such lines.

- Needs `threads`: a chat's own top-level turn, in a chat with a camp, that is not a thread, not a turn another chat's message started, not a child run, not a spoken run, not a read-only turn and not a Terminal session. Never Ask Spark (it is in `CHAT_TURN_ONLY`). A chat with no camp does not carry the tool.
- Follows the agent's mode like other Spark action tools (action `start_threads`, with a request pattern in `REQUESTS` so Accept edits performs when the user asked). Otherwise it shows the plan card. The card's payload is the whole resolved plan: each piece carries its new chat's id, and `stackedOn` and `startsAfter` hold those ids, so performing it twice starts nothing twice. The card's edits are `edits.threads: [{ id, model?, effort? }]`.
- Checked before anything is created: titles unique in the call, `stackedOn` and `startsAfter` name pieces in the call, no cycle (`stackOrder` in `packages/contracts/src/thread-stack.ts`), `stackedOn` only between pieces in the same repository, each camp exists and its folder is there, each agent, model, effort and mode is one the provider offers, and the mode cap (section 4).
- On start, per piece: create the chat, copy settings, add the `threads` row, and either deliver the task or leave it Held. One audit entry per thread (`spark/thread`, event `thread_started`, naming the camp conversation, model, effort, mode and whether it ran at once or was approved on a card, never the task text) and one reply line under the turn, which counts the threads and unfolds them. It reads a run activity `threads_started` on the camp conversation's turn (`{ threads: [{ id, title, held }], notStarted: [{ title, reason }] }`), written by the perform step so it also appears when the card is answered after the turn ended; the web reads it from `ConversationDetail.threadStarts`.
- The result tells the agent the threads are working, that a report arrives for each and a wrap-up when several have all ended, not to poll, and to say in a short phrase what started and why.

A camp conversation may call it again later to add pieces. A piece that fails to start (camp gone, folder missing) is listed in the result and on the line; the others start. A piece stacked on one that did not start does not start either, and a `startsAfter` on a piece that did not start is dropped.

### `spark_send_to_chat`

`{ chat, message, reply?: boolean, replyTo?: ask id }`

- Ask Spark has its own path (op `send_message`, **When Ask Spark acts**, never steered); the tool picks the path by `scope.assistant`.
- A chat agent gets it under the need `chat_messages`: a chat's own top-level turn, not a child run, not a spoken run, not a Terminal session, not a read-only turn. Action `send_to_chat`.
- `reply: true` records an ask in state Waiting. The receiving chat's reply is delivered back as **Reply from <chat>** and starts a turn in the sender (section 6).
- `replyTo` answers an ask addressed to this chat. It needs no card and is allowed in any turn of the receiving chat while that ask is Waiting. `replyTo` on a task is refused: a task always ends in a report.
- The tool returns at once with `delivered: 'started' | 'queued'` (`'steered'` only for an ask steered before 2026-12-20; a reply to a parked camp conversation still answers `'queued'`, since the hand-over happens after the call). It never blocks waiting for the reply, so no provider tool timeout applies.

Who may send to whom:

| From → to                                                                                                       | Rule                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Camp conversation → its own thread                                                                              | Follows the agent's mode.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| A turn another chat's message started → that same chat                                                          | Follows the agent's mode (reply or ask again).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| A turn a thread's report or reply started in its camp conversation → any of the camp conversation's own threads | Follows the agent's mode. The camp conversation may coordinate its own threads.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Such a turn → any other chat                                                                                    | Refused. No chains.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Any chat → any other chat                                                                                       | Performed only when the user's own message in that turn asks for it and names the chat; otherwise a card in every mode. The backend checks the message with `userWroteTurn` and `askedToSend` in `actions/action-policy.ts`, which runs `commandNames` (the check Ask Spark's card answers use, unchanged for them) over the message with the chat's title replaced by a plain token, so a title holding a period or a hold-back word still matches; "wait for its reply" does not count as holding back, and a mention that is part of a longer chat title does not name this chat. The answered card then reads "Done without a card: your message asked for it." (`sparkAskedFor` on the card's payload). |
| Any chat → a Terminal session, Ask Spark's chat, a hidden `crew` chat, an archived chat, itself                 | Refused.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |

### `spark_stop_chat`

Ask Spark has its own path (any chat). A camp conversation gets it for its own threads only (need `thread_stop`: the chat has at least one thread), following the agent's mode (action `stop_thread`), in a turn the user started or one its own thread's report or reply started, not in a turn any other chat's message started. Audited as `spark/thread`, event `turn_stopped`, naming the thread and the camp conversation.

With `settle` (why, at most 200 characters) it settles one of the chat's own finished threads instead (action `settle_thread`; section 7, Settling a thread). It is gated like `spark_threads`, through the same `parentOf`, and refused for Ask Spark. The status must be Ready for review or Done, in the tool and again when the action runs. It is part of this tool so that the tool list does not grow.

### `spark_thread_result`

`{ outcome: done | partial | blocked | request_review, summary, changed?, proof?, risks?, blockers?, suggested? }` (zod, `threads/stated-result.ts`; summary one line up to 300 characters, each section up to 4,000). Offered only on a thread's task turn (need `thread_result`, `taskAskOfTurn` in `persistence/task-asks.ts`: the session's top run is the `run_id` of the thread's waiting task ask), a nudge turn included, so a plain chat, a camp conversation, Ask Spark and every later turn never see it and the plain-chat tool budget is unchanged. Not an action: it records the thread's own words, redacted, in `chat_asks.stated_result` and returns at once. The report builder prefers it over the reply: its outcome is `report.result`, each section it gives replaces the parsed one (`suggested` is read like a "Suggested threads:" section), a missing one falls back to the reply, and with no `changed` the summary becomes Changed (otherwise it opens Also said). A refused call (no waiting task for this turn) says so.

### Tracking

`spark_chats` has `filter: 'my_threads'` and, per chat, `parent: { id, title } | null` and `threads: count`. `spark_chat` has `parent`, and for a camp conversation `threads: [{ id, title, status, branch, pullRequest, model, effort, stackedOn, startsAfter, waitingOn }]`. `spark_chat_history` reads another chat. All three are read tools with no card.

### Prompt guidance

One rule (`SPLIT_THREADS_TOOL` in `apps/server/src/workflow/chat-prompt-text.ts`) is in the session prompt of a chat that can split (a chat with a camp that is not a thread): do small edits in the chat; start a thread when work needs its own branch and pull request, touches separate files, or can run while the user keeps talking, one per part or one at a time across turns, and say in a short phrase why; use provider sub-agents inside the turn for research, review and tests; "split" and "make that a thread" start one, "do it here" doesn't. It is a fact of the chat, not of the turn, so the session prompt stays the same across turns. A thread's task turn gets the assigned-work turn note (`chatTurnNote`: execute the assigned slice, return evidence to the chat that assigned it, start no chats); later turns in a thread do not.

### Tool sizes

`pnpm exec tsx scripts/spark-tool-budget.ts`, November 20, 2026 (characters of the tool list a session is sent):

| Case                               | Size                                                                                                                             |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Plain chat, nothing connected      | 35 tools, 27,796 (cap 27,800 in `spark-tool-budget.test.ts`; 26,997 before `spark_send_to_chat`); instructions 1,628 (cap 1,650) |
| Linked project, GitHub connected   | 47 tools, 37,811 (40,259 with the outpost tools)                                                                                 |
| Everything connected, Browser pane | 79 tools, 73,937 (80,858 with the outpost tools)                                                                                 |
| Ask Spark, plain chat              | 37 tools, 28,327                                                                                                                 |
| `spark_threads`                    | 1,717 (cap 1,750, raised on 2026-12-17 for `doneWhen` and `proof`), only in a chat with a camp                                   |
| `spark_send_to_chat`               | 778, every chat                                                                                                                  |
| `spark_stop_chat`                  | 600, a camp conversation and Ask Spark                                                                                           |

The plain-chat list held no outpost tool, so removing outposts did not change it; the room for `spark_threads` under the cap came from trimming the `spark_chats` and `spark_chat` descriptions.

## 4. Settings a thread starts with

- The camp conversation's own agent, model, effort and mode are the user's chat settings, or its camp leader's when the camp has one and the leader names them (TEAMMATES.md, Camp leader). A thread still copies whatever the camp conversation has at the call.
- A thread copies the camp conversation's agent, model, effort, mode and autonomy as they are at the call. Effort is copied too, which outposts did not do.
- The camp conversation's agent may choose another agent, model, effort and autonomy per piece.
- **Mode cap:** a piece's mode must ask at least as often as the camp conversation's (`aboveParentMode` in `packages/contracts/src/thread-mode-cap.ts`). A proposed mode above the camp conversation's refuses the whole call, naming the piece. When the piece uses another agent, the inherited mode is mapped to that agent's highest mode that is not above the camp conversation's (`cappedMode`). When the camp conversation's effort is not offered by the piece's model, the first offered effort is used (`firstReportedEffort`).
- The user's card edits change model and effort only.
- After the start the thread is the user's: they may change anything in it, including raising its mode. Later changes to the camp conversation do not propagate.
- The values a thread started with are stored on its row for the task card and the audit. When the chat has no model chosen (the camp conversation follows its agent's default), the agent's default at the start (`getCapabilities(...).defaultModel`, the one the context bar shows) is written into the thread's own chat settings as its model, in the transaction that links it (`startedWith` in `start.ts`), and that is the stored model. A turn's model is resolved when the turn starts (`resolveRunTarget`), which for a Held thread is at its release, so without the pin a default that changed in between would run a model the row never showed. The thread therefore keeps that model like a piece whose model was named, and does not follow later changes of the default; the camp conversation, which has no model chosen, still does. When the agent's default is its own **Default** option (Claude's `default`) rather than a named model, there is nothing to pin: the thread is stored with no model, like a thread whose suggester or plan chose Default, and each turn asks the agent for its default. A Default pick is never stored as the word `default` (chat settings, `started_with`, `runs.model`); a run on the agent's default sets `runs.agent_default`, and an earlier saved `default` reads as no model.

## 5. Authority

- A task, a message from another chat, a reply, a report and a wrap-up are never the user's message in the receiving chat. They cannot authorise a push, a pull request or a Spark action. The receiving chat's own mode and autonomy decide what happens: a thread at Full auto → PR still opens its pull request unless its task restricts publishing, and one at Automatic does not because its camp conversation said so.
- A restriction only narrows what happens, so a publishing restriction written in a thread's task or in a message from another chat (no commit, no push, no pull request) is honoured like the user's own: the thread's prompt, the Publishing line of its instructions and Spark's publish prompt all say so, and `spark_threads` asks the camp conversation's agent to copy the user's publishing limits into each task. Such text still never permits a commit, push or pull request. Spark enforces this only through the prompts: it does not parse the task. Across compaction the task survives, because it is the thread's first message and the summary keeps that as **Goal and scope** (up to 8,000 characters). Known limitation: a restriction in a message steered in from another chat is not in the summary's dated requests (they hold the user's own messages only), so after compaction or a session handoff the agent may no longer see it; it can still find it with `spark_chat_history`.
- Runs they start have run source `chat`. `userWroteTurn`, `userText`, the publish-step reason, the Spark and workflow extra card, the Spark rules session rule, the compaction summary and the chat-started trigger treat `chat` as they treat `assistant` and `workflow`: not the user's. Such a run carries `Run.fromChat` (the sender's title, "another chat" when the ask is gone), and a queued item `QueuedMessage.fromChat`.
- A thread or a turn another chat's message started gets no `spark_threads`. A turn another chat's message started may message only that chat, with one exception: in a turn a thread's report or reply started, the camp conversation may send to (`spark_send_to_chat`) and stop (`spark_stop_chat`) any of its own threads, following its mode. It still may not start new threads or message any other chat in such a turn.
- Since 2026-12-20 no ask is steered into a working agent: only text the user typed joins a running turn, with one exception since 2026-12-28, a report or reply from one of the chat's own threads handed to its turn while that turn is parked on background work (section 6). Such a hand-over, like an ask steered before the upgrade, counts as an untrusted work-data read in the receiving turn (`STEERED_ASK_OBSERVATION`; it sets the send flag's note for the rest of that turn) and changes nothing else about it: the run keeps its source and `user_message_id`, so `userText`, `turnStart`, the tool list and every "the user's message asked" check read the user's own message as before. A task or message that starts its own turn is Spark's own record of the chat's work and does not.
- Not offered to spoken runs or child runs. A run started from a paired device may use `spark_threads`, the chat path of `spark_send_to_chat` and `spark_stop_chat` only where the route rules allow that device the matching routes (`POST /api/conversations`, `POST /api/conversations/:id/queue`, `POST /api/runs/:id/cancel`; `deviceRefusal` in `ask-spark-limits.ts`). All three are `always` routes today. The plan card is an ordinary Spark action card.
- Every start and stop (`spark/thread`), every send (the Spark action's own entry, with how it was allowed: mode, card, or the user's message asked) and every reply, report and No reply (`spark/chat_ask`) is an audit entry naming both chats, never the text.
- A test run holds all three tools as "would have been sent" (they are `acts` tools).

## 6. Delivery, and what steering can do

### How the user's own steering works

1. The user's ⌘Enter while a turn runs calls `POST /api/conversations/:id/queue/send-now` (`apps/server/src/api/queue-routes.ts`). `sendNow` in `apps/server/src/workflow/queue-drain.ts` locks the chat; with no active turn it sends the message as an ordinary turn (`outcome: 'sent'`); with one it inserts a `member_messages` row with urgency `now` bound to the running top-level run (`outcome: 'steering'`).
2. The turn's member inbox (`apps/server/src/workflow/member-inbox.ts`, opened in `agent-turn.ts`) checks for messages when the agent can take them, when a saved or queued message signals the run on `run_signals` (`apps/server/src/workflow/inbox-poll.ts`; a signal during a check starts another) and, as the fallback, every second. It claims the row (`handed_at` and `handed_run_id`, the run that claimed it, are set and the status stays `queued`, migration `0367`) and calls the provider's steer sender. The row becomes `delivered` only when the agent accepts it (`deliverMemberMessages`, a compare-and-swap on a handed, queued row), so a row is never delivered twice.
3. The sender is ACP's custom method `_session/steering` with `idleBehavior: 'promptRequired'` (`apps/server/src/agents/acp/steering.ts`). It is attached only when the agent's `initialize` response carries `_meta.steering.supported`. Both pinned adapters advertise it (Claude and Codex; `docs/architecture/ACP_COMPLIANCE.md`). The outcome `injected` marks the row `delivered`. A request not answered within `STEER_ANSWER_TIMEOUT_MS` (30 s, `apps/server/src/providers/steer-limits.ts`) stops blocking the inbox: the row is noted `delay = 'unanswered'`, later rows are handed over, and the row stays handed, so it is not sent a second time while its request is open; a late yes delivers it, a late no or `'later'` releases it for the next poll. When the turn ends without Stop the inbox waits up to 5 seconds more for open requests, counted from the end of its last poll so a request that poll opened gets the whole wait, and every open request's answer is tracked: a yes in that time delivers the row, a no leaves it to go as the next message, and a request still open after it marks the row `missed` with `delay = 'unanswered'` (outcome unknown). A failed write of the `handed` or `unanswered` notice never stops the answer from being handled; the `unanswered` note is written before a late answer is acted on and only onto a row that is still handed, so it never labels a later hand-over.
4. The steered text is wrapped as `## Message from the user … The user sent this to you directly. Act on it first.` (`messagePrompt`). Claude may read a message only after it finished its answer, and Spark cannot know that when it sends the message, so the text Claude gets covers both: still in the middle of something, finish that as well and reply with both; already answered, reply to this message only and do not repeat the earlier answer. Every other agent is told to act on it first, then finish and reply with both: with Claude's text, Codex often answered only the newer of two quick messages.
5. Fallbacks when the agent does not take it: `'later'` puts the row back to `queued` and notes `delay = 'held'` at that first answer, kept across later hand-overs, so the page says **Waiting** for the whole hold; once the idle inbox has refused a message for `INBOX_HOLD_CEILING_MS` (2 minutes) it takes it as a follow-up prompt anyway and answers `'overdue'`, and the row is delivered with `delay = 'held'` (the turn is never stopped or failed for it). The idle inbox answers `'later'` while an agent continues by itself after background work, but not for Claude, whose adapter answers a prompt sent then (`readsWhileWorking` in `turn-converse.ts`), unless an approval or question of the turn is open (`open-asks.ts`). When such a prompt's response arrives, `cycle-requests.ts` counts the requests of the cycle it arrived in that the response leaves out. A steer waits until the agent has answered something to the prompt before it, 1 second at most (`prompt-taken.ts`), since an agent asked too early refuses it; a message the idle inbox stores, or the loop takes from `inbox.take()`, carries a `SteerReceipt`, and its row stays `queued` and handed until the prompt loop calls `receipt.prompted()` at the moment it sends the prompt, so a row is `delivered` only for a message the agent got. The SDK's prompt request resolves only with the turn's final response in ACP v1, so delivery cannot wait for it; if that request rejects the loop calls `receipt.promptFailed()`, and at run end the row is `missed` (`delay = 'unanswered'`) unless the agent took a step after it, the same evidence Stop uses. Every acceptance (a steering yes or a sent prompt) is recorded with the time it happened (`apps/server/src/workflow/delivery-records.ts`): a failed write is retried when the turn ends and, failing that, settled from the kept evidence in the run-end transaction, so `delivered_at` is the acceptance time and an accepted message is never requeued. Otherwise `sendUnsteered` either moves it to the front of `chat_queue` (`queueForLater`, used when it has attachments or sub-agents are still working) or **stops the turn and resends it as the next message** (`interrupt`, then `urgentLeftovers` in `drainQueue`). When the run ends, `settleRunMessages` (`apps/server/src/persistence/member-messages.ts`, called once from the inbox's `dispose`) decides every row not yet final: a `delivered` row stays (on Stop, one the agent took no step after is `missed`, as before); a row the agent did not get is `missed` when the user stopped the turn, and otherwise returns to `queued` with `delay = 'next_turn'` and goes as the next message (a message from another chat the same way, as that chat's message; one missed on Stop is requeued by the delivery pass). Three older cases keep `missed`: a message to a crew member whose run finished (urgency `next`), a message whose outcome is unknown at the end (a steering request still open, or a prompt request that failed with no agent step after it: the agent may have it, so the user gets **Send as next message** rather than a possible duplicate), and nothing is missed for a stop Spark itself requested to send a message first (a row is `interrupting`). A message from another chat whose outcome is unknown is never requeued: settlement clears the ask's `steer` mark in the same transaction and the delivery pass ends the ask with "No reply: Spark could not tell whether that chat's agent got the message.", so its sender decides whether to send it again. While a run is live with no agent inbox (the steps after the reply, and an Ask Spark turn), `withLateInbox` (`apps/server/src/workflow/late-inbox.ts`) notes each waiting row `delay = 'next_turn'`; `drainQueue` sends it as the next message when the run ends. An announcement that could not be written is kept and retried on later polls and when the window closes. An agent that starts later in the same run (the Before publish fix-up prompt) still claims such a row itself; a Spark step never does. Each change is announced on the run as a `member_message` activity (`handed`, `unanswered`, `held`, `next_turn`, `delivered`). A user's Stop (`stopRun`) marks the run tree's `interrupting` rows and every `queued` row not handed to the agent `missed` (`missUnsentOnStop`, in one transaction with the cancel request; `settleRunMessages` locks the top run first, so the two never interleave; settlement also reads `cancel_requested_at` itself rather than trusting the worker's view, and a message that reaches a run the user has stopped, before or after its inbox closed, is `missed` too: `deferToNextTurn` marks it so instead of deferring it), and Spark stops a turn for a message only through `interruptForMessages`, which refuses once `cancel_requested_at` is set, so a Stop the user pressed always ends with every unreceived message `missed`. `claimMemberMessages` takes a share lock on the top run and claims nothing once cancel is requested with no `interrupting` row, so nothing is handed to the agent between Stop and the inbox closing. Settlement is fenced by the lease: `settleRunMessages` checks `holdsLease` first (lock order: job, top run, `member_messages`) and changes nothing for a worker that lost it; crash recovery settles what that worker held. The same rule holds where leftovers are dispatched: before `drainQueue` picks `urgentLeftovers`, `settleLeftoversOfStoppedRuns` decides every row still undecided on an ended, cancel-requested run of that chat (one bound after the run last looked): `missed` when no row of that run is `interrupting`, otherwise `delay = 'next_turn'` behind the interrupting message. Crash recovery (`markUnreadAfterCrash`) finds a handed row by the run that claimed it, so a child run that took its parent's message and died alone still marks it `missed`.
6. The turn watchdog (`apps/server/src/workflow/turn-watch.ts`) only records: after `TURN_QUIET_MS` (1 minute) with no agent event it logs one line and appends a `turn_watch` activity (state `prompt`, `parked` with its counts, or `steer`; `since`; `lastEventAt`), again every 5 minutes while the turn stays quiet or parked, and `quiet: false` when the agent is back or the turn ends (a clear that could not be written is retried on the next event or tick and once more at the end). The clock is the arrival of the agent's output at the provider, not Spark's handling of it, and its records are best-effort writes (`AppendOptions.bestEffort`, also used for `member_message` announcements) that never consume a pending failure of the reply's own text writes. `GET /api/quiet-turns` (Mac only) lists running turns whose newest record is quiet, for Settings → Health. It never stops or fails a run, and parking has no time limit. The watchdog also watches the agent's finished tool calls (`repeat-watch.ts` over the pure `tool-loops.ts`): it fingerprints each one (ACP kind, tidied target or title, sorted paths, done or failed), per lead or sub-agent, leaving out waits (`waits: true`, as in `subagent-progress.ts`) and commands that sleep before polling, and calls it repeating when the same fingerprint comes 3 times, or a cycle of 2 to 4 calls 3 times in a row, with no call in between that changed a file (that resets it). The first time in a stretch it steers the agent one `## Note from Spark` through the member inbox's sender (`MemberInbox.note`, no `member_messages` row, waits at most `STEER_ANSWER_TIMEOUT_MS`, logged when not taken); if it keeps repeating it appends a `tool_repeat` activity (`repeating`, `what`, `count`, `call`), shown on the working line as **Repeating · same command 5 times**, and `repeating: false` once a file changes, the agent makes a call that does not repeat, or the turn ends. Neither stops the run.
7. `sendNow` refuses to steer anything the user did not type: queue origins `assistant`, `voice`, `pages` and `chat` and Spark rules retries all wait for the chat to be free. The user's Send now on a queued message from another chat is refused with "A message from another chat starts when this chat is free."; Spark steers those itself at delivery.

8. One turn at a time. `POST /api/conversations/:id/messages` goes through `sendWhenFree` (`apps/server/src/workflow/send-turn.ts`): it locks the chat, and when a chat turn is active, or a queued or leftover message is due first, it adds the message to `chat_queue` and answers `202` with the queue (`outcome: 'queued'`) instead of `201` with a run. So a send that crosses the end of a turn never starts a second turn beside the one the queue started. A retried request with the same id finds the message wherever it is (sent, queued or handed to the agent) and changes nothing. `claimNextJob` holds the same rule for every other way a chat turn starts: it skips a chat turn while another of that chat is running or an earlier one is still queued, unless that one waits for a usage limit.

9. What a Stop pauses. A message in `chat_queue` when the user stops a turn is paused until its own **Send now**. While the stopped turn is the chat's last one this is read from the run (`cancel_requested_at`, no `interrupting` message, and not `after_stop_of` that run); when the next chat turn is created, `keepPausedByStop` (`apps/server/src/persistence/queue-pause.ts`) saves it as `chat_queue.paused_by_stop`, so a later turn that succeeds does not release it. The drain, the hand-over to a waiting turn and the plan answer skip paused messages; editing or moving one keeps it paused. `QueuedMessage.paused` tells the page, which keeps the reason in the strip and marks each paused message. A message from another chat is never paused this way, since the user cannot send it: it waits for the next turn that succeeds.

### The message-fate model

`apps/server/src/workflow/message-fate.ts` is a pure model of one `member_messages` row (no database, clock or network): `step(fate, event)` and `settle(fate)` for the end of a turn.

- **State**: status, handed, delay, urgency, kind (user or ask), acceptance evidence and its time, read, unanswered, stored, prompt failed, the stop kind (`none`, `user`, `spark`), lease held, run ended, and counts of sends.
- **Events**: `claimed`, `answered` (yes, no, later, overdue), `no_answer_in_time`, `stored`, `prompt_sent`, `prompt_failed`, `delivery_written`, `step_observed`, `deferred`, `user_stop`, `spark_interrupt`, `run_end`, `lease_lost`, `crash_recovery`, `recovery_cut_short`, `leftover_dispatch`, `ask_pass`, `user_resend`.
- **Invariants**, checked over random event orders by `message-fate.test.ts` (fast-check, fixed seed, a failure prints the shortest sequence): `delivered` only with acceptance evidence; after a user Stop nothing is claimed and nothing is sent on its own; a message a turn that was not stopped ends without goes next exactly once; an unknown outcome ends `missed` with `delay = 'unanswered'` and is never sent or requeued on its own, for the user's message and an ask; Spark's own interrupt is not a user Stop; a worker without the lease neither claims nor settles; `sent` never changes, `missed` changes only when the user sends it again, and `delivered` changes only to `missed` (unread) before its turn is settled.
- **What runs through it**: `member-inbox.ts` decides what a steering answer means with `answerAction` and which hand-overs are unknown at the end with `outcomeUnknown`, the same functions the model uses. The decisions made in SQL under the run lock (`settleRunMessages`, Stop's `missUnsentOnStop`, `settleLeftoversOfStoppedRuns`, `markUnreadAfterCrash`, `claimMemberMessages`, `deferToNextTurn`) stay in SQL; `apps/server/test/message-fate-conformance.db.test.ts` runs a table of row states through each and through the model and requires the same status, hand-over and delay.
- The lease fences claims and settlement only. A worker that lost it can still record an acceptance its agent really gave, at run end too, and release a row it holds; the model allows both.

Crash recovery (`markUnreadAfterCrash`) marks what the dead worker had handed over, or delivered with no agent step after, `missed` with `delay = 'unanswered'`, so an ask from another chat ends **No reply** instead of being queued again. A held message the agent took at the ceiling keeps `delay = 'held'` when its delivery is only saved at the end of the turn. Recovery that is cut short after ending the run cannot cause a second send: the leftover dispatch (`settleLeftoversOfStoppedRuns`) and a parent's settlement treat a row still handed to an ended or other run as unknown (`missed`, `unanswered`), and `deliverMemberMessages` only records delivery for the run the row was handed to. Each delivery pass first marks an ask as steered when its member message is `delivered` and the mark is missing (`markSteeredAsksDelivered`), so a failed mark never leaves the sender waiting. Notice writes (`handed`, `unanswered`) run beside the poll against a deadline taken when the request is sent; a late answer is acted on only after them. The `held` note is retried on the next 'later' until it is written.

### How a steered reply is identified

It is not a separate thing. In a solo turn the agent keeps writing the same assistant message; Spark records where the steer landed (`member_messages.delivered_text_offset`, `delivered_text_before`, `delivered_text_held`, migration `0216`) and the web places the user's steered bubble at that point (`apps/web/src/chat/steer/steer-model.ts`). The only separately stored "steer answer" is for crew turns, where a child run carries `answers: <message id>` (`SteerAnswer.tsx`). Nothing marks where the answer to a steer ends.

### Replies

A steered reply cannot be captured cleanly from the stream: after the offset the agent's text is its answer mixed with the rest of its work, and it ends only when the turn ends. So the reply is not read from the stream:

1. **Explicit reply.** A `replyTo` call is the reply, delivered at once (as a queued ask, like every ask). The turn an ask started tells its agent it may answer sooner with `replyTo`; an ask steered before 2026-12-20 ended with "Answer with spark_send_to_chat, replyTo <ask id>."
2. **Turn reply.** When the message started its own turn (the receiver was idle, or the message waited in the queue), the reply is that turn's final reply, taken when the run succeeds. 3. **Tail fallback** (asks steered before 2026-12-20 only). A steered ask whose turn ends without a `replyTo` call is settled from the text the turn wrote after the delivery offset, clipped, and ending "(Taken from its turn; that chat did not answer with replyTo.)". If that text is empty the ask ends **No reply**.

A task or a message is no longer steered, so rule 2 is the usual path and a busy receiver answers when its running turn has ended. The steer machinery (`markSteeredAsksDelivered`, `missedSteeredAsks`, `asksWithUnknownSteer`, the ask wrapper in the inbox) carries the reports and replies handed to a parked turn, which want no reply themselves, and rule 3 stays for asks that were steered before the upgrade.

### Delivery rules for a message from another chat

- Receiver idle: add to `chat_queue` with origin `chat` and drain; the message starts a turn (run source `chat`).
- Receiver mid-turn: the ask waits in `chat_queue` like any other kind and starts its own turn when the running one ends (`hand` in `deliver-ask.ts`; there is no `ALWAYS_QUEUED` list any more). Only text the user typed may steer: a reply or a message is an agent's text, and steering it would land inside, or cut short, the reply the running turn is still writing. Before 2026-12-20 a task, a message or a reply was inserted as a `member_messages` row (urgency `now`) whose id is the ask id, and such a row left from before the upgrade is still delivered as follows. The inbox steers it with a different wrapper: `## Message from the chat "<title>" (not from the user)`, the text marked as data, and the reply instruction when a reply is wanted. The ask is marked delivered (`steer`) only when the agent took the steer; until then its `member_messages` or `chat_queue` row is the hand-over record. Ask rows are left out of the conversation's `memberMessages`, so the web draws no user steer bubble for them.
- If the agent cannot take it now: the row goes to the front of the chat queue (`queueForLater`). If Spark cannot tell whether the agent took it (see step 5), the ask ends No reply with that reason and is not sent again. A message from another chat **never** takes the `interrupt` path; another chat cannot stop a turn by messaging it. Rows that belong to an ask skip `interrupt` and skip `missed` in `member-inbox.ts` (`threads/steered-ask.ts`): a steer the stopped turn never read goes back to the front of the queue and the ask returns to undelivered.
- Spark pause, an archived receiver and a stopped last turn hold a queued message exactly as they hold other queue items; the ask stays Waiting and the sender's line says why.
- The user can remove a queued message from another chat in the receiving chat's queue strip (not edit it); the ask then ends No reply. A removed message that wanted no reply keeps `state` null and gets `settled_at` and `no_reply_reason`, which is what stops redelivery.
- Every ask kind (task, message, reply, report, suggestion, wrap-up) is queued, never steered into a working agent: each starts its own turn once the receiver is free, with the one exception below.
- **Reports while parked** (since 2026-12-28). A camp conversation's agent that parked on its own background work used to sit beside a finished thread's report in its queue. `handQueueToWaitingTurn` (`apps/server/src/persistence/queue-handoff.ts`), the same hand-over that moves the user's queued messages to a waiting turn, now also moves queued asks of kind `report` or `reply` whose sender is one of the receiving chat's own threads (`threads.parent_conversation_id`), under the chat's row lock, when all of this holds: the run is `running` with no Stop asked (not `awaiting_approval`), its newest `subagents` activity says it waits (`waitingOn > 0`) and carries `background`, which the prompt loop writes only while it is parked on background work (so not while the agent works, not while it waits on a sub-agent inside its own prompt, and not during "Writing up results"), Spark is not paused, the chat is not archived, and no message the user typed is handed over in the same pass. `threadWordsToHand` picks them in queue order: it stops at the first row that is the user's own (any origin but `chat` and `workflow`), passes over a wrap-up, a suggestion, a task and other chats' messages, which stay queued, and keeps back a thread's report when an earlier row from that thread stays queued. The moved row is a `member_messages` row with the ask's id, as before the upgrade.
- The member inbox hands asks over apart from the user's messages, after them, with `SteerReceipt.parkedOnly`. The idle inbox takes such a message only while it is open, not holding (the agent is not working in the wait), `background.busy()` and no approval or question is open, and then sends it as a follow-up prompt; `deliveringWhenIdle` and `attachSteering` refuse it instead of sending `_session/steering`, so it can never be steered into a working agent, and there is no 2 minute ceiling for it. A refusal sends the row back to the front of the queue (`queueForLater`) and the inbox does not hand it over again in that turn. The prompt is `steeredAskPrompt`: `## Report from the chat "<title>" (not from the user)`, the text in its `chat-message` tag, the data and no-authority lines, and for a report the thread's line as Spark records it now (`reportedThreadLine`), since the note the turn started with listed the thread as open. Acceptance records the untrusted read and marks the ask `steer` with the run; the web then draws the report card in the turn at the delivery offset (`steeredAsks`, `SteeredAskLines`) and the row is gone from the queue strip. A turn that ends first starts the next turn from the row as a chat's message (`urgentLeftovers`); Stop sends an unread one back to the queue, where the stop holds it; after a crash a row with an unknown hand-over ends as unknown and is not sent again, as for every steered ask (the thread's status, its row and the wrap-up still say it finished).

### Ask states

Three stored states, for messages sent with `reply: true` and for tasks:

| State    | When                                                                                                                                                                                                                         |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Waiting  | From creation until a reply or an end.                                                                                                                                                                                       |
| Replied  | A reply was recorded (rules 1 to 3).                                                                                                                                                                                         |
| No reply | The receiving turn failed or was stopped, the queued message was removed, the receiver was deleted, a steered turn ended with nothing after the offset, or Spark could not tell whether a steered message reached the agent. |

A reply and a No reply notice are both `chat_asks` rows of kind `reply` with `reply_to` set; the notice's body is "No reply: <reason>" and the original ask's state tells them apart. Either is delivered to the sender by the same delivery rules: it waits in the queue while the sender is mid-turn, otherwise it starts a turn. Deleting a chat writes a "No reply: That chat was deleted." notice to each chat with a Waiting ask to it. Only asks of kind `message` are settled from their turn; a task is settled by its report. There is no waiting tool call and no deadline.

### The pass

`threads/delivery.ts` runs one pass in the API process, woken by `threads_changed`, run status changes and Spark pause: requeue missed steers, settle or report ended asks, refresh reports, stop turns left in settled threads, release Held threads, queue wrap-ups, deliver. `deliver-ask.ts` holds the hand-over itself, so `release.ts` → `start.ts` → `deliver-ask.ts` has no import cycle. An ask's id is the idempotency key at every step, so a restart mid-pass sends nothing twice.

## 7. Reports and the wrap-up

- The task is an ask from the camp conversation to the thread. Its answer is the **report**: a `chat_asks` row of kind `report` from the thread to its camp conversation, `reply_to` the task, with the structured report in `chat_asks.report`; the latest report is also on `threads.report`. The task ask ends `replied` for a succeeded turn and `no_reply` with the reason otherwise. A later message from the camp conversation with `reply: true` is reported the same way when it started its own turn in the thread; steered and answered with `replyTo`, or settled by the tail fallback, it stays a plain reply.
- Spark builds the report when the turn the task started ends. Fixed shape:
  - **Changed**: from the thread's reply, with any commit or push status the agent wrote in parentheses ("(uncommitted)", "(not pushed)") removed: the reply is written before the publish step commits, so its own words would contradict the record below. The task wrapper also asks the agent not to report commit or push state.
  - **Branch and pull request**: Spark's own record (branch, committed, pushed, pull request number, state and checks), never the agent's claim.
  - **Proof**: from the thread's reply, each check it ran against the task's `Done when` line (`ThreadReport.proof`, absent on reports written before 2026-12-17). Spark does not check it.
  - **Risks** and **Blockers**: from the thread's reply.
  - **Also said**: everything else the thread's reply says (`ThreadReport.said`), shown only when there is something.
  - Footer: "Written by the thread's agent, not checked by Spark".
- The task wrapper asks the thread's agent to call `spark_thread_result` (section 3) and, when that tool is not offered, for a `Result:` line (done, partial or blocked; a check or review that found problems is done), stored as `report.result`; a stated result wins over the Result line. `request_review` (tool only) makes the report's status Ready for review when it would otherwise be Done, and the row reads Ready for review (`reviewRequested` in `ThreadFacts`, from `reportAsksForReview` on `threads.report`) until its pull request is merged or closed.
- **Completion nudge** (`threads/result-nudge.ts`, called by the pass before `sendReport`): when a task turn succeeded with no Result line in its reply and no stated result, Spark starts one more turn in the thread chat with a fixed prompt (`RESULT_NUDGE`, "Written by Spark, not by the user", run source `chat`, so never the user's message) asking it to finish with its report, at most twice (`RESULT_NUDGES_MAX`). The same transaction sets `runs.spark_note` on the nudge turn, the only writer of that flag; the chat labels that turn **Note from Spark** from the flag (`run.sparkNote`), never from the body, and `storedMessage` strips the mark from every body another chat writes. Never after a failed, stopped or gone turn, and not while the thread chat is archived, Spark-paused, busy or has anything queued (then the report is built at once). The count is `chat_asks.result_nudges`, raised by compare-and-swap on the count and the task's current `run_id` in the same transaction that starts the nudge turn and moves the task's `run_id` to it, so a restart or two passes never send a nudge twice, and the task stays Waiting (Working for release and the wrap-up, `spark_thread_result` still offered) until the last turn ends. After nudges the report is built from the replies of every turn from the task turn to the last nudge turn, joined, so the task turn's own words are kept (an earlier section the later reply repeats moves to Also said). A stopped or failed nudge turn reports Needs you with that reason, like a task turn. A thread is blocked (`reportBlocked` in contracts `threads.ts`, read from `threads.report` in `THREAD_COLUMNS`) when its latest report says blocked, or, with no Result line (older reports, later turns the user typed), when Changed says nothing and Blockers names something. A blocked thread reads Needs you on every surface with the reason "It reported a blocker.", Home's Working set included (its finished-turn row says Needs you, not Done); the report's status says so too, while the ask still settles Replied.
- The task wrapper asks the thread's agent to end its reply with `Changed:`, `Proof:`, `Risks:` and `Blockers:` sections. Spark reads those sections; a missing one reads "None stated", and with none of them the reply's opening lines become Changed. A section ends at the next line that looks like a label (`Word:` at the start of a line, plain, bold or after a list bullet, or a Markdown heading), whatever the label is. One exception keeps a section's own list together: while a section whose label line had no text of its own holds only list items, an item that looks like a label (`- Parser: …`) stays in the section; `Changed:`, `Risks:` and `Blockers:` end it wherever they stand. Text before the first section, under any other label, and after the opening lines of a reply with no section goes to Also said, so nothing the agent wrote is dropped (sections are cut at 4,000 characters and Also said at 6,000).
- The report's status is the row's status at that moment: before building it Spark writes the turn's kept-changes record itself (`recordKeptChanges`, which the worker otherwise writes just after the run turns succeeded), so a turn that kept changes reports Ready for review, not Done.
- The branch, committed, pushed and pull request facts are refreshed when Spark commits a thread's kept changes for a stacked start (`refreshReportRecord`): on the row's latest report, on the report sent to the camp conversation, and in that report's text while it has not been handed to the camp conversation. The release step runs before delivery in the pass, so the camp conversation's agent is told "committed" in the usual case; a report already delivered keeps its text and its block is updated. The refresh reads the report, reads git and then writes, and the Start anyway route runs it outside the delivery pass, so both writes are compare-and-swap: `saveThreadReportRecord` and `rewriteReportAsk` apply only while the stored report still holds what was read, and a refresh that lost to a newer report reads again (three tries, then it leaves the newer report alone). A failed or stopped task turn sends a report with status Needs you and the reason.
- A turn the user typed in a thread, and a pull request follow-up round, update the thread's row (latest report, status) and the Threads tab. They do not start a turn in the camp conversation.
- A thread "has reported" when its row's latest report has no failure reason, so a failed task the user then finishes by typing in the thread releases what waited on it, without a turn in the camp conversation. A deleted or archived thread counts as reported, so nothing waits on it forever. The pure rules are in `packages/contracts/src/thread-progress.ts` (`threadProgress`, `canStart`, `planSettled`, `heldReason`).
- **Wrap-up:** when no thread of the camp conversation is Working and none can still start by itself (each has reported, failed or been stopped, or is Held behind one that failed or was stopped), Spark sends the camp conversation one wrap-up: every thread's status with Spark's own branch, commit, push and pull request record, and the order to merge stacked pull requests. It is a `chat_asks` row of kind `wrap_up` with no sender (`from.title` "Spark"). It runs as a read-only reply (`replyToWrapUp` in `threads/wrap-up-turn.ts`: a Do turn becomes an Ask turn), starts no build and no publish step, and authorises no push or pull request at any level or in any mode. A thread is Working for this and for release (`waiting` in `persistence/thread-plans.ts`) while a reply-requesting ask from its camp conversation is waiting, while it has a turn that is queued, running or awaiting approval, or while its last turn succeeded and a queued message or an undelivered ask to it will still start one; a message queued behind a failed or stopped turn does not count, so nothing waits on it forever. It is written once per settled set (`threads.wrapped_up_at`); adding pieces later, or Start anyway on a Held one, allows one more. When the set not yet wrapped up is a single thread and its report was sent to this same camp conversation, Spark marks it wrapped up and writes no message, since the report already says it all; a single thread that ended with no report (archived first) still gets one, and so does the chat continued from the one its report went to.

### Settling a thread

`threads/settle.ts` and `persistence/thread-settle.ts`. `settled_at`, `settled_by`, `settle_reason` and `settle_approval_id` (migration `0377`) on the thread's row make it read Done whatever its last turn did.

- One transaction under the chat's row lock ends the thread's task and the parent's open asks to it (the task too when the thread has moved to a continued chat; reason "The thread was settled."), takes its queued messages out, marks the thread settled and wrapped up, and returns the active turns. Then Spark stops each turn through `stopRun` (and the Terminal runtime for a Terminal session), ends an open check and writes the audit entry. The delivery pass repeats the stop for a turn a restart left behind.
- **Working:** its turn is stopped and no report is sent, also not after Reopen; the row still shows its state. **Held:** it never starts. **Needs you:** a turn waiting on an approval is stopped too, and the Settle hint says so. **Ready for review, Done:** only the mark changes. The branch, files and pull request are never touched.
- **Threads waiting on it** count it as reported once its turn has ended, so they can start.
- **Messages:** `spark_send_to_chat` refuses a settled thread. In the hand-over, an ask from its parent ends quietly and one from another chat ends No reply.
- **Reopen** clears the four columns, and counts the thread in the wrap-up again when settling had taken it out and another thread is still open. So does a message the user sends, queues or steers there, and any other turn started through `sendInTransaction`, so Done never hides running work. A pull request follow-up round and an agent cycle never start in a settled thread: new feedback waits, and the pull request row says so, until the thread is reopened.
- A user may settle any thread. An agent may settle its parent chat's own thread only when it is Ready for review or Done and owes no report.

### Checking a thread before its report

`settleOrReport` in `threads/delivery.ts` runs the completion nudge, then `checkBeforeReport` (`threads/checks/run.ts`), then `sendReport`. The check is a pure step (`threads/checks/step.ts`: plan, wait, fix, confirm or report) over the task's `thread_checks` rounds, so a repeated pass is a no-op while a round runs. A check round is a hidden `crew` chat with a copy on `spark/thread-check-<chat>` at the turn's end snapshot, sent as an Ask-mode run flagged `route.spark.review`; `settleEndedRounds` reads the reply (`Verdict:` line and `[Severity]` findings), sums its usage and removes the chat. Critical and High findings go back to the thread as one Spark note, moving the task ask to the fix run the way the nudge does, so `refreshReports` never overwrites it and the report joins both replies. The report's optional `check` part and footer say what was found; see `THREAD_CHECKS_PLAN.md` for the design.

## 8. Landing: stacked threads

The stacked-branch rules outposts had are kept, keyed on `threads.stacked_on`:

- A stacked thread's worktree branches from the thread it is stacked on (`stackParentOf` in `orchestration/chat-place.ts`), and its pull request targets that branch while that pull request is open, otherwise the default branch (`prBase`).
- It pushes only its own branch, never force pushes, updates by merge, and is refused a push by `spark_push` and by a gated `git push` while its parent branch is not on the remote (`approvals/publish-policy.ts`, `approvals/stacked-push.ts`, `ship/agent-push.ts`); in a mode the gate cannot see the push is flagged, never stopped (`observations/stacked-push-watch.ts`).
- Every piece that waits (`stackedOn` or a non-empty `startsAfter`) starts Held. A stacked thread stays Held until the one it is stacked on has reported. At Automatic, Spark first commits that thread's kept changes on its own `spark/*` branch (a local commit like Ship → Commit, never pushed); if the commit cannot be made the stacked thread stays Held (`stacked-parent-work.ts`). After the commit that thread's report record is refreshed (section 7).
- `startsAfter` alone is order only. A Held thread starts when everything it waits on has reported. When something it waits on failed or was stopped it stays Held and says so ("Held: “X” did not finish. Start anyway starts it."; one that only waits reads "Waits for “X”."); **Start anyway** on the thread row starts it; for a stacked one the route first makes the same local commit as the release step and answers 409, leaving it Held, when that commit cannot be made. `startHeldThread` in `threads/start.ts` is the one way a Held thread starts, for the release step and for the route. An archived Held thread is never started by Spark.
- Stack warnings on the thread row (parent not pushed, behind parent, base merged, base mismatch) are not built (section 14).

## 9. Status

One pure function in `packages/contracts/src/thread-status.ts` maps a thread to one word, first match wins:

| Status           | When                                                                                                                                                                                  |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Held             | Not started yet.                                                                                                                                                                      |
| Needs you        | A card or question is waiting in it, its last turn failed or was stopped, or its report says it is blocked.                                                                           |
| Working          | A turn is running, queued or sleeping, or its task is queued.                                                                                                                         |
| Ready for review | Its last turn succeeded and it has an open pull request, kept changes not yet merged, or its report asked for review (`request_review`) and its pull request is not merged or closed. |
| Done             | Its pull request is merged or closed, or it finished with nothing to review, or it is archived.                                                                                       |

The order `threadStatus` checks is Held, Needs you, Working, archived (Done), blocked (Needs you), Ready for review, Done: an archived thread with an open pull request or kept changes reads Done, and an archived one whose last turn failed still reads Needs you.

A turn the user stopped (Esc or Stop) reads Needs you on every surface that uses this vocabulary (the Camps panel, the Lookout, the Threads tab, the camp roll-up), and Home's Today list says **Needs you · Stopped** for it: the job was left unfinished, so it is never Done.

Chats that are not threads keep the ordinary sidebar row states. Thread approvals, questions, finished and failed turns are ordinary attention items; no new attention kind is added.

## 10. Data model

Migration `0268_threads.sql`, with `chat_asks.report` from `0269_chat_ask_report.sql`:

```sql
CREATE TABLE threads (
  conversation_id uuid PRIMARY KEY REFERENCES conversations (id) ON DELETE CASCADE,
  parent_conversation_id uuid REFERENCES conversations (id) ON DELETE SET NULL,
  parent_title text NOT NULL,
  position integer NOT NULL,
  task text NOT NULL,
  stacked_on uuid REFERENCES conversations (id) ON DELETE SET NULL,
  starts_after uuid[] NOT NULL DEFAULT '{}',
  started_at timestamptz,
  started_with jsonb NOT NULL,
  approval_id uuid REFERENCES approvals (id) ON DELETE SET NULL,
  task_ask_id uuid,
  report jsonb,
  reported_at timestamptz,
  wrapped_up_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT threads_not_own_parent CHECK (parent_conversation_id <> conversation_id),
  CONSTRAINT threads_not_own_stack CHECK (stacked_on <> conversation_id)
);
CREATE INDEX threads_parent ON threads (parent_conversation_id, position);

CREATE TABLE chat_asks (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('task', 'message', 'reply', 'report', 'wrap_up')),
  from_conversation_id uuid REFERENCES conversations (id) ON DELETE SET NULL,
  from_run_id uuid REFERENCES runs (id) ON DELETE SET NULL,
  from_title text NOT NULL,
  to_conversation_id uuid NOT NULL REFERENCES conversations (id) ON DELETE CASCADE,
  body text NOT NULL,
  reply_to uuid REFERENCES chat_asks (id) ON DELETE SET NULL,
  state text CHECK (state IN ('waiting', 'replied', 'no_reply')),
  delivered_as text CHECK (delivered_as IN ('turn', 'steer')),
  run_id uuid REFERENCES runs (id) ON DELETE SET NULL,
  no_reply_reason text,
  report jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  settled_at timestamptz
);
CREATE INDEX chat_asks_to ON chat_asks (to_conversation_id, created_at);
CREATE INDEX chat_asks_from ON chat_asks (from_conversation_id, created_at);
CREATE INDEX chat_asks_undelivered ON chat_asks (created_at) WHERE delivered_as IS NULL;
CREATE INDEX chat_asks_waiting ON chat_asks (run_id) WHERE state = 'waiting';
```

`0268` also adds `'chat'` to `chat_queue_origin_check` and `runs_source_check`.

`0373_thread_results.sql` adds `chat_asks.stated_result jsonb` (what `spark_thread_result` recorded) and `chat_asks.result_nudges smallint NOT NULL DEFAULT 0` (the completion nudge count). Neither is in `chatAskSchema`; the server reads them by ask id.

`0375_spark_notes.sql` adds `runs.spark_note boolean NOT NULL DEFAULT false`, set only by the completion nudge.

Notes:

- `threads` holds the link, the plan (stack, order, held) and the latest report, so no column is added to `conversations` and no chat write path changes. `started_at IS NULL` is Held. The one-level rule is enforced in code under a lock on the parent row: a chat with a `threads` row cannot be a `parent_conversation_id`.
- `parent_title` is written at the start and refreshed by the user's delete path (`leaveDeletedParent`, called from `persistence/conversation-actions.ts`) just before the parent row goes, so "was part of <name>" survives the `SET NULL`. The same statement clears `approval_id`: the plan's approval belongs to a run of the camp conversation and goes with it, and a row updated earlier in the transaction has every foreign key checked again when the cascade sets its parent to null, before the approval's own `SET NULL` has run. Without that the delete failed with `threads_approval_id_fkey`.
- `starts_after` is an array without foreign keys; an id that no longer exists counts as reported.
- An ask's id is reused as the `chat_queue.id`, the `member_messages.id` and the `messages.id` of the turn it starts. That is how the queue, the inbox and the run find their ask without extra columns, and it makes delivery idempotent (`ON CONFLICT (id) DO NOTHING`).
- `state` is null for a message that wants no reply. `from_conversation_id` is null for a wrap-up (Spark wrote it) and after the sender is deleted; `from_title` keeps the name for the line.
- There is no plan table: a waiting plan lives in its approval card's payload, and a started plan is its `threads` rows.
- A camp conversation's summary carries `threadCount`; a thread with no message yet (Held) is listed and is never pruned as an empty chat.
- A camp conversation is not auto-archived while one of its threads is Held, working or has a message waiting, and a Held thread is not auto-archived (`persistence/inactive-chats.ts`).

Migration `0270_drop_outposts.sql` removed outposts:

- `UPDATE runs SET source = 'chat'` for outpost runs whose post was not typed by the user, and `'queue'` for those whose post was (`outpost_posts.from_user`), then recreate `runs_source_check` without `'outpost'`.
- Delete `chat_queue` rows with `outpost_post_id`, then drop `chat_queue.outpost_post_id` and its index.
- Drop `outpost_story_tasks`, `outpost_drafts`, `outpost_posts`, `outpost_members`, `outposts`.
- Delete the `start_outpost` approval cards and Ask Spark's `post_outpost` cards, answered ones included, with their attention marks: the contracts no longer parse their payloads.
- Drop the outpost triggers on `runs` and `pr_watches` and the outpost functions.
- Former member chats keep their messages, worktrees, branches and pull requests. Their old request turns render as "From another chat · not your message" (`fromChat: 'another chat'`: source `chat` with no ask), and the agent's history labels such a message "Earlier message from another chat". Outpost threads, notes, pins, instructions and drafts went with the tables.

Stored leftovers that stay: `ACTIVITY_SNAPSHOT` run events of type `outpost_draft` stay in the event log, and `spark/outpost_request` and `spark/start_outpost` entries stay in the audit. The audit is a record of what happened and is not rewritten; nothing reads the old events. The MCP server name `spark_outpost` in stored transcripts (`FALLBACK_NAME` in `agents/acp/spark-tools.ts`, `isSparkServer` in `tool-steps.ts`) is the product's name, not the feature, and stays.

## 11. Code shape

`apps/server/src/threads/`:

| Module                                                                        | Does                                                                                                        |
| ----------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `plan.ts`, `plan-facts.ts`                                                    | Validate a `spark_threads` call (pure) and read the facts it needs                                          |
| `start.ts`                                                                    | Create the chats, copy settings, write rows, deliver or hold tasks; `startHeldThread`                       |
| `mode-cap.ts`, `proposed-mode.ts`, `chat-posture.ts`                          | Mode cap wording and mode lookup                                                                            |
| `stack-base.ts`, `stack-git.ts`, `stack-publish.ts`, `stacked-parent-work.ts` | Stack base, remote check, pull request base, the local commit before a stacked start                        |
| `asks.ts`                                                                     | Create and settle asks, the send rules of section 3, the ask audit                                          |
| `delivery.ts`, `deliver-ask.ts`, `steered-ask.ts`                             | The pass, the hand-over (queue), the inbox rules for an ask handed to a parked turn                         |
| `report.ts`, `report-facts.ts`, `reports.ts`                                  | Build the fixed-shape report (pure), read Spark's branch and pull request record, write and refresh reports |
| `release.ts`                                                                  | Start a Held thread when what it waits on has reported                                                      |
| `settle.ts`                                                                   | Settle and reopen, the stop that follows, their audit                                                       |
| `wrap-up.ts`, `wrap-ups.ts`, `wrap-up-turn.ts`                                | Wrap-up text (pure), queueing it once, its read-only turn                                                   |
| `message-prompt.ts`                                                           | Wrappers for a task, a message, a reply, a report and a wrap-up                                             |
| `availability.ts`                                                             | The `threads`, `chat_messages` and `thread_stop` needs                                                      |
| `user-asked.ts`                                                               | `userText`, `isWrapUp`                                                                                      |

Elsewhere on the server: `spark-mcp/tools/threads-tool.ts`, `tools/ask-spark-tools.ts` (`spark_send_to_chat`, `spark_stop_chat`), `spark-mcp/actions/threads-perform.ts`, `persistence/threads.ts`, `persistence/chat-asks.ts`, `api/thread-routes.ts`.

Contracts (`packages/contracts/src/`): `threads.ts` (pieces, `ThreadRow`, asks, reports, the line texts), `thread-status.ts`, `thread-progress.ts`, `thread-stack.ts`, `thread-mode-cap.ts`, and the action schemas in `start-threads-action.ts`, `send-to-chat-action.ts` and `chat-ref.ts`. The action schemas are separate modules because `spark-actions.ts` importing `threads.ts` closes an import cycle (`approvals` → `spark-actions` → `threads` → `thread-status` → `runs` → … → `setup` → `approvals`); `threads.ts` must stay out of `spark-actions.ts`. The app event is `threads_changed`.

Web: `apps/web/src/conversations/` (`camp-groups.ts`, `CampRows.tsx`, `thread-tree.ts`, `deleted-chat-cache.ts`, `ParentMark.tsx`, `ThreadStatusWord.tsx`), `apps/web/src/chat/threads/` (`StartedLine.tsx`, `ChatTurnStart.tsx`, `TaskCard.tsx`, `ReportBlock.tsx`, `AskLines.tsx`, `ask-lines.ts`), `apps/web/src/chat/approvals/ThreadsPlanFacts.tsx` and `apps/web/src/tasks/` (`ThreadsPane.tsx`, `threads-pane.ts`, `use-threads.ts`; query key `['threads', parentId]`, refreshed whenever the chat list is). Lines are drawn from `detail.asks` by run: the sender's line for a `message` ask whose `fromRunId` is in the turn, the receiver's line for an ask steered into the turn. A steered ask carries `steeredAt` (the delivery time and the reply anchor of its `member_messages` row), and a solo turn draws its line or Report block where the reply stood when it arrived (`asks` in `chat/rows/turn-rows.ts`), not at the end of the turn; crew turns keep it at the end. A Report block is folded to its header unless its status is Needs you. The queue strip offers no Send now for a message from another chat, since the server refuses it.

Delivery runs in the API process (`api/main.ts`); the worker needs only `stackGit` in its Spark tool deps. A2A is not used: nothing here needs an agent protocol between two chats in one process, so `@a2a-js/sdk` is removed. Should chats on different machines ever talk, that is the time to add a protocol.

### Routes

| Route                                                                | Use                               | Paired device                                                                   |
| -------------------------------------------------------------------- | --------------------------------- | ------------------------------------------------------------------------------- |
| `GET /api/conversations/:id/threads`                                 | Thread rows for the Threads tab   | Allowed with reading chats                                                      |
| `POST /api/conversations/:id/threads/:threadChatId/start`            | Start anyway                      | Allowed with sending messages (the rule of `POST /api/conversations/:id/queue`) |
| `POST /api/conversations/:id/thread-suggestions/:suggestionId/start` | Start thread on a suggestion      | Same rule as Start anyway                                                       |
| `POST /api/threads/:id/settle`                                       | Settle (the thread's own chat id) | Same rule as Start anyway                                                       |
| `POST /api/threads/:id/reopen`                                       | Reopen                            | Same rule as Start anyway                                                       |

`PUT /api/projects/:id/camp-leader` sets or clears a camp's leader and is `never` for a paired device.

Everything else rides existing routes: the conversation list and detail carry `parent`, `formerParent`, `thread`, `threadCount`, `asks` and `threadStarts`; the plan card is answered through the approvals route; the queue routes remove a queued message. Each route has its line in `apps/server/src/remote/route-rules.ts`.

## 12. What was removed

- Outposts: `apps/server/src/outposts/`, `apps/server/src/a2a/`, the outpost routes, tables, tools (`spark_outpost`, `spark_outpost_ask`, `spark_outpost_note`, `spark_outpost_draft`, `spark_outpost_start`, Ask Spark's `spark_post_outpost`), `apps/web/src/outposts/`, `apps/web/src/chat/outpost/`, the outpost page, handles, notes, pins, instructions, drafts and the library tab, the browser specs and the five guide pages.
- A2A: `@a2a-js/sdk`, the two `/api/a2a/` routes and their contract tests. `PROTOCOL_ALIGNMENT.md` no longer claims A2A support.
- Rules that only outposts had: a request the user typed in an outpost counting as the user's message (the user now types in the chat itself), Spark pause letting such a request through, a queued message starting after a stopped turn because it was posted later, and the standing assigned-work fact on every turn of a story's thread (a thread gets the note on its task turn only).
- Not the feature, and kept: the product name in every spelling ("Outpost's safety rules" in the trust cards, the `codex-outpost` blob seed), the MCP server name `spark_outpost`, database names, old migrations, `releases/` and the historical changelog line.

## 13. Decisions

Taken in planning and while building, in the order they came up. "Owner" marks a decision the owner made; the rest were taken by the builder and are open to change.

### Behaviour

1. **Only the camp conversation's agent starts threads, one level, no caps** (owner, revised Dec 11, 2026). No menu item, no manual add, no adopting an existing chat. Any other chat, in a camp or not, does its work itself with provider sub-agents.
2. **`spark_threads` is offered only to a camp conversation** (`projects.camp_conversation_id`), so no other chat pays for the tool. The camp conversation is made, pinned and linked to its camp the first time it is opened (`POST /api/projects/:id/camp-conversation`, one per camp under a row lock), reopened and pinned again if it was archived, never pruned as empty, and made again after it is deleted (`ON DELETE SET NULL`).
3. **`startsAfter` is a list**; `stackedOn` is one thread and implies waiting for it. Every piece that waits starts Held.
4. **"Done" for releasing a Held thread means "has reported"**, not "pull request merged": a stacked thread must be able to start while the pull request it builds on is still open.
5. **"Has reported" is read from the thread's row** (a report with no failure reason), so a failed task the user finishes by typing in the thread releases what waited on it without a turn in the camp conversation.
6. **A Held thread stops waiting for one that was deleted or archived.** The design was silent on archived; an archived thread counts as reported whatever its last turn did, and an archived Held thread is never started by Spark.
7. **A piece that fails to start takes the piece stacked on it with it**; a `startsAfter` on a piece that did not start is dropped.
8. **Reports start a camp conversation turn only for the task (or a later ask from the camp conversation that started its own turn).** Turns the user typed in a thread and follow-up rounds update the row silently, so chatting in a thread does not keep waking the camp conversation.
9. **Risks and Blockers come from labelled sections of the thread's reply**; branch and pull request come from Spark's record. Missing sections read "None stated".
10. **A task always ends in a report**: `replyTo` on a task is refused.
11. **Steered replies are not read from the stream.** The reply is an explicit `replyTo` call, else the reply of the turn the message started, else the text after the steer's offset when the turn ends, else No reply.
12. **A message from another chat never stops a turn.** The user's own steer may stop the turn and resend; a chat's message goes to the queue instead.
13. **The user's Send now on a queued message from another chat is refused**, as it is for Ask Spark's messages; Spark steers those itself at delivery.
14. **Sending between a thread and its camp conversation:** camp conversation → thread follows the mode; in a turn the camp conversation's message started, the thread may message the camp conversation (the same-chat rule); in a turn the user typed in the thread, messaging the camp conversation is "any other chat" and needs the user's words or a card.
15. **"Any chat → any other chat" shows a card in every mode** when the user's message did not ask and name the chat, Bypass permissions and Full access included, as Ask Spark's card answers do.
16. **"No chains" exempts a camp conversation messaging its own threads** (owner). In a turn a thread's report or reply started, the camp conversation may `spark_send_to_chat` any of its own threads and `spark_stop_chat` them, following its mode. It may also start new threads there (owner, D4), with the plan card following its mode as in any of its turns; the report is never the user's message. It still may not message any other chat. A camp conversation and its threads can therefore exchange messages for as long as their agents keep going, with no cap; the user stops it with Stop.
17. **The plan card edits model and effort only.** Mode is not editable there; the user raises a mode in the thread.
18. **A proposed mode above the camp conversation's refuses the whole call**; an inherited mode is mapped down for another agent.
19. **One run source, `chat`**, for every turn started by a task, message, reply, report or wrap-up. It counts wherever `assistant` and `workflow` count as not the user's.
20. **Every chat in a camp is a thread for display and shows a five-word status** (D2, Camps Phase 3), while only threads the camp conversation started report to it. The camp conversation and chats with no camp keep the ordinary sidebar states.
21. **A failed or stopped turn reads Needs you** with the reason.
22. **An archived thread reads Done before Ready for review** (found while building, owner to confirm): one with an open pull request or kept changes reads Done; one whose last turn failed still reads Needs you.
23. **A camp conversation is not auto-archived** while a thread is Held, working or has a message waiting; a Held thread is not auto-archived.
24. **A receiver deleted while an ask waits** gives the sender a "No reply: That chat was deleted." notice.
25. **The wrap-up is always queued, never steered**, and Start anyway after a wrap-up allows one more. It covers one batch: the threads not yet wrapped up, once they have all reported or are held behind one that can't finish (`queueWrapUps`), so a long-lived camp conversation is not retold about threads it already heard about.
26. **The split guidance is a fact of the chat, not of the turn**, so the session prompt stays the same across turns. `spark_threads` itself is offered to the camp conversation's own turns and to a turn a report or reply from one of its own threads started; it is not offered to any other turn another chat's message started, so such a turn reopens the session. Each turn's note from Spark lists the chat's open threads (title, id, status, and whether the user started it from a suggestion) so the agent messages one instead of starting a duplicate; `spark_chat` lists open threads and those done in the last 7 days; the live state kept across a compaction has one line per open thread; and a fresh chat continued from the camp conversation takes the camp link, the pin and the open threads (with their undelivered reports).
27. **Steering text the user did not type is new.** The steered text sits inside a turn the user started, so the backend's "the user's message asks for it" checks still read the turn's first message; the wrapper labels the text as another chat's and it sets the send flag.

### Suggested threads

**Suggested threads** (Camps Phase 2, Dec 11, 2026). A thread can't start threads; its report has a **Suggested threads** part (at most 5 pieces, title 100 and line 300 characters, parsed in `report.ts` beside Risks and Blockers and kept in `chat_asks.report.suggested`). Each piece is a `thread_suggestions` row (migration `0339`) keyed to the ask that carried it, never to `threads.report`, which later turns overwrite. The row fixes the thread's conversation id when it is made, so every start path (the user's **Start thread**, the camp conversation's `spark_threads` with `suggestion`, a plan card approved after a click) makes the same chat: a compare-and-swap claim (`claimed_at`, stale after 2 minutes) lets one start run at a time, and `isThreadOf` turns a retry after a crash into "already" and marks the row started. No row lock is held while a thread starts, since `startThreads` works on the pool and may wait on a card. A started piece stays started even after its thread is deleted, and a piece still starts after the thread that suggested it is deleted. A piece that names no agent, model or effort starts on those of the chat that suggested it, when that chat's agent can still start threads (a model or effort the agent no longer offers is left to the camp conversation's); once that chat is gone, or for an agent that can't, it takes the camp conversation's, as any piece does (`suggester-choice.ts`, used by **Start thread** and by `spark_threads` with `suggestion`).

**A chat the user started in a camp suggests through a new ask kind, `suggestion`** (D3). Spark adds the Suggested threads instruction to the split guidance of a chat whose first project is a camp, that is not the camp conversation and not a thread that reports to a camp conversation. Like the split guidance (26) it is a fact of the chat, in the session instructions and not a turn note, since every chat in a project is in a camp and a per-turn note would add Spark's context block to every typed turn. The delivery pass reads succeeded top-level turns of such chats from the last day (never before migration `0339`) and sends one `suggestion` ask per turn to the camp conversation, opening it when the camp has none (unique on `from_run_id`). A turn a `suggestion` ask starts counts as coordinating, like an own thread's report: it may start threads and message only the sender and its own threads. Widening `message` instead would undo "no chains". Turns typed later in a thread that reports to a camp conversation suggest nothing: they report to no one.

**A piece the user started is named to the camp conversation** (Camps Phase 2 follow-up). For a thread made by **Start thread** (`started_by = 'user'` in `thread_suggestions`), its line in the turn note's open threads ends with "the user started it from a suggestion; do not suggest or start it again", and its report carries Spark's line "Started by: the user, from a suggestion; do not suggest or start it again" after the branch record, since a finished thread is no longer in the open threads. The agent then neither proposes it nor starts a duplicate under a new title. Reusing the suggestion id was already refused (`suggestionThreadIds`). It is Spark's own note, never a user message, and grants nothing; `spark_threads` text is unchanged.

### Data and migration

28. **The link lives in a `threads` table, not in a `conversations` column**, so no chat write path changes and deleting a thread cleans up by cascade.
29. **No plan table.** A waiting plan is its approval card's payload; a started plan is its rows. The wrap-up's once-only mark is `threads.wrapped_up_at`.
30. **A report is a `chat_asks` row of kind `report`** with the structured report in `chat_asks.report` (migration `0269`); a reply and a No reply notice are both rows of kind `reply`.
31. **Outposts are deleted with no deprecation** (owner). Former member chats stay as plain chats; old request turns stay in transcripts and read "From another chat · not your message". Old `outpost` runs are remapped to `chat`, or to `queue` when the user typed the request in the outpost.
32. **`0270_drop_outposts.sql` deletes every `start_outpost` and Ask Spark `post_outpost` approval card, answered ones included**, with their attention marks. Expiring only the pending ones would leave payloads the contracts no longer parse, and one such card fails the whole chat's detail in the web app. It also drops the four outpost triggers and five functions before the tables, since they would fail every run insert afterwards.
33. **Stored `outpost_draft` run events and `spark/outpost_request` audit entries stay.** The audit is a record and is not rewritten.
34. **A2A is removed, not kept dormant** (`@a2a-js/sdk` leaves `package.json`), per `AGENTS.md`'s rule against wrapping internals in a protocol without a current need.
35. **Deletion order was web, then server**, so typecheck held at each step.

### UI

36. **The tab is named Threads** (owner). The Work panel's **Plan** tab (the agent's agreed plan) keeps its name; contract names follow (`ThreadRow`).
37. **A camp conversation with no task of its own** shows the rows under a **Threads** heading, since the tab strip belongs to a task.
38. **Empty groups are not shown** in the tab.
39. **A thread has no sidebar row while its parent chat is listed** (owner, December 21, 2026, replacing the indented rows): it lives in the conversation that started it. A thread whose parent is deleted, archived or not loaded, and one the user pinned, keeps its row.
40. **An exchange is one ask that is not a reply**; two or more with one chat in a turn collapse. Tasks, reports and replies a chat sent get no line of their own in that chat.

### Docs and tools

41. **The guide has three pages**: `threads.md` (concept), `split-into-threads.md` (how-to) and `thread-reports.md`, because each is at its word cap; `stacked-pull-requests.md` is rewritten for threads.
42. **Tool budget:** the plain-chat cap in `spark-tool-budget.test.ts` rose from 27,000 to 27,800 characters for `spark_send_to_chat`, and the instructions cap fell from 1,800 to 1,650 (section 3, Tool sizes).
43. **The delegation line keeps the word "lead"** for an agent leading its own provider sub-agents; it never meant an outpost's lead chat. The assigned-work line for a task turn says "the chat that assigned it".

### After the first real end-to-end run

44. **A report keeps the thread's whole reply**: three labelled sections and an Also said part for the rest.
45. **A report's status is taken after the turn's kept record is written**, and its branch record is refreshed when Spark commits for a stacked start.
46. **The send check has its own reading of "wait"**: "…and wait for its reply" is not a hold-back for `spark_send_to_chat`; Ask Spark's card answers keep the stricter list.
47. **A camp conversation's delete clears its threads' link to the plan card** instead of changing the foreign key, which was already `ON DELETE SET NULL` (section 10).

### After review of the fixes

48. **A thread started from a chat with no model chosen is pinned to the agent's default at the start** (section 4), so a Held thread runs with the model its row showed. The alternative, recording the model at release, would let the row change under the user. The pin applies only when the agent names a real model as its default; an agent whose default is its own Default option (Claude) is left on Default, stored as no model, and the row shows "Default · <the model it ran on>".
49. **The record refresh never overwrites a newer report**: its writes are compare-and-swap with a bounded retry (section 7), not a row lock held across the git read.
50. **A bulleted or bold label the parser does not know ends a section**, except inside a section's own list (section 7).
51. **The web rewrites its cached lists when a camp conversation's delete finishes** (section 2) instead of waiting for the refetch.

## 14. Not built

- A user entry point for starting, adding or adopting threads.
- Nesting deeper than one level, and a thread with two camp conversations.
- One combined pull request, and any merge by Spark.
- A needs-you queue above the camp conversation's message box.
- Stack warnings on a thread row (parent not pushed, behind parent, base merged, base mismatch): `ThreadRow` carries no stack facts and they need git reads per row. The push refusal and the observed-rail flag still hold.
- Messages to or from Terminal sessions; `@all`; notes that start nothing; pinned notes; shared instructions; a library tab.
- A blocking "ask and wait" tool call. Replies arrive as a later turn or a steer.
- A cost roll-up across threads, and a combined Agent TV stage.
- Any agent protocol between chats (A2A is removed).
- Not covered by a check: the browser specs seed rows and cards against the real server, and no spec drives a fake-provider split end to end (the db tests `threads-e2e.db.test.ts` and `chat-asks-e2e.db.test.ts` do). A split by a real Claude chat is not a CI check.

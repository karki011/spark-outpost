# Camps and threads: plan

Status: complete. Every phase is built (Dec 12, 2026); decisions settled by the owner, Dec 11, 2026. Mock: `docs/design/mocks/camp-threads-app-mock.html`.

## What changes for the user

- **Project becomes Camp** in every user-facing string. Code, tables and routes keep `project`.
- **Each camp has one Camp conversation**, pinned at the top of the camp. It is the lead agent that splits work.
- **Sub-chat becomes Thread, and the sub-chat concept is removed everywhere**: user-facing words, guide, Spark tool names, prompts, contracts, code identifiers and tables (Phase 0). Only the camp conversation starts threads, one level, each with its own worktree, `spark/*` branch and pull request, exactly as sub-chats do today.
- **A thread that finds a separate piece suggests a thread** in its report. The camp conversation decides.
- **A chat with no camp uses helpers only.** When work splits into pieces that ship separately, the agent offers **Move to a camp**. If the camp has no camp conversation yet, the moved chat becomes it, so the user stays in the same chat.
- **You always start with a normal chat.** Threads appear only when work splits into pieces that ship separately. Three paths:
  1. A chat with no camp offers **Move to a camp** (above).
  2. The camp conversation splits by itself.
  3. A thread you started with **New thread** can't start threads. It suggests them; the camp conversation starts them (D4), and your thread shows "Camp conversation started N threads from this suggestion".
- **All threads** lists every open thread in every camp, grouped by status.
- Helpers (provider sub-agents inside a turn) stay the default for work that doesn't ship on its own branch. Unchanged: `delegation-policy.ts:62`.

Unchanged: authority (a task, report or suggestion is never the user's message), the mode cap, stacking, Held, reports, the gate, publish rules, connectors and tools a thread gets. A thread can still push and open its pull request from its own level or mode.

## Owner decisions (Dec 11, 2026)

| #   | Question                                                            | Decision                                                                                                                                                                                     |
| --- | ------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | Name                                                                | **Camp** (no collisions in app, guide or packages)                                                                                                                                           |
| D2  | Is every chat in a camp a thread?                                   | Yes for display: every chat in a camp shows as a thread with the five status words. Only threads the camp conversation started report back to it. Changes decision 20 in `SUB_CHATS.md`      |
| D3  | Can the user start a thread?                                        | Yes: **New thread** in a camp is an ordinary chat in that camp. It has no parent and reports to no one. Owner decision 1 (only the agent starts sub-chats) still holds for reporting threads |
| D4  | Can the camp conversation start threads in a turn a report started? | Yes, for its own threads' reports only. Today `NOT_FROM_ANOTHER_CHAT` refuses it. The plan card follows the camp conversation's mode, as now                                                 |
| D5  | Multi-project chats (up to 8)                                       | The camp is the chat's first project, as the sidebar already does (`sidebar-groups.ts:68`)                                                                                                   |
| D6  | Camp instructions and notes                                         | Not now. The repo's own instruction files cover it; revisit after use                                                                                                                        |
| D7  | Where All threads lives                                             | Both: a **Threads** rail item beside **Camps** (which replaces **Chats**) and an **All threads** sidebar tab, opening the same view                                                          |

## Phases

Each phase is one pull request and ships on its own.

### 0. Remove the sub-chat concept (rename to thread)

- Pure rename, no behaviour change. Lands first so every later phase speaks one vocabulary.
- Tables and columns: `sub_chats` → `threads` and its constraints and indexes (one migration with `ALTER … RENAME`, no data copy); `chat_asks` stays (it also carries messages between chats).
- Code: `apps/server/src/sub-chats/` → `threads/`, `persistence/sub-chats*.ts`, contracts `sub-chat*.ts`, web `chat/sub-chats/`, `SubChatRows`, `SubChatsPane`, query keys, error codes, audit kinds (old audit rows keep their stored kind and read as threads).
- Spark tool `spark_sub_chats` → `spark_threads`; `spark_chats` filter `my_sub_chats` → `my_threads`; `spark_stop_chat` and `spark_send_to_chat` wording; `spark-tools.md`; the tool budget test.
- Prompts: `delegation-policy.ts`, `chat-prompt-text.ts`, tool descriptions say thread.
- Guide: Sub-chats section → **Threads** (`threads.md`, `split-into-threads.md`, `thread-reports.md`), every link updated, glossary, What's new.
- Docs: `SUB_CHATS.md` → `THREADS.md`, AGENTS.md paragraph.
- Done when `rg -i 'sub[-_ ]?chat'` finds nothing outside migrations, old What's new files and changelogs.

### 1. Camp conversation (server)

- Migration: `projects.camp_conversation_id uuid NULL REFERENCES conversations ON DELETE SET NULL`.
- Created lazily the first time a camp's conversation is opened, pinned (`pinned_at`), so it is never auto-archived (`inactive-chats.ts:57`).
- `spark_sub_chats` is offered only to a camp conversation (today: any top-level chat with a project). `availability.ts` `splitsIntoSubChats`.
- Allow D4: in `subChatNeeds` and `parentOf`, a turn started by a report or reply from one of the chat's own sub-chats may call `spark_sub_chats`. Every other cross-chat turn stays refused.
- Wrap-up per batch: `writeWrapUp` lists only pieces started since the last wrap-up, not every thread ever started (`wrap-ups.ts:23–30`). Same filter for `spark_chat`'s `subChats` (open threads plus done in the last 7 days).
- Compaction: Spark's summary keeps one line per open thread (title, status, pull request) from `sub_chats`, so a long-running coordinator doesn't lose them (`session-brief.ts`).
- Fresh chat from a summary carries the camp link and the pin, and moves `parent_conversation_id` of open threads to the new chat (`fresh-chat.ts`).
- Prompt: the camp conversation's turn note lists its open threads so it can message one instead of starting a duplicate.
- Tests: duplicate open (one conversation per camp), restart, deleted camp conversation, report-started turn allowed only for own threads, wrap-up per batch.

### 2. Suggest a new thread

- Report gets a **Suggested threads** section (title and one line each), parsed like Risks and Blockers (`report-facts.ts`, `report.ts`), capped like the others.
- Thread prompt: "You can't start threads. When a separate piece should ship on its own, add it under Suggested threads."
- Camp conversation shows it in the report block with **Start thread** for the user. Its agent may start it under D4.

### 3. Sidebar: camps and threads (web)

- Rail and panel title **Camps**. The tabs stay **Active · History** in this phase; the **All threads** tab and the **Threads** rail item (D7) come with their view in Phase 4.
- Camp group: header with roll-up, pinned **Camp conversation** (or **Open camp conversation** when the camp has none), then threads with status mark and word (D2). One Done tuck per camp.
- The thread tray goes: threads are flat under their camp, two levels. `ThreadRows.tsx` and the tree half of `thread-tree.ts` are removed; `ParentMark` stays for flat lists (search, History).
- A chat the user started gets its status word from its summary (`campThreadStatus`); queued tasks and kept changes aren't on the summary, so it can't read Ready for review from kept changes alone.
- **New thread** (⌘⇧O) starts a chat in the selected camp, or with no camp outside one.
- ⌘1–9 keep following visible rows.
- Browser specs: keyboard, folds, numbers, VoiceOver names.

### 4. All threads

Built: `GET /api/threads` (`persistence/all-threads.ts`), the **All threads** tab and **Threads** left bar item (`apps/web/src/threads/`). Statuses come from `campThreadStatus` in contracts, shared with the sidebar. The Work panel tab was already **Threads** after Phase 0.

- Server: `GET /api/threads?status=&camp=` listing open threads across camps (not limited by the 500-chat sidebar page), with camp, branch, pull request, level, model and status. Route rule `always` (read).
- Web: the All threads tab turns the sidebar into a camp filter and the main area into the table, grouped by `SUB_CHAT_GROUP_ORDER`, with status filters.
- The Work panel's Sub-chats tab becomes **Threads** on the camp conversation.

### 5. Move to a camp

Built: the signal is a reply line, `Move to a camp: <why>` (`threads/camp-move-line.ts`), because the plain chat's Spark tool list has no room for a tool. Spark reads it on the detail query, only for the latest top-level turn, which must have succeeded; the agent's text only shows the line, and the user's click moves. `PATCH /api/conversations/:id/settings` takes `move: 'move' | 'undo'`, and only then assigns the camp conversation (an atomic conditional update) and records a `camp_moves` row for the chat's event line and undo (`persistence/camp-moves.ts`). **Not now** is `POST /api/conversations/:id/camp-offer/dismiss`, route rule `always` like the settings route. Mocks: `docs/design/mocks/move-camp-overrides-mock.html`, screens 1–4.

- Reuse today's **Move to project** (renamed **Move to camp**), with undo.
- Prompt for chats with no camp: helpers only; when work splits into separately shipping pieces, say so and offer the move.
- In-chat **Move to a camp?** line with a camp picker, **New camp…** and **Not now**, shown when the agent's reply asks for it. Moving doesn't make the chat the camp conversation unless the camp has none.

### 6. Words and docs

Built: user-facing **project** is **camp** in the web app (labels, menus, aria labels, placeholders, the Settings section, the Map, voice commands also hear "camp"), the guide (**Camps and shipping**, `glossary.md`, `start-a-chat.md` and every page that meant a camp), Spark tool step labels and the "Settings, Camps" references agents read. The last "sub-chat" wording left the guide's What's new entries (files renamed). Kept as `project` on purpose: code, routes, tables and API fields; tracker projects (Jira, Linear); Codex's project config, the agents' **Trust project folders**, `.claude/settings.json` wording and the Spark Outpost project page. The chat menu already said **Move to camp** (Phase 5). A follow-up wording pass then moved what was left: server-built card text, error messages, agent prompts, Spark tool descriptions and results, the safety wording (writes and deletes **outside the camp folders**, the **Write outside the camp folders** rule, flags and secret-file notes), AGENTS.md, the architecture docs, the island, the desktop shell and the marketing site; threads say **camp conversation** where they said parent. Phase 2 follow-up in the same pull request: a thread the user started with **Start thread** is marked in the camp conversation's open-threads turn note and in its report.

- Rename user-facing **project** (about 90 web files) to camp; code keeps `project` (sub-chat is already gone after Phase 0).
- Guide: rename the Sub-chats section to **Threads** and **Projects and shipping** to **Camps and shipping**; update every link in the same commit (no redirects). `glossary.md`, `keyboard-shortcuts.md`, `spark-tools.md`, `statuses-and-limits.md`.
- One What's new file per phase.
- Update `SUB_CHATS.md` decisions (20, 26, owner decision 1 wording) and AGENTS.md's sub-chats paragraph.

## Order and risk

0 → 1 → 2 → 3 → 4, with 5 after 3 and 6 spread across them (each phase renames what it touches). Every phase is tested in the real dev app with real Claude chats, not only the fake agent. Phase 1 is the riskiest: it changes which chats may split and who receives reports. Phases 3 and 6 are the largest by lines.

Not in scope: threads starting threads, a router that sends messages to threads automatically, camp instructions (D6), sharing.

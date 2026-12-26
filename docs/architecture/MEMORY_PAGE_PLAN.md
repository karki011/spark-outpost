# Memory page (plan)

> **Status: step 1 (the page) and step 2 (briefings by hand) are built, except sign-ins, which get their own pull request; of step 3 the tool and the suggestions in the briefing are built (December 26, 2026), with untrusted reads tracked for the whole chat (a camp suggestion from such a chat is marked, an About me one is refused), and without **Remember** after a correction; steps 4 to 6 are not.** The mocks named here are not in the repository; the owner has them. Mock: `docs/design/mocks/memory-briefing-mock.html` (`?view=catchup|briefing|chat|everywhere|learn|defaults`, `&theme=dark`). Earlier directions, not chosen: `memory-page-mock.html` (lists) and `memory-campground-mock.html` (map; its add box, paste preview and sign-in form still apply). Builds on `SPARK_MEMORY_PLAN.md`, phases 1 to 6. Replaces phase 5's fixed camp lessons with a camp memory list.

## What changes

- **Memory** becomes a page and leaves Settings. It sits in **More** and can be pinned to the rail; the default pins do not change.
- It opens on a **catch-up**: what projects learned, and the questions that need the user. It must work with 50 projects, so nothing on it lists them all; **Find** and **All projects** do that.
- Each project (a camp in the rest of the app) has a **briefing**: one page of short sentences, edited in place. About you and each Spark get the same kind of page.
- The user writes to a briefing; an agent working in that project can add to it too.
- The three dependent switches (Learn from past chats, Suggest things to remember, Learn formatting preferences automatically) become one choice: **Automatic**, **Ask me first**, **Off**.

## The learning choice

- **Automatic is the default** for every project (decided December 24, 2026). It means kept after the checks below, never kept unchecked. Anything that fails a check, or can't be checked, becomes a question.
- The default is set from **Learning** on the catch-up, which also lists the projects that differ. One project is changed from the line under its briefing's title.
- A user who turned learning off keeps it off. The new default applies only where no choice was made.
- Automatic covers project briefings. About you stays stricter: agents never write it.
- Automatic is not offered until the fact check ships; until then the default is Ask me first.
- Each check is a small model call. It has a daily limit; past it, new lines wait as questions.

## Who may write what

| List      | The user                             | An agent                                                                                                                                       |
| --------- | ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| About you | Page, or "remember …" in any chat    | Never directly. The daily review suggests lines; Automatic saves only the fixed formatting lines it saves today                                |
| One Spark | Page, or "Juniper, remember …"       | Same as About you                                                                                                                              |
| One camp  | Page, or "for this camp, remember …" | Through one new tool, in a chat linked to exactly that camp. Saved after a check in Automatic; otherwise it becomes a question on the catch-up |

About you reaches every chat in every camp, so one bad line there does the most damage. Camp memory is limited to one project and can be checked against its files.

## Rules for a line an agent adds

1. It cites at least one file in the camp. A line without one becomes a question.
2. A path check is not enough. In the `SPARK_SLEEP.md` prototype, 41 of 43 proposed notes passed it, but a fact check found only 12 of the 41 true. Automatic therefore runs one read-only fact check on a cheap model; anything but "true" becomes a question.
3. If the session has read untrusted content (web pages, tickets, Slack, MCP results), the line becomes a question. A web page must not be able to plant a lasting instruction.
4. A line that looks like a secret or loosens safety (approvals, modes, rules, pushes, checks) is refused.
5. When the cited file changes or disappears, the line is paused and not sent until it is checked again.
6. The chat shows **Added to <camp>'s memory** with **Undo** and **View**. A removed or undone line is not added again. An agent never changes, pauses or removes a line the user wrote or edited; when the code disagrees with one, Spark asks.
7. Lines are data. They never authorise a push, a pull request, a mode or a Spark action.

## Limits and delivery

- Per camp: 20 lines and 1,500 characters from the user, and a separate 20 lines and 1,500 characters from agents, so agents never use up the user's room. 200 characters a line.
- The user's camp lines go to every chat linked to that one camp. Agent lines are a per-turn note, sent only when they match the request, within the existing three-line, 600-character budget. The briefing therefore says "What agents are told in this project", not that every line goes every time.
- A chat linked to several camps gets no camp memory in this release.
- Memory stays in Spark's database on the Mac. It never edits `AGENTS.md` or `CLAUDE.md`. Every route is `never` for paired devices, as today.

## Tools on the page

- **Briefing.** Stored as separate lines, shown as prose under fixed openings (To get it running, Never, Good to know, To sign in). Editing is one sentence at a time. A margin note shows who added a line, the source chat, what it was checked against, **Undo** and **Edit**. New lines are highlighted until seen; paused ones are struck through.
- **Sign-ins.** The project's saved sign-ins move here from Settings → Camps, with a new "What it's for" note that agents see. Usernames stay masked. Passwords stay in the keychain and never become memory; a pasted password is offered as a sign-in.
- **Adding.** A growing text area, 200 characters a line. Pasted lines are previewed one by one; long ones offer a split. No destination is assumed outside a briefing.
- **In the chat.** A correction by the user offers **Remember**, naming the line it replaces. Later, replies underline what they cite from memory, with **Fix**, **Forget** and **Not in this chat**.
- **Change many projects.** A request such as "stop using yarn everywhere" shows every change first, leaves out projects whose files disagree, and can be undone as one step.
- **Later:** import from Claude Code, earlier wordings, What a chat gets, Try it.
- Origin (you, agent, learned, import) is set when a line is first saved and never changes. An edit by the user is recorded as a version.
- Not built: strength scores, a knowledge graph, automatic fading, the campground map.

"The chats it was sent to" needs a new record of line ids per turn; phase 6 stores only sizes and counts.

## Pull requests

1. **Page and move.** `memory` view, lazy-loaded, with a command palette entry. Move the existing editors in and remove the Settings section. `requestSettings('memory')` callers open the page instead: `AboutMeNote`, `MemoryCommandNote`, `open-memory`, `SparkMemory`. Settings search for "memory" leads to the page. No storage change.
2. **Briefings by hand.** `camp_memory_lines` table, `camp` as a target of `applyMemoryCommand`, the briefing, the add box, "for this camp, remember …", and delivery. Kept camp lessons become lines. **2b. Sign-ins** in the briefing, on their own.
3. **Agents propose.** The tool, offered only in chats linked to one camp, with untrusted reads tracked for the whole session, and **Remember** after a correction. Everything becomes a question, on a first catch-up. Built as `spark_memory_suggest`: every line is a suggestion shown in its briefing with **Keep** and **Dismiss**, and it may also suggest an About me line, which the user keeps the same way (the table above still holds: no agent writes About me).
4. **Automatic, on by default.** The fact check, its daily limit, pausing on file change, the chat note with **Undo**, and the learning choice in both places, replacing the three switches.
5. **Catch-up in full and changing many projects.**
6. **Underlined memory in replies,** if agents cite reliably enough in a trial.

Each pull request updates `.agents/rules/memory.md`, the guide pages (`about-me`, `spark-memory`, `chat-suggestions`) and `whats-new/`. PR 1 also changes the browser specs that open Settings → Memory.

## Tests that matter

- A camp line reaches chats in that camp and no other camp, Spark, builder chat or Ask Spark.
- After a session reads a web page, a later turn cannot save automatically, including after a resume.
- A false line, a secret, a safety-loosening line and a duplicate are not saved.
- Editing or deleting the cited file pauses the line; switching branch does too.
- A user who turned learning off is still off after the upgrade; a project set to Off or Ask me first ignores a change of default.
- Undo after the user edited the line leaves the edit alone.
- The tool list stays within its budget, and a plain chat's list does not change.

## Apple check

The learning choices are standard pop-up menus; Settings keeps app preferences only; **Settings…** ⌘, is unchanged; ⌘F finds a camp on the Memory page, its standard use (a briefing holds at most 20 sentences, so it has no find of its own), and Memory takes no other shortcut. Margin notes are reachable from their sentence, also open as context menus, and every action works from the keyboard and VoiceOver.

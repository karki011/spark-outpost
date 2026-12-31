# Spark Outpost changelog

Newest first. Each release adds a section before packaging; the release script turns this file into `release-notes.html` on the update feed.

Changes awaiting a release: [Unreleased notes](../../docs/UNRELEASED.md).

## 0.1.11-beta.1

- **Turn Spark's own cards off with Never ask.** **Settings → Privacy & security → Spark rules** has a **Never ask** switch, off by default. With it on, Spark's rules stop asking and refusing on this computer, so in **Bypass permissions** and **Full access** nothing asks. Read what it removes before turning it on.
- **Fewer cards in Bypass permissions and Full access.** A command Spark can't read, with no path it can read outside the camp folders, now follows your mode. Code in quotes passed to `node -e` or `python -c` no longer gets a card about the camp folder.
- **Deletes and writes outside a camp are caught in more shapes.** Spark reads scripts handed to a shell as here-text, text piped to `sh`, `eval` and `source`, and follows `cd` through them, so a delete outside the camp folders asks by name. Deleting or moving a camp folder itself asks.
- **Thread messages reach a chat during its turn.** An update, question or report from one of a chat's threads arrives at the agent's next step, or at once while it waits on background work, instead of waiting in the queue. It shows as a card marked **From** the thread.
- **Thread rows show what is happening now.** A Held thread answering its parent chat reads **Working**, and a chat whose threads are still working shows **Working** in the Camps panel.
- **Phone sheets follow your finger.** Drag a sheet down by its top to close it; the back gesture closes the open sheet, then **Camps**, then shows the chat list.
- **Messages start sooner and Spark uses less memory.** A turn no longer waits for an old agent session to close or for clean-up to finish. Spark keeps at most four idle chat agents between turns, and **Settings → About → Health** shows where its memory goes.

## 0.1.10

- **See running threads without scrolling.** Threads that are still going show in the line above the message box. Click it for one row per thread with **Open**, or **Answer** for one that needs you.
- **Send to Slack without a card in Auto and Bypass permissions.** Slack sends, edits and reactions through slackcli now follow your agent mode unless a Spark rule asks or refuses. To be asked every time, set **Send, edit, delete or react in Slack** to **Ask** under Settings → Privacy & security → Spark rules.
- **Keep the new chat message box on one line.** A long camp name no longer pushes **Send** onto a second line; the box is a little wider and the name takes the room that is free.

## 0.1.9

- **Find GitHub settings on the GitHub page.** Click the gear to set reviews and **Pull request automation**. Settings no longer has a GitHub section on the Mac, and GitHub no longer shows **New**.
- **Reach more Settings pages directly.** **MCP servers**, **Hosted Spark** and, in the Mac app, **Browser pane** are their own pages in the sidebar. **Integrations** opens straight to **Connectors**.
- **See fewer cards for temp files.** A script that writes to or deletes a file or folder it made with `mktemp` follows your agent mode. Writes inside that folder follow it too; deleting a path inside it still asks. When Spark cannot tell where a command writes, the card says so and its title names the real command.
- **Read long preview commands.** In a camp's Preview setup, a long command under **Found in this camp** stays inside its card.

## 0.1.8

- **Ask Scout to open an app hands-free.** On macOS 14 or later, set up Voice and Mac control in **Settings → Assistant**. Say “Hey Spark, open my browser.” Scout pulses while listening and keeps Pilot ready for follow-up requests. Try **Guide me** for on-screen directions or download Kokoro for offline English replies on Apple silicon.
- **Split work across providers.** Let Claude and Codex take independent tasks in the same camp. Spark considers the task and reported usage when choosing a provider. When a provider reaches a limit, continue with another connected provider from a checkpoint.
- **Keep the main chat moving.** Use **Ask aside** for a side question. A thread can report back while the lead waits for background work. An accent bar marks your current chat in the rail.
- **Review the question first.** Island keeps the permission question and actions visible. Expand the details to inspect a long command. Ordinary Slack searches and file reads outside a camp need fewer approvals. Spark can refresh an expired Slack browser session for the same workspace and account when rules permit.
- **Follow pull requests from anywhere in Spark.** The GitHub inbox refreshes in the background and groups bot reviews separately. Set a review score and a limit on automatic follow-up rounds.
- **Keep context with the camp.** Save setup notes and project conventions in Memory. Search the reorganized settings on desktop and mobile.

## 0.1.8-beta.3

- **Split work between Claude and Codex.** Ask a camp chat to run independent tasks in parallel. Spark can choose connected providers by task, reported usage and past results. Hover a worker to see why it was chosen. In Auto, assigned work can go to either provider without a separate prompt. Turn off **Agent delegation** in **Settings → Chats** to keep work with the lead.
- **Continue when a provider hits its limit.** Switch to the other connected provider or wait for a known reset. When usage is available, Spark saves a checkpoint at 90% used or an estimated 20 minutes before the limit. See worker outcomes, time and cost in **Analytics → Insights**.
- **See when Scout is listening.** Look for the pulse after “Hey Spark.” With Mac control set up, direct requests such as “Hey Spark, open Zoom” can launch the app without a second prompt. Voice ID is optional.
- **Hear offline English replies.** On Apple silicon, open **Settings → Assistant → Voice → Speak answers → Reply voice**. Download Kokoro (93 MB) and preview Heart or Michael.

## 0.1.8-beta.2

- **Try Pilot on macOS 14 or later.** Turn on Mac control and Voice in **Settings → Assistant**. Ask “Read my TextEdit window,” choose **Start Pilot** and review the app request. With wake listening on, **Keep Pilot ready** lets you ask about the same app for 90 seconds from the start. Each read still needs approval.
- **Let Scout show you where to click.** With Screen awareness on, open an image in Preview and say “Guide me through Zoom In, then Zoom Out.” Follow the marks or use **Pencil** to sketch a hint. The marks clear without changing your file.
- **Talk to Scout while you work.** Choose a wake name, hear replies as they arrive and search earlier questions in Assistant history. Voice ID can confirm eligible app opens and reads with a spoken code. Some direct commands, including “Close this window,” can act immediately. Closing a window can close all its tabs.
- **Brief a camp once.** Open **Memory** to save setup steps, rules and useful facts for chats that belong to just that camp. Review suggestions before agents use them. Find saved browser sign-ins in the camp briefing.
- **Find settings faster.** Search eight pages on desktop and phone. On Mac, set up optional ElevenLabs speech under **Assistant → Voice** or **AI providers**. Enabling it sends reply text to ElevenLabs and can incur charges.
- **Follow work in busy chats.** Spark refreshes long chat lists less often and distinguishes startup from waiting for the first reply. Agents keep small changes with the lead and follow your delegation settings for larger tasks.

## 0.1.8-beta.1

- **Ask a side question while a chat works.** Choose **Chat actions → Ask aside** to get an answer without steering the main task. **Add to draft** quotes the answer in your composer.
- **Set a finish line for PR follow-up.** Choose a minimum review bot score and a limit on automatic rounds for a repository or an individual pull request. Spark shows what is ready and what still needs your attention. You decide when to merge.
- **Recover work discarded in another Git checkout.** When Spark sees a supported discard command, it saves edits and untracked files before the command runs. Use **Restore** in the chat when the turn ends.
- **Confirm cloud deletions.** The new **Destroy** rule asks by default, including in Claude Bypass and Codex Full access. Check the target and hold to confirm. Spark can only check commands the provider sends it. Scripts and some provider modes can skip this check.
- **Continue long chats with a handoff.** When a plan finishes or a pull request merges, chats with at least $100 in reported usage offer a linked new chat with a summary. Change the amount or turn it off in **Settings → Chats & autonomy**.
- **Keep up with GitHub from any screen.** The inbox refreshes in the background and separates bot reviews. The Camps icon now shows a tent and tree.
- **Start similarly named tasks together.** Tasks with the same title started in the same minute now get separate branches.

## 0.1.7

- **Long Claude chats are summarized before their cache expires.** About 50 minutes after you leave a long chat, Claude summarizes it so your next message doesn't send the whole chat again. This is now on for everyone, and each summary uses Claude. To stop it, switch off **Compact idle conversations** in **Settings → Chats & autonomy**.
- **Large chats left for more than 4 hours** start from a summary too, and **Start fresh** also works after that long.
- **Less waiting.** Opening a chat, answering a card and **Stop** no longer wait behind slow GitHub checks, and an answered question closes at once.
- **Agents keep your current instructions and branch after a chat is compacted.** Before, an agent could go back to the ones the chat started with.
- **Commands keep running** when you switch a chat to or from **Ask every time** or **Manual** between messages.

## 0.1.6

New since 0.1.6-beta.5:

- **Messages arrive at once.** **Send now** reaches the agent immediately, and **Enter** sends right away while only sub-agents or background commands still run. Replies start sooner, no longer stop a word short, and stay in place when their steps fold away. Messages queued when you press **Stop** wait until you press **Send now**.
- **Claude keeps running** when you switch branch or go from Plan to Build, and the first message in a new worktree no longer waits for dependencies.
- **Threads live in the conversation that started them.** One line under the reply counts them; open one beside the chat, and **Settle** it when it is done.
- **Find text in a chat** with **⌘F**, older and folded messages included.
- **Install agents from the ACP registry** in **Settings → AI providers → Agents → Add an agent**, and update them there.
- **Opus 5.6 and Sonnet 5.6.** New Claude chats start on Opus 5.6 with Claude Code 2.1.354 or later, and fall back to 5.5 otherwise.
- **A live meeting assistant.** Ask questions during a recording, or choose **Auto Q&A** to draft answers after a pause. A paired phone can read the transcript, ask and stop the recording once you turn on **Use the live meeting assistant** in **Remote control**.
- **Spark Paper.** Dictate a longer draft in **+ → Spark Paper** and return to the chat without sending. Hold **Fn** once to talk, or press **Command + Fn** for hands-free. Dictation stops when you lock the screen.
- **Sign-in waits end when you write.** A message you send while an agent waits for you to sign in reaches it at once.
- **Codex follows a stricter mode at once**, keeps its questions open until you answer, and shows its whole answer while a command runs.
- **See what merged pull requests cost** in **Analytics → Spend**, and let agents audit past chats. Each database change needs your approval, even in Bypass.

Since 0.1.5, also from the betas:

- **Safer agent work.** Another model checks a thread's code before its report arrives, **Accept edits** asks before risky commands, and **Revert to before this run** keeps your later edits.
- **Work waits out usage limits.** A thread or workflow run that reaches a limit continues after the reset, up to three waits in a row.
- **Settings opens over your work** with **⌘,**, one **Session** panel shows agents, files and changes, and one sidebar holds Lookout, chats and camps.
- **Slack works through slackcli.** The built-in Slack connection is gone. To reconnect, open **Settings → Connectors → Slack**, install slackcli and sign in.
- **Connect more tools.** Use your claude.ai connectors in Claude chats, and sign in to an MCP server with an app you registered.
- **Try the ACP v2 preview** in **Settings → Chats & autonomy**, message a running agent from **Agents working**, and compare response times in **Insights**.

## 0.1.6-beta.5

- **A second model checks each thread.** When a thread changes code, another model reviews the work before the report reaches the camp conversation: one from another provider when you have one connected, else another model of the same provider. With no other model, the report says **Not checked**. Serious problems get one fix round. Choose the reviewer, skip a check or turn checks off in **Settings → Chats & autonomy → Thread checks**.
- **Accept edits asks before risky commands.** Claude now asks before `rm` and other commands Spark doesn't let through, as Codex does. Simple file commands inside the camp folders, such as `mkdir`, `cp` and `mv`, run without a card.
- **Revert keeps your later edits.** **Revert to before this run** restores only the files that run changed. A file you edited afterwards is listed as **Skipped**, and two chats in the same folder no longer undo each other's work.
- **Quieter approval cards.** Cards and the **Revert** confirm sit on one line with small buttons, and file lists fold under **Files**.
- **Message a running agent.** Open **Agents working** to send a running agent a message. Its report returns to the lead.
- **Threads report reliably and wait out usage limits.** A thread states its report with a tool and is asked again if it forgets. A thread or workflow run that reaches a usage limit waits for the reset (15 minutes when the reset time is unknown) and continues, up to three waits in a row; after that it fails.
- **Fewer stuck runs.** Spark nudges an agent that repeats the same tool call, and scheduled runs refuse at once what would need a card instead of waiting 30 minutes.
- **Smarter memory suggestions.** A suggestion that matches or contradicts a saved line offers **Update**, with **Undo**.
- **A customizable desktop rail**, a full-width Camps drawer on mobile, and **Exit code block** to keep typing below code in a message.
- **Voice:** **Settings → Voice** shows when Spark detects a double-tap on Fn, with **Reconnect Fn**, and dictation follows the focused chat.

## 0.1.6-beta.4

- **Settings opens over your work.** Press **⌘,** to return to the last section, search for a setting or open an info button for help. Press **Esc** to return to your chat.
- **Jump back to a recent chat.** The collapsed sidebar shows up to five chat faces. Search sits beside **New chat**, and you can right-click a chat to pin it.
- **Follow agents and review changes in one panel.** Open **Session** to see agents, files and resources. On the host, switch between local changes and a tracked pull request without changing branches. Linked tickets share a count when space is tight.
- **See where a message went.** Spark shows when a running agent has yet to pick up your message. If delivery is uncertain, you choose whether to send it again. The ACP v2 preview also tracks when a turn ends and when background work stops.
- **Chat titles update as the agent works.** Chats you named and chats with linked tickets keep their titles.
- **Slack now uses slackcli only.** This update removes the built-in Slack connection and pending post approvals. Spark asks Keychain to delete the old tokens. If Keychain denies access, those tokens may remain. To reconnect, open **Settings → Connectors → Slack**, install slackcli and sign in.

## 0.1.6-beta.3

- **Use Slack through slackcli.** Open **Settings → Connectors → Slack (slackcli)**, select **Install slackcli**, then **Sign in to Slack**. Agents can then read, search, post, reply, react and send files as you, in every signed-in workspace. In Claude chats Spark asks before an agent sends or changes anything, unless your Spark rules say otherwise. Codex modes that run commands without asking are not checked.
- **One sidebar for Lookout, chats and camps.** New users start on Lookout, and Spark keeps your saved view. A hidden sidebar slides out when the pointer reaches the left edge.
- **A new chat opens at once** instead of waiting on the server, and Spark reloads less when a turn finishes, so the app stays responsive while several chats work.
- **Use your claude.ai connectors in Claude chats.** Turn on **Use my claude.ai connectors** in **Settings → Chats & autonomy → Agent sessions**. Every connector call follows the chat's agent mode.
- **Sign in to an MCP server with an app you registered.** Enter the app's client ID, secret and callback port on the server form.
- **Agents say what done means and show their proof.** An agent states its done criteria before it changes files and lists the checks it ran. A camp can say how to check work.
- **Rename a chat from its title.** Double-click the title at the top of the chat. A name you give is never replaced by an automatic one.
- **Clearer camp rows and workflow pages.** Each chat's status mark sits before its title, threads stay under a pinned parent, and a workflow lists each step as one row you open.
- **Better sub-agent tracking in the ACP v2 preview.** Stop one sub-agent or one background command, and read a command's output.

## 0.1.6-beta.2

- **Find reviews that need you.** Open Focus in GitHub Reviews to see pull requests that need your attention. Search review settings by repository or owner, with enabled repositories first.
- **Claude cache usage is back in ACP v2.** Open the context ring to check the estimated cache lifetime. Spark skips cache-based summaries when the last turn lacks reliable usage data.
- **Keep your place in long chats.** Late usage reports and subagent summaries no longer interfere with the main chat’s compaction decisions.

## 0.1.6-beta.1

- **Try ACP v2 across providers.** Turn on **ACP v2 preview** in **Settings → Chats & autonomy**. Spark tries v2 on the next connection and falls back to v1 when needed. Running chats continue uninterrupted.
- **Codex can reuse a session** for follow-up messages, saving setup time between turns.
- **See response times in Insights.** Compare how long it takes agents to start responding.

## 0.1.5

- **Projects are now camps.** Every place you saw "project" now says camp: **Choose camp**, **Add camp**, **Settings → Camps**, the camp map. Nothing moves and your folders stay linked, and a spoken command takes either word.
- **Read a camp as a tree.** A camp's chats sit indented under its name and each chat's threads indent again, so a camp running several plans reads as several plans. A chat that leads threads carries their mark and describes its status the same way they do, and a camp's own chat is listed by its name, named by its first turn like every other chat. A chat with no camp offers **Move to a camp?** when its agent says the work splits into pieces that ship separately.
- **Split work from any chat in a camp.** Any chat in a camp can split a job into threads, each with its own worktree, branch and pull request, reporting back to the chat that started it. A chat lists the pieces it did not start under **Suggested threads** for you to start, and never sends them to another chat.
- **Give a camp a leader.** A camp can have a Spark as its leader: its instructions and skills run the camp's own chat from the next turn, on its own agent when it names one, with the chat's history kept. The camp line reads **Led by** and its name.
- **Find work across camps in the Lookout.** The **Lookout**, one row above your camps, lists every chat in every camp with status filters on the page. It also holds a **World map** and **Camp world**: find a camp, open a chat beside the map, or walk Pinewater Valley on foot, with optional sound and local weather. Both maps show only camps with chats the Lookout lists.
- **Give Spark a memory.** Save a preference for one Spark, review suggestions from past chats or approve a verified camp lesson. Daily suggestions and automatic formatting preferences stay off until you turn them on, and **Analytics → Insights** compares corrections, stuck loops, cost, duration and context before and after memory was first used.
- **Start work from Home, and keep reusable Sparks to hand.** Name your assistant, hand a job to a Spark and see which Sparks are working or waiting for you. **Crew** and **Workflows** read as libraries you search by name, each card showing what the definition is and which provider it runs on, with **History** opening that Spark's or workflow's runs. Sparks can be grouped into sections.
- **Follow a run back to where it started.** **Runs** lists jobs, workflow runs, temporary tests and local pull request reviews together, with the steps each took and an export of its metadata, and a run keeps its step output even when its chat is gone. A run started from this version on also records the camp and branch it was launched from.
- **One band for everything running.** The band above the message box shows what a chat runs that the thread on screen isn't showing: the turn, Sparks, a workflow, a follow-up round and background commands, each with a Stop that names what it stops. While a card waits it says **Waiting for you** with the card's question, and **Stop <Spark>** stops one Spark without stopping the turn.
- **Send now never stops a Spark's turn.** A message you send while a Spark or workflow step is working waits for the chat's agent, or for a step that can read it, and the message box says who reads it.
- **The GitHub page is now Reviews.** Tabs **To review** and **Your pull requests**, a live view of a running review, findings grouped by severity and a review from a pasted link. One switch per repository replaces review levels, at most ten on at a time, and pinned repositories are gone. **If you had more than ten repositories enabled, the ten with the most recent review activity stay on — check your repositories after updating.** A review reads the repository at the reviewed commit, is refused at once when a step needs something a review can't do, and each step reports **Done**, **Partial** or **Blocked** with what it couldn't check.
- **More pull requests are tracked.** A chat finds each pull request on a branch of its own that it pushed, however it was opened — `gh api`, a script, the website or a sub-agent — and from any folder, including a clone of another repository. A chat's list also shows its threads' pull requests, marked with the thread.
- **Share a meeting's notes as a link.** Choose **Share…** on a finished meeting with notes, with an optional passcode, for 1 or 7 days. The transcript stays on your Mac, and **Stop sharing** or deleting the meeting takes it down.
- **Choose how work runs.** Configure a custom ACP agent, schedule Spark checks, and set a default agent for a workflow or override it on individual steps. On a hosted Spark, **Agent access** makes a token another agent can use to start coding runs and follow them.
- **A calmer, plainer app.** Long Work panel cards fold and stay folded per chat, a failed turn shows an icon and **Failed**, empty pages say what's missing and how to add it, and Settings hints say one thing each. Links open at once in their own chat, and the Browser pane's developer tools resize by dragging and zoom with the wheel.

## 0.1.5-beta.5

- **Explore your camps on a map.** The **Lookout** gains a **World map** and **Camp world**: find a camp, open a chat beside the map, or walk Pinewater Valley on foot. Sound and local weather are optional, and leaving the Lookout stops both.
- **Name a camp's own chat by its work.** A camp conversation was born called "Camp conversation" and marked as though you had named it, so no amount of work in it ever changed the name and renaming the camp renamed the chat. It is now named by its first turn, like every other chat.
- **Split work from any chat in a camp.** Starting threads was the camp conversation's privilege; what a thread needs is a camp's folder, which every chat in a camp has. A chat also no longer sends its suggested threads to another chat, so work stops appearing in a chat that does not own it.
- **Read a camp as a tree.** A camp's chats sit indented under its name and each chat's threads indent again. A chat that has threads is shown as their lead, with the mark the camp's own chat carries, so a camp running several plans reads as several plans. Every row in a camp describes its status the same way: a lead reads **Working**, like the threads under it.
- **Share a meeting's notes as a link.** Choose **Share…** on a finished meeting with notes, with an optional passcode, for 1 or 7 days. The transcript stays on your Mac, and **Stop sharing** or deleting the meeting takes it down.
- **Resize the Browser pane's developer tools, and zoom with the wheel.** Drag the line above the developer tools for anywhere from a tenth to nine tenths of the tab, and Spark reopens them that size. The mouse wheel zooms a page in the same steps as the menu, kept per site.

## 0.1.5-beta.4

- **Find work across Camps in the Lookout.** **All threads** is now the **Lookout**, one row above your camps in the Camps panel, listing every chat in every camp. Opening it keeps your camps in view, and the status filters on the page do the filtering. **New thread** is now **New chat**: a chat you start yourself was never a thread.
- **See a camp's threads under the chat that started them.** In the Camps panel a thread sits indented under its chat instead of flat with the rest of the camp. Chat rows show a status mark without the word beside it; the word stays in the tooltip and is still read out.
- **Watch a working chat turn.** The **Working** mark was drawn as a spinner but never moved, so a working chat looked the same as a stopped one. It holds still with Reduce Motion on.
- **Fold the Work panel's long cards.** **Work on a pull request…** starts closed, and each pull request under **Links** folds to its number, title, state and checks. Spark remembers each card per chat.
- **Count a chat's own work again.** **Changes** said nothing had changed when an agent branched a worktree off the chat's commits, and it now lists what Spark saw written outside the chat's folders. A commit made in the same checkout on another branch no longer counts as the chat's own.
- **Let read-only Codex workflows inspect pull requests through Spark.**

## 0.1.5-beta.3

- **Start work from Home.** Name your assistant, hand a job to a Spark and see which Sparks are working or waiting for your input.
- **Keep project work together.** Each Camp has a conversation and can have a lead Spark. Open Threads to see work across Camps or move an existing chat into a Camp.
- **Give Spark a memory.** Save a preference for one Spark, review suggestions from past chats or approve a verified Camp lesson. Daily suggestions and automatic formatting preferences are off until you enable them.
- **Compare memory use in Analytics.** Under Insights, compare corrections, stuck loops, cost, duration and context before and after the first recorded use of memory. Filter by Spark, Camp or provider. Each metric needs 20 observations in each period.
- **Choose how work runs.** Configure a custom ACP agent, schedule Spark checks and set a default agent for a workflow or override it on individual steps.
- **Follow pull requests in Reviews.** See which pull requests are ready to merge and which need attention. Review your repository switches after updating. If you previously enabled more than ten repositories, the ten with the most recent review activity stay enabled.

## 0.1.5-beta.2

- **One band for everything running.** The band above the message box shows what a chat runs that the thread on screen isn't showing: the turn, Sparks, a workflow, a pull request follow-up round and background commands. Open it for one row each, with a Stop that names what it stops. While a card waits, it says **Waiting for you** with the card's question.
- **Send now never stops a Spark's turn.** While a Spark or workflow step works on your turn, a message you send now waits for the chat's agent or a step that can read it, and the message box says who reads it. While the chat's agent is starting, the message waits until the agent is ready. An agent that can't take messages during a turn still stops the turn to read it first, as before.
- **Working line fits narrow panes.** The step stays in view: the turn time and tokens hide first and the buttons move to a second line. A turn waiting on a background task shows **Waiting on 1 background task** with a stop.
- **Clearer workflow runs.** A run with no chat runs its **Default** steps on the model a new chat would use, **Run** says that a run with no project can't read files or run commands, and the chat's agent is told what started a background run.
- **Calmer GitHub page.** Pull request rows fit any width on two lines, only what needs you is coloured, and people show as their GitHub pictures. The page remembers each linked project's repository, so a moved folder or a renamed repository still matches, with **Locate…** and **Clone and link** when it doesn't.
- **Plainer wording and calmer looks.** A failed turn shows an icon and **Failed**, empty pages say what's missing and how to add it, and Settings hints say one thing each. Small headings are sentence case, projects in the Chats sidebar are a heading with their chats indented, and setup drops its waving hand and glow.

## 0.1.5-beta.1

- **More pull requests are tracked.** A chat finds each pull request on a branch of its own that it pushed (not a shared branch such as `main`), however it was opened: with `gh api`, a script, the GitHub website or a sub-agent, and from any folder, including a clone of another repository (shown as **outside**). A parent chat's list also shows its threads' pull requests, marked with the thread; the thread still follows up on them.
- **Plan tab follows edits.** When the agent rewrites its plan document, the **Plan** tab shows the new text as a draft.
- **Reviews never wait on a card.** A review step that needs something a review can't do is refused at once, and each step says **Done**, **Partial** or **Blocked** with what it couldn't check.
- **Readable tables and GitHub settings.** Tables in a reply use the chat's font size. GitHub settings open as an overlay you can resize, with compact rows that keep long repository names readable.

## 0.1.4

- **Plans you read as a document.** A chat says **Planning**, then **Plan ready**, and the **Plan** tab opens in a wider Work panel with the plan's answer buttons on top. The chat keeps one quiet **Plan ready · Review** line. Type a change to revise a waiting plan, or queue one while the agent is still planning.
- **A calmer Chats sidebar.** Each project is a card that counts what its chats are doing and, folded, still lists the busy ones. A chat is one line with a status mark before its title, a chat that needs you is tinted, threads sit on a tray under the chat that started them with finished ones behind **Show**, and a pull request icon says whether it is open, a draft, merged or closed.
- **Switch chats with ⌘\`.** A quick press goes back to the last chat; hold **⌘** to pick from recent chats with their status. **↑** in an empty message box brings back your earlier messages, and **/** works later in a message.
- **About me and Fast mode.** One short list of your preferences that every chat follows, learned from "remember …" or edited in **Settings → Memory**. **Fast mode** in the model picker runs a chat on the provider's faster tier.
- **GitHub page.** A **Ready to merge** list of your chats' finished pull requests, pinned and filtered repositories, a settings gear with auto-review per repository, and reviews that read the whole repository at the reviewed commit.
- **Analytics insights.** **Analytics → Insights** shows where your turns spend most, worked out on this computer, and can suggest a skill or an About me line once you turn suggestions on.
- **Cloud chats.** Connect a hosted Spark in **Settings → Hosted Spark** and pick **Runs on → Cloud** for a chat that keeps going while this Mac sleeps.
- **Browser.** Links open at once in the Browser view, pages that fail say why with **Try again**, the address bar searches the web and suggests pages, sites show their own icons, and popovers show above the page.
- **Sharing and Sparks.** An agent can share an artifact and reply with its link when you ask, paired devices can share too, and **Stop <Spark>** on the working line stops one Spark without stopping the turn. **Sparks** and **Map** move into **More**.
- **Pull request follow-up and notes.** Follow-up covers pull requests pushed from outside the chat's worktree and resolves the threads it fixed. Notes on changed lines collect in **Changes**, and you can pick failing checks and review comments to add to a message.

## 0.1.4-beta.6

- **Threads line up under their parent.** In a project, a chat with threads hangs off the project's line like other chats, with its fold arrow after the branch, and its threads indented under its title.
- **Calmer thread status.** **Ready for review** is grey and in regular weight, like **Held**, so **Needs you** and **Working** stand out.

## 0.1.4-beta.5

- **A tree in the Chats panel.** A line joins each project to its chats, as threads hang off their parent. Chats in a project drop the chat icon, and hovering a row colours its title instead of filling it.
- **Steadier GitHub page.** A pull request stays in its place after you open it, and each author shows their GitHub picture, with initials when there is none.
- **Tidier address suggestions.** Suggestions open as a list the width of the address field (the whole bar when it is narrow), with at most six history rows and the search row. Arrows, Control-N and Control-P, Page Up and Page Down move through them, and Esc closes the list, then restores the address.
- **Background tasks show once.** While background tasks run, the chat lists them only under **Working in the background**.

## 0.1.4-beta.4

- **Notes on changed lines.** A comment on lines in **Changes** is now a note that stays in the drawer. Collect several, press **Add N notes to message** to put them all in the message box, then check the fix against the ones marked **In message**. **Resolve** removes a note; editing one queues it again.
- **Pick pull request feedback.** In a chat's pull request panel, tick failing checks and review comments and press **Add N items to message**. Spark writes one message with short instructions and the picked items as quoted text, and you send it yourself.
- **Clearer briefs for sub-agents.** The chat's agent writes each sub-agent a brief that stands alone, treats a check or review that found problems as finished work, and reruns a sub-agent's check only when its report has a gap.
- **GPT-5.6 is retiring.** GPT-5.6 Sol and GPT-5.6 Terra show as retiring on December 23. **Settings → Health** offers **Switch to …** to move saved picks to a model your agent still offers.
- **Newer agents.** Chats run on the latest Claude and Codex agent adapters.

## 0.1.4-beta.3

- **Switch chats with ⌘\`.** A quick press goes back to the chat shown before. Hold **⌘** and keep pressing **\`** to pick from recent chats with their status, most recently used first: a row of cards for up to eight chats, a list beyond that.
- **About me.** One short list of your preferences that every chat, Spark and Ask Spark follows. Say "remember …" or "I prefer …" in any chat, or edit the list in **Settings → Memory**. It replaces Ask Spark's **Key facts**, which move into it.
- **Fast mode.** A **Fast mode** switch in the model picker runs one chat on the provider's faster service tier, for models that offer it. The **Models** tab tags those models **Fast**.
- **Models and effort.** Models an agent calls legacy are listed and can be picked, tagged **Legacy**. A chat with no effort of its own starts at its model's default effort. The Codex **Models** tab shows the installed Codex version and says when `codex update` may add models.
- **Faster answers under a meeting.** An answer appears as it is written, and questions start on the fast model Ask Spark uses unless you picked a meeting model. A message queued in any chat no longer waits up to five seconds to start.
- **Transcripts without a calendar.** **Transcripts** and **New meeting** work with no calendar connected; the **Calendar** tab offers **Connect calendar**.
- **Sparks on a paired device.** A paired device has the whole Sparks page: read and run workflows, follow runs in chat and use the builder chat. Editing Sparks, files, workflows, schedules and triggers needs **Change settings** in Remote control.
- **Lists in folded notes.** A list in an agent's notes inside the folded **Worked for…** part of a turn shows as a list again.

## 0.1.4-beta.2

- **A faster, clearer browser.** A link that opens in the Browser view switches there at once and the page loads in place. The address bar shows a line while a page loads, and a page that did not load says why in plain words with **Try again**. **Reload** works on a failed page.
- **Site icons.** Tabs, favorites, archived tabs, address suggestions and the command bar show each site's own icon, fetched by the page itself and kept on this computer per profile. A site without one keeps its letter.
- **A smarter address bar.** Type a few words and press Return to search the web; the last row says where your text goes. The address is shorter until you click it, the Browser view's bar suggests pages too, and suggestions rank by how often and how lately you visited. History rows show real page titles, not addresses.
- **Browser view basics.** ⌘F finds in the page, copying the address says **Copied URL**, a right-click on the page offers **Back**, **Forward** and **Reload**, and closing a tab shows the tab next to it.
- **A quieter Browser pane.** The "The agent opened …" and "Stays open until you close it" lines are gone; the tab's **Agent** badge and its pin say the same.
- **Fewer GitHub requests.** A pull request that has not changed costs nothing against GitHub's hourly limit. Spark slows its checks when the limit is nearly used up, and after a limit it tries again at the time GitHub gives.
- **Reviews read the code.** A review from the **GitHub** page reads the whole repository at the reviewed commit, not only the diff, from a temporary read-only copy.
- **Tickets link themselves.** A chat links to a ticket as soon as your message works on exactly one, in any mode; **Unlink** on the ticket chip undoes it.

## 0.1.4-beta.1

- **Cloud chats.** Connect your team's hosted Spark in **Settings → Hosted Spark**, then pick **Runs on → Cloud** in a new chat to run it there. It keeps going when this Mac sleeps, and you follow up, answer cards and stop it from the chat list's **Cloud** section.
- **Pull request follow-up.** A pull request the agent opened from a branch it pushed outside the chat's worktree is followed up, in any linked repository. After a round pushes its fix, the agent resolves the review threads it fixed; threads it pushed back on stay open. The PR row says **Approved** when the review verdict is approved.
- **An agent that checks its work.** A chat's agent says in two lines when your request has a flaw or a simpler path, reproduces a bug before fixing it and adds a test, tries an interface change in the running app, and never weakens or skips a check to pass it.
- **Provider keys on a hosted Spark.** Admins add, replace and remove Claude and Z.ai keys under **AI providers**, and **New run** picks the agent and its model. A run gets only its own provider's key.

## 0.1.3

- **Tickets as a work list.** Status, due date, priority and project are columns, Projects and Sources filter from the side column, and a ticket a chat works on shows **Open chat** and **Move to** the next status at the top. **Created by me** lists the open tickets you reported or created, whoever they are assigned to.
- **GitHub page in the Tickets layout.** A side column with All pull requests, views and repositories, sections and columns for checks, status, author and age, and details on the right that start with the Review box. Your own pull requests show from every repository, nested by repository.
- **Background work in a chat.** Commands Claude left running in the background show under **Working in the background**, folded to one line with its counts; open one to see its latest output, or **Stop** it on its own.
- **Comment on lines.** Select lines in the **Changes** drawer and **Comment**; each comment waits as a chip above the message box and goes to the agent with its file, lines and code.
- **Cheaper returns to an idle chat.** Coming back to a large Claude chat after its prompt cache expired starts your message from Spark's summary, so the agent doesn't re-read the whole chat at full price. **Compact when the prompt cache has expired** is on by default.
- **Pull requests.** Every pull request the agent opens is tracked, including ones from a background command or a branch it pushed. A chat's agent can comment on any pull request in its linked repository, as its mode says.
- **Spark Run on a phone.** The page and the hosted Spark fit a phone, and the Runs list is the one view; the Board view is gone.
- **Runs on a hosted Spark.** **New run** starts a run from a phone or a browser, and a run on a repository can end in a pull request Spark commits, pushes and opens in your name.

## 0.1.3-beta.3

- **Cheaper returns to an idle chat.** Coming back to a large Claude chat after its prompt cache expired starts your message from Spark's summary, so the agent doesn't re-read the whole chat at full price. **Compact when the prompt cache has expired** is on by default.
- **Background work folds away.** **Working in the background** starts as one line with its counts; click it to list the tasks.
- **Comment on any pull request.** A chat's agent can comment on any pull request in its linked repository, not only the one the chat opened. It asks or runs as the agent's mode says, and under the recommended rules the refusal card offers **Allow gh pr comment and retry**.
- **Spark Run on a phone.** The page and the hosted Spark fit a phone, with filters at full width and run details as a full-screen sheet. The Board view is gone; the Runs list is the one view.
- **Runs on a hosted Spark.** **New run** starts a run from a phone or a browser; its panel shows the conversation and lets its starter answer ordinary cards, send a follow-up and stop it. A run on a repository can end in a pull request: pick **When it finishes**, and Spark commits on the run's own branch in your name, pushes it and opens the pull request.

## 0.1.3-beta.2

- The GitHub page keeps the pull request list beside the side column after Settings was opened, instead of dropping it below.

## 0.1.3-beta.1

- **Tickets as a work list.** Status, due date, priority and project are columns, Projects and Sources filter from the side column, and a ticket a chat works on shows **Open chat** and **Move to** the next status at the top.
- **Created by me.** A Tickets view with the open tickets you reported or created in Jira, Linear and ServiceNow, whoever they are assigned to.
- **GitHub page in the Tickets layout.** A side column with All pull requests, views and repositories, sections and columns for checks, status, author and age, and details on the right that start with the Review box. Your own pull requests show from every repository, nested by repository.
- **Background work in a chat.** Commands Claude left running in the background show under **Working in the background** with status, command and time; open one to see its latest output, or **Stop** it on its own.
- **Comment on lines.** Select lines in the **Changes** drawer and **Comment**; each comment waits as a chip above the message box and goes to the agent with its file, lines and code.
- **Every pull request the agent opens is tracked.** Including ones from a background command or a branch it pushed. One the agent only mentioned shows **Track here** under **Links**.
- Compaction summaries also keep finished outputs, carry-over and caveats. Spark Run's board no longer hides **No work item** behind the panel.

## 0.1.2

- **Spark Run.** **Spark Run** under **More** in the left bar lists every run on this computer with its status and filters, shows tracked work on a board, and lets you tag chats.
- **Ticket hierarchy.** A Jira or Linear ticket shows the tickets above it over its title and a **Hierarchy** tree in its details. Any ticket there, or under **Linked**, opens in the same pane, with Back to where you were.
- **Tickets grouped by parent.** In the Tickets inbox, two or more of your tickets under the same parent sit together beneath it, with the parent's progress once you've opened it.
- **A calmer GitHub page.** Groups are tabs with counts, each pull request is a title, one line and one status, and the review, description, changed files and more details fold until you open them. A fold that needs you, such as a failed review or a conflict, opens by itself.
- **An easier When it runs tab.** A line on top says when a workflow runs, events that are off fold into **More ways to start**, and **Agents** and **What runs may do** fold under **More settings**.
- **A headless Linux server.** The API and worker run in one container beside PostgreSQL, with secrets in an encrypted file.

## 0.1.1

- **Models for delegated work.** The **Models** tab is a short list per provider with a **Delegated work** panel, where you pick the Light, Medium and Heavy models a chat's agent gives its sub-agents. Spark checks each agent's model list once a day, **Check for new models** checks now, and **Add** gives a new model a size so Spark can use it.
- **Clearer delegated work.** The agent writes done criteria for every part it hands over, shows a table of them when work starts and again in its final reply, and gives one short line per part in between. A stuck sub-agent reports back after three tries, and the agent moves that part to the next heavier model first.
- **Sparks get the right model.** A chat's agent can hand one job to a Spark and pick a Light, Medium or Heavy model, or a named one, for a Spark in that job or in a workflow it runs. Otherwise a Spark keeps its own model.
- **Past a usage limit.** A turn that stops at a model's usage limit offers **Switch to …** another model and sends the message again. **Send test message** tries Sonnet, Opus and Haiku when Claude's default is at its limit, and the AI providers screen says why when it can't read a provider's models, with **Try again**.
- **Retiring models.** Spark reads each model's effort levels, default effort and retirement date from the agent, and **Settings → Health** warns when a saved pick uses a retiring model, with one **Switch** for all of them.
- **Polish a draft.** Press **⌃⌘P**, or select the sparkle beside **Dictate**, and your Medium model rewrites your message so the agent gets it on the first read. **Use this**, **Keep mine** or **Regenerate**; **⌘Z** brings your text back.
- **Suggestions as you type.** The message box offers the rest of a project file path, or a line you typed before in the project's chats, in faint text. **Tab** takes it, **⌥→** takes one word, **Esc** drops it. Nothing leaves the Mac; turn it off with **Suggest as I type** in **Settings → Chats & autonomy**.
- **Find any project.** The project menu has **Find a project**, which searches every project, not just the five recent ones.
- **A framed remote view.** Another computer's Spark shows inside a coloured frame with a **Remote** tile at the top left, in place of the top banner. The tile switches computers or opens a separate window.
- **Changes in every repo.** The Changes drawer (⌘D), the changed-lines chip and the Context panel count every linked repo a chat changed, grouped by repo, and show untracked files.
- **GitHub page.** Show the last 7 days, and find a pull request by pasting its GitHub address into search.
- **Transcripts.** Ask about a meeting in a sidebar on the right. A recording with no new transcript line for 10 minutes stops by itself.
- **Fn twice when macOS uses 🌐.** With Accessibility allowed, Spark takes the 🌐 key while Voice uses it, so Fn twice starts Voice instead of Emoji or Dictation.
- **Spark Island is off until you turn it on** in **Settings → Notifications**. A choice you already saved is kept.
- **Even controls.** Buttons, selects, inputs and segmented controls come in three fixed heights, so controls side by side line up.
- Agents add no new code comments and update only the ones their change makes wrong. A workflow run's row keeps its state on one line. Attached files keep the order you attached them. New model cards for Fable 5.2, GPT-6.1 Sol, GPT-6.1 Terra, GPT-6.2 Sol and GPT-6.2 Astra, and effort pickers show only the chosen model's levels.
- **Windows alpha:** Spark has its own setup window that opens Spark when it's done, finds the `claude` and `codex` CLIs on `PATH` and in their default install folders, and fixes `PATH` in every terminal.

## 0.1.0

The first stable release. It has everything from the betas, plus:

- **Switch computers from the strip.** Over another computer's Spark, the computer's name opens a menu with this computer, your other computers, **Add a computer…** and **Manage computers…**, so you go straight from one to another. **Open in new window** is an icon beside it.
- **See your other computers from a phone.** With **See your other computers** on (Remote control → Permissions), a paired phone or browser lists them under **Computers** as links. Each computer still asks that device to pair.
- **Pairing links last 10 minutes**, so Cloudflare's emailed sign-in code no longer outlives the link.
- **Custom domain set-up** shows Cloudflare and your own reverse proxy as two cards, with Cloudflare open.
- **A calmer Chats side panel.** The drop hint shows only while you move a chat, filter chips and search are quieter, **Add project** is an icon in the header, and row buttons appear on hover.
- **Steady tool rows in the right rail.** Rows no longer grow on hover, details are in an info tip, and **Reset** is gone: switching a server back to its default clears the chat's own setting. The agent block drops empty values.
- **A cleaner question card.** The question is plain large text, options are a numbered list with descriptions, and picking one answers it. Several questions show one at a time with a pager; **Something else** takes your own words.
- **Less hidden text.** Spark no longer hides plain addresses, hosts, paths or placeholders such as `test-key` that sit in a secret file; keys, tokens and passwords stay hidden. What is hidden shows as a **Hidden** chip that says why.

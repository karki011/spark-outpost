# Spark Outpost changelog

Newest first. Each release adds a section before packaging; the release script turns this file into `release-notes.html` on the update feed.

Changes awaiting a release: [Unreleased notes](../../docs/UNRELEASED.md).

## 0.1.1-beta.2

- **Polish a draft.** Press **⌃⌘P**, or select the sparkle beside **Dictate**, and your Medium model rewrites your message so the agent gets it on the first read. It runs in a separate, short-lived session that never touches the chat. **Use this**, **Keep mine** or **Regenerate**; **⌘Z** brings your text back.
- **Suggestions as you type.** The message box offers the rest of a project file path, or a line you typed before in the project's chats, in faint text. **Tab** takes it, **⌥→** takes one word, **Esc** drops it. Nothing leaves the Mac; turn it off with **Suggest as I type** in **Settings → Chats & autonomy**.
- **Fn twice when macOS uses 🌐.** With Accessibility allowed, Spark takes the 🌐 key while Voice uses it, so Fn twice starts Voice instead of Emoji or Dictation. Spark also notices when you change the 🌐 setting, without a restart.

## 0.1.1-beta.1

- **Models for delegated work.** The **Models** tab is a short list per provider with a **Delegated work** panel, where you pick the Light, Medium and Heavy models a chat's agent gives its sub-agents. Spark checks each agent's model list once a day, **Check for new models** checks now, and **Add** gives a new model a size so Spark can use it.
- **Clearer delegated work.** The agent writes done criteria for every part it hands over and ends with a table of them. A stuck sub-agent reports back after three tries, and the agent moves that part to the next heavier model first.
- **Retiring models.** Spark reads each model's effort levels, default effort and retirement date from the agent, and **Settings → Health** warns when a saved pick uses a retiring model, with one **Switch** for all of them.
- **Changes in every repo.** The Changes drawer (⌘D), the changed-lines chip and the Context panel count every linked repo a chat changed, grouped by repo, and show untracked files.
- **Spark Island is off until you turn it on** in **Settings → Notifications**. A choice you already saved is kept.
- **Even controls.** Buttons, selects, inputs and segmented controls come in three fixed heights, so controls side by side line up.
- Attached files keep the order you attached them. New model cards for Fable 5.2, GPT-6.1 Sol, GPT-6.1 Terra, GPT-6.2 Sol and GPT-6.2 Astra, and effort pickers show only the chosen model's levels.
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

## 0.1.0-beta.26

- **Switch computers in place.** Opening another computer now shows its Spark in the main window, under a strip with **Back to this computer** and **Open in new window**. A separate window is still there from a row's **Actions** menu, and its strip has **Show in main window**. This computer's chats keep running underneath.
- **Cloudflare's sign-in stays in Spark.** On the sign-in page Spark shows only the emailed code, hides the other sign-in buttons and refuses links that would finish the sign-in in a browser, where it could never pair.
- **Pair with a link.** Paste **Copy pairing link** into **Add a computer** and there is no code to type; the other computer only has to **Confirm**. The device name no longer arrives as `CZ%20Mac`.
- **See where a connection is.** A computer's row reads **Waiting for sign-in**, then **Waiting for confirmation**, then **Online**.
- **A pairing request shows on any screen** of the computer being controlled, with its matching code, **Confirm** and **Deny**.
- **Manage computers…** and **Add a computer…** open the **Other computers** tab.
- Turning Remote control on replaces a Tailscale Serve entry that points at nothing, instead of stopping with "already shares something else".
- The pairing page says "computer", not "Mac".

## 0.1.0-beta.25

- **Remote control in four tabs.** **Set up**, **Devices**, **Permissions** and **Other computers** replace one long page, and fit small and wide windows. **Hold to disconnect all** moved to **Devices**.
- **Another computer is called a computer.** **Other computers**, **Add a computer** and a **Computers** menu replace "Other Sparks", so it is not mistaken for the Sparks in the left bar.
- **Open another computer through its Cloudflare address.** Its window now shows Cloudflare's sign-in page instead of staying blank, and Spark keeps that sign-in in the keychain. Add **One-time PIN** as an identity provider in Cloudflare Zero Trust so the page can email you a code.
- **A share service for each computer.** When your Cloudflare account already has one, **Set it up for me** makes a numbered copy for this computer instead of stopping.
- **Spark notices when Cloudflare breaks.** It checks your share service at start and every hour, and **Settings → Health** lists a share service that stopped working or a tunnel that stopped.
- **Your blob is back** at the top of the left bar, made from your name.
- A chat with no project can create and read files in its own folder again.
- The guide explains how to run a local model with Ollama, including the larger context window it needs.

## 0.1.0-beta.24

- **Set it up with Cloudflare on Windows.** The Windows build now includes Cloudflare's tunnel program, so **Set it up with Cloudflare** under **Remote control → Custom domain** is offered there too.
- The website has a new home at [sparkoutpost.dev](https://sparkoutpost.dev).

## 0.1.0-beta.23

- **Control another computer's Spark.** **Remote control → Other Sparks** adds the Spark Outpost on another of your computers and opens it in its own window, as a paired device of that computer. Once one is saved, the left bar shows a switcher with each Spark's status and how many requests wait there, and each Spark can have its own name and icon.
- **Remote control at your own domain.** Under **How devices reach this computer**, choose **Custom domain** to use an address you run yourself, through a reverse proxy or a tunnel, in place of Tailscale.
- **Cloudflare can set that address up for you.** On macOS 15 or later, **Set it up with Cloudflare** under **Custom domain** takes an address on a domain you have in Cloudflare and your email, then, from one sign-in, creates a tunnel, a DNS record and a sign-in page in your account and turns Remote control on there. Spark keeps only the tunnel's key, in the keychain, and runs the tunnel while it is open. An agent can fill in the address and email when you ask; you still allow Spark on Cloudflare yourself.
- **Share artifacts from your own Cloudflare account.** **Settings → Connectors → Cloudflare** connects a share service in your account: shared pages live there and links can last 7 days. Links from Spark's shared service now last 1 day.
- **Cloudflare sets itself up from one sign-in.** Where this build offers **Set it up for me**, Spark lists the permissions it asks for, creates the share service in your account and shows each step with a fix when one needs you. Once set-up finishes, Spark keeps no access. A set-up that stops at a step holds the sign-in, for up to an hour, until you finish or cancel it.
- **No terminal for the by-hand Cloudflare set-up.** Spark makes the two keys and shows a **Copy** button for each, and fills the upload key in. A new share service is named `spark-outpost-artifact-share`.
- **Shared links at sparkoutpost.dev.** Links from Spark's shared service now read `share.sparkoutpost.dev`; links made earlier keep working at their old address.
- **Scout has a new look.** A flat-based body and a gold ember on the antenna in place of the sparkle, in the app icon, the menu bar and everywhere Scout appears.
- **Docs is easier to find your way around.** Thirteen smaller sections with short names in the left bar, a contents list that works on a phone, and a layout that stays put while pages load.
- Agents can read one Map area's page and save a short cited explanation of it for later chats.
- A command the agent's shell tool refused before it ran now shows as blocked and stays folded, instead of a red failure that opens itself.

## 0.1.0-beta.22

- **Workflows run in the background.** A workflow started by **Run**, a schedule or a trigger no longer holds the chat: keep talking to the chat's agent while it works, and its report arrives as a later turn. On **When it runs**, **Tell the chat's agent only when there are findings** skips the report after a clean run.
- **See what each step is doing.** The workflow card above the message box shows what every step is doing as it runs, also for a review before publishing; **Show in chat** jumps to a step.
- **Follow-up rounds in one card.** Rounds in a row for one pull request fold into one **PR #7 · N rounds** card that sums what they did.
- A workflow's report to the chat's agent holds only its last steps' replies, and the chat no longer scrolls sideways in a narrow window.

## 0.1.0-beta.21

- **Workflows inside workflows.** A workflow step can run another workflow, so you can build one workflow on top of others: in **Steps**, add a step and pick a workflow.
- **Sub-chat reports stay out of the way.** A sub-chat's **Report** in its parent chat is folded to one line and says it is for that chat's agent; select **Report** to read it. A report that arrives during a running turn sits where it arrived, so what you send next lands below it.
- A message you send during a turn now sits above the agent's answer to it, and a queued message from another chat no longer offers **Send now**.

## 0.1.0-beta.20

- **Agents can prepare a connection.** Ask an agent to set up an AI provider or connector: it fills in everything that isn't secret, and you type the key or sign in yourself.
- **Choose the meeting model.** Settings → Notifications → **Meeting notes and questions** picks the provider, model and effort that write a meeting's notes; a new meeting's questions start on the same choice.
- **Live words in meetings.** A meeting's transcript shows the words in grey while someone is still speaking, then replaces them with the finished sentence.
- **PR follow-up on its own agent.** A follow-up round no longer holds the chat: a message you send during a round starts a normal turn, and the chat's agent can stop the round or send it a note.
- **Workflows read any pull request.** A workflow run on a pull request link gets the pull request from GitHub even when the chat has no project or the repository isn't linked.
- **Chats feel quicker.** A sent message shows as a working turn at once, a turn says **starting** until the agent has the message, long chats open at the latest message without jumping, and chats you viewed recently keep following their running turns.
- A Claude agent's long command moves to the background after 30 seconds so it can read your messages, and changing a setting no longer reloads the main window.

## 0.1.0-beta.19

- **Spark Outpost for Windows (alpha).** An unsigned installer for Windows 10 and 11 (x64) is on the website for testing: Terminal sessions that survive a restart, Windows Hello for the privacy screen, the island, jump list and tray, Ctrl shortcuts, and Codex commands in PowerShell checked by the approval gate. Windows SmartScreen warns before it installs; choose **More info**, then **Run anyway**.
- **Calendar: Week view, replies and new meetings.** **Week** sits between Month and Day. Answer a Google invitation with **Yes**, **No** or **Maybe**, and create a Google meeting with **New event**, with guests and a Meet link if you want them.
- **Sign in to MCP servers.** A server reached by URL that uses OAuth shows **Sign in** in Settings → Connectors. Spark keeps the sign-in in the keychain and renews it on its own.
- **A calmer look.** Blobs now mean a Spark: chats, providers and connectors use status marks and tiles, and Sparks → Crew is a list.
- **Faster.** Long chats open and update faster, and turns start sooner.
- Voice starts faster on the first press, a meeting no longer hears its own speakers, and Spark no longer crashes without a microphone. Making a share link copies it.

## 0.1.0-beta.18

- **The chat's agent reads every workflow report.** When a workflow run in a chat ends, however it started (Run, `@`, a schedule, a trigger), the chat's own agent reads each step's reply in the same turn and answers under the run's line: what it fixed, or that nothing needs doing. **Steps** on the line shows the first line of each step's reply; open a step to read all of it. A run you didn't start with `@` never pushes or opens a pull request: its fixes stay in the chat for you.
- **A tidier `@` menu.** It is wider, lists Sparks, Workflows and Files under headings in one list, shows each name above its description, and explains the highlighted row in one line at the bottom.
- The GitHub page's review requests load again, and the working line says what a quiet turn is doing.

## 0.1.0-beta.17

- **Set up a Spark.** A Spark opens on **Setup**: pick its provider, model, effort, mode and autonomy, and **What this means** says whether it only reads, changes files or opens a pull request. Its chats pick up a change from their next turn with one line saying so. **Use for new chats** makes one Spark the default for new chats, and **Used in** lists the workflows and Sparks that name it.
- **One workflow editor.** **Steps**, **When it runs** (schedule and triggers) and **Runs** share one **Save** with a count of unsaved changes, a step opens in an inspector beside the list or graph, and **Run** also takes a message and project. The workflow list shows each one's triggers.
- **Steps may update the branch from its base.** With this switch on, a workflow step on Claude in a chat's own worktree may merge the base and resolve conflicts; pushes stay refused.
- `@` lists every workflow and Spark, and a job handed to a Spark is never read as your message for a push, a pull request or a Spark action.

## 0.1.0-beta.16

- **The resting island shows a recording.** While a meeting is recorded, Scout has a moving red waveform beside it, and the hover line keeps the title, **Open transcript** and **Stop** on one row.
- **Code Mode combines any Spark tool.** A Code Mode script may call every Spark tool its chat is offered, actions included; cards, the agent's mode and the audit apply as for a direct call. Agents are told to use it for three or more reads, parallel reads, or filtering and joining results.
- A message sent during a turn shows its copy button and time beside its status line, no longer over the reply below it.

## 0.1.0-beta.15

- **GitHub page: search, descriptions and Start chat.** Search pull requests with `/` across titles, numbers, repositories, authors, branches, labels, ticket keys and descriptions. Rows show labels and when each was opened and updated; details show branches, the description, changed files, assignees and comments. **Reviewed by you** and **Approved by you** list open pull requests you already reviewed, and **Start chat** opens a chat on a pull request's branch or with its link.
- **Share a pull request review.** A finished review has **Copy review** (Markdown) and **Send to chat**, which attaches it to the pull request's chat, or a new one, without sending.
- **Workflow runs work on the pull request they are about.** A run started in a chat names its pull request: the one your message links to, or the chat's most recently updated open one. When that isn't the branch the chat has checked out, its steps work on a temporary checkout of that pull request, which is deleted afterwards.
- **A recording is visible everywhere.** While a meeting is recorded, Scout wears a red dot, hovering the island shows **Recording** with the meeting's title, elapsed time, **Open transcript** and **Stop**, and the left bar shows a dot on **Today** and a **Rec** item that opens the transcript.
- Spoken commands end about half a second sooner after you stop talking.

## 0.1.0-beta.14

- **Sub-chats replace outposts.** A chat's agent splits a job into sub-chats, nested under it in the Chats side panel, each with its own branch and pull request. The parent's Work panel has a **Sub-chats** tab, each sub-chat reports back, and the parent writes one wrap-up. Agents message other chats with `spark_send_to_chat`. Outposts and their page are gone; chats that were in one stay as plain chats.
- **Workflow runs** show as one line in the chat and a card above the message box, with findings, steps, **Stop** and **Fix** (quotes a finding into your message). **Run in chats…** starts a workflow in several chats at once, and a schedule skips a slot only while its own run is going. Every step is told its project, branch, changed files and open pull request.
- **GitHub page** lists review requests from every repository your account reaches, shows the list beside the details, and the workflow's run list says where each run started and which pull request it was about.
- **Browser pane**: developer tools dock under the page (⌥⌘I), a right-click menu for links and fields, address bar suggestions from your history, a new tab opens your search engine's home page, closing the last tab closes the pane, and a page that asks before leaving shows **Leave** / **Stay**.
- A PR follow-up round shows as a live card while it runs, and a message you send during a round or a workflow shows where it went.
- Toasts share one stack at the top right; Esc or a swipe dismisses them.
- **Enter** sends while dictating, after the last words arrive. Finished sub-agents' faces are dimmed, and the PR row panel is tidier.
- On a phone, one tap on Send sends.

## 0.1.0-beta.13

- **Settings → Health** lists what's broken or quietly ignored.
- **Chat rows** show what the agent is doing, how long a chat has waited for you, or when an unread turn finished. The **Cost** tab adds calls and time by tool, MCP server and skill, and switching models while the prompt cache is warm shows what the next message re-sends. Approving a plan names the chat after it.
- PR follow-up rounds and workflows started in an ongoing chat fold into one row; open it for what Spark sent, the steps and the reply.
- Replies render the inline HTML agents write: `<details>` folds, bold and keys.
- **Compact at a natural break** (on by default) compacts once a plan finishes or a pull request opens, and Claude's `/compact` gets a handoff summary.
- **A chat starts** is a new workflow trigger, and a workflow step's Spark on **Default** takes the chat's agent, model, effort and mode.
- A chat that switches to Auto or Bypass permissions mid-turn closes the read cards the new mode would run.
- **Only notify my devices when I'm away from the Mac** (Remote control, on by default) holds phone pushes until the Mac is idle or locked.
- The chat's context rail shows one line per row, and tool groups open in place. **@** lists workflows beside Sparks.
- The meeting card shows every action on one row, and Spark Island is wider for requests.
- Chat worktrees keep files git ignores, such as `.env`, and are never removed while a tab runs in them. New worktrees start from the latest remote, and you can adopt a pull request in a chat's existing worktree.
- Terminal sessions: Stop from a phone goes through Spark's mod, Claude's idle compaction is off, and usage limits show in **Cost**.
- Steps the agent stopped read **Stopped**, and a turn quiet for over a minute says so. Claude and Codex run on ACP 2.8 with claude-agent-acp 0.108.1.
- Redaction catches passwords in addresses, Basic and Bearer headers, encoded tokens and invisible characters in keys.
- Electron 44.9.1 and other dependency updates with security fixes.

## 0.1.0-beta.12

- **Share…** on an artifact makes a link anyone can open in a browser, with no account: one HTML or SVG version, for 1 or 7 days, optionally behind a passcode Spark makes and never keeps. **Stop sharing** removes the page. Only your own click on the Mac shares; agents, Ask Spark and paired devices can't. The passcode page uses your Spark theme.
- A link's address is derived from its delete key, so nobody else can ever put a page at it, live, stopped or expired.
- The chat's context rail lists its **Artifacts**.
- **Privacy screen** (Settings → General, Mac app): covers Spark's own windows after 1, 5, 15 or 30 idle minutes, when the Mac sleeps or its screen locks, or with **Lock Spark Outpost** (⇧⌘L, the lock above the left bar's clock, the island, the Settings window, and the menu-bar and Dock menus). Touch ID or a 6-digit code unlocks. It never locks the Mac and work keeps running; meeting alerts and notifications still arrive, and with **Hide notification text while locked** they name no chat or meeting.
- **Forgot code?** resets the privacy screen's code after macOS confirms it's you with Touch ID, Apple Watch or your Mac password.
- **GitHub** page in the left bar: the open pull requests that need you, from your linked projects, in four groups (Review requested, Needs fixes, Ready to merge, Waiting on others). **Auto-review** hands a pull request to one Spark or workflow you pick; it posts to GitHub or approves only with the two switches you turn on.
- Chat agents can add, change and delete Sparks and workflows, following their mode like other Spark actions, and run, stop, schedule and set triggers for workflows with `spark_workflow`.
- **⌘1**–**⌘9** open the chats in the list; hold **⌘** to see the numbers.
- The agent's terminal row in a chat is a card. The comment box takes several lines, **Ask about this** is gone (use **Add to chat**), the terminal bar drops the path, and a hidden sidebar stays hidden.

## 0.1.0-beta.11

- **One meeting card** for every alert: it leads with **Join at start** until 2 minutes before, then **Join**; **Snooze until start**, then **Snooze 1 min**; **Join now**, **Open in Today** and **Dismiss** sit under **···**. There is no separate "Before a meeting" alert, and **Join meetings automatically** joins only meetings you accepted.
- With **Take notes when I join a meeting** on, every Join takes notes: buttons, ⌘J, the island, the centre card, auto-join and Join at start.
- **Thinking** expands to show the thought, `/compact` shows a **Compacting the chat** step, and the `/` menu lists Claude's commands again after a chat sat idle.
- A live turn shows one running signal per thing: a described command reads as its description, and the working line says **Working** while a command or sub-agent has its own row.
- Sparks proposed in a chat open in a **review window** with the files in a tree, read marks and formatted Markdown. Empty Crew and Workflows tabs explain Sparks, **Let Spark build one for you** starts the builder chat, and the builder chat resizes.
- Home, Analytics, Remote control and the user guide use more of a wide window. **Tools** is listed inline in the chat's context rail.
- Claude and Codex run on the latest adapters (claude-agent-acp 0.107.3, codex-acp 2.7.0, ACP SDK 2.7).
- Codex chats commit again in their worktree: the sandbox may write the chat branch and the worktree's git data, never other branches, hooks or git config.

## 0.1.0-beta.10

- Hiding or showing the chat list beside a wide Work panel or Browser pane no longer makes the window flicker and stop responding.

## 0.1.0-beta.9

- **Home** is simpler: a headline with your next meeting, the message box, **Needs you** only when something waits, Slack mentions, a **Working set** of running and finished chats, the **Brief** and the week recap.
- The chat's context rail is one full-height panel beside the thread and the message box. **Tools in this chat** opens from **Tools** in the rail, **+** → **Tools…** or `/mcp`.
- **Remote control** has a side panel with the status switch, the address (**Copy**, **Show QR code**), a glance at paired and online devices, and **Hold to disconnect all**. Devices, permissions and activity fold; each permission group opens on its own, and **Cards can be answered from** sits with them.
- User guide pages use more of a wide window, and link columns no longer wrap.
- Corners across the app are smoother squircles on the Mac; circles and pills stay round.
- **Browser view:** the address bar sits at the top with the page tools, the sidebar can hide (⌃⌘S), and **Chat** (⌘⇧O) opens a chat that belongs to the tab, kept per tab while Spark runs. **Hand to chat** is gone.
- Saved sign-ins fill in and sign in on their own sites as soon as the agent asks, with no card.

## 0.1.0-beta.8

- **Settings** has fewer pages: **General** holds your profile, appearance and Notifications; **AI providers** has Providers and Models tabs; **Connectors** has Connectors and MCP servers tabs; **About** holds Updates, Help and Reset. Each connector opens its own page, switches show On or Off, each row has one ⓘ, and long provider and model lists fold.
- The left bar keeps the places you work in. **More** at the bottom holds Pause Spark, Analytics, Docs, Remote control, Settings…, What's new and Send feedback, with a dot when Spark is paused.
- **Sign in with Slack** connects in one click, and Spark watches Slack for messages that @mention you: each shows on Home with Open in Slack and Dismiss, and never counts, chimes or pushes. **Watch for @mentions of me** in Slack settings turns it off.
- **Workflow triggers:** a workflow can run when a turn keeps file changes, before a chat publishes at Full auto → PR (optionally holding on serious findings), on a commit to a branch, or when a Spark pull request opens or gets a new head. **Let runs edit files** lets a workflow's steps leave uncommitted edits.
- **Cards can be answered from** (Remote control page) lets paired devices answer confirmation cards, with **Keep on the Mac** per kind. Spark rules, Mac control and hold-to-confirm cards ask for the device's passkey on each answer.
- Agents can do most of what a person does in Jira: parent, sub-tasks and Team, transitions with fields, comments, links, worklogs, attachments, sprints and versions. Every change shows before and after.
- The context rail shows what the agent can use (skills, commands, MCP servers, plugins and connectors) and the chat's listening ports. A narrow chat floats the rail and the chat list over the thread.

## 0.1.0-beta.7

- **Sparks** has its own page in the left bar, with **Crew** and **Workflows** tabs; Sparks moved out of Settings. A Spark is a folder: its instructions (`SPARK.md`, no length limit), skills and scripts.
- **Workflows** chain Sparks into steps that can wait on each other, with a list editor, a live graph and **Preview**. Run one from **Run**, with `@workflow-id` in a message, or on a schedule (every N minutes, hours, days or weeks). Steps can read and run commands but never edit, commit or push, and a live run view shows each step's time, tokens and cost.
- **Test run** and **Try it** use real agents on a throw-away copy of the project and hold anything that would leave the computer, listed as "would have been sent".
- **Build with an agent** on the Sparks page, or **Ask an agent** on a Spark's page, opens a chat that drafts and changes Sparks, skills and workflows for you. Every change is a card you answer on the Mac.
- A Spark can set **Effort**; its chats and workflow steps start with it.
- **Relay** is removed. Pull request follow-up works as before.
- Chats with a project can read files outside it as their mode allows. Changes outside the project ask, with **Allow for this session**, unless your Spark rules say otherwise. Spark's own data folder stays off limits.
- **Meeting notes (alpha):** ask about a meeting from the chat composer under it, with **Catch me up**, **Suggest a reply**, **Summarize** and more. A meeting with no title gets one from its notes, and **Take notes when I join a meeting** (off by default) starts recording when you press Join or ⌘J in Spark. Transcripts has a live Transcript tab, a delete dialog, a resizable list and new empty and loading states.

## 0.1.0-beta.6

- **Send a test notification** in a paired device's menu on the Remote control page sends one fixed-text push to that device and says what happened.
- Changing the theme spreads with a soft edge. Effort in agent labels reads High, and a sub-agent on another model than the chat shows a **Different model** tag.
- Edits in a chat's work log show the file with +N −M and open to the diff, in every mode. A secret file shows only its path.
- The Map has a **Running chats** switch that marks the files working chats are changing and lists each chat; an area has **Open in chat**.
- A Jira or Linear ticket's detail has a **Linked** section with its parent, subtasks and linked tickets.
- A paired device that loses the Mac says **Can't reach your Mac** and what to try.
- A chat with no title line from the agent takes the title the agent session reports. A name you set is never replaced.
- **Notify when a turn finishes or fails** on the Remote control page (off by default) adds a "Finished" or "Failed" push for a chat. A push about one waiting card opens the chat at that card.
- **Meeting notes (alpha):** **Take notes** on a calendar meeting, or **New meeting** under **Transcripts** in Today, records your microphone and what your Mac plays, shows a transcript labelled You and Others, and writes notes when you stop. Audio is never saved and never leaves the Mac; macOS asks for the microphone and System Audio Recording. On speakers the other side's words can appear twice in the transcript.
- Today has a new look: one card with Month and Day, your reply on each event (Accepted, Maybe, Not answered, Declined), details on hover, and free time marked between meetings in Day.
- The Voice shortcut dictates into the chat you're looking at when Spark is in front; anywhere else it opens the island as before.
- Voice uses one speech model, **Parakeet**; Whisper base and Whisper large v3 turbo are gone and there is no model to pick. If you had chosen a Whisper model, Parakeet downloads by itself the next time Spark starts with Voice on.
- The Mac app checks for an update every hour instead of every 4 hours. With **Download updates automatically** on (the default), a new version downloads in the background as before.
- On a phone, Home rows with several buttons wrap them under the text.

## 0.1.0-beta.5

- Attach PDFs, spreadsheets, CSVs and other files up to 20 MB to a message, not only images and text. Claude reads a PDF up to 10 MB directly; other files are handed to the agent in a private folder that is removed when the turn ends.
- The **Trust this folder?** chip has **Trust**, **Not now** and **Review**, so you answer without opening Agent setup. A folder whose setup changed still asks you to review it.
- The Mac app shows a notice when Spark has no Full Disk Access, with **Open System Settings**, **Remind me later** (two hours) and **Don't ask again**.
- ⌥⌘1 to ⌥⌘9 jump to the left bar items in the order shown.
- The Remote control page is redesigned: setup steps with **Download Tailscale**, paired devices as a compact list, and switches grouped by risk. No switch or default changed.
- Sub-agents show their model and effort wherever they appear. Select an agent in a turn to open its card, with its brief and report formatted like chat; cards are more compact and working agents come first. Many agents or pull requests in one turn fold into one line.
- A tab an agent opened in the Browser pane stays open after its turn, until you close it.
- Changing the theme spreads from the control you used, like ink. Reduce Motion still switches at once.
- **Relay**, a built-in Spark, does pull request follow-up: it acts on failing checks, comments from people with write access and the review bots you list in **Settings → Pull requests**, re-requests review from existing reviewers, and updates a branch that is behind or conflicts by merging its base. There is no round cap. A pull request that turns clean shows "PR is clean · ready to merge".
- When a chat opens a pull request, Spark moves its Jira or Linear ticket to the review status. You can comment on and move tickets from the inbox.
- Home changes through the day, shows tomorrow's meetings in the evening, and has **Allow** and **Deny** on its rows. A failed turn offers **Try again** and keeps your unsent text.
- Calendar: a meeting's reminders stop 5 minutes after its start, **Join at start** opens the link at the start time, **Join opens** sets how early Join works, and every island meeting line has **Dismiss**.
- Links you click in Spark open in a Browser view tab, or in your default browser with **Open links in** (Settings → Browser pane).
- Agents get your login-shell variables for pushes, and can wait for a page element in the Browser pane. Fewer false "sent data" flags for sends to this computer.
- Codex runs on codex-acp 2.6.0 (Codex 0.166). A question Codex asks while it keeps working shows as a question card, and a new Codex session is named after its chat, so Codex makes no extra model call to title it.

## 0.1.0-beta.4

- Three new tints in **Settings → Appearance**: **Blaze**, **Acid** and **Violet**, each with a Cloud Grey light side and a Jet Black dark side. Graphite stays the default.
- Codex modes use Codex's own names: **Approve for me** is now **Auto review**, and the new **Workspace access** mode lets Codex work in the project without asking. Like Auto review and Full access, it shows no approval cards; Spark marks its actions ran without review and flags a crossing of your Spark rules.
- Claude runs on claude-agent-acp 0.101.0 and Codex on codex-acp 2.5.0, with the ACP SDK 2.4. Claude no longer makes model calls Spark can't show or measure: predicted next prompts and compaction of an idle chat are off.
- Home shows a **Week recap** on Fridays from 15:00 (a setting): what you got done, what is in progress, and where someone could help, written by your default provider's middle-tier model from your chats, pull requests and tickets, with **For me** and **For my manager** voices, **Refine** to ask for changes, and Copy. **This week so far** writes one early. Nothing is sent anywhere.
- Ask Spark's **Fast (recommended)** model answers at medium effort instead of low (low where a provider offers low but no medium), unless you pick an effort in **Settings → Spark assistant**.
- The morning brief (on your default provider) and plugin reviews (on Claude) run a middle-tier model at medium effort instead of low (low where a provider has no medium), so they reason a little more before writing. A brief still costs about $0.01.
- Home shows today's meetings once, in **Upcoming**. The brief's calendar block keeps today's free time (the day shape, the longest free block and any focus block) and says how many meetings today has, with **See all in Today**.

## 0.1.0-beta.3

- Ask a chat about a repo it doesn't have, like "the identity repo", and the agent finds it by folder or origin name among your projects and **Repos folders** (Settings → Projects; by default the folders that hold your projects), then asks on a **Link** card in every mode. Linking adds it to the chat from your next message. **Clone a repository…** starts in the first repos folder.
- With GitHub connected, an agent can search your account and organizations for a repo that isn't on this Mac (`spark_github_repos`) and ask on a **Clone and link** card, in every mode, to clone it into your first repos folder and link it from your next message; a repo already on this Mac with the same origin gets the **Link** card instead. To answer a question it can make a shallow, read-only copy (`spark_research_repo`): no hooks, submodules or LFS files, reused in the chat and deleted with it, in a temporary folder Claude reads without a prompt per file. Searching and copying follow the agent's mode, count as reading work data, and are not offered to Ask Spark; a turn from a paired device needs **Link a new folder or clone a repo**.
- The chat column is wider (880px instead of 760px), so tables and code blocks in replies fit better.
- Reply text is 15px with tighter line and paragraph spacing, interface text is 14px, and headings, bold text and inline code are lighter.
- A working chat's title in the chat list pulses slowly, and keeps pulsing while you read instead of stopping after a few seconds. It stops when Spark is in the background or Reduce Motion is on.
- When an agent edits a file without asking (Bypass permissions, Accept edits, or Codex Approve for me and Full access), Spark keeps the file's text from before the edit even if the agent writes it at once. Before, the Kept record could miss that file and undo could leave it empty.

## 0.1.0-beta.2

- Spark Outpost needs macOS 13 or later, as its Electron version does; the app, download pages and site no longer claim macOS 12.
- When the agent compacts its context mid-reply, the work log shows one **Context compacted** line (or a warning when it fails) instead of a "Compact conversation" step.
- Short-lived agent sessions Spark never resumes (model checks, child runs without a session, plugin reviews) are deleted from Claude Code's and Codex's own session lists when they end, where the agent supports it.
- A port that a chat's shell tab, Terminal session or agent command listens on shows on the chat's row, like `:5173`; in the Mac app, selecting it opens that page in the chat's Browser pane.
- **Jump to latest** sits under the middle of the chat again when the context rail is open, instead of the middle of the whole window.
- A **Custom endpoint** provider runs chats on any server that speaks the Anthropic Messages API, such as Ollama, LM Studio, a llama.cpp server or LiteLLM: enter its address (https, or http on localhost), model, an optional fast model and an optional API key in Settings → AI providers, then **Test connection**. The settings and key are kept in the keychain; it runs the claude CLI in the same clean, isolated environment as Z.ai.
- A **Custom endpoint** with an API key can send it as **Authorization: Bearer** (the default, as before) or **x-api-key**, for servers such as Anthropic's API that read only that header. The connection test and chats send the same header, the choice is kept with the key in the keychain, and endpoints saved before keep Bearer.
- A Terminal session can run Gemini CLI, OpenCode or Amp when it is installed. Spark starts it with no arguments in the chat's folder and records only that it started and whether it is running: no steps, usage, approvals, Spark tools or paired-device messages. An agent that is not installed shows as **Not installed**.
- Fixes for rare races: agent error output printed as a turn ends is kept in that turn's audit, a crash while dependencies install no longer leaves the old installer running, a message held for a stopped turn is marked missed instead of queued again, and cancelling GitHub App sign-in waits for its last check to finish before it answers.

## 0.1.0-beta.1

- First public beta. Run Claude Code and Codex side by side on your Mac: chats, Terminal sessions, outposts of chats that work together, the Browser pane, Spark Island, tickets, calendar, voice and Mac control.
- Spark Outpost is source available under the Functional Source License (FSL-1.1-MIT): use it, change it and share it for anything but a competing product. Each release becomes MIT two years after it ships.

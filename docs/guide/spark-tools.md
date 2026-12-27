---
title: Spark tools for agents
section: Reference
type: reference
order: 1250
summary: What agents can look up about Spark, the confirm card they show before acting for you, and what they never see.
---

## Tools that read

| About                                                    | Tool                                                                                                                  |
| -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| What needs you, failed chats, flagged tickets            | `spark_attention`                                                                                                     |
| All chats (`audit=true`, `includeArchived=true`), search | `spark_chats`, `spark_chat`, `spark_chat_history`                                                                     |
| A run or task: plan, files changed, cost                 | `spark_run`, `spark_task`                                                                                             |
| Spend, activity, analytics, morning brief                | `spark_spend`, `spark_activity`, `spark_analytics`, `spark_brief`                                                     |
| Pull requests, checks, reviews                           | `spark_pull_requests`, `spark_pr`, `spark_pr_follow_up`                                                               |
| Setup and camps                                          | `spark_providers`, `spark_models`, `spark_connectors`, `spark_settings`, `spark_projects`                             |
| The Map, an area, what breaks if a file changes          | `spark_map`                                                                                                           |
| Where code lives; a repo here, on GitHub                 | `spark_find`, `spark_find_repo`, `spark_github_repos`, `spark_research_repo`                                          |
| MCP servers and where each is on                         | `spark_mcp_servers`                                                                                                   |
| Open terminals                                           | `spark_terminals`                                                                                                     |
| The Browser pane                                         | `spark_browser_tabs`, `spark_browser_read`, `spark_browser_screenshot`, `spark_browser_logs`, `spark_browser_preview` |
| Saved sign-ins, without values                           | `spark_browser_signins`                                                                                               |
| Tickets, one in full, a search                           | `spark_tickets`                                                                                                       |
| Sparks, [their files](crew-files.md), `@` mention jobs   | `spark_sparks`, `spark_crew`, `spark_chat`                                                                            |
| Chat SQL                                                 | `spark_db_schema`, `spark_db_query`, `spark_db_write` (always asks)                                                   |
| Run audit, unreviewed calls, paging (`stepOffset`)       | `spark_audit`                                                                                                         |
| How Spark works, this guide                              | `spark_guide`, `spark_docs`                                                                                           |
| [Calendar](calendar.md#let-agents-use-it)                | `spark_calendar`                                                                                                      |
| [Jira](jira-tools.md), Confluence or ServiceNow          | `spark_jira`, `spark_confluence`, `spark_servicenow`                                                                  |

## Combined reads

| Operation                                                           | Tool            |
| ------------------------------------------------------------------- | --------------- |
| Combine three or more calls (on; [turn off](settings.md#code-mode)) | `spark_execute` |

## Tools that act

| Action                                                                                                | Tool                                                                                                    |
| ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Create, comment on, move or assign a ticket                                                           | `spark_create_ticket`, `spark_comment_ticket`, `spark_transition_ticket`, `spark_assign_ticket`         |
| Schedule a PR check, manage a fix round, post a review                                                | `spark_pr_follow_up_round`, `spark_github_review_post`                                                  |
| Push the chat's branch, open its PR                                                                   | `spark_push`, `spark_pull_request` (no card)                                                            |
| Change a Spark, its files or a workflow; run one, or hand a Spark a job                               | `spark_create_spark`, `spark_update_spark`, `spark_crew_edit`, `spark_workflow`                         |
| Manage MCP servers                                                                                    | `spark_add_mcp_server`, `spark_update_mcp_server`, `spark_switch_mcp_server`, `spark_remove_mcp_server` |
| Open a site, act, debug                                                                               | `spark_browser_open`, `spark_browser_act`, `spark_browser_devtools`                                     |
| Sign in, or hand you the tab (always asks)                                                            | `spark_browser_sign_in`                                                                                 |
| Use a [Mac app](mac-control.md)                                                                       | `spark_mac_apps`, `spark_mac_read`, `spark_mac_act`                                                     |
| Run a command past the turn                                                                           | `spark_terminal_run`                                                                                    |
| Show a page beside the chat; save a Map note                                                          | `spark_artifact`, `spark_map_note`                                                                      |
| Change a calendar event, invite, reply                                                                | `spark_calendar_edit`                                                                                   |
| [Change or delete Jira](jira-tools.md); change ServiceNow                                             | `spark_jira_edit`, `spark_servicenow_edit`                                                              |
| Change Confluence pages                                                                               | `spark_confluence_edit`                                                                                 |
| Edit [Spark rules](protected-paths.md#spark-rules) or a [plugin](use-claude-plugins.md) (always asks) | `spark_rules_edit`, `spark_plugins_edit`                                                                |

`spark_link_repo` and `spark_clone_repo` always ask ([repos](link-a-repo.md)). `spark_memory_suggest` suggests a [memory line](camp-briefing.md#keep-what-an-agent-suggests) you keep.

[Messages](chat-messages.md) (`spark_send_to_chat`) and [splits](split-into-threads.md) (`spark_threads`) are never your message. A thread's task turn states its [report](thread-reports.md) with `spark_thread_result`. `spark_stop_chat` also [settles](threads.md#settle-a-thread) the chat's finished thread.

MCP server cards show the command; fill values in **Settings → Integrations → MCP servers**.

## Ask Spark tools

[Ask Spark](companion-quick-chat.md#let-ask-spark-act) gets these too, minus publishing, follow-up, terminal runs, sign-ins, threads, artifacts, memory, Spark rules, plugins and repo copies. Its own:

| It can                                        | Tool                                                                                                                    |
| --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Act on chats, Spark, tickets, Spark jobs      | `spark_start_chat`, `spark_stop_chat`, `spark_archive_chat`, `spark_pause`, `spark_start_ticket`, `spark_hand_to_spark` |
| Answer a card with **Allow once** or **Deny** | `spark_answer_card`                                                                                                     |
| Tidy the Inbox, meetings                      | `spark_clear_finished`, `spark_set_aside`, `spark_meeting`                                                              |

## When actions ask first

| Agent mode                                                           | Spark                                            |
| -------------------------------------------------------------------- | ------------------------------------------------ |
| **Auto**, **Bypass permissions**, **Auto review** or **Full access** | At once, with a link.                            |
| **Accept edits**                                                     | Does it if your message asked; otherwise a card. |
| **Manual**, **Plan** and read-only modes                             | Always a card.                                   |

![A Create this ticket card with editable title, description, type, priority and labels](images/spark-tools-action-card-light.png)

Edit, then confirm or **Don't**; the card shows the result or **Try again**.

## Commands after the turn

`spark_terminal_run` runs a dev server or watcher outside the sandbox, untimed, until you stop the turn or quit. Modes that don't ask start it unreviewed; others ask **Allow once** or **Reject**.

[Protected paths](protected-paths.md) and push rules hold in every mode. Read-only and no-camp turns are refused.

## Reviews

`spark_github_review_post` can `comment`, `approve`, `reply`, add inline comments, `update` its review; approve stops after a failed, partial or blocked step.

## What the tools never return

| Never returned               | Instead                                               |
| ---------------------------- | ----------------------------------------------------- |
| File contents                | `spark_find` gives files, functions and line numbers. |
| Your terminals' output       | Its name, folder and running program.                 |
| Password and card fields     | `[masked]`; painted over in screenshots.              |
| Secrets, API keys and tokens | Redacted before agents see them.                      |

`spark_prepare_setup` prefills a provider, connector or [Cloudflare](reach-with-cloudflare.md) form; you type the key or sign in.

After private reads, Spark notes [sends elsewhere](approvals.md#sending-data-out-after-reading-secrets).

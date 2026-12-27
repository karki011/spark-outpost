# Website feature check

Checked on December 27, 2026 against `origin/main` at `903d523b1` and the beta release notes: the user guide, the desktop changelog (stable 0.1.7, beta 0.1.8-beta.2), the hosted README and the app code. Check it again before each deploy.

## Rule

The site shows only what a stable download does. Beta and alpha features wait, or carry the label.

## Where each feature appears

| Feature                                                                      | State                | On the site                       |
| ---------------------------------------------------------------------------- | -------------------- | --------------------------------- |
| Claude Code and Codex side by side, own worktree                             | Stable               | Hero                              |
| Tickets from Jira, Linear, GitHub, ServiceNow                                | Stable               | Ticket journey, developer section |
| Threads from any chat in a camp                                              | Stable               | Ticket journey                    |
| Approvals, agent modes                                                       | Stable               | Hero, ticket journey, Security    |
| A different model checks each thread                                         | Stable (0.1.6)       | Ticket journey                    |
| Proof in the pull request                                                    | Stable (0.1.6)       | Ticket journey                    |
| PR follow-up, never merges                                                   | Stable               | Ticket journey                    |
| Audit with linked entries and export                                         | Stable               | Homepage, Security                |
| Company rules file                                                           | Stable               | Homepage, Security                |
| Sparks and workflows, publish hold                                           | Stable               | Crew section                      |
| Pull request reviews                                                         | Stable               | Around camp                       |
| Revert a run or a file                                                       | Stable               | Around camp                       |
| Browser pane, saved test sign-ins                                            | Stable, Mac          | Around camp                       |
| Map                                                                          | Stable               | Around camp                       |
| Cost of merged pull requests                                                 | Stable (0.1.6)       | Around camp                       |
| Phone, Spark Island                                                          | Stable               | Around camp                       |
| Pilot, Guide me, hands-free questions and optional ElevenLabs speech         | Beta (0.1.8-beta.2)  | Home, Features, Security and docs |
| Camp briefings and suggested lines                                           | Beta (0.1.8-beta.2)  | Features and docs                 |
| Voice                                                                        | Stable, Mac          | Around camp                       |
| Meeting notes                                                                | Alpha                | Around camp, labelled alpha       |
| Z.ai, local models                                                           | Stable               | Developer section                 |
| Agents from the ACP registry                                                 | Stable (0.1.6), Mac  | Developer section                 |
| Hosted Spark                                                                 | Claude and Z.ai only | Homepage, Security                |
| Ask aside, recover discarded work, cloud delete confirmation, PR score goals | Beta (0.1.8-beta.1)  | Not until 0.1.8 is stable         |
| Calendar, Slack through slackcli, Mac control, connectors, plugins           | Stable               | Features page and docs            |

## Limits the copy must respect

- Hosted runs do not use Codex, and agents share one container.
- Spark rules do not apply in Terminal sessions.
- Modes that never ask, such as Codex Full access, can act before Spark can stop them. Spark flags a crossed rule afterward.
- When Codex falls back to its own sandbox, the block on Spark's data and rules files may not apply.
- Taking someone off a hosted Spark's email lists works after the container restarts.
- Other ACP agents cannot run threads, workflows or reviews, and are marked **Not reviewed by Spark**.
- Spark runs no tests itself. The agent runs them and reports the result.
- The record cannot show that its newest entries were deleted. Detailed logs are kept for 14 days by default.
- The phone needs Tailscale or Cloudflare.
- Slack uses slackcli, an unofficial tool.

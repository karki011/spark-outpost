---
title: Let an agent start runs
nav: Agent access
section: Projects and shipping
type: how-to
order: 788
summary: Give another agent a token for hosted runs.
---

About 2 minutes. A hosted Spark, signed in.

## Make a token

1. In the section list, select **Agent access**, then **Create agent token**.
2. Name it, pick its repositories and what it may do: **Start runs**, **Read runs**, **Follow up and stop**. Tick **May open pull requests** only if its runs should open one.
3. Pick when it expires, then **Create**.
4. Copy the token and the signing key. Spark shows them once.

## What the agent calls

It sends `Authorization: Bearer <token>` to the Spark's address:

| Call                                 | Does                                                                                           |
| ------------------------------------ | ---------------------------------------------------------------------------------------------- |
| `POST /api/agent/runs`               | Starts a run: `repo`, `task`, optional `baseBranch`, `publish` (`pr` or `keep`), `callbackUrl` |
| `GET /api/agent/runs/<id>`           | Status, waiting cards, branch, `prUrl`, `prState`, last reply                                  |
| `POST /api/agent/runs/<id>/messages` | Sends a follow-up                                                                              |
| `POST /api/agent/runs/<id>/stop`     | Stops the current turn                                                                         |
| `POST /api/agent/mcp`                | The same as MCP tools                                                                          |

A `callbackUrl` gets a `POST` when a run needs you, opens a pull request, finishes, fails or stops. It needs **Read runs**. Check its `X-Spark-Signature` (`t=<time>,v1=<HMAC-SHA256 of "<time>.<body>">`) with the signing key.

## What stays with people

Runs belong to the person who made the token and show on **Runs**. A token can't answer an approval card: cards wait for that person or an admin. What the agent writes is never treated as that person's own message.

## Revoke a token

Select **Revoke**, then **Revoke** again. The agent is refused at once; its runs keep going. Admins can revoke anyone's token.

**Next:** [Watch every run on Spark Run](spark-run.md)

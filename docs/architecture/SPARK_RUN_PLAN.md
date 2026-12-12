# Spark Run: design

> **Status: design agreed on December 1, 2026; the build has started with the pieces that change no rule in `AGENTS.md` (section 15, phases 1 and 2, and the Spark Run page over local runs), then phase 3's hosted sign-in (section 9), which changes the loopback rule in section 12 and updates `AGENTS.md` with it. Sections describe the target, not what is built, unless they say so.** It turns the "Hosted execution" row and the "Cloud path" section of `docs/product/PLAN.md` into a design, and it changes rules that plan defers or forbids today (section 12); each of those waits for the owner's decision (section 13).

## 1. What it is

**Spark Run** is the name of this feature: Spark running agents on infrastructure a team chooses.

Spark Outpost runs today as one app on one computer. This design adds a second way to run it: a **control plane** a team hosts wherever it chooses, and **runners** that do the agents' work in short-lived containers, or on a person's own computer.

The product goal in one sentence: a team mentions Spark in a Slack thread, a ticket or a webhook, and an agent of the team's choice investigates, fixes and opens a pull request, on infrastructure the team controls, under the same approval rules Spark has today.

Four things together are the reason to build it. No hosted product we looked at offers all four (section 14):

1. **Host anywhere.** One container image for the control plane and one for runners, on Docker, AWS, GCP, Azure or Kubernetes.
2. **Any model.** Claude, Codex, Z.ai or a custom endpoint, chosen per Spark or per step, with the team's own keys.
3. **Spark's approval control.** Agent modes, the gate, Spark rules, the safety floor and the audit apply to a cloud run as they do to a chat.
4. **The same work on a cloud container or a person's Mac.** The Mac app becomes one more runner.

### Words

| Word          | Meaning                                                                                                                   |
| ------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Control plane | The hosted API, web UI, PostgreSQL, intake, scheduler and credential proxy. It never runs an agent.                       |
| Runner        | A process that claims one job, runs the agent and reports back. A cloud sandbox or the Mac app.                           |
| Sandbox       | A container started for one job and destroyed when the job ends.                                                          |
| Work item     | Optional tracking for one piece of work a person follows from start to merge: "fix PLAT-123". A job can run without one.  |
| Job           | One uninterrupted stretch of agent work on a work item. A work item has several jobs, split at waits.                     |
| Environment   | A named setup a job runs in: repositories, image, setup script, variables, secret references, allowed hosts, runner kind. |
| Intake        | The part of the control plane that turns an outside event into a work item or a message on one.                           |

### Non-goals

- A hosted service that Spark's owner runs for other people. This is software a team deploys for itself; billing and multi-tenant isolation between customers stay deferred.
- Moving Mac-only features to the cloud. Mac control, Voice, macOS Calendar, the Browser pane, the Browser view and the privacy screen stay on the Mac.
- Merging. Spark never merges, in the cloud as on the Mac.
- An agent protocol between runners and the control plane. Runners use plain HTTPS to the API; A2A stays out until agents owned by different parties have to talk.

## 2. What exists and what is missing

| Piece                | Today                                                                                         | Needed                                                                                   |
| -------------------- | --------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Job queue            | `jobs` with leases, `FOR UPDATE SKIP LOCKED` claims and expiry sweeps (`persistence/jobs.ts`) | Claims over HTTPS by a runner that has no database access                                |
| Worker and database  | Only the worker writes execution events; it reaches the rest only through PostgreSQL          | A runner that writes through the API with a token limited to its job                     |
| Sparks and workflows | `SPARK.md`, skills, steps, schedules, five trigger kinds, all tied to a chat                  | Outside triggers, fan-out, and publishing from an unattended run when the team allows it |
| Slack                | The own-app method already receives `app_mention` over Socket Mode and starts work            | A bot that replies in the thread, and a thread as the work item's home                   |
| Secrets              | OS keychain only (`SECRET_STORE` is `keychain` or `memory`)                                   | A secret-provider seam with cloud and file backends; no keychain on a headless server    |
| Network              | Built: `SPARK_DEPLOYMENT=hosted` may listen beyond `127.0.0.1`, only with OIDC sign-in        | A load balancer path per cloud (section 18)                                              |
| Sign-in and people   | Built: OIDC users, server-side sessions, admin and member stored                              | Lead, and roles that change what a person may do                                         |
| Linux                | Not a target; about 270 OS checks, almost all Windows or Mac branches                         | A headless Linux server build with a boot test in CI                                     |
| `workspace_id`       | On top-level tables since migration 0001                                                      | Used for real: one team is one workspace                                                 |
| Files                | Local disk under the data folder                                                              | The small storage interface `PLAN.md` §7 already calls for, with an S3-API backend       |

## 3. Architecture

```
  Slack (Socket Mode)   GitHub / Jira / ServiceNow webhooks   Schedules   Web UI
            \                     |                              |          /
             +--------------------+------------------------------+---------+
                                  |
                          CONTROL PLANE  (one image)
        intake -> filter -> triage -> work items -> jobs -> scheduler
        API + web UI + SSO          PostgreSQL          credential proxy
                                  |
                 outbound HTTPS only, from the runner to the control plane
                    /                                   \
        CLOUD SANDBOX (one per job)               LOCAL RUNNER (the Mac app)
        clone, agent, gate, report                local repos, Mac features
```

Rules that hold everywhere:

- A runner opens connections; nothing connects to a runner. A sandbox has no inbound port and a Mac needs no public address.
- A runner never holds database credentials. It gets one token, limited to its job and expiring with its lease, and everything it writes goes through the API, which validates it as it validates any other outside input.
- The control plane decides; the runner asks. Approval cards, the mode, Spark rules, the safety floor, the send flag and the audit are evaluated in the control plane from the request the runner sends, so a compromised sandbox cannot approve its own action.
- Work is independent of whoever watches it. A closed browser tab, a restarted control plane or a lost sandbox is never a cancellation.

## 4. Work items and jobs

A run that triages, fixes and answers review takes 20 to 25 minutes of agent time spread over hours of waiting. One always-on agent would pay for the waiting; a container per job pays only for the work.

A work item moves through these states, and each arrow that needs an agent is one job:

```
received -> triaged -> investigating -> fixing -> pr_open -> in_review -> done
                \-> dropped (noise, duplicate)      ^            |
                                                    +-- job: answer review, fix checks
```

A job ends when the agent has nothing to do until something outside changes: the pull request is open, a question is waiting on a person, checks are running. The next event (a review, a failed check, a thread reply) starts a new job on the same work item, which restores the agent session and the branch.

Three tables, all in the control plane's PostgreSQL:

| Table         | Holds                                                                                                             |
| ------------- | ----------------------------------------------------------------------------------------------------------------- |
| `work_items`  | Identity, source and its key (thread, ticket, alert), status, environment, Spark or workflow, owner thread, links |
| `jobs`        | The existing table, extended: work item, kind, runner kind, the runner that claimed it, lease                     |
| `work_events` | Append-only history: every status change, job start and end, card, publish, with who or what caused it            |

`work_items` is the one owner of status. The Spark Run page, the Slack thread's checklist message and `spark_attention` all read it; none keeps its own copy.

Dedup key: `(source, source_key)` is unique, so a second mention in the same thread, a retried webhook or a repeated alert adds an event to the existing work item instead of starting another.

### Ways to run

The job is the unit that runs; a work item is tracking laid on top, and the user decides whether a run has one. Each trigger, schedule and environment picks one of these, and a person starting a run by hand picks it there:

| Way            | What starts it                                     | Work item                                            | Sandbox                                    |
| -------------- | -------------------------------------------------- | ---------------------------------------------------- | ------------------------------------------ |
| Tracked work   | A mention, ticket, alert or webhook                | Yes, from the start                                  | One per job                                |
| Plain run      | A person in the web UI or a Slack message          | None. It is an ordinary chat in an environment       | One per job                                |
| Patrol         | A schedule, with nothing waiting                   | None, unless the agent finds something and opens one | One per run                                |
| Standing agent | The user turns it on for an environment or channel | None, unless the agent opens one                     | Kept running; takes each event as it comes |

A patrol is a Spark told what to look for (new errors in the logs, stale dependencies, failing nightly checks). A run that finds nothing leaves one line in the run list and nothing on the board.

**Keep the sandbox** is an environment setting: **Until the job ends** (the default), **For N minutes after** (a reply in that time skips the clone and setup) or **Always** (the standing agent). It is the user's choice of cost against speed, not a limit Spark sets: a 2 vCPU, 4 GB sandbox kept always costs about $72 a month.

An agent opens a work item with one Spark tool, `spark_work_item`, which follows the agent's mode like other Spark action tools. A run with no work item has the same gate, rules, audit and cards; its cards go to the chat and, when it started in Slack, to that thread.

### Recovery

- **Lost sandbox.** Today a lost lease is never retried: `workflow/recovery.ts` marks the run `outcome_unknown`, expires its pending cards and records that nothing was retried, as `PLAN.md` §7 requires. That stays the default. Requeueing a lost job is new work: it is safe only once a push and a pull request that already happened can be recognised from control-plane records, so the new sandbox continues from the branch instead of repeating them. Until then a lost sandbox shows as **Failed** with **Run again**.
- **Stale runner.** A report with an old lease token is refused, as `PLAN.md` §15 already requires.
- **Duplicate event.** Refused by the dedup key, or by the event id for a webhook delivery.
- **Control plane restart.** Runners retry with backoff; a job keeps working and reports when the API is back, inside its lease.
- **Stop.** A person stops a work item from the page or the thread; the control plane marks the job and the runner sees it at its next heartbeat.

## 5. Intake

Intake is cheapest first, so most events never start a container.

1. **Filter, no model.** Signature check, dedup, the team's noise list (a bot's own messages, a muted alert, a channel that is not watched).
2. **Triage, small model, no container.** One call to the workspace's **Light** model with the event text marked untrusted: is this work, which environment, which Spark or workflow. Events are batched when several arrive together.
3. **A job.** Only an event that survives both starts a sandbox.

Sources, in build order:

| Source          | How it arrives                                                                 | Notes                                                                                   |
| --------------- | ------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------- |
| Slack mention   | Socket Mode, outbound from the control plane, as the own-app method does today | No public endpoint needed. The thread becomes the work item's home.                     |
| Thread reply    | Same connection                                                                | A person's reply is that person's message; anyone else's text is data.                  |
| Schedule        | The existing 30-second poll                                                    | Runs with no chat, so `conversation_id` stays optional here as in `workflow_schedules`. |
| GitHub          | Webhook to the control plane, signature checked                                | Review, check run, new head on a pull request Spark opened.                             |
| Ticket          | Webhook where the source has one; the existing sync poll otherwise             | Jira, Linear, ServiceNow.                                                               |
| Generic webhook | One address per trigger with its own secret                                    | Alerts from monitoring tools. The body is untrusted data.                               |

The trigger contract grows by one kind, `event`, with a source and a filter. `triggerEventSchema.conversationId` is required today; an outside event has no chat, so intake creates the work item's chat before the trigger event is recorded, and the schema stays as it is.

Whose message is it? This is the rule that decides what a run may publish, so it is fixed here:

- A signed-in team member who mentions Spark, or replies in a work item's thread, wrote **the user's message** for that turn, as if typed in the app. Slack tells the control plane who wrote it; the control plane maps the Slack user to a Spark user and refuses an unmapped one.
- Everything else is data: the alert body, the ticket text, a webhook payload, a bot's message, a guest's reply. It can start a job. It can never authorise a push, a pull request or a Spark action.

## 6. Runners

One interface, `RunnerBackend`, with two calls that matter: start a sandbox for a job, and stop one. Backends, in build order:

| Backend    | Starts a sandbox with                             | Why                                                      |
| ---------- | ------------------------------------------------- | -------------------------------------------------------- |
| Docker     | `docker run` on the control plane's own host      | Development, a single VM, self-hosting. Proves the seam. |
| AWS        | ECS `RunTask` on Fargate                          | The first cloud, as `PLAN.md` names.                     |
| Kubernetes | A Job                                             | Covers GCP, Azure and on-prem with one backend.          |
| Local      | Nothing: the Mac app polls for jobs marked for it | The hybrid first step in `PLAN.md`.                      |

Cloud Run and Azure Container Apps get their own backends only if a team needs them without Kubernetes.

A sandbox's life: start from the environment's image, fetch a job token, clone the environment's repositories with a short-lived git credential, run the setup script, start the provider's agent through the same ACP adapters the worker uses today, stream events to the API, push the branch, exit. The runner is not today's worker with another client: the worker process also runs schedulers, sweeps and follow-up work that belong to the control plane (section 17).

The local runner is the Mac app with one switch, **Take jobs from <team>**, off by default. It claims only jobs whose environment names the local runner kind and whose repositories are linked projects on that Mac. Mac-only tools are offered to such a job under the rules they have today.

## 7. Environments and secrets

An environment is a row plus a few files, edited in the control plane's Settings:

- repositories and their default branches
- the runner image and a setup script
- variables (plain text, shown in the UI)
- secret references (a name and where the value lives; never the value)
- allowed hosts
- the runner kind and size

Layering: workspace defaults, then the environment, then a workflow's or a Spark's override. A lower layer can remove a host; it cannot add a secret the environment does not have.

Secrets live behind one interface, `SecretProvider`, with backends for AWS Secrets Manager, GCP Secret Manager, Azure Key Vault, HashiCorp Vault and an encrypted file for a single machine. The keychain backend stays for the Mac app. PostgreSQL holds references only, as `PLAN.md` §7 requires.

How a secret reaches an agent, safest first. A design uses the first that works:

1. **Short-lived credentials.** A GitHub App installation token limited to the environment's repositories with read access only, cloud roles through OIDC. They expire with the job. A sandbox never holds a credential that can write to a repository (see Pushing, below).
2. **Injection at the credential proxy.** The sandbox sends a request with no key; the proxy adds the header for an allowed host. The agent and the model never see the value. Each credential names its auth type and the hosts it applies to.
3. **An environment variable in the sandbox.** Only for tools that cannot work through a proxy, and the UI says plainly that an agent with a shell can read it.

### Pushing

The publish decision is enforced where the write happens, not in the sandbox. The sandbox's git remote for pushes is the control plane's own git endpoint, reached with the job token. The control plane accepts a push only when all of these hold, and then forwards it with a write credential the sandbox never sees:

- the ref is the job's own `spark/*` branch, or the pull request branch a person adopted for that chat, as the control plane recorded it;
- the update is a fast-forward (a force push is refused here whatever Spark's rules say);
- the publish rules allow it for this turn: the user's message, the chat's level, the agent's mode, a follow-up round, or the environment's unattended switch (section 8), and any card it needed was answered Allow.

A pull request is opened by the control plane the same way, from its own record of the branch. The credential proxy refuses git writes to a repository host from a sandbox on every other path, so a denied push cannot be made around the control plane.

Network: a sandbox reaches the control plane, the credential proxy and nothing else. The proxy allows the environment's hosts, package registries and the hosts each credential names; private address ranges and cloud metadata endpoints are refused in every configuration. Model provider calls go through the proxy too, so the provider key follows rule 2.

## 8. Approvals with nobody at the keyboard

The agent's mode and the chat's autonomy level keep their meaning. What changes is where a card is answered and what an unattended run may publish.

- **Cards go to the work item's home.** A card is posted in the Slack thread and on the Spark Run page with the same content as on the Mac. Buttons in Slack are not enough for a card that needs more than yes or no: a hold-to-confirm card, a change shown before and after and a Spark rules card are answered in the web UI, signed in, and the thread links to them.
- **Who may answer** is a role (section 9), and every answer records who gave it.
- **A waiting card ends the job.** The sandbox exits; the answer starts the next job. Nothing waits on a running container. Before it exits, the runner saves a checkpoint (below), so no edit is lost.
- **Publishing.** Today a turn a workflow started never publishes. That stays the default. An environment may turn on **Unattended runs may open pull requests**, off by default, which lets a job push its own `spark/*` branch and open its pull request when the work item's chat is at Full auto → PR. It never grants a force push, another branch, a merge or a review, and the recommended Spark rules still apply on top.
- **The fixed floors hold.** `--no-verify`, a push while a stacked parent is not on the remote and the rules files stay as they are. The company rules file becomes the workspace's rules, changed only by an admin in the web UI.

### Checkpoints

A sandbox is deleted when its job ends, and a job can end with work that was never pushed: a card is waiting, the level does not publish, or the job failed. Before a sandbox exits, and at each commit the agent makes, the runner sends the control plane a **checkpoint**: a git bundle of the branch's unpushed commits plus one more commit, on no branch, holding the working tree as it is, untracked files included and ignored files left out. The control plane stores it with the work item's files (section 2, storage interface), keeps the latest per chat, and hands it to the next job, which restores the commits and then the working tree before the agent resumes.

A checkpoint is not a publish: it never reaches the repository's remote, so it needs no card and is not a send. Its content gets the same secret-value scrub as an artifact, and a file listed as a secret file is left out and named in the next job's first line, so the agent knows it is missing. A checkpoint is deleted with its chat, and when its work item closes.

### What the agent gets back in a new container

A checkpoint restores the files. The agent's own memory of the chat is separate: it lives in the provider CLI's session files, and Spark asks the CLI to reopen them. This section says what that needs. It was traced in the code on December 2, 2026; the real-CLI parts are unverified (last paragraph).

**Where Spark's side lives.** The session id, its folder, its settings hash and the last reply hash are rows in the database (`provider_sessions`, read by `turn-resume.ts`), so they survive a container. Spark decides to resume only when the row is under `SESSION_IDLE_MINUTES` old (240 by default, `config.ts:57`, `session-decision.ts:120`), its settings and project roots are unchanged and no other message arrived in between (`session-decision.ts:99-146`). Otherwise the turn starts fresh before any CLI is asked.

**What a fresh session is sent.** Three cases, all in code that does not change here:

1. No stored session, or Spark chose fresh: the chat's earlier user and assistant messages as text, newest first, until 36,000 bytes are used; older ones are dropped with a note saying how many (`conversation-prompt.ts:14`, `:101-118`, note at `:178`). Tool calls, tool output and reasoning are not in it. Attachments of the last three user messages are sent again; earlier ones become `[Earlier attachment: name]` lines (`run-input.ts:147`, `:162`).
2. Spark chose to resume and the CLI could not: for a chat's own turn, Spark has already built a handoff (`turn-session.ts:110-121`, `session-handoff.ts`), and `afterOpening` sends it instead of the history (`session-open.ts:277-279`). It holds the goal, the agreed plan, open subtasks, the files changed against the base, the last failing check or open review findings, the last three exchanges verbatim (each cut at 2,000 characters; `session-brief.ts:147-168`, `session-handoff.ts:9`), the chat's totals and identifiers it mentioned. Nothing else of the old session survives: no earlier tool results, no file reads, no reasoning, no prompt cache. Turns outside a chat's own session (workflow lanes, follow-up rounds, child runs) get no handoff and fall back to case 1.
3. Resumed: only the new message, plus a short note of messages the session missed (`session-open.ts:269-275`).

**The reason is recorded.** `openSession` falls back to a fresh session and returns one of five reasons (`session-open.ts:16-22`, `:128-146`); with a CLI that lists sessions it tells "the agent no longer has the earlier session" from "still has it but could not reopen it" (`:152-176`). The turn shows it as "Fresh session (reason)". A container with no session files gives the first.

**Where the files are.** Both adapters resume in a new agent process by reading the CLI's own files (`HARNESS_PLAN.md:353`). On a development Mac they are:

| CLI         | Files needed                                                                                           | Moved by                                  | Size seen on one Mac                                       |
| ----------- | ------------------------------------------------------------------------------------------------------ | ----------------------------------------- | ---------------------------------------------------------- |
| Claude Code | `$CLAUDE_CONFIG_DIR/projects/<working folder, slashes turned to dashes>/<session id>.jsonl`            | `CLAUDE_CONFIG_DIR` (default `~/.claude`) | median 0.6 MB per session, a few over 1 GB after long work |
| Codex       | `$CODEX_HOME/sessions/<year>/<month>/<day>/rollout-<time>-<thread id>.jsonl` (`native-hooks.ts:57-59`) | `CODEX_HOME` (default `~/.codex`)         | median 0.4 MB per session, a few over 1 GB after long work |

The folder names and sizes were read from a developer's own home folder; the repository only fixes the root names and the Codex file name. Both variables are kept out of the login-shell merge, so they come from the API process's own environment (`agent-env.ts:45`), and Spark already points Claude at its own config folder for Z.ai and custom endpoints (`zai.ts:76`, `custom-endpoint.ts:89`). In a container, set both explicitly to a path on the runner's persistent volume or in the checkpoint.

**Working folder.** Spark's own check requires the stored folder and extra folders to equal the new ones (`sameWorkspace`, `session-open.ts:89-97`, used at `:137`), but a chat's turn on Claude or Codex is marked `anyFolder` and skips it (`turn-session.ts:135`, `agents.ts:339`, `:421`); the CLI is then asked to reopen from the new folder. Claude keys its files by the folder (above), so a different path is expected to fail and fall back; this is the unverified part. A chat with no project uses `<tmpdir>/spark-outpost-sessions/<hash>` (`session-decision.ts:9`, `:68`), so the container's temp folder path must be fixed too.

**What a checkpoint must carry for full-fidelity resume.** The session file of the chat's current session, copied from the one provider folder above (the `projects/<folder>/<id>.jsonl` file or the one `rollout-…-<id>.jsonl`), restored at the same relative path under the same `CLAUDE_CONFIG_DIR` or `CODEX_HOME`, with the work restored at the same absolute folder as before. Pin the container's workspace path (for example `/workspace/<project>`) instead of a per-job path.

**What it must exclude.** Everything else in those folders. They also hold the CLI's sign-in (Codex `auth.json`; Claude's credentials file where it does not use a keychain), its settings and MCP configuration, history and caches. Copy the one session file, never the folder. The transcript itself holds what the agent read and ran, so it gets the artifact scrub of values from secret files; whether a scrubbed transcript still reopens is untested, so scrub by replacing a value with a same-line placeholder, never by dropping lines, and fall back to the handoff when it does not reopen.

**What the fallback loses.** The agent keeps the goal, plan, changed files, last failure and the last three exchanges, and loses its own working memory: what it read, tried and ruled out, and the cached prompt, so the first turn is slower and dearer. Work already on disk is kept by the checkpoint.

**Recommended default for Keep the sandbox.** Keep **Until the job ends** as the default only once the manual test below passes for both CLIs with the session file carried in the checkpoint. Until then ship **For 10 minutes after**: a quick reply, which is the common follow-up and the one that loses most, reuses the live container and its live session, and a later reply resumes from the checkpoint or falls back to the handoff. The setting stays the user's choice; this is only the default.

**Verified by test.** `apps/server/test/acp-resume-container.test.ts` runs the fake agent with an empty session store as the new container: absent files give a fresh session with the history and the "no longer has the earlier session" reason; with a handoff the handoff replaces the history; restoring the store to the same folder resumes with only the new message; the same files from a different folder start fresh ("repos changed") on a turn outside a chat's own session; on a chat's own turn, which skips Spark's folder check, the agent is asked to reopen from the new folder, and the fake agent, which does not key sessions by folder, resumes. What a real CLI does there is step 4 of the manual test.

**Not verified, needs a real CLI in a real container.** Run on a machine with Docker and signed-in Claude Code and Codex, outside CI:

1. In a container with `CLAUDE_CONFIG_DIR` and `CODEX_HOME` set to folders you can copy, and the project at `/workspace/app`, send "remember the word PELICAN" in a Spark Run chat on each CLI, then read the session id from the chat's `provider_sessions` row.
2. Stop and delete the container. Start a new one that restores `/workspace/app` and only that session's file at the same path under the same variables, send "what word?" and check the turn says it continued (no "Fresh session" line) and the reply says PELICAN.
3. Repeat with the file left out: expect "Fresh session" with a reason, the handoff in the first message, and the reply naming PELICAN only if it was in the last three exchanges.
4. Repeat step 2 with the project at `/workspace/other`: record whether each CLI reopens (Claude is expected to fail).
5. Repeat step 2 with the whole config folder copied into a scratch checkpoint and search it for the sign-in file, to confirm what the exclusion list must name.
6. Repeat step 2 with a 100 MB session file and record the restore time, to decide whether the checkpoint needs a size cap.

## 9. Sign-in, roles and the web UI

The control plane serves the same React app. Sign-in is OIDC against the team's identity provider; there is no password store. Three roles to start:

| Role   | May                                                                                |
| ------ | ---------------------------------------------------------------------------------- |
| Member | Start work, steer their own work items, answer ordinary cards on work they started |
| Lead   | Answer any card in their channels, including high-risk ones, stop any work item    |
| Admin  | Environments, secrets, connectors, rules, roles, the audit export                  |

New screens: **Spark Run**, **Environments** and **Runners**. Everything else is the app as it is, minus the Mac-only pages, which a hosted workspace does not show.

### Hosted sign-in: what is built

Phase 3 started with the server side of sign-in (`apps/server/src/hosted/`, migrations 0301 and 0302). The control plane is the same server: `SPARK_DEPLOYMENT=hosted` (open decision 3, settled as one server with a mode); the default `local` behaves as before.

- **Listening.** Only `hosted` may set `API_HOST` to anything but `127.0.0.1`. The hosted guard replaces the remote gateway and the launch token, which give no access in that mode; paired devices are a `local` feature and their route rules are unchanged (the hosted routes are `never` for them).
- **Sign-in.** OIDC authorization code with PKCE (S256), `state` and `nonce`, against any issuer through its discovery document, read at the first sign-in, not at start. `state`, `nonce` and the verifier sit only in a `__Host-` cookie in the browser that started the sign-in, for 10 minutes; starting a sign-in writes nothing to the database, so a client that loops on it costs no rows. The provider's single-use code is what stops a replayed callback. The ID token is checked with Node's crypto: RS256, PS256 or ES256 only, the key's type must match, an unknown `kid` fetches the keys once more, then issuer, audience, `azp`, expiry, issue time and nonce. The redirect URI comes from `SPARK_PUBLIC_URL` alone. The client secret comes from the environment and is never logged.
- **Who may sign in, and roles.** Users are keyed by issuer and subject. An admin email list (`SPARK_ADMIN_EMAILS`), chosen over "the first user is admin" so a race at first start can't decide it, makes admins; `SPARK_ALLOWED_EMAILS` (addresses or `@domain`) makes members; anyone else, or an unverified email, is turned away. The ID token must carry `email_verified` true; Microsoft Entra ID leaves the claim out, so `OIDC_ALLOW_MISSING_EMAIL_VERIFIED=true` (off by default, documented with its risk in `infra/hosted/README.md`) treats a missing claim, never `false`, as verified. The lists are checked again on every authenticated request inside the session lookup (`hosted/session-roles.ts`): an email no longer allowed loses all its sessions on its next request, and a changed admin list changes the stored role without a new sign-in. The lists come from the environment, so a change takes a restart; the API also sweeps sessions against them at start. Lead waits for cards in the web UI.
- **Sessions.** Server-side rows holding only a SHA-256 of the token; the cookie is `__Host-spark-session`, `HttpOnly`, `Secure`, `SameSite=Lax` (Lax so the cookie is sent after the provider's cross-site redirect), with the Origin check on writes. Seven days at most, eight hours idle, ended by sign-out.
- **What a session reaches.** Deny by default, for both roles: the Spark Run routes (with the run routes below), `GET /api/hosted/me` and sign-out, plus the web app's pages. Every other route answers 403, so nothing Mac-only (Terminal sessions and their sockets, pairing and remote control, the Browser pane, Mac control, Voice, the Mac calendar) is reachable, and a new route stays closed until it is opened on purpose. The role is kept current and changes nothing yet. Without a session every route but `GET /api/health` and the two sign-in routes answers 401, and a page request goes to sign-in; a request for another host is refused.
- **The web app.** The image builds the web app and the API serves it from `WEB_ROOT`, as the packaged desktop app does. In hosted mode the server adds `<meta name="spark-deployment" content="hosted">` to the page it serves (never cached), and `main.tsx` reads it before loading anything else: a hosted page loads only `hosted/HostedApp.tsx` (the signed-in person's name and email from `GET /api/hosted/me`, **Sign out**, and the Spark Run page), never the local `App`, so it makes no request to a refused route. A marker in the page was chosen over asking the server at start, which would add a request to every local start and a refused, audited request on every paired device. On the hosted page the Project filter is hidden (`GET /api/projects` holds local folder paths and stays refused), a row opens its details because there is no chat to open, and the page and `GET /api/hosted/me` refresh every 15 seconds while the window has focus, because the event stream (`/api/events`) stays refused. Each refresh counts as use for the 8-hour idle limit, so a window kept focused stays signed in until the 7-day cap; a background window asks for nothing and idles out. The hosted page takes focus from the window's focus and blur events (TanStack Query watches only visibility), and the page's minute clock stops while it lacks focus, since the Spark Run range moves each hour and a new range would fetch; on return it refreshes at once. Any request refused with 401, a query or a write, sends the page to sign-in. No route was added to the public or signed-in lists for this. A 401 sends the page to sign-in. `tests/browser/hosted-shell.spec.ts` checks that every request the page makes is on the signed-in list.
- **Not yet.** No real identity provider has been tried, and nobody has signed in through a browser to the built image end to end (CI builds and starts it with throwaway settings and checks the web build is in it); the Mac app as a local runner is the rest of phase 3.

### Hosted runs: what is built

The first hosted runs use the **in-container worker** mode: the worker and its agents run inside the control plane's own container, not in a sandbox per job (section 6). It is the smallest step that lets a team use a hosted Spark from a phone; sandboxes come later and keep the same routes.

- **Who may do what.** `hosted_chat_owners` (migration 0305) records who started a run. Any member may start one and act on their own runs; anyone signed in may read any run; an admin may act on every run; a chat with no owner (every chat from before) is admin-only to change. The server checks this on every route (`hosted/run-access.ts`), including the Spark Run page's existing writes (work items and tags). Locally the routes exist too, the local person counts as an admin, and paired devices are refused them (`never`).
- **Routes**, each on the signed-in list on purpose and validated with zod: `GET` and `POST /api/spark-run/new-run` (options; start with a client id, so a repeated start is one run and someone else's id is a 409), `GET /api/spark-run/chats/:id/view` (messages, the last 40 tool steps of each turn as names, cards, status), `POST …/messages` (a follow-up, queued behind a running turn), `POST …/stop` and `POST …/cards/:cardId` (Allow once or Deny). A card that needs more than yes or no (hold-to-confirm, a question, an instruction file, Mac-only and the other kinds Ask Spark leaves alone) is shown as "can't be answered here yet".
- **What a run is.** Run source `hosted`: the person's own message, with no new authority. The chat is Claude with Spark's defaults (Claude's Auto mode) at Automatic, so the agent never publishes; Spark does, below. A run works on no repository or on one from `SPARK_REPOSITORIES`, cloned once into the `work` volume and linked as a project.
- **What an agent reaches.** Agents run as a second account (`spark-agent`) through `sudo`, with an allowlisted environment and the Claude key from the secret file; never the database URL, the secret file key, the client secret, a session token or the launch token, and no read of `/secrets`, `/data` or `/app/.local`. Spark-owned folders it can enter are traverse-only, clones are private to Spark, its checkout has no git folder at all, and Spark's own git refuses an agent-owned repository. All agents share that one account, so every run can read every other run's folder and its own key.
- **The sandbox seam.** Every process Spark starts for an agent goes through one `RunSandbox` (`hosted/sandbox/run-sandbox.ts`): `spawn(runKey, { command, args, env, cwd, ownGroup?, timeout?, signal? })` returns the Node child with its stdio, plus `stopping()` and `killTree()` for the process tree. `runKey` is the hosted checkout id (`trees/<id>/w`, `checkoutIdAt` in `hosted/checkout/layout.ts`), or `null` for a spawn that belongs to no run (the agent probe, composer polish, a chat with no project) and for every spawn on the Mac. The callers are the ACP agent process (`agents/acp/agent-process.ts`, keyed from the turn's working folder), the checkout helpers' `tar`, `mkdir`, `chmod` and `find` (`hosted/checkout/agent-run.ts`, keyed by the checkout id) and the fake agent shell used in tests. `shared` (`hosted/sandbox/shared.ts`) is the only implementation: it ignores the key, starts a plain child on the Mac and goes through `sudo` as `spark-agent` when hosted, and kills the host process tree, escalating through `sudo kill` for the agent's pids. A container per run will be a second implementation behind the same call.
- **Audit.** Every start, message, stop and card answer is an audit entry (`spark/hosted_run`) naming the hosted user, never the text.
- **Not yet.** Follow-up on pull requests and refreshing their state, attachments, other providers, a session that survives a restart, and one account per run.

### Hosted runs publish

A hosted run on a listed repository publishes when a turn that changed files ends and its choice (`hosted_chat_owners.publish`, migration 0306: `pull_request` or `keep`, set on **New run** as **When it finishes** and changed on the open run by its starter or an admin through `POST /api/spark-run/chats/:id/publish`, audited) is `pull_request`. The publish step (`hosted/publish/publish-step.ts`) replaces the chat publish prompt in hosted mode: the agent is never asked to push.

- **Steps.** Claim the run in `hosted_publishes` (one row per run, so a duplicate or retried request publishes once), check the branch is the run's own `spark/*` branch from the database and not the base or a protected name, build one commit (author: the starter's verified email and name; committer: Spark Outpost), push `<commit>:refs/heads/<branch>` with `--porcelain` and no force, then on a GitHub host find the open pull request by head or open one (GitHub REST, `redirect: 'error'`, the returned link checked against the host). Every outcome is one line on the run (Published, Pushed or Not published) and an audit entry with outcome, branch, commit and pull request number, never text. Stop aborts the push and the API call and records "stopped while publishing"; a `publishing` row left by a restart shows as not finished.
- **The token.** `hosted:git` from the secret file is read only by the publish step and the clone refresh, and handed to git as `http.https://<host>/.extraHeader` through `GIT_CONFIG_COUNT` environment entries, so it is in no argv, URL, remote config or file. The API call sends it as a Bearer header to the repository's own API host only.
- **The checkout the agent owns.** `trees/<id>/w` belongs to `spark-agent` (2770) inside a Spark-owned 2750 parent, so the agent can rename or delete anything in it but cannot move the folder itself or plant files beside it. There is no `.git` in it: the checkout is a locked git worktree whose metadata sits in the private clone (0700) and is reached through a Spark-only link under `git/<id>`. Callers that still discover a repository from the folder find none, and git 2.39's ownership check refuses an agent-owned `.git` anyway, so a forgotten caller fails closed.
- **Trusted git.** Spark's git (`hosted/checkout/trusted-git.ts`) always gets an explicit `--git-dir` and work tree, a cleaned environment (no system or global config, `GIT_ALLOW_PROTOCOL=https`, no askpass, no terminal prompt), and `-c` settings that turn hooks, fsmonitor, submodule recursion, redirects and every protocol but `https` off. Inside a hosted checkout the generic `git()` helper runs only an allowlist of history commands against an empty, read-only work tree.
- **Reading the tree.** To snapshot, the agent's own `tar --one-file-system` streams its checkout (so permissions are the agent's), and a strict parser in the Node process (`tar-stage.ts`) writes it into a private staging folder: paths that escape or name `.git` in any case or short form are dropped, nothing is written through a link, hard links become copies only inside the stage, special files are skipped and sizes are capped. Spark's git then adds the stage with a temporary index. Gitlinks keep their base commit. Secret-looking paths, files over 100 MB and LFS pointers refuse the publish with a line.

Checked by `apps/server/test/hosted-publish.db.test.ts` (first and second turn, no changes, keep, refused push, stop during publishing, duplicate request, who may change the choice), `checkout.test.ts` and `tar-stage.test.ts` (hostile trees: planted `.git`, gitfiles, nested repositories, symlinks out, path escapes), the hosted browser specs, and a container run against a local https git server and GitHub API fake (no real host): top-level renames and deletes published, symlinks committed as links with no target content, no token in any process's argv during the push, in logs, the database or the audit.

### Cloud chats from the Mac app

The Mac app signs in to a hosted Spark with its own app token (loopback, PKCE, a confirmation page) and starts, follows and stops runs there as cloud chats. See `CLOUD_CHATS.md`.

An outside agent starts, follows and stops runs with an agent token a person made, over REST or MCP under `/api/agent`, and may get signed callbacks. See `AGENT_ACCESS.md`.

### Spark Run page

One page lists every run, whichever way it started (section 4), so a run with no work item is as visible as a tracked one. It reads `jobs`, `work_items` and `work_events` and keeps nothing of its own.

- **View:** **Runs**, a list, newest first. A **Board** view (work items in columns by status) was built and then removed: nobody creates work items by hand, so every chat sat in its **No work item** column, the empty columns collapsed into strips, it showed less than the list and it did not work on a phone.
- **A row shows:** status as an icon plus a word, what started it (person, thread, schedule, webhook), the way it runs, environment, Spark or workflow, agent and model, where it runs (cloud sandbox or whose computer), elapsed time, tokens and cost, branch and pull request, and a waiting card if there is one.
- **Status words:** the thread vocabulary (Needs you, Working, Held, Ready for review, Done) plus **Queued**, **Failed** and **Stopped**.
- **Top of the page:** counts for Needs you, Working and Queued, and standing agents with how long each has been up.
- **Filters:** status, environment, channel, person, Spark, source, date; a saved filter per person.
- **Opening a run:** the chat with its steps live (the same AG-UI stream as a local chat), the Work panel, the history from `work_events`, and **Stop**, **Run again** and **Open in Slack**.
- **Who sees what:** a member sees runs in their channels and their own; a lead and an admin see all.

The Mac app shows the same page for a hosted workspace it is signed in to, and its own local-runner jobs carry a **This Mac** tag. Needs you counts from Spark Run join the one attention state.

### An open run

Mock: `docs/design/mocks/spark-run-detail-mock.png` (the list is `spark-run-mock.png`; its Board mock is historical).

- **While it works:** the chat with its steps live, a strip of the work item's jobs, and a message box. A message from a signed-in member is steered into the running turn where the agent supports it and queued otherwise; when the sandbox has ended it starts the next job. Replies in the Slack thread arrive in the same chat. Text from a review, an alert or a ticket is shown as data and labelled so.
- **Beside it:** live elapsed time, tokens, model cost, sandbox cost and tool calls; the branch, pull request and changed files; tags; the history from `work_events`.
- **When it is done:** the result (Changed, Risks, Blockers, as a thread's report has them), the job's and the work item's totals, where the time went (queued, setup, agent working, waiting on people and checks), what is kept, and what was sent out.

### What a finished job leaves

The sandbox is deleted. Kept in the control plane: the transcript and steps, the Changes kept record, the audit, the agent session for the next job, and one row of measurements per job.

| Measured | Values                                                                                 |
| -------- | -------------------------------------------------------------------------------------- |
| Time     | Queued, sandbox start, setup, agent working, waiting on a card, total                  |
| Model    | Input, output and cached tokens and cost, per model                                    |
| Compute  | vCPU-seconds, GB-seconds and an estimated cost from the backend's list price           |
| Work     | Tool calls, cards asked and how long each waited, commits, files changed, pull request |
| Outcome  | One of the status words, plus `dropped`, with the reason for a failure                 |

These are measured and shown, never capped.

### Tags

A tag is a `key:value` pair. A run's tags are the union of the workspace's, the environment's, the trigger's or schedule's, the Spark's, and any a person adds on the run; Spark adds `environment`, `spark`, `model`, `source`, `way` and `outcome` itself. An agent cannot set tags. Tags are filters on the Spark Run page, attributes on every metric and event, and labels on the sandbox (ECS task tags, Kubernetes labels), so the team's cloud bill splits the same way as Spark's own numbers.

### What is sent out

Both are off until an admin sets a destination, and each destination is an allowed host of the control plane, not of a sandbox.

- **Metrics and traces** over OpenTelemetry (OTLP) to the team's collector: `spark.run.duration_seconds`, `spark.run.tokens`, `spark.run.cost_usd`, `spark.run.tool_calls`, `spark.card.wait_seconds`, with the run's tags as attributes and one trace per work item with a span per job.
- **Events** as signed webhooks: `run.started`, `run.needs_you`, `run.finished`, `run.failed`, `work_item.opened`, `work_item.closed`.

Neither carries message text, file content, commands or secret values: ids, tags, numbers and status only.

**Runners** is the operator's view: each sandbox, its job, size, age and backend, and any that failed to start, with the reason.

## 10. Slack as a surface

The bot is the team's own Slack app, created from Spark's manifest as the own-app method does today, so no Slack credential of Spark's owner is involved and it works for any self-hosted install.

- A mention starts a work item; the thread is its home.
- One status message per work item, edited in place: a short checklist, the branch, the pull request link, the current state in the shared vocabulary.
- A reply in the thread from a mapped member steers the work. A reply while a job runs is steered into the turn where the agent supports it and queued otherwise, as chats do today.
- The bot posts results and questions only in its own threads and never reads a channel it was not added to.

## 11. Cost

Infrastructure only, on AWS list prices checked in November 2026. Model usage is separate and far larger.

| Setup      | Parts                                                                                | About            |
| ---------- | ------------------------------------------------------------------------------------ | ---------------- |
| Single VM  | Docker backend, PostgreSQL on the same machine                                       | $20–40 a month   |
| Pilot      | RDS micro, one small Fargate service, a load balancer, jobs, no NAT gateway          | $75 a month      |
| Production | RDS small Multi-AZ, two API tasks, a worker, a load balancer, NAT in two zones, jobs | $270–300 a month |

A 2 vCPU, 4 GB sandbox costs about $0.10 an hour, so a work item with 50 minutes of agent time costs about $0.08 in compute. The control plane is the fixed cost; the sandboxes are noise beside it.

## 12. What this changes in the rules

Each of these needs the owner's decision and an `AGENTS.md` update in the same change that builds it.

| Rule today                                                               | Change                                                                                                         |
| ------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------- |
| The server listens on `127.0.0.1` alone                                  | Built: `SPARK_DEPLOYMENT=hosted` may listen beyond loopback, only with OIDC sign-in. The Mac app is unchanged. |
| A turn a workflow started never publishes                                | An environment switch, off by default, lets an unattended job open its own pull request (section 8).           |
| `PLAN.md` §17 defers Kubernetes and fully automatic external publication | A Kubernetes runner backend, and the switch above.                                                             |
| There are no caps, budgets or timers                                     | Proposed to stay. Spend is measured and shown per work item, channel and environment; see decision 4 below.    |
| Sparks and workflows are Mac only, every route `never`                   | In a hosted workspace they are edited in the web UI by an admin. On the Mac nothing changes.                   |
| Cards are answered on the Mac, or on a paired device behind switches     | In a hosted workspace, by role in the web UI or the thread.                                                    |

## 13. Open decisions

1. **Name.** Settled on December 1, 2026: the feature is **Spark Run**, and its page carries the same name. "Run" already means a workflow's **Run** button, **Test run** and the `runs` table, so user-facing text says "Spark Run" for the hosted feature and keeps "run" for one execution.
2. **First cloud backend.** AWS as `PLAN.md` says, or Kubernetes first so one backend covers three clouds.
3. **One codebase or two modes.** Settled on December 2, 2026: one server with `SPARK_DEPLOYMENT` (section 9, hosted sign-in). This design assumes one server with a deployment mode (`local` or `hosted`) that turns Mac-only features and the loopback rule on or off. The alternative is a separate control-plane app that shares packages.
4. **Budgets.** A hosted team will ask for a spend limit per channel. Keep the no-caps rule and only show spend, or allow a limit an admin sets that pauses new jobs and never stops a running one.
5. **Unattended publishing.** Whether the switch in section 8 exists at all, and whether it is per environment or per workflow.
6. **Team memory.** Sparks have `SPARK.md` and skills. Whether a channel also gets notes the agent writes and people can read and correct, and who may edit them.
7. **The credential proxy.** Build one, or adopt an existing forward proxy with a small policy layer. It is the largest new security surface here.
8. **Licence and distribution.** Whether the control-plane image is published, and under what terms.

## 14. What others do

Read on November 30, 2026 from public pages only; both products change quickly.

|                 | Viktor                          | Claude Tag                                                          | This design                             |
| --------------- | ------------------------------- | ------------------------------------------------------------------- | --------------------------------------- |
| Hosting         | The vendor's cloud only         | Anthropic's cloud; optional self-hosted runners with fewer features | Wherever the team deploys it            |
| Models          | Several vendors, not selectable | Anthropic only                                                      | Any, per Spark or step                  |
| Where work runs | A cloud computer per user       | A sandbox per Slack thread, released when quiet                     | A sandbox per job, or a person's Mac    |
| Credentials     | Connected integrations          | Injected at an egress proxy; the sandbox holds no key               | Short-lived first, then proxy injection |
| Network         | Not documented                  | Denied by default                                                   | Denied by default                       |
| Approvals       | Admin picks tools that ask      | Few per action                                                      | Modes, the gate, Spark rules, the audit |

Taken from Claude Tag: the sandbox per thread released when idle, credential injection at a proxy, a network denied by default, and the thread as the place work is posted as it goes.

## 15. Phases

Each phase ships something a person can use and ends with the tests in section 16.

| Phase | Ships                                                                                                            | Size   |
| ----- | ---------------------------------------------------------------------------------------------------------------- | ------ |
| 0     | Threat model, this document's open decisions settled, `AGENTS.md` and `PLAN.md` updated                          | Small  |
| 1     | Headless Linux server: a file secret backend, the OS-check audit, a CI job that boots the server on Linux        | Small  |
| 2     | Runner over the API: job claim, heartbeat, events and reports through HTTPS with a job token; the Docker backend | Large  |
| 3     | Hybrid: the hosted control plane with sign-in and roles, and the Mac app as a local runner                       | Large  |
| 4     | Work items, Slack threads as intake and home                                                                     | Medium |
| 5     | Environments, the secret providers, the credential proxy, network rules                                          | Large  |
| 6     | The first cloud backend, the storage interface on S3-API storage                                                 | Medium |
| 7     | Webhook and ticket intake, the `event` trigger, fan-out, the unattended publish switch                           | Medium |

Phases 1 and 2 are useful on their own and commit to nothing in section 12.

## 16. Tests each phase must pass

- A job that ends at a waiting card with uncommitted and untracked files is followed by a job that sees the same files.
- A push from a sandbox to another branch, a force push, and a push after a denied card are refused at the control plane's git endpoint and audited.
- A job whose sandbox is killed mid-run ends as Failed with nothing published twice; once requeue exists, it is requeued once and finishes.
- A report with an expired or foreign job token is refused and audited.
- The same Slack event, webhook delivery or schedule slot delivered twice starts one job.
- A sandbox cannot reach a host outside its environment, a private address or a metadata endpoint.
- No secret value appears in a sandbox's environment, a tool result, an event, a log or the database when its credential is proxy-injected.
- Text from an alert, a ticket or an unmapped Slack user never authorises a push, a pull request or a Spark action, at any level or mode.
- A card answered in the thread or the web UI records who answered; a member without the role is refused.
- A stopped work item stops its job at the next heartbeat and starts no new one.
- The control plane restarts while a job runs; the job finishes and its events replay without duplicates.
- The Mac app with the local-runner switch off claims nothing.

## 17. Runner over the API: what it takes

Read from the code on December 1, 2026 by a planning pass; counts are of files in the import closure, not call sites, and the publish internals and the Spark tools were classified by search, not read one by one.

A chat turn's import closure from `workflow/chat-turn.ts` is 885 files, 255 of which run SQL. With the gate's decision, the Spark tools, usage, audit and attention kept in the control plane, the sandbox side is still about 416 files, 129 with SQL. So phase 2 is a staged refactor, not a client swap.

### What runs where

| In the sandbox                                                                          | In the control plane                                                                                   |
| --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| The ACP process and its stdio                                                           | The approval decision (`approvals/decide.ts` is pure once it has file facts), card storage and waiting |
| The clone and worktree: placement, snapshots, observed edits, the diff, commit and push | Usage, audit and attention, derived from what the runner streams up                                    |
| File facts the gate asks for                                                            | Most Spark tools: the host is already HTTP with a per-run bearer token                                 |
| Redaction of secret-file values, which reads project files                              | Schedulers, sweeps, PR follow-up, code scan and the map, which the worker process runs today           |

Spark tools that need the sandbox (terminal, find, project, publish, artifact, repository and clone tools) need a runner-side half. Browser, Mac control and calendar tools are not offered to a cloud sandbox.

### Protocol

| Message                    | What it does                                                                                                                         |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `POST /runner/claim`       | Runner credential in; job token, run input and short-lived git and provider credentials out                                          |
| `POST /jobs/:id/heartbeat` | Renews the lease; returns whether it is held, a stop request, mode changes and steered messages                                      |
| `POST /jobs/:id/events`    | A numbered batch of events with an optional status change, assistant message, artifact and todo, applied in one transaction as today |
| `POST /jobs/:id/gate`      | A permission request with file facts; returns a verdict, the facts still missing, or a card to wait on                               |
| `GET /jobs/:id/cards/:id`  | Long poll for a card's or a question's answer                                                                                        |
| Spark tools                | Proxied by the runner to the control plane's host with the run's own token                                                           |

The job token is bound to the job, its lease token and its attempt, and is valid only while the lease is held: the same test that refuses a stale worker today. The control plane keeps assigning event sequence numbers; a unique `(job, attempt, batch)` makes a retried post return the earlier numbers instead of inserting twice.

### Stages

| Stage | What                                                                                                      | Size                   | Proved by                                                                      |
| ----- | --------------------------------------------------------------------------------------------------------- | ---------------------- | ------------------------------------------------------------------------------ |
| 0     | Split the job executor out of `workflow/main.ts`, leaving schedulers and sweeps where they are            | Small, about 5 files   | Today's worker and storage tests, unchanged                                    |
| 1     | A `RunStore` interface backed by PostgreSQL for lease, events, signals, cards, session, usage and audit   | Large, 40 to 60 files  | The queue, worker, approval and stop storage tests, unchanged                  |
| 2     | The gate decides through `RunStore` with a file-fact round trip; Spark tools reached by address and token | Medium, 15 to 25 files | The `approvals/decide-*` tests and the approval storage tests                  |
| 3     | `RunStore` over HTTP with the API in the same process                                                     | Medium, about 15 files | The same storage suites through HTTP with the fake agent; a killed-runner test |
| 4     | The Docker backend                                                                                        | Medium                 | One container turn against local PostgreSQL with no database address inside    |

Each stage ships by itself and changes no behaviour for the Mac app.

### What is behind RunStore after stage 1

`RunStore` (`apps/server/src/run-store/`) is now required wherever a job runs: the worker's composition root (`workflow/executor-deps.ts`) builds the one PostgreSQL store and every turn, gate, checkpoint and child run receives it. Nothing builds a store from a database on its own. Each responsibility has an interface file and a `pg-*` implementation:

| Interface        | What the run asks for                                                                                                                                                                                                                                        |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `RunStore`       | Claim, lease renewal, event batches (with usage folded in)                                                                                                                                                                                                   |
| `RunCards`       | Card insert, read, answer and settle                                                                                                                                                                                                                         |
| `CommandSteps`   | Command rows and their output                                                                                                                                                                                                                                |
| `RunRequests`    | Stop, mode change and background-task stop requests, and the signal that wakes a poll                                                                                                                                                                        |
| `RunReports`     | What the agent reports about itself (capabilities, agent info, tokens, request usage, followed instructions, account, plan limits), spend, session settings, model switch, error details, metrics, suggested title, the plan-limit window for a failure line |
| `RunAudit`       | Protocol entries, written under the lease                                                                                                                                                                                                                    |
| `RunDispatch`    | Which executor a claimed run needs, and sending the chat's next queued message after a turn                                                                                                                                                                  |
| `RunChildren`    | Inserting and leasing a Spark child run, and the orchestration view the parent shows                                                                                                                                                                         |
| `RunGateFacts`   | The gate's run rules, project allowlist, instruction grants, base-update, own-repository, outside-write, Spark rules and publish facts, and held sends                                                                                                       |
| `RunSessions`    | The provider-session plan for a turn (resume, handoff, missed messages, commands, stopped follow-up) and the session's writes                                                                                                                                |
| `RunInbox`       | Steered messages: claim, status, requeue (one transaction), handing the queue to a waiting turn, attachments, messages from other chats                                                                                                                      |
| `RunTurnRecords` | The run input, preferences, run changes, kept changes, chat files, the Slack-context flag, artifact activity, workflow triggers of an ended turn                                                                                                             |

`apps/server/src/run-store/run-path.test.ts` keeps the seam closed. It lists the run-path files (the job executor, chat turn and its steps, agent turn, gate, do-run, child run, run control, kept record, mode requests, background-task bridge, turn session, member inbox, steered asks, Spark child runs) and fails when one imports a persistence module as a value, uses `.db`, a bare `db`, `.query(`, `withTransaction` or a `Db` type, except for the uses listed below; it also fails when a listed use is gone, and when any file outside `run-store/` other than the composition roots imports `pg-run-store.ts`. The roots are the worker (`executor-deps.ts`) and three control-plane callers that are not runs: Ask Spark's idle compaction (the worker's sweep loop), `spark_terminal_run`'s gate (the Spark tool host) and Terminal session recording.

Attention has no store method of its own: it is derived on the control plane from cards, runs, flags and marks. Cards already go through `RunCards`; the open Spark flags a run raises (observed-rail flags from the baseline's rail recorder, and the read-then-send flag from run observations and the send watch) still use `deps.db` and are listed below. A Spark child run (a `@Spark` job or a workflow step, both through `runSparkChild`) is inserted and leased through `RunChildren` and reads its input through `runInput`; the orchestration rows around it are listed below.

### What still reaches PostgreSQL from the run path, and why

| Where                                 | What                                                                                                                                                                                                                                                                                    | Why it is left                                                                                                                                                             |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `agent-turn.ts`                       | `TurnDeps.db`, passed to the task recorder, plan recorder, run observations, observed edits, send watch, model guard, turn reads (`startTurnReads`), the baseline (`doBaseline`), `publishScope`, `sparkCommandScope`, the gate options (for do-run snapshots) and `startAssistantTurn` | Each is a module of its own with mixed logic and SQL (tasks and plans, the brief's reads, model access, the Spark tool scope); moving them is the next slice of this stage |
| `do-run.ts`                           | Snapshot rows (`savedSnapshot`, `saveSnapshot`, `takeSnapshot`, other roots, backups)                                                                                                                                                                                                   | Snapshots are git objects in the worktree with a database record; they move together with the file-fact round trip in stage 2                                              |
| `chat-turn.ts`                        | The `planTurn` hook, `noteProjectMove`, `noteRevertedFiles`                                                                                                                                                                                                                             | Each hands back a callback or appends events between its reads; they need a small reshaping before they can be one store call                                              |
| `chat-turn-steps.ts`                  | `writeKeptRecord` and `linkTicketForChanges`                                                                                                                                                                                                                                            | Part of the publish and ticket internals that section 17 already keeps on the control plane                                                                                |
| Flags a run raises                    | Observed-rail flags (`doBaseline` returns the rail recorder) and the read-then-send flag (`createRunObservations`, `watchedSends`), carried by the `db: deps.db` lines the guard lists in `agent-turn.ts`                                                                               | They live inside the observation and rail modules with their own reads; they move with the agent-turn slice                                                                |
| `orchestration/spark-handoff.ts`      | Orchestration rows (`insertOrchestration`, `updateOrchestration`, `sparkWorkMark`) and the mention reads around a `@Spark` job                                                                                                                                                          | Reached through `handToSparks`, outside the listed files; the child run itself already goes through `RunChildren`                                                          |
| `member-inbox.ts`                     | Value imports of `newId` and `shotAnchor` from persistence modules                                                                                                                                                                                                                      | Both are pure functions that happen to live there; no database is touched                                                                                                  |
| Modules the turn calls through `deps` | `placeChatOrStop`, `prepareTurn`, `handToSparks`, `withChatPrompt`, `workflowTurn`, `publishStep`, compaction and the Spark tools                                                                                                                                                       | Outside the listed run-path files; they still take `deps.db`, and the count in this section's opening still applies to them                                                |

Several store methods wrap functions that read the worktree as well as the database (own repository, publish context, base update, run changes, the session handoff, chat files). In one process that changes nothing; for a runner with no database they need the file-fact round trip of stage 2.

Two orders changed while the events and decisions stayed the same. Session settings now settle every read card the new mode runs and then append their decided events, where each event used to follow its own settle. The gate now reads its database facts in one call before it asks Auto, looks up the default branch, reads the run's observations and parses the shell command, where they used to interleave.

### Risks, and what to check first

1. **Live sessions do not survive a container per job.** A chat's agent process lives through idle minutes and background waits today; a sandbox that exits makes every job a session resume, which needs the provider's own session files. Check first: a resume from a fresh container, with the fake agent and with each real CLI. If it fails, **Keep the sandbox** needs a longer default.
2. **Requeue is new work** (section 4, Recovery).
3. **A sandbox can lie about files.** Gate rules that read file or git facts would trust a compromised sandbox. Publish and push targets must be anchored on control-plane records, and each rule that reads file facts listed and judged.

## 18. Deploying it

How a team puts the control plane on the cloud it chose. Sections 6 and 7 cover where jobs run and where secrets live; this covers installing, reaching and upgrading the control plane itself.

### What the first step gives

The headless Linux change added `infra/hosted/`: one image that runs the API and the worker, a compose file with PostgreSQL 17 and a volume for the encrypted secret file, and a `hosted.yml` workflow that checks the image starts and keeps a secret across a restart. It runs on any Linux machine with Docker. Phase 3's sign-in (section 9) then put the image in the `hosted` mode: it listens on `0.0.0.0` inside the container, compose publishes it on the host's `127.0.0.1` for a reverse proxy, and every route but health and sign-in needs an OIDC session, which `hosted.yml` checks. It is not yet a deployment a team can use: compose has no reverse proxy, and a signed-in person gets only the Spark Run page (the image now carries the web app, which shows that page alone in hosted mode). Pairing a device stays a Mac feature.

### What a deployment needs

The same six things on every cloud. Only the right-hand column changes.

| Need                  | Single machine                | AWS                     | GCP                       | Azure                          | Kubernetes anywhere          |
| --------------------- | ----------------------------- | ----------------------- | ------------------------- | ------------------------------ | ---------------------------- |
| Run the image         | Docker Compose                | ECS on Fargate          | Cloud Run                 | Container Apps                 | A Deployment                 |
| PostgreSQL 17         | The compose service           | RDS                     | Cloud SQL                 | Database for PostgreSQL        | An operator or a managed one |
| Files and checkpoints | A volume                      | S3                      | Cloud Storage (S3 API)    | Blob Storage through a gateway | MinIO or the cloud's bucket  |
| Secrets               | The encrypted file            | Secrets Manager         | Secret Manager            | Key Vault                      | Vault or the cloud's store   |
| An address with TLS   | A reverse proxy such as Caddy | A load balancer and ACM | The service's own address | The app's own address          | An Ingress with cert-manager |
| Sign-in               | The team's OIDC provider      | The same                | The same                  | The same                       | The same                     |

### Three supported ways to install

Each is a folder under `infra/` with a README, and each ends with the same check: open the address, sign in, start a plain run. Only `infra/hosted/` exists today, without the reverse proxy and the runner backend described here; `infra/helm/` and `infra/aws/` are planned.

1. **Docker Compose** (`infra/hosted/`): one machine on any cloud or on-prem. Compose adds a reverse proxy for TLS. Jobs use the Docker runner backend on the same machine. This is the path for a pilot.
2. **Helm chart** (`infra/helm/`): any Kubernetes cluster, which covers EKS, GKE, AKS and on-prem with one chart. Jobs are Kubernetes Jobs. Values name the database, the bucket, the secret store and the OIDC provider.
3. **Terraform for AWS** (`infra/aws/`): the network, RDS, the bucket, the ECS service, the load balancer and the roles, for a team that has no cluster. Jobs are ECS tasks. Modules for GCP and Azure follow only when a team asks for them without Kubernetes.

There is no installer that reaches into a team's cloud account for them: the team runs Compose, Helm or Terraform with its own credentials, and Spark never holds a cloud admin credential.

### Configuration

Everything is environment variables read by `apps/server/src/config.ts`, validated at start, with a failed check stopping the start and naming the setting. A deployment sets: the database address, the deployment mode, the public address, the secret store and its settings, the storage bucket, the OIDC issuer and client, and the runner backend. No setting is read from a file inside the image, and no secret value is baked into it.

### Upgrades, backups and moving

- **Upgrade:** deploy the new image tag. Migrations run at start under the advisory lock the server already takes, so two instances starting together are safe. Each migration commits by itself: a failed one is rolled back and stops the start, but migrations before it in the same release stay applied, so the fix is a corrected image, not the old one.
- **Roll back:** to the previous tag only while no migration of the new version was applied, a failed upgrade included; the release notes of each version say whether it migrates. Otherwise restore the backup taken before the upgrade.
- **Back up:** the database and the bucket, or on a single machine the data volume that holds files and checkpoints in its place. The secret store is the cloud's own, or the encrypted file plus its key kept apart from it.
- **Move clouds:** restore the database and copy the bucket (from a single machine, copy the data volume's files into the bucket), set the secrets in the new store, deploy. Nothing in the data names the cloud it ran on.
- **Images:** published per release with the version and a digest; the charts and modules pin a digest.

### Order of work

Sign-in and the hosted listening mode (phase 3) first. Then the Compose path with a reverse proxy, which needs nothing else new. Then the storage and secret backends (phases 5 and 6), which the Helm chart and the AWS module need. Each path gets a workflow like `hosted.yml` that installs it and runs the closing check.

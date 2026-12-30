---
title: Protected paths
section: Reference
type: reference
order: 1240
summary: The hard rails - what Spark's rules make ask or refuse in a chat, and what is refused even with no rules.
---

Without [rules](#spark-rules), outside changes, cloud deletes and `slackcli auth` still ask. Recommended rules apply outside [Terminal sessions](terminals.md).

## What always asks

| What                         | Examples                                                                                                                                 | What happens                                                                                                            |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| **Secret files**             | [Below](#secret-files)                                                                                                                   | Claude refuses changes, even in **Bypass permissions**; Codex and commands ask. Reads follow your mode, logged by path. |
| **Files in `.sparkignore`**  | Anything you [list](sparkignore.md)                                                                                                      | Reading asks too.                                                                                                       |
| **Agent instruction files**  | `AGENTS.md`, `CLAUDE.md` at any depth, `.github/copilot-instructions.md`, `.agents/`, `.claude/`, `.codex/`, `.cursor/rules/`, `.spark/` | **Allow once** or **Allow for this chat**.                                                                              |
| **Git hooks and config**     | Writes into `.git/hooks`, `.git/config`, deleting `.git`, `git config` writes, `--global`                                                | Hold to confirm, in worktrees too. Other `.git` files can't change.                                                     |
| **Outside the camp folders** | Changes or deletes outside, variable paths included                                                                                      | Asks; **Allow for this session** covers later changes, not deletes. Reads, temp paths: your mode.                       |
| **Force pushes**             | `git push --force-with-lease` to a named, non-default branch                                                                             | Hold to confirm; no "always" option. Claude can't, even in **Bypass permissions**.                                      |
| **Sending a secret value**   | A push, `gh` upload, or site address or text holding a secret file's value                                                               | Hold to confirm, naming the file.                                                                                       |

Windows and macOS match any case.

![The Change agent instructions card with Allow once, Allow for this chat and Deny](images/approvals-instructions-light.png)

The recommended rules also refuse other branches than the chat's or its [adopted one](where-spark-works.md#work-on-a-pull-request), other force pushes and remote changes. Unasked changes are [flagged](approvals.md#actions-that-ran-without-review).

## What is always refused

Even with [Never ask](never-ask.md):

- Reading, copying or changing Spark's data folder and browser data (**Personal** included) or other chats' folders.
- Your ChatGPT account's apps, and [claude.ai connectors](claude-connectors.md) unless turned on.
- `--no-verify`, and reading or changing Spark's rules files directly.
- Changing Sparks' folders or workflow files directly; agents may read them.

A blocked step reads "Refused …".

If Codex "ran with Codex's own sandbox instead", blocks on browser data, Spark's data and rules files may not apply. In modes that never ask, Spark flags commands reading browser data afterwards.

## Spark rules

Rules live in Spark's data folder, in `settings.json`. A company's `managed-settings.json`, in `/Library/Application Support/SparkOutpost/` or `%ProgramData%\SparkOutpost\`, can't be loosened.

Rules go in `permissions.allow`, `ask` or `deny`; deny wins, then ask. Other rules follow the mode. Unreadable files use recommended rules.

| Rule                                                                                                 | Covers                                                                         | Recommended  |
| ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ | ------------ |
| `Push`, `PullRequest`                                                                                | Pushing or a pull request when nothing [allows it](#when-an-agent-may-publish) | deny         |
| `Push(other)`, `GitRemote`                                                                           | Other branches; remotes, other hosting CLIs                                    | deny         |
| `Gh(workflow run)`, `Gh(run rerun)`, `Gh(run cancel)`                                                | **Run a workflow**                                                             | allow        |
| `Gh(<group> <verb>)`, `Gh(*)`                                                                        | Other `gh` commands, PR comments; named ones escape                            | deny `Gh(*)` |
| `Gh(pr merge)`, `Gh(pr review)`, `GhAdmin`, `Gh(auth)`, `Gh(api write)`, `Slackcli(auth)`            | Merging, reviews, `--admin`, `gh auth`, `gh api` writes, `slackcli auth`       | deny         |
| `SecretFile(edit)`, `SecretFile(read)`                                                               | Secret files; `.sparkignore` reads                                             | ask          |
| `Destroy`                                                                                            | Cloud deletes require **Hold to delete** once                                  | ask          |
| `Push(force)`, `InstructionFile(edit)`, `GitConfig`, `WriteOutside`, `SecretSend`, `Slackcli(write)` | Their rows; `slackcli` changes                                                 | ask          |

Fixed: Spark's ports, the [always refused](#what-is-always-refused) list and the Mac control, Browser pane, Calendar and web address rules.

**Settings → Privacy & security → Spark rules** (Mac) sets each rule; **Use recommended rules** adds the table's choices. A refusal shows a [card](cards.md#around-the-result).

`spark_rules_edit` asks on the Mac. **Allow for this session**: one file, that chat, your turns, same agent and mode. Outside edits wait for **Review**.

## Secret files

| Kind             | Patterns                                                                                       |
| ---------------- | ---------------------------------------------------------------------------------------------- |
| Environment      | `.env` and `.env.*`, except `.env.example`                                                     |
| Keys             | SSH keys (`id_rsa`, `id_ed25519`), `*.pem`, `*.key`, `*.p12`, `*.pfx`                          |
| Credential files | `.npmrc`, `.netrc`, `.pgpass`, `.pypirc`, `.git-credentials`, `credentials` files, `api-token` |

Ship leaves these out of commits.

## When an agent may publish

An agent may push the chat's own branch and open its pull request only when:

- your message asks, such as "open a PR" or "push it" (which allows only the push);
- the chat is at **Full auto → PR**;
- the agent's mode is **Auto**, **Bypass permissions** or **Full access**;
- the turn fixes [feedback](pr-follow-up.md) on the chat's own open pull request.

Otherwise the recommended rules refuse it, and you [ship](ship-and-pull-requests.md).

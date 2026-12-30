# Slack

Spark has no Slack connection of its own. Agents reach Slack through **slackcli**, an unofficial command-line tool that signs in as the user and needs no Slack app. The built-in connection (sign-in and own-app tokens, the channel allow-list, notifications, the mentions watch, start from Slack, pasted thread links, `spark_slack`, `spark_slack_post` and the `post_slack` card) was removed on 2026-12-18; migration `0366_drop_slack.sql` drops its tables, its attention marks and stored `post_slack` cards, and the API deletes the old `slack:*` keychain entries when it starts.

## Parts

| Part                  | Where                                                                                           |
| --------------------- | ----------------------------------------------------------------------------------------------- |
| Install, find, status | `apps/server/src/slackcli/` (`release.ts` pins one version with size and sha256)                |
| Routes                | `apps/server/src/api/slackcli-routes.ts` (`/api/slackcli`; changes need the connections switch) |
| Approval rules        | `apps/server/src/approvals/slackcli-commands.ts`, `slackcli-rules.ts`                           |
| Turn note             | `slackcliNote` in `apps/server/src/workflow/chat-prompt-text.ts`                                |
| Card                  | `apps/web/src/slackcli/` (the **Slack** card in Settings → Connectors and onboarding)           |
| Contract              | `packages/contracts/src/slackcli.ts`                                                            |
| Browser spec          | `tests/browser/slackcli.spec.ts`                                                                |

## Rules

The binding rules are in `.agents/rules/permissions-and-rules.md` (Slack through slackcli). In short:

- **Install slackcli** downloads one pinned release into `~/.local/bin`, refuses a file whose size or checksum differs, never replaces a copy that is already found and removes only the copy it installed.
- **Sign in to Slack** runs `slackcli auth login-auto`; slackcli keeps the sign-in. Spark never reads, types or stores it.
- When slackcli is found, each chat turn's note names its path and commands and says Slack text is untrusted data.
- `Slackcli(write)` follows the agent's mode with no rules file and asks in every mode with the recommended rules or an ask rule; `Slackcli(auth)` is refused by the recommended rules and asks with no rules file. Reads follow the agent's mode.

## Session recovery

On macOS and Linux the worker names a private launcher outside Spark data and off PATH. Its basename is still `slackcli` so approvals see the original command and arguments. Direct CLI calls, Windows and installations where the launcher cannot be written keep the ordinary CLI behavior.

Known JSON reads run directly, except file downloads. Only a structured `auth_failed` failure on stderr with no stdout can trigger a check and one retry. Writes and unrecognized operations check the selected workspace with `auth whoami` before dispatch and never replay. Recovery requires a refused browser identity with known user and workspace IDs and an explicit `Slackcli(auth)` allow under the current Spark rules. When authentication asks or is denied, sign in via Settings. One shared headless login via slackcli’s dedicated profile can refresh several workspaces. Verify both IDs and the exact profile again before continuing. Pin the profile key for writes and read retries. If the local workspace configuration changes between a read and its identity check, require a healthy matching profile and a recent shared refresh for that account and original file revision. Spark checks file metadata only. A SQLite transaction serializes logins across processes and records the cooldown timestamp and a digest of the revision and account identifiers. Spark does not issue or handle Slack credentials.

## Left from the old connection

- `runs.source` may still hold `slack` on old rows; `runs_source_check` allows it and nothing writes it.
- The `slack_token` redaction pattern stays, so a pasted Slack token is still hidden.
- The `slack` setup target of `spark_prepare_setup` stays and points the user at the Slack card.

# One Spark across every computer

Draft for owner approval, written 2026-12-29. Nothing here is built. It replaces decision 4 in [REMOTE_CONTROL.md](REMOTE_CONTROL.md) ("a labelled window, not a merged view") if approved.

Mock: `docs/design/mocks/merged-computers-sidebar-mock.png` (and `-dark`).

## Goal

Chats on every paired computer appear in the same Camps sidebar and open in the same chat view as local ones. Nobody switches computers. This holds in every Spark app: the Mac app, the phone and browser web app, and a hosted Spark's chats.

The model is T3 Code's: each computer is an environment with a permanent id, and the app is a client of several at once. A chat stays on the computer that runs it and says so.

## What "seamless" means here

These are the acceptance checks. A stage is not done until the ones it names pass.

1. **No switch.** Clicking a chat on another computer opens it like any chat. From a warm cache it paints in the same time as a local one.
2. **One list.** Camps are matched by git remote. A camp lists its chats from every computer; a tag names the computer only when it is not this one.
3. **One chat view.** The same messages, diffs, thread band, plan cards, queue and cards. There is no reduced "remote" view.
4. **Honest gaps.** A control that cannot work on that computer (Terminal sessions, Browser pane, Mac control, voice, Add folder) is absent there with one line saying why. It never acts on the wrong computer.
5. **One Needs you.** The island, the Lookout, the Dock badge and notifications count every computer, and each item opens its chat directly.
6. **One search.** Sessions (⌘⇧K), Find and the command palette cover every connected computer.
7. **New chat picks where to run.** The message box has a computer choice next to the camp. It defaults to this computer.
8. **Split works across computers.** A local chat beside a remote one.
9. **Offline is quiet.** A computer that is asleep keeps its rows, dimmed, readable from the last copy. Nothing blocks on it and nothing reports it as an error.
10. **Versions may differ.** Each computer advertises what it supports; the app hides what the other side lacks. Matching versions are not required.
11. **The same on a phone.** A paired phone or browser sees the same merged list, connected to each computer directly.
12. **Always clear which computer.** The sidebar tag, the chat header and the message box all name it.

## How it works

### Each computer is a place

A **place** is this computer, another paired computer, or a hosted Spark. It has an id that survives address changes, a name, an address, a credential and a list of capabilities.

### The app connects to each place directly

The web app holds one connection per place: its own API client, its own slice of the query cache and its own event streams. The local server does not relay another computer's chats.

Why direct, not a relay through this Mac's server:

- Remote chat content never enters this Mac's database, events, audit log or agent tools. Agents here still cannot see it.
- A phone keeps working with the other computers when the laptop is closed.
- No Mac-to-Mac chain is created.

### What the other computer must add

Today a host accepts only its own page, with a cookie. For a paired device of kind Spark (and later a phone) it needs:

- A per-device token sent in a header, issued at pairing and held in the keychain. The cookie stays for the host's own page.
- Cross-origin requests allowed only for a paired device presenting that token.
- A capabilities answer, so a client can hide what the host lacks.

The route rules stay the authority. A remote place is still a paired device: what `route-rules.ts` refuses stays refused.

### What changes in the web app

Reported by a code reading on 2026-12-29, not re-checked line by line:

- `request()` in `apps/web/src/api/client.ts` assumes one same-origin API (about 150 call sites).
- Query keys such as `['conversations']` carry no place (about 700 references).
- `/api/events` and the run stream are single and same-origin.
- `useRemoteClient()` returns one flag for the whole page (about 96 call sites); it must be per pane.
- Split chat holds two bare chat ids.

The fix is one concept threaded through all of them: the current place, taken from the pane. Local stays the default, so the first stage changes no behaviour.

## Stages

Each stage ships on its own and is useful alone.

| #   | Stage                       | What the user gets                                                                                                                              | Size              |
| --- | --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ----------------- |
| 0   | Place-scoped client         | Nothing visible. API client, cache keys, event streams and the remote flag take a place; a source rule forbids the old forms.                   | Large, mechanical |
| 1   | Host token and capabilities | Nothing visible. Pairing issues a device token; a host answers cross-origin calls from it.                                                      | Medium            |
| 2   | Merged sidebar, read-only   | Other computers' chats under their camps with a tag; opening one shows the real chat view, read-only. Needs you and notifications include them. | Medium            |
| 3   | Act on a remote chat        | Send, stop, queue, answer cards. New chat chooses a computer.                                                                                   | Medium            |
| 4   | Everywhere else             | Split view, Lookout, Sessions search, island, command palette.                                                                                  | Medium            |
| 5   | Phone and browser           | The same merged list on a paired device, connected to each computer.                                                                            | Medium            |
| 6   | Hosted Spark                | Cloud chats move onto the same model; the separate cloud chat view goes.                                                                        | Medium            |

Later, not planned here: moving a chat to another computer with its code, and agents on one computer delegating to another.

The framed remote view stays until stage 3 is done, then becomes the fallback for a host too old to support places.

## Rules and docs that change

- `.agents/rules/remote-and-hosted.md`: the sentences "status and a count, never a title, a chat" and "choosing a Spark opens its window and nothing else"; the device token; cross-origin rules.
- `.agents/rules/threads.md`, `chats.md`, `permissions-and-rules.md`: which computer's mode, rules and threads apply to a remote chat (the host's).
- `apps/server/src/remote/route-rules.ts`: a rule for every new route.
- `docs/architecture/REMOTE_CONTROL.md`, `PHONE_REMOTE.md`, `CLOUD_CHATS.md`.
- Guide: `control-another-spark.md`, `use-your-phone.md`, `cloud-chats.md`, `privacy-and-secrets.md`, `keyboard-shortcuts.md`, and a What's new file per stage.

## Risks

- **Wrong computer.** Interleaved rows make it easier to run agents in the other computer's repositories by mistake. Check 12 is the defence; a first-send confirmation per computer is an option.
- **A stronger credential.** A header token is easier to misuse than an HttpOnly cookie. It lives only in the keychain and the page's memory, is bound to one device and is revocable on the host.
- **Stage 0 touches most of the web app.** Regressions in streaming and cache invalidation are the likely cost. It lands in slices behind the source rule, each with the browser specs it affects.
- **Step-up on the host.** Hold-to-confirm, Spark rules and Mac control cards need a passkey bound to the host's address. A remote pane cannot perform that today; those cards may have to stay "answer on that computer" at first.

## Decisions for the owner

1. Approve replacing "labelled window" with places as the direction.
2. May other computers' chat titles and content be held in the app page's memory on this computer, never in its database or agent tools?
3. Direct connections with a device token (recommended), or a relay through this computer's server?
4. A confirmation the first time a message is sent to each other computer, or the tag alone?
5. Should a phone pair with each computer separately, or should pairing one computer offer the others in one step?
6. Is this always your own computers? A teammate's computer is unsupported today.

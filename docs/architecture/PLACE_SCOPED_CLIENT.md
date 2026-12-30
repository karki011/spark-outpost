# The place-scoped web client

Stage 0 of [MERGED_COMPUTERS_PLAN.md](MERGED_COMPUTERS_PLAN.md). Nothing visible changes: every pane still shows this computer.

## The model

A **place** is this computer, another paired computer or a hosted Spark (`apps/web/src/places/place.ts`). The web app holds one **connection** per place and one TanStack `QueryClient` per place.

- The query client is the handle. `createPlaceQueries(connection)` makes a place's cache; `connectionOf(client)` gives its connection back. A client nobody bound, and a component under no provider, belong to this computer.
- Query keys carry no place. Two places hold the same key in two caches, so one place's content cannot be written into another's.
- `PlaceScope` puts a pane under the cache of its place. Everything below it that uses `useQuery`, `useMutation` or `useQueryClient` then reads and writes that place and nothing else.
- A connection sends requests (`request`, `send`, `read`) and opens event streams (`openStream`). This computer uses the page origin, `/api` and a browser `EventSource`, as before. Another place uses its own origin and takes its credential and its streams from a `PlaceAccess`, which only tests supply until the host token exists.
- The app event stream and the run stream are already kept per query client; they now open through that client's connection.
- `usePaneRemote()` is the remote flag of the pane's place. A pane on another place is always remote. Only this computer's answer is remembered as the page hint.
- Each split pane has a place (`ChatSplit.places`). A pane on another place is not saved, so a restart never opens its chat id against this computer.

## Converting a file

`pnpm check:source` counts the forms that assume this computer, per file, against `scripts/place-forms-baseline.json`, and fails when a count rises. After converting, run `pnpm check:source --lower-places`.

| Old form                                                                        | New form                                                                                                                                |
| ------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `import { api } from '…/api/client.ts'` in a component or hook                  | `const api = useApi()`                                                                                                                  |
| The same in a function that is given a `QueryClient`                            | `apiOf(client)`                                                                                                                         |
| A feature module built on the shared `request` (`export const taskApi = { … }`) | A function of the connection (`createTaskApi`), read with `usePlaceApi(createTaskApi)` or `apiFor(connectionOf(client), createTaskApi)` |
| An import of such an object (`taskApi`, any lower-case name ending in `Api`)    | The hook or the function above                                                                                                          |
| A `/api…` path written out, `fetch` of one                                      | `connection.request`, `connection.send`                                                                                                 |
| `new EventSource(…)`, `new WebSocket(…)`                                        | `connection.openStream('/events')`, a path under `/api` like `request`                                                                  |
| `useRemoteClient()`                                                             | `usePaneRemote()`                                                                                                                       |
| `new QueryClient(…)` outside tests                                              | `createPlaceQueries(connection, …)`                                                                                                     |

No module exports an object bound to this computer any more. A file that means this computer on purpose says so with `apiFor(LOCAL_CONNECTION, createTaskApi)`, and that import of `LOCAL_CONNECTION` stays counted in the baseline as a listed exception: pairing, passkeys, push and the custom domain in `phone/`, cloud chats, hosted Sparks and the hosted pages, the voice pilot, Full Disk Access, reset, the terminal session behind the terminal socket, draft defaults, and the two page roots that make this computer's query client. A test reads the same cached object with `apiFor(LOCAL_CONNECTION, createTaskApi)`.

`useRemoteClient()` stays where the question is about the page and not a pane's computer: the navigation, the command palette, the Settings shell, pairing and passkey prompts, the Spark switcher, and settings that belong to the desktop app on this Mac.

A module that keeps state per server, such as an ETag store, keeps it inside the function of the connection, as `conversationDetails` in `apps/web/src/api/client.ts` does.

## Left for later stages

- Chat drafts and their default settings are page state for this computer.
- A link or image address under `/api` on another place needs the host token design first.
- Nothing fills `OtherPlacesContext` yet.

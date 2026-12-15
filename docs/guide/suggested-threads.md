---
title: Suggested threads
section: Threads
type: how-to
order: 645
summary: Start a piece a thread suggested.
---

Start a piece that one of your threads suggested. About 1 minute.

A thread can't split again. When one finds a separate piece that should ship on its own, it lists it under **Suggested threads** in its report: up to 5, a title and a line each.

1. Open the chat the thread reports to. The pieces sit in its **Report**.
2. Select **Start thread** on a piece. It starts on the suggesting thread's model and effort.
3. The piece reads **Started**. Select **Open ›** to go to the thread.

That chat's agent may start a piece too, with `spark_threads`, following its [mode](agent-mode.md).

| Case                                                  | What happens                                    |
| ----------------------------------------------------- | ----------------------------------------------- |
| A second click, or a click after the agent started it | Nothing more starts                             |
| You started it                                        | The agent is told, so it doesn't start it again |
| The thread that suggested it was deleted              | It still starts                                 |

Any other chat in a camp starts threads itself, so it suggests nothing and sends nothing to another chat. Suggestions are [never your message](chat-messages.md).

## Move a chat into a camp

A chat with no camp uses helpers, since a thread needs a worktree and a branch. When its work splits into pieces that ship separately, it shows **Move to a camp?**, **Suggested by the agent**; never a card.

1. Pick a camp, then **Move**; or **New camp…** to add a folder or clone one. **Not now** hides it.
2. The chat keeps its history. **Undo** moves it back.

Moving it, even back out, hides the line until a reply asks again.

**Move to camp** in **Chat actions** or a row's menu works any time.

**Next:** [Reports and the wrap-up](thread-reports.md)

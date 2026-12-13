---
title: Suggested threads
section: Threads
type: how-to
order: 645
summary: Start a piece another chat suggested.
---

Start a piece that a thread, or a chat you started in a camp, suggested. About 1 minute.

Those chats can't start threads. When one finds a separate piece that should ship on its own, it lists it under **Suggested threads**: up to 5, a title and a line each.

1. Open the camp conversation. A thread's pieces sit in its **Report**; a chat you started sends **Suggested threads from** that chat.
2. Select **Start thread** on a piece. It starts on the suggesting chat's model and effort.
3. The piece reads **Started**. Select **Open ›** to go to the thread.

The camp conversation's agent may start a piece too, with `spark_threads`, following its [mode](agent-mode.md).

| Case                                                  | What happens                                                        |
| ----------------------------------------------------- | ------------------------------------------------------------------- |
| A second click, or a click after the agent started it | Nothing more starts                                                 |
| You started it                                        | The camp conversation's agent is told, so it doesn't start it again |
| Spark restarted while it started                      | It starts once                                                      |
| The thread that suggested it was deleted              | It still starts                                                     |
| The chat that suggested it                            | Shows **Camp conversation started N threads from this suggestion**  |

A chat you started suggests only at the end of turns you typed; typing in a thread suggests nothing. Suggestions are [never your message](chat-messages.md).

## Move a chat into a camp

A chat with no camp uses helpers. When its work splits into pieces that ship separately, it shows **Move to a camp?**, **Suggested by the agent**; never a card or **Needs you**.

1. Pick a camp, then **Move**; or **New camp…** to add a folder or clone one. **Not now** hides it.
2. The chat keeps its history and becomes the camp conversation only if the camp has none. **Undo** moves it back.

Once you move the chat, the line stays away for that reply, even after you move it out again; a later reply that asks shows it again.

**Move to camp** in **Chat actions** or a row's menu does the same any time.

**Next:** [Reports and the wrap-up](thread-reports.md)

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
2. Select **Start thread** on a piece. It starts with the camp conversation's agent, model and mode.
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

**Next:** [Reports and the wrap-up](thread-reports.md)

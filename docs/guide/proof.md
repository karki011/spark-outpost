---
title: Proof
section: Understand Spark
type: concept
order: 1165
summary: Agents prove work.
---

Before it changes files, a chat's agent says in one line what done means and what proof it will show, then keeps working.

Its last reply shows that proof, so you review a result and not a claim.

## What you see

| When                    | The agent                                                                                     |
| ----------------------- | --------------------------------------------------------------------------------------------- |
| Before the first change | Writes **Done when: … Proof: …** from your request and continues without waiting              |
| In its last reply       | Lists each check it ran with the result, and a screenshot of the changed flow for a UI change |
| A check could not run   | Says **inconclusive** and why                                                                 |
| At **Full auto → PR**   | Opens the pull request without asking, with the checks and what it did not check in it        |

It asks first only when a decision that is yours is missing. This is guidance to the agent: Spark runs no checks of its own and does not grade the proof.

## Say how to check work in a camp

In **Settings → Camps**, open a camp and fill in **How to check work**: how to start the app, which checks to run and what proof you want. Spark sends it to the agent on every turn in that camp.

Never put a password there; add a [saved sign-in](use-the-browser.md#save-a-test-sign-in).

## Pages behind a sign-in

When a camp has a saved sign-in, each turn in the Mac app tells the agent its label and sites, never the username or password. Custom agents get none, and past six it names the tool that lists the rest.

The agent asks Spark to type it in the Browser pane, and hands the tab to you once if the sign-in page comes back.

## Threads

Each [thread](split-into-threads.md) starts with its own **Done when** and **Proof** lines, and its [report](thread-reports.md) has a **Proof** part.

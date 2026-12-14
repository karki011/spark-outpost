---
title: Link, clone or read a repo
section: Camps and shipping
type: how-to
order: 720
summary: Let a chat find a repo by name and link it, clone it from GitHub, copy it to read, or locate a linked folder that moved.
---

Ask about a repo the chat lacks, like "the identity repo". About 1 minute.

## Set your repos folders

1. In **Settings → Camps**, under **Repos folders**, select **Add repos folder…**.
2. Choose where you clone repos.

## Link a repo by name

The agent searches camps and **Repos folders**, then asks on a **Link** card in every mode. The chat uses the repo from your next message. Ask Spark only adds a camp.

## Clone or read a repo from GitHub

With GitHub connected, the agent can search your account and organizations. A **Clone and link** card, in every mode, clones the repo into your first repos folder and links it. A repo already here gets **Link** instead.

To answer a question now, the agent can copy a repo just to read it: shallow, with no hooks or submodules, and deleted with the chat. Searching and copying ask first unless the agent's mode acts at once.

## When a linked folder moves

Spark remembers each camp's repository, so pull requests on the [Reviews page](reviews-page.md) still find it after the folder moves or the repository is renamed.

It records the repository when you link the folder. A folder moved before Spark recorded it can't be located: link it again.

- **Folder missing**: the row and details say "Linked at … · folder missing", reviews get no checkout and **Start chat** skips the branch. Select **Locate…** and pick the clone's new folder. The camp keeps its chats and their uncommitted work; a clone of another repository is refused.
- "Not linked to a folder" in the details: **Clone and link** opens the clone form with the address filled in.
- Two clones: Spark uses a present folder, most recently used first, and names it.

A camp can have a Spark as its [leader](glossary.md#camp-leader).

**Next:** [Keep files and keys away from agents](sparkignore.md)

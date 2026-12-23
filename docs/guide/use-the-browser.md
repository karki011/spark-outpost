---
title: Use the browser
section: Browser
type: how-to
order: 410
summary: Open a page in the chat's Browser pane, let the agent look, browse and click, and point at what you mean.
---

About 2 minutes. Mac only.

## Open a page

1. Select **… → Browser**, or press **⌘⇧B**.
2. Type an address, like `localhost:5173`; press **Enter**.

[Keys](keyboard-shortcuts.md#browser-pane-mac-app).

## Test a page width

Drag the pane's edge or pick **Page width**.

## Handle a tab

**Page tools** (**…**): zoom, kept per site, also on the mouse wheel; **Mute Tab**; **Picture in Picture**; **Print…**. Drag tabs, or **Shift** and arrows.

## Let the agent look and browse

| The agent can                            | It can't                          |
| ---------------------------------------- | --------------------------------- |
| Open any web address or camp file        | Reach Spark's ports               |
| Read a page, its logs, a screenshot      | See or fill password, card fields |
| Click, type, press keys, scroll, go back | Navigate your tab; download       |
| Run scripts, inspect, wait, check speed  | Click a covered element           |

Agents share your sign-ins; **Settings** → **Browser pane** signs out. **Open developer tools** (**⌥⌘I**) docks yours; drag the line above to resize.

An agent's tab stays until you close it; pinning it stops reuse.

Websites follow the [agent mode](agent-mode.md); your own tab always asks. Page text is untrusted.

## Let Spark run your dev server

1. In **Settings** → **Camps**, select **Set up** beside **Preview**, enter the command and address.
2. In the pane, select **Start preview**.

Agents can't change it.

## Point at something

1. Select **Select an element for the chat** and click it, or **Select a region** and drag a box. **⇧** click picks several; **Esc** finishes.
2. Send the **Selected:** chip.

Right-click links or highlighted text: **Add to chat**, **Ask about this** (**⌘⇧A**).

## Save a test sign-in

1. In **Settings** → **Camps**, select **Add** beside **Saved sign-ins**: label, site, **Other sign-in sites**, test account.
2. When a page asks the agent to sign in, Spark types it; no card.

Spark fills only approved sites, never external HTTP ones. For another HTTPS site, choose **Add this site** in **Settings → Camps → Saved sign-ins**.

SSO, MFA: sign in, then **Done**, or send a message.

**Next:** [Make a Spark](sparks.md)

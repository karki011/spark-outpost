# Terminals

Rules for humans and coding agents, part of [AGENTS.md](../../AGENTS.md). They bind like that file.

- Agent terminals are designed in `docs/architecture/AGENT_TERMINAL.md`. Read it before changing how Spark runs a command for an agent.
- A Terminal session runs under a tmux bundled with the app, on Spark's own socket (on Windows under the Spark session host, a detached Node process that owns each session's ConPTY and talks to the API over an authenticated named pipe), and keeps running across a Spark restart, an update relaunch or a crash; Quit stops it. Read `docs/architecture/NATIVE_TERMINALS.md` before changing it.

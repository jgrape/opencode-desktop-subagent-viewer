# opencode-subagent-monitor

A right-sidebar panel for following every subagent in an OpenCode Desktop chat. The selected design groups assignment cards by parent session. Each card shows who is working, what they are doing and when they were last active. Expand a card to read the parent’s instructions and follow the conversation without leaving the main chat.

## Design and planning

The [GitHub Project overview](https://github.com/users/jgrape/projects/9) summarizes the design decisions and links to the [repository issues](https://github.com/jgrape/opencode-subagent-monitor/issues). Each issue holds the acceptance criteria and verification steps for one change.

The [interactive mockup](mockup/index.html) uses simulated activity for [issue #1](https://github.com/jgrape/opencode-subagent-monitor/issues/1). Keep Flight Deck available while evaluating the monitor. Janne decides when to switch.

## Working with Codex

Start with [AGENTS.md](AGENTS.md). Janne and Codex shape the product together. Codex handles the engineering work. OpenCode Desktop is the target application.

## Manual procedures

Open `mockup/index.html` in a browser. No installation, build, server or AI provider is required. Follow the [mockup walkthrough](docs/manual%20procedures/mockup.md) to try the review scenario, check each interaction and run the tests.

The native GUI plugin lives in `plugin/`. Follow the [offline Desktop check](docs/manual%20procedures/desktop-check.md) to try it alongside Flight Deck and rehearse rollback. Read the [verification results and open issues](docs/manual%20procedures/verification.md) before considering a switch.

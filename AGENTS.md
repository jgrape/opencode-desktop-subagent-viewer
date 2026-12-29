# Working on opencode-desktop-subagent-viewer

Work in English. Janne owns product priorities, UI decisions and acceptance. Codex proposes designs, implements, tests and reviews. Leave the local AI provider free. Do not send work to OpenCode agents unless Janne changes this instruction.

## Planning and scope

- Read README.md and check Git status before editing. Preserve unrelated work. Keep planning conversations read-only unless Janne requests changes.
- Discuss the desired additions to Flight Deck before defining the MVP. Treat ideas as proposals. Wait for Janne to request ticket creation.
- Use [repository issues](https://github.com/jgrape/opencode-desktop-subagent-viewer/issues) for requirements, decisions, partial work and acceptance criteria. Avoid duplicate backlogs. Inspect existing work first.
- Each issue gets one release label (MVP or Later) and one work type (feature, bug or task). Keep both out of the title. Add Code review or UI review for findings from the corresponding review.
- Use [project 9](https://github.com/users/jgrape/projects/9). Start in Backlog. Agree on priorities and Ready items together. Move active work to In progress. Move verified work to In review with a summary and evidence. Done requires acceptance, required review, verification and closure.
- Keep each change within one issue. Record unrelated findings separately. Use separate branches and worktrees for concurrent implementation.

## Working method

- Explain consequential trade-offs. Use the [Architect](docs/agent-roles/architect.md) guidance for significant design choices. Show concrete UI alternatives and wait for owner approval before implementing new visual decisions.
- For production and test code follow the [Developer](docs/agent-roles/developer.md) guidance. Check all applicable layers and verify UI changes in OpenCode Desktop with disposable data.
- Use [Code Reviewer](docs/agent-roles/code-reviewer.md) for read-only reviews. Report findings first. Role guidance does not authorize delegation.
- Keep secrets, conversation contents and private logs out of the repository. Explain new permissions, data collection or external connections before introducing them.
- Document manual procedures in `docs/manual procedures/` and link them from README.md.
- Report issue, branch or commit, changes, checks run and skipped, open risks and next step. Commit only relevant work after checks pass. Follow Janne's delivery instructions for pushing, merging, publishing and closing issues.

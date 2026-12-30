# Subagent Viewer for OpenCode Desktop

[![Tests on main](https://github.com/jgrape/opencode-desktop-subagent-viewer/actions/workflows/tests.yml/badge.svg?branch=main)](https://github.com/jgrape/opencode-desktop-subagent-viewer/actions/workflows/tests.yml)
[![Line coverage on main](https://raw.githubusercontent.com/jgrape/opencode-desktop-subagent-viewer/coverage/coverage.svg)](https://github.com/jgrape/opencode-desktop-subagent-viewer/actions/workflows/tests.yml?query=branch%3Amain)

Follow every subagent in the current chat from the right sidebar. See which assignments are running, which need your attention and what each agent has done without switching away from the main conversation.

![OpenCode Desktop sidebar showing five subagents, two working and one waiting for permission](https://raw.githubusercontent.com/jgrape/opencode-desktop-subagent-viewer/main/docs/screenshots/subagent-overview.png)

## What you can see

- **Session overview.** The header counts all subagents, including nested and hidden ones. It shows how many are working and calls out errors, questions and permission requests.
- **Assignment cards.** Each card shows the title, agent type, state, current activity and available timing information. Collapse a branch to hide its descendants, or use **↗** to open an agent’s own session.
- **Activity feeds.** Expand a card to read the parent’s instructions, follow-ups, visible responses, tool calls, results and available diffs. Keep multiple feeds open and resize them independently.

Open the newest entry to turn on **Auto-expand** for that card. New entries will open as they arrive. Close the newest entry or turn off the switch to stop. Scrolling up pauses following in that feed without changing Auto-expand. Select **Jump to latest** to resume.

![Expanded Architect card with the parent instructions, a file read, the response and Auto-expand enabled](https://raw.githubusercontent.com/jgrape/opencode-desktop-subagent-viewer/main/docs/screenshots/subagent-activity.png)

*Both screenshots use sample data in OpenCode Desktop’s dark theme.*

## Requirements

Use **OpenCode Desktop** with GUI plugin contract **1.22**. Live history and activity use Desktop’s existing OpenCode server connection. This plugin adds a Desktop panel only.

The ZIP installation requires no Node.js, npm, build tools, extra model, API key or companion service. The viewer requests no privileged plugin capabilities.

## Install

### From npm (recommended)

Use the OpenCode CLI to install the [npm package](https://www.npmjs.com/package/opencode-desktop-subagent-viewer) globally.

```sh
opencode plugin add opencode-desktop-subagent-viewer
```

If you only use Desktop or your CLI lacks `plugin add`, use the ZIP instead.

### From a ZIP

1. Download the **opencode-desktop-subagent-viewer** ZIP under **Assets** in the [latest release](https://github.com/jgrape/opencode-desktop-subagent-viewer/releases/latest). Skip the source code archive.
2. Quit OpenCode Desktop and extract the ZIP.
3. Move the entire `opencode-desktop-subagent-viewer` folder into `~/.config/opencode/plugins/`. Create the parent directories if needed. On macOS, use **⌘ Shift G** in Finder to open that path.
4. Check that the manifest is at `~/.config/opencode/plugins/opencode-desktop-subagent-viewer/plugin.toml`, with `init.js` beside it.

See [OpenCode’s GUI plugin guide](https://opencode.ai/docs/build/plugins/gui/) for other supported plugin locations.

### Open the panel

Start or restart Desktop and approve **Subagent Viewer** when prompted. Open a chat, then select **Subagent Viewer** from the right sidebar’s **+** menu or run **Subagent Viewer: Toggle panel** from the command palette.

## Update or uninstall

For an **npm installation**, run the command for the action you want.

| Action | Command |
| --- | --- |
| Update | `opencode plugin update opencode-desktop-subagent-viewer` |
| Uninstall | `opencode plugin remove opencode-desktop-subagent-viewer` |

If the CLI reports **Plugin is not configured** during an update, remove the existing entry and reinstall with `opencode plugin add opencode-desktop-subagent-viewer@VERSION`. Replace `VERSION` with the desired npm version. When removing a pinned version, include the same version suffix in the removal command.

For a **ZIP installation**, quit Desktop and replace the installed folder with a newer version to update, or remove only the `opencode-desktop-subagent-viewer` folder to uninstall. Keep any backup outside the plugins directory.

Restart Desktop after changing the installation. Desktop may ask for approval again when files change. To temporarily disable the plugin, turn it off under **Settings → Extensions → Plugins**.

## Privacy and limitations

The viewer reads session data through OpenCode. It does not start agents, execute tools, answer questions, approve requests or send telemetry. View preferences stay in memory and reset on restart. The plugin does not save a separate conversation history. Visible tool output can contain private information.

The viewer shows the activity OpenCode makes available. Attachment previews, resolved permission history and some form details are unavailable. Status can lag behind the native session. If a feed is incomplete or a status looks wrong, open the child session with **↗** to confirm.

## Build from source

Use Node.js 22 or newer, npm and the `zip` command on macOS or Linux. There are no package dependencies to install.

```sh
git clone https://github.com/jgrape/opencode-desktop-subagent-viewer.git
cd opencode-desktop-subagent-viewer
npm run build
```

The build runs the tests, then writes the installable ZIP, an npm package tarball and `SHA256SUMS` to `dist/`. The GUI runs directly from JavaScript. No compiler or bundler is needed.

Run `npm test` for the tests alone or `npm run coverage` for the plugin coverage report and minimum coverage checks. The coverage badge shows line coverage from the latest successful test run on `main`.

To check the downloaded files on macOS, place the ZIP, tarball and checksum file in the same directory and run `shasum -a 256 -c SHA256SUMS` there.

## License

[MIT](https://github.com/jgrape/opencode-desktop-subagent-viewer/blob/main/LICENSE)

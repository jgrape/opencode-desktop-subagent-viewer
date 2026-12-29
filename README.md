# Subagent Monitor for OpenCode Desktop

Follow every subagent in the current chat from the right sidebar. See which assignments are running, which need your attention and what each agent has done without switching away from the main conversation.

## What you can see

- **Session overview.** The header counts all subagents, including nested and hidden ones. It shows how many are working and calls out errors, questions and permission requests.
- **Assignment cards.** Each card shows the title, agent type, state, current activity and available timing information. Collapse a branch to hide its descendants, or use **↗** to open an agent’s own session.
- **Activity feeds.** Expand a card to read the parent’s instructions, follow-ups, visible responses, tool calls, results and available diffs. Keep multiple feeds open and resize them independently.

Open the newest entry to turn on **Auto-expand** for that card. New entries will open as they arrive. Close the newest entry or turn off the switch to stop. Scrolling up pauses following in that feed without changing Auto-expand. Select **Jump to latest** to resume.

## Requirements

Use **OpenCode Desktop** with GUI plugin contract **1.22**. Tested on macOS with Desktop **2.6.6**. Live history and activity use Desktop’s existing OpenCode server connection. This plugin adds a Desktop panel only.

The ZIP installation requires no Node.js, npm, build tools, extra model, API key or companion service. The monitor requests no privileged plugin capabilities.

## Install

Choose one method. If you already installed the ZIP, move its folder out of `~/.config/opencode/plugins/` before switching to npm.

### From npm with the OpenCode CLI

Use the [scoped Desktop package](https://www.npmjs.com/package/@jgrape/opencode-subagent-monitor). The unscoped package `opencode-subagent-monitor` is a different project.

```sh
opencode plugin add @jgrape/opencode-subagent-monitor
```

This adds the plugin to your global OpenCode configuration. The command requires an OpenCode CLI that supports `plugin add`, such as 2.6.6. Check with `opencode --version`. If you have an older CLI or only use Desktop, use the ZIP below.

### From a ZIP

1. Download **opencode-subagent-monitor-0.1.0.zip** from the [release assets](https://github.com/jgrape/opencode-subagent-monitor/releases/tag/v0.1.0).
2. Quit OpenCode Desktop and extract the ZIP.
3. Move the entire `opencode-subagent-monitor` folder into `~/.config/opencode/plugins/`. Create the parent directories if needed. On macOS, use **⌘ Shift G** in Finder to open that path.
4. Check that the manifest is at `~/.config/opencode/plugins/opencode-subagent-monitor/plugin.toml`, with `init.js` beside it.

See [OpenCode’s GUI plugin guide](https://opencode.ai/docs/build/plugins/gui/) for other supported plugin locations.

### Open the panel

Start or restart Desktop and approve **Subagent Monitor** when prompted. Open a chat, then select **Subagent Monitor** from the right sidebar’s **+** menu or run **Subagent Monitor: Toggle panel** from the command palette.

## Update or uninstall

For an **npm installation**, run the command for the action you want.

| Action | Command |
| --- | --- |
| Update | `opencode plugin update @jgrape/opencode-subagent-monitor` |
| Uninstall | `opencode plugin remove @jgrape/opencode-subagent-monitor` |

If the CLI reports **Plugin is not configured** during an update, remove the existing entry and install the desired version explicitly. For example, `opencode plugin add @jgrape/opencode-subagent-monitor@0.1.0` pins version 0.1.0. When removing a pinned version, include the same version suffix in the removal command.

For a **ZIP installation**, quit Desktop and replace the installed folder with a newer version to update, or remove only the `opencode-subagent-monitor` folder to uninstall. Keep any backup outside the plugins directory.

Restart Desktop after changing the installation. Desktop may ask for approval again when files change. To temporarily disable the plugin, turn it off under **Settings → Extensions → Plugins**.

## Privacy and limitations

The monitor reads session data through OpenCode. It does not start agents, execute tools, answer questions, approve requests or send telemetry. View preferences stay in memory and reset on restart. The plugin does not save a separate conversation history. Visible tool output can contain private information.

The monitor shows the activity OpenCode makes available. Attachment previews, resolved permission history and some form details are unavailable. Status can lag behind the native session. If a feed is incomplete or a status looks wrong, open the child session with **↗** to confirm.

## Build from source

Use Node.js 22 or newer, npm and the `zip` command on macOS or Linux. There are no package dependencies to install.

```sh
git clone https://github.com/jgrape/opencode-subagent-monitor.git
cd opencode-subagent-monitor
npm run build
```

The build runs the tests, then writes the installable ZIP, an npm package tarball and `SHA256SUMS` to `dist/`. The GUI runs directly from JavaScript. No compiler or bundler is needed.

Run `npm test` for the tests alone. To check the downloaded files on macOS, place the ZIP, tarball and checksum file in the same directory and run `shasum -a 256 -c SHA256SUMS` there.

## License

[MIT](https://github.com/jgrape/opencode-subagent-monitor/blob/main/LICENSE)

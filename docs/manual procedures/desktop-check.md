# Offline Desktop check

Run `node --test` from the repository root for the scenario and hierarchy tests. Then run `node checks/desktop.cjs` with OpenCode Desktop 2.6.6 installed. On macOS the script uses the executable in /Applications/OpenCode.app. Set `OPENCODE_DESKTOP` to an alternative Desktop executable if needed.

The check creates an isolated temporary directory and prints its path. It loads the local plugin with a temporary panel launcher and synthetic sessions using Desktop’s offline fixture mode. It asks for a dark 320-point panel and a light 390-point panel. It does not install the plugin, write to the normal OpenCode settings, contact a model or read your chats.

Open the two PNG files from the printed directory. Expect six subagents in Session expiry. The Architect precedes the Developer. The Security-reviewer has a nested documentation review with a long title. The second test review is a sibling of the security review. The unrelated assignment should be absent.

The launcher only opens the panel for these renders. A successful render verifies discovery and layout. Server pagination, stream handling, navigation and physical input need separate checks.

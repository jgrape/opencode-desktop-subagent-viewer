# Offline Desktop check

Use this procedure on macOS with OpenCode Desktop 2.6.6 and Node.js. It runs separate snapshot processes against synthetic sessions. Leave the normal installation, settings, service and provider alone. See the [verification matrix](verification.md) for what the snapshots prove.

## Preview the viewer

From the repository root, run `node --test` and then `node checks/desktop.cjs`. The latter prints a new temporary directory. It uses `/Applications/OpenCode.app/Contents/MacOS/OpenCode` unless you set `OPENCODE_DESKTOP`. It needs access to a graphics adapter.

Inspect `dark.png` (320 points) and `light.png` (390 points) in that directory. Expect six subagents in **Session expiry**, Architect before Developer, and a long documentation assignment under Security-reviewer. The second test review is a sibling of the security review. Some rows can be below the fold. **Unrelated assignment** belongs to another chat.

## Review the interactions

Run `node checks/interactions.cjs` from the repository root. This creates a separate directory and runs ten scripted scenarios in Desktop. The offline fixture has no message endpoint. The script substitutes an in-memory server in a temporary copy of the plugin, leaving the renderer, controls and navigation connected to Desktop. Use the original preview above for the installation rehearsal.

Start with `compare.png`. The child session and its expanded card should show the same prompt and answer, with **Auto-expand** enabled. In `replay.png`, the next parent message should also be open. Check `branch.png` for the hidden reviewers' attention count and `both.png` for two independent feeds.

Compare `paused.png`, `returned.png` and `resumed.png`. The jump button remains visible after folding and reopening the card, then disappears on return to the bottom. The script checks the reading position within one folded row. Compare `drag.png` and `keyboard.png` with `paused.png` to check the height changes. These checks use scripted pointer and keyboard events at a fixed window size with the default text scale.

## Rehearse installation, enablement and rollback

Use the fresh directory from the previous step. The example uses an existing, trusted Flight Deck 0.9.0 with `init.ts` and `plugin.toml`. If those files are unavailable, skip this rehearsal and record coexistence as unverified. Never copy a profile, settings or session files. Desktop [runs code supplied via `--plugin-dir` without a prompt](https://github.com/anomalyco/opencode/blob/v2.6.6/packages/desktop/crates/opencode-plugin-spec/docs/writing-a-plugin.md#8-run-and-install-it).

Run this block from the repository root in a shell with `preview` set to the absolute path printed by `checks/desktop.cjs`. It creates a separate `eval` folder and refuses to reuse it. Only the temporary launcher opens the two tabs automatically.

```sh
(
  set -eu
  root="${preview:?Set preview to the printed preview directory}"
  test -f "$root/fixture.json"
  app="${OPENCODE_DESKTOP:-/Applications/OpenCode.app/Contents/MacOS/OpenCode}"
  flight="$HOME/.config/opencode/plugins/flightdeck"
  test -f "$flight/init.ts"
  test -f "$flight/plugin.toml"
  mkdir "$root/eval"
  mkdir "$root/eval/flightdeck" "$root/eval/show-monitor"
  cp "$flight/init.ts" "$flight/plugin.toml" "$root/eval/flightdeck/"
  cp "$root/plugins/show-monitor/plugin.toml" "$root/eval/show-monitor/"
  cat > "$root/eval/show-monitor/init.js" <<'JS'
const plugin = require('@opencode/plugin')
module.exports = plugin.defineWindow(ctx => {
  if (plugin.contract !== '1.22' || ctx.services.Server.IsLive()) return
  task.delay(0.25, () => ctx.services.Layout.OpenPanel('flightdeck:flightdeck'))
  task.delay(0.5, () => ctx.services.Layout.OpenPanel('opencode-desktop-subagent-viewer:viewer'))
})
JS
  render_monitor_fixture() (
    cd "$root"
    env -i HOME="$root" PATH="$PATH" XDG_CONFIG_HOME="$root/config" \
      XDG_DATA_HOME="$root/data" XDG_CACHE_HOME="$root/cache" XDG_STATE_HOME="$root/state" \
      "$app" --fixture "$root/fixture.json" --plugin-dir "$root/eval" --scene session \
      --size 1300x780 --theme light --scale 1 --snap "$1.png" --at 2 --settle --tree "$1.json"
  )

  render_monitor_fixture before
  monitor="$root/eval/opencode-desktop-subagent-viewer"
  mkdir "$monitor"
  cp plugin/plugin.toml plugin/*.js "$monitor/"
  render_monitor_fixture both
  mv "$monitor" "$root/disabled-monitor"
  render_monitor_fixture rollback
  cmp "$flight/init.ts" "$root/eval/flightdeck/init.ts"
  cmp "$flight/plugin.toml" "$root/eval/flightdeck/plugin.toml"
)
```

1. **Baseline** — In `before.png` expect Flight Deck with six subagents.
2. **Enabled** — In `both.png` expect two panel tabs, with Subagent Viewer selected and the same count. Inspect the matching JSON trees if the tab labels are shortened.
3. **Disabled** — Moving the viewer outside the scan directory disables it for the next launch. In `rollback.png` expect Flight Deck alone and the original six subagents. The two `cmp` checks should produce no output. Closing a tab alone only closes the view.

The entire preview directory is disposable. Once finished, discard only that directory. The symlink under `plugins/` points to the checkout. Never edit or remove files through it.

## Troubleshooting

- If Desktop reports no GPU adapter, retry in a local graphics session with Metal available. Keep the fixture flags.
- If a tab is missing, verify the app version and contract, the folder names, and each manifest's entry file. The launcher deliberately skips other contracts. Use a fresh preview for a rerun.
- A failed activity read in this fixture can mean Desktop provided no message endpoint. In a connected evaluation, **Retry** repeats the read. Treat incomplete results as gaps. Compare with the native child before relying on them.
- Use only invented titles, counts and outcomes when recording evidence. Keep screenshots, trees, transcripts and logs out of the repository.

## After acceptance only

A persistent installation requires Janne's explicit instruction. These steps come from the [2.6.6 installation guide](https://github.com/anomalyco/opencode/blob/v2.6.6/packages/desktop/crates/opencode-plugin-spec/docs/writing-a-plugin.md#8-run-and-install-it) and remain unverified in a regular profile.

1. Quit Desktop and confirm the installed plugin directory for this build. The guide specifies `<data>/plugins/`. The Flight Deck source path in the rehearsal is only a copy source. Stop if the location is unclear or the target already exists. Copy only `plugin.toml` and the JavaScript files from `plugin/` into a new `opencode-desktop-subagent-viewer` folder there. Leave Flight Deck enabled.
2. Relaunch Desktop. Confirm the local source and zero requested privileged capabilities before enabling. Open **Subagent Viewer** via the panel launcher or **Subagent Viewer: Toggle panel** in the command palette.
3. To disable, switch off Subagent Viewer under **Settings → Extensions → Plugins**. To roll back, quit Desktop, move only the added folder outside plugin discovery, restart and verify Flight Deck opens. If startup fails, do the folder move with Desktop closed. Preserve all user data and settings. Re-enabling may prompt for trust again.

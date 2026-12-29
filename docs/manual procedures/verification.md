# Desktop verification for issue #9

**Ready for combined review. Keep Flight Deck available.** The offline rehearsal passed. The permission-related Auto-expand finding is fixed and covered by regression tests. Running status disagreed with the native child in one offline fixture. Connected operation remains unverified. Janne owns acceptance and any decision to switch.

## Findings

1. **Fixed after the review of `8a43586`.** Auto-expand missed an incoming response when the last permission prompt disappeared during the same update. [Live reconciliation](../../plugin/live.js) now tracks the last durable entry. The [four-feed regression test](../../test/live.test.cjs) verifies that the responses open, older entries stay folded and a fifth folded feed issues no reads.
2. **The offline child showed Working while the card showed Idle.** In a copy of the preview fixture, add the security reviewer's ID to `running`, set its `time.busy` and supply an unfinished user turn. Focus the child with `Tabs.Open`. Desktop displayed Working, yet both `Sessions.Get` and `Sessions.Routed` reported `status = idle` and `busy = false`. The [status resolver](../../plugin/status.js#L53-L74) used that metadata. Compare with server execution evidence in a separately authorized connected check before changing the resolver. The fixture cannot establish a live defect.

## Evidence and limits

Tested on macOS with installed OpenCode Desktop **2.6.6**, GUI contract **1.22**, Subagent Monitor **0.1.0**, Flight Deck **0.9.0** and Node.js **26.15.1**. See the [rehearsal](desktop-check.md) and [issue criteria](https://github.com/jgrape/opencode-desktop-subagent-viewer/issues/9). All session data was invented. The [interaction check](../../checks/interactions.cjs) replays the ten scripted scenarios. The extra fixture variations for running status, the long role and the 51-assignment family were one-off checks. No live service, inference, installation or user profile changes were involved.

A **Pass** applies only to the named check. Desktop results use native snapshots and UI trees. Node results use simulated services. The tests cover the mockup separately.

| Check | Result | Observation |
| --- | --- | --- |
| App and GUI compatibility | Pass | Bundle version 2.6.6. The launcher checked `plugin.contract` against [1.22](https://github.com/anomalyco/opencode/blob/v2.6.6/packages/desktop/crates/opencode-plugin-spec/docs/api.md) and `Server.IsLive()` was false. Drag events reached the inner column but did not reach the outer frame. The grip now uses the column for drags and the frame for keys. |
| Coexistence and rollback | Pass | The same launcher showed Flight Deck (6), then both tabs with six assignments, then Flight Deck alone after moving the monitor out. Baseline and rollback PNGs were byte-identical. Both Flight Deck code files matched their originals. |
| Narrow, wide, themes and non-colour cues | Pass | 320 dark and 390 light. The nested assignment wrapped, with text and icons for Idle. A long agent name wrapped at 320 light. Two tab titles shortened at this width. |
| Nested reviews and native navigation | Pass | Architect preceded Developer. The security review had its own documentation child. Focusing the security review via the host showed the matching breadcrumb and selected card. |
| Session switches and process restart | Pass | A second root needed its panel opened separately and showed one unrelated assignment. Returning to a larger first root restored its 51 count. Fresh preview launches started folded. Node tests checked preference isolation and reset. |
| Large family and pagination | Pass | A 51-assignment offline family matched Flight Deck. A separate [hierarchy test](../../test/hierarchy.test.cjs) traversed 50 children plus a second page, oldest first. |
| History pagination and content filtering in Node | Pass | [History tests](../../test/history.test.cjs) covered cursors through the original instructions, overlap, partial reads, follow-ups, tools, patches, permissions, errors and interruption. See exclusions below. |
| Side-by-side example | Pass | Desktop showed the same synthetic parent prompt and final answer in the native child and in the monitor. The card loaded the prompt from an earlier page using the in-memory service. It also showed the intervening file read. |
| Live history parity and unread indicators | Unverified | Without the in-memory service the offline message GET returned status 0. No connected transcript or read-receipt comparison was possible. |
| Status and attention logic | Pass | [Status tests](../../test/status.test.cjs) covered nested waits, retries, failures, cancellations and stale events. Simultaneous parent and child requests need individual event evidence. |
| Running status against native child | Fail | Fixture discrepancy in finding 2. Live status, attention and interruption parity remain unverified. |
| Reconnect and folding in Node | Pass | [Live tests](../../test/live.test.cjs) discarded stale reads, caught up open cards and skipped folded cards. |
| Live interruption, reconnection and restart | Unverified | No live sessions or service. Full recovery and event coverage require a connected check. |
| Concurrent reads | Pass | With five two-page synthetic histories, fold one, then send 500 deltas per child before flushing timers. Four open feeds issued two message GETs each and the folded feed issued zero. |
| Auto-expand after permission | Pass | The four-feed regression passed after the fix. In Desktop, opening the latest entry also opened a subsequent synthetic follow-up. |
| Scripted scrolling, resizing and keyboard focus | Pass | Two open cards rendered. Scrolling up revealed Jump to latest. Reopening kept the reading position within one row and jumping resumed following. Drag reduced the viewport by 125 points and Arrow Up by 24. |
| Physical input and exact scroll position | Unverified | No physical trackpad test. Contract 1.22 targets a row rather than an exact pixel offset. Reading positions can shift within a long entry. |
| Responsiveness under load | Unverified | Switching tabs with 51 assignments and both plugins exceeded 16.67 ms on 10 of 120 frames after startup in one capture. This includes Desktop and both plugins. No sustained native multi-feed measurement. |
| Read-only implementation | Pass | Manifest, module imports, service calls and state lifetime reviewed below. |
| Local checks | Pass | Syntax checks on plugin, tests, checks and mockup. `node --test` passed 84 of 84, including the permission reproduction. Both native theme checks and all ten scripted interaction scenarios passed. |
| Regular profile installation, trust and disable switch | Unverified | Only the temporary `--plugin-dir` lifecycle was exercised. A persistent install requires separate approval. |

## Read-only review

The [manifest](../../plugin/plugin.toml) declares no privileged capabilities. The window plugin uses local CommonJS files and host modules `@opencode/plugin` and `@opencode/ui`. No npm dependency, external client, telemetry, subprocess, terminal control, inference, persistent conversation store or server write was found. The launcher and snapshot process belong to the check.

- [Family discovery](../../plugin/hierarchy.js) and [navigation](../../plugin/navigation.js) read session metadata on the routed server. The open action focuses a native tab. Desktop controls any resulting read receipts.
- [Open feeds](../../plugin/live.js) use the existing server connection for GETs of messages, missing turn diffs, pending permissions and pending forms. Events for sessions, permissions and forms trigger refreshes. The host can deliver events from all connected servers. Feed updates check the server and watched child. Opening several long feeds can be costly because a refresh rereads all pages.
- [Preferences](../../plugin/preferences.js) live in window memory. Folding and route changes release the loaded transcript. Visible text, commands, patches and tool output can still contain private material. Never share raw captures.
- The feed omits hidden messages, system and skill instructions, raw provider data, unknown parts and successful compaction summaries. Attachments have labels only. Resolved permissions have no historical request log here. Pending questions show visible, unconditional fields and display labels. Hidden fields, conditional fields, form defaults and submitted answers are excluded. Truncated output cannot be reconstructed.

## Before a switch

Check the running-status discrepancy in a connected evaluation using disposable data only. Compare a never-opened child's first instruction, final reply, pending requests and unread indicator before and after expanding, then open it natively. Interrupt a run, reconnect and check for stale badges or duplicate entries. With several long feeds, scroll one up while another follows, use Tab and Enter, resize with arrow keys, jump to latest, switch chats and restart. Record only outcomes, counts and timings. Keep [rollback](desktop-check.md) available throughout.

# Desktop verification for issue #9

**Changes requested on `07e813d`. Keep Flight Deck available.** The offline rehearsal passed. Auto-expand missed an incoming response in a simulated permission flow, and the native child and monitor disagreed about running status in a fixture. Connected operation remains unverified. Janne owns acceptance and any decision to switch.

## Findings

1. **Auto-expand misses a reply after a permission prompt.** In [live.js, lines 14–31](../../plugin/live.js#L14-L31), a missing last entry needs a timestamp to establish that another entry is newer. [Pending permission rows](../../plugin/history.js#L187-L195) have no timestamp. With Auto-expand on, return a running tool and a pending permission, then complete the tool and append a response in one refresh. The permission disappears. The new response appears folded and is immediately marked seen. This failed a separate synthetic check using `createLive` with `loadHistory`. Track the last durable message or tool independently of transient requests and add this case to the live tests.
2. **The offline child showed Working while the card showed Idle.** In a copy of the preview fixture, add the security reviewer's ID to `running`, set its `time.busy` and supply an unfinished user turn. Focus the child with `Tabs.Open`. Desktop displayed Working, yet both `Sessions.Get` and `Sessions.Routed` reported `status = idle` and `busy = false`. The [status resolver](../../plugin/status.js#L53-L74) used that metadata. Compare with server execution evidence in a separately authorized connected check before changing the resolver. The fixture cannot establish a live defect.

## Evidence and limits

Tested on macOS with installed OpenCode Desktop **2.6.6**, GUI contract **1.22**, Subagent Monitor **0.1.0**, Flight Deck **0.9.0** and Node.js **26.15.1**. See the [rehearsal](desktop-check.md) and [issue criteria](https://github.com/jgrape/opencode-subagent-monitor/issues/9). All session data was invented. The extra fixture variations and in-memory probes below were one-off checks. No live service, inference, installation or user profile changes were involved.

A **Pass** applies only to the named check. Desktop results use native snapshots and UI trees. Node results use simulated services. The tests cover the mockup separately.

| Check | Result | Observation |
| --- | --- | --- |
| App and GUI compatibility | Pass | Bundle version 2.6.6. The launcher checked `plugin.contract` against [1.22](https://github.com/anomalyco/opencode/blob/v2.6.6/packages/desktop/crates/opencode-plugin-spec/docs/api.md) and `Server.IsLive()` was false. No version drift observed in the exercised APIs. |
| Coexistence and rollback | Pass | The same launcher showed Flight Deck (6), then both tabs with six assignments, then Flight Deck alone after moving the monitor out. Baseline and rollback PNGs were byte-identical. Both Flight Deck code files matched their originals. |
| Narrow, wide, themes and non-colour cues | Pass | 320 dark and 390 light. The nested assignment wrapped, with text and icons for Idle. A long agent name wrapped at 320 light. Two tab titles shortened at this width. |
| Nested reviews and native navigation | Pass | Architect preceded Developer. The security review had its own documentation child. Focusing the security review via the host showed the matching breadcrumb and selected card. |
| Session switches and process restart | Pass | A second root needed its panel opened separately and showed one unrelated assignment. Returning to a larger first root restored its 51 count. Fresh preview launches started folded. Node tests checked preference isolation and reset. |
| Large family and pagination | Pass | A 51-assignment offline family matched Flight Deck. A separate [hierarchy test](../../test/hierarchy.test.cjs) traversed 50 children plus a second page, oldest first. |
| History pagination and content filtering in Node | Pass | [History tests](../../test/history.test.cjs) covered cursors through the original instructions, overlap, partial reads, follow-ups, tools, patches, permissions, errors and interruption. See exclusions below. |
| Native history parity and unopened or unread children | Unverified | The native child showed a synthetic prompt. The offline message GET for that same ID returned `ok=false`, status 0 and no page. No full transcript or read-receipt comparison was possible. |
| Status and attention logic | Pass | [Status tests](../../test/status.test.cjs) covered nested waits, retries, failures, cancellations and stale events. Simultaneous parent and child requests need individual event evidence. |
| Running status against native child | Fail | Fixture discrepancy in finding 2. Live status, attention and interruption parity remain unverified. |
| Reconnect and folding in Node | Pass | [Live tests](../../test/live.test.cjs) discarded stale reads, caught up open cards and skipped folded cards. |
| Live interruption, reconnection and restart | Unverified | No live sessions or service. Full recovery and event coverage require a connected check. |
| Concurrent reads | Pass | With five two-page synthetic histories, fold one, then send 500 deltas per child before flushing timers. Four open feeds issued two message GETs each and the folded feed issued zero. |
| Auto-expand after permission | Fail | Finding 1 reproduced in the same four open feeds. |
| Scrolling, resizing and focus | Unverified | [Feed tests](../../test/feed.test.cjs) covered pause, jump, resize keys and row identity. Physical keyboard focus, trackpad scrolling and exact position after switching were outside this snapshot run. |
| Responsiveness under load | Unverified | Switching tabs with 51 assignments and both plugins exceeded 16.67 ms on 10 of 120 frames after startup in one capture. This includes Desktop and both plugins. No sustained native multi-feed measurement. |
| Read-only implementation | Pass | Manifest, module imports, service calls and state lifetime reviewed below. |
| Local checks | Pass | Syntax checks on plugin, tests, checks and mockup. `node --test` passed 79 of 79. The separate failing reproduction is outside that suite. |
| Regular profile installation, trust and disable switch | Unverified | Only the temporary `--plugin-dir` lifecycle was exercised. A persistent install requires separate approval. |

## Read-only review

The [manifest](../../plugin/plugin.toml) declares no privileged capabilities. The window plugin uses local CommonJS files and host modules `@opencode/plugin` and `@opencode/ui`. No npm dependency, external client, telemetry, subprocess, terminal control, inference, persistent conversation store or server write was found. The launcher and snapshot process belong to the check.

- [Family discovery](../../plugin/hierarchy.js) and [navigation](../../plugin/navigation.js) read session metadata on the routed server. The open action focuses a native tab. Desktop controls any resulting read receipts.
- [Open feeds](../../plugin/live.js) use the existing server connection for GETs of messages, missing turn diffs and pending permissions. Events for sessions, permissions and forms trigger refreshes. The host can deliver events from all connected servers. Feed updates check the server and watched child. Opening several long feeds can be costly because a refresh rereads all pages.
- [Preferences](../../plugin/preferences.js) live in window memory. Folding and route changes release the loaded transcript. Visible text, commands, patches and tool output can still contain private material. Never share raw captures.
- The feed omits hidden messages, system and skill instructions, raw provider data, unknown parts and successful compaction summaries. Attachments have labels only. Resolved permissions have no historical request log here. Standalone form events do not create transcript rows. Truncated output cannot be reconstructed.

## Before a switch

Repeat the failing scenarios on the proposed revision. For a separately approved connected evaluation, use disposable data only. Compare a never-opened child's first instruction, final reply, pending requests and unread indicator before and after expanding, then open it natively. Interrupt a run, reconnect and check for stale badges or duplicate entries. With several long feeds, scroll one up while another follows, use Tab and Enter, resize with arrow keys, jump to latest, switch chats and restart. Record only outcomes, counts and timings. Keep [rollback](desktop-check.md) available throughout.

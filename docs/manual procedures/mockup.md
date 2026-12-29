# Try the Assignment cards mockup

Open [mockup/index.html](../../mockup/index.html) from a local checkout. Everything is synthetic and stays in the page. The right sidebar represents the plugin. The chat, theme, width and playback controls let you test it. On narrow screens use **View chat** and **View monitor** to switch between panes.

## Walk through a review

1. Start in **Session expiry**. Look for four subagents, two working and one needing attention. Use **320 px** or **390 px** and the theme button to compare layouts.
2. Open **Check expiry edge cases** and expand **Parent instructions** and **Waiting to run tests**. The reviewer is blocked on permission. No command runs. Use ↗ to view that session. Its card gains a coloured outline and tint. The card header toggles the feed independently of ↗.
3. On **Implement session expiry**, fold **2 subagents**. The reviewers disappear while totals stay unchanged. Reopen the branch. Check that the instructions are still expanded. Fold the test reviewer's feed if you need more space.
4. Open **Re-review architect proposal**. Inspect **Parent follow-up** and **Inspect session.ts**. Look for timestamps and the diff. Open the latest entry, **Checking token renewal**. Auto-expand switches on. Closing an earlier entry leaves it on.
5. Press **Next event** twice. A file read and diff arrive expanded. Scroll up inside this feed. Use **Next event** again to simulate permission being granted. The warning clears. Events 4–8 stream a reply into one entry. Use **↓ Jump to latest** to resume following. Turning off Auto-expand leaves already opened entries intact.
6. Drag the bottom grip or focus it and use the arrow keys. Double-click or press Enter to restore automatic height. A short feed grows with content until its scroll area reaches half the panel height. Use Tab to move between controls, Enter for buttons and Space for the checkbox.
7. Switch to **Search results** and back while reading older entries. Playback pauses. The current review, open entries, sizes and reading position should remain. **Play** resumes the scenario. **Pause** stops it. Look for a new folded documentation reviewer at event 10, then five agents and zero working at event 13.
8. Use **Start over** (circular arrow) to reset both chats. This clears per-chat state while keeping the preview theme and width. A reload also resets preview settings.

## Checks

From the repository root, run `node --test` for the scenario tests. The optional browser check uses an existing Playwright installation and Chromium. Run `node checks/sidebar.cjs` with `playwright` available to Node. Set `CHROMIUM_PATH` to an existing Chromium executable if using a different browser build. The check opens the local files in fresh contexts at both sidebar widths and both themes.

## Review boundaries

Time advances in three-second increments per event. The initial Auto-expand setting is off. The grip reset and the manual height cap of 80% are proposals to try. The mockup demonstrates layout and interactions only. Verify native transcript parity, background events, status accuracy, independent trackpad scrolling, resize behaviour, focus and scroll restoration in OpenCode Desktop before switching from Flight Deck.

Record Janne’s feedback and approved changes on [issue #1](https://github.com/jgrape/opencode-desktop-subagent-viewer/issues/1).

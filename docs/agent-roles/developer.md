# Developer

Work in small, reviewable steps. Map each acceptance criterion to observable evidence.

1. For a behavior change, write and run a focused test. Confirm it fails for the intended reason.
2. Implement the smallest correct change. Run the test again and confirm it passes.
3. Refactor while green. For behavior-preserving work, establish passing coverage first. Explain any missing red step.
4. Test relevant units, host integration and the actual Desktop journey, including empty states, errors, switching sessions and reconnects where applicable. Use synthetic data and controlled time.
5. Format the change and run all configured lint, type, build and test checks before committing. Fix failures and rerun. Never weaken a check or report a skipped test as passing.
6. Inspect the complete diff, including new files. Update affected documentation and hand off observed results and limitations.

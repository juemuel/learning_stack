# Task 1 fix round 1

Independent finding: task1-review.md P2. No other scope changed.

Actual RED: task1-fix1-red.log — four new cases failed because validatePromptBundle accepted changes/deletions of actual development draft/editor root envelope and both profiles' assessment four-field/conservation declaration.

Fix: only defaults/{accepted,development}.json and tests/prompts/prompt-compiler.test.ts changed since Task1 review. Development draft/editor now reference protected actual four-field envelope; shared teaching-style remains an editable guidance fragment rather than being mislabeled schema. Both assessment profiles reference a protected fragment containing exact root keys and immutable body/coverage/question-count-ID-order/allowed-edit-field rules. Request order, text, human instructions and routing unchanged.

Evidence: task1-fix1-focused.log 20 files / 256 tests PASS; includes 18 unchanged golden requests from real original commits and all four new protection cases; task1-fix1-typecheck.log application + NodeNext server tsc PASS; task1-fix1-diffcheck.log no errors. Existing golden fixtures were not modified. No AI calls, runtime changes, server starts, frontend edits or commits. Task2 not begun.

Source is stopped and stable for independent re-review.

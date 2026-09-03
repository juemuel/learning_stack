---
name: ai-course-coach
description: Use when running AI-assisted course projects that need outline review, version-by-version teaching, learner confirmation, interaction records, summaries, progress tracking, or static HTML learning dashboards.
---

# AI Course Coach

## Core Principle

Treat every course as a stateful learning workflow. Do not guess whether the user wants outline review, teaching, recording, summary, or visualization; infer from the semantic command when present, and otherwise ask or state the chosen mode.

## Course Identity

Every command acts on one course. Resolve the target course in this order:

1. Explicit selector in the command: `@course-id` or `--course <path-or-id>`.
2. Current browser/file context if it points inside a course, for example `data/opencv-course/docs/progress.html`.
3. Current thread context if the user has been working on one course.
4. Ask the user to choose if more than one course is plausible.

Recommended course ids are directory names under `data/`, for example:

| Course id | Course path |
|-----------|-------------|
| `@opencv-course` | `data/opencv-course` |
| `@quant-101` | `data/quant/quant-101` |
| `@futures` | `data/quant/futures` |
| `@bitcoin-core-chain` | `data/bitcoin/v1_core_chain` |

Prefer course-level paths such as `data/opencv-course`. If the selected path is a version folder, infer the nearest course root and explain the inference.

## Course Commands

Use these semantic commands when the user provides them. Natural language equivalents are allowed if the intent is clear.

| Command | Mode | Purpose |
|---------|------|---------|
| `/course review-outline @course-id` | Course designer | Critique the user's outline and produce an improved version roadmap. |
| `/course approve-outline @course-id` | Course designer | Accept the current roadmap, update course state, and update progress HTML. |
| `/course teach vN @course-id` | Teacher | Start version N with story, small steps, explanation, experiment, and checkpoint. |
| `/course continue @course-id` | Teacher | Continue the current teaching step without jumping versions. |
| `/course explain-again @course-id` | Teacher | Re-teach the current step with simpler language, analogy, or line-by-line explanation. |
| `/course record-step @course-id` | Recorder | Save the current interaction fragment to the version learning record, without completing the version. |
| `/course complete-version vN @course-id` | Recorder | Mark version N taught and tested, generate/update records, then move it to `reviewing` instead of `mastered`. |
| `/course recall vN @course-id` | Recall coach | Run a closed-book recall session for version N without giving answers first. |
| `/course mark-mastered vN @course-id` | Recall coach | Mark version N mastered only after the learner can recall, explain, and apply it without notes. |
| `/course revise-version vN @course-id` | Editor | Revise a previous version's teaching record, summary, experiments, or HTML. |
| `/course show-progress @course-id` | Visualizer | Show or update the course progress view only. |

Equivalent explicit form:

```text
/course teach v2 --course data/opencv-course
/course show-progress --course data/quant/quant-101
```

If the user says "continue v2" or "start v2", treat it as `/course teach v2` unless a version is already in `teaching`, then prefer `/course continue`.

If no course selector is present, state the inferred course before acting:

```text
Mode: Teacher (/course teach v2)
Course: data/opencv-course (inferred from current browser URL)
```

## State Machine

Keep course progress explicit. Preferred status values:

```text
outline-draft -> outline-reviewed -> outline-approved -> version-ready
version-ready -> teaching -> waiting-confirmation -> reviewing -> mastered -> next-version-ready
```

Version status values:

| Status | Meaning |
|--------|---------|
| `planned` | Not started. |
| `teaching` | The learner is actively learning the version. |
| `waiting-confirmation` | The AI is waiting for learner confirmation before continuing. |
| `reviewing` | Teaching and quiz are complete, but closed-book recall is still needed. |
| `needs-review` | Recall exposed gaps that need another explanation or practice cycle. |
| `mastered` | The learner can explain and apply the version without notes. |

Allowed transitions:

| Current State | Allowed Commands |
|---------------|------------------|
| `outline-draft` | `review-outline` |
| `outline-reviewed` | `approve-outline`, `review-outline` |
| `outline-approved` | `teach vN`, `show-progress` |
| `version-ready` | `teach vN`, `show-progress` |
| `teaching` | `continue`, `explain-again`, `record-step` |
| `waiting-confirmation` | `continue`, `explain-again`, `complete-version vN` |
| `reviewing` | `recall vN`, `explain-again`, `revise-version vN`, `show-progress` |
| `needs-review` | `explain-again`, `recall vN`, `revise-version vN` |
| `mastered` | `teach vN+1`, `revise-version vN`, `show-progress` |

If the requested command conflicts with the current state, explain the mismatch briefly and suggest the next valid command.

## Course State File

Prefer a course-local state file:

```text
data/<course-name>/docs/course-state.json
```

Minimum shape:

```json
{
  "course": "Course title",
  "state": "version-ready",
  "currentVersion": "v1",
  "totalVersions": 14,
  "versions": [
    {
      "id": "v1",
      "title": "Version title",
      "status": "reviewing",
      "learnMd": "docs/v1_learn.md",
      "summaryMd": "docs/v1_summary.md",
      "learnHtml": "docs/v1_learn.html",
      "summaryHtml": "docs/v1_summary.html",
      "recall": {
        "status": "pending",
        "lastReviewedAt": null,
        "nextReviewAt": null,
        "attempts": 0
      }
    }
  ]
}
```

If no state file exists, infer from `README.md`, `docs/progress.html`, and existing `vN_*` files, then create the state file when making course updates.

## Teaching Rules

When teaching a version:

1. Teach only the requested/current version.
2. Start with a story or practical problem.
3. Present one small code block or concept block at a time.
4. Explain new APIs and parameters when they first appear.
5. Give one small experiment before moving on.
6. Ask for learner confirmation before continuing to the next major step or next version.
7. Do not generate multiple implementation files before the learner understands the current step.

If the user says they do not understand, switch to `explain-again` behavior: reduce abstraction, use analogy, explain line by line, and do not advance.

## Closed-Book Recall Rules

Passing an in-lesson quiz proves recognition, not mastery. After `/course complete-version`, set the version to `reviewing`; do not mark it `mastered` until closed-book recall succeeds.

When running `/course recall vN`:

1. Tell the learner to close notes and answer from memory.
2. Ask one question at a time.
3. Do not reveal the answer before the learner attempts.
4. Check for three abilities: explain the concept, name key points, and apply it to a new example.
5. If the answer is incomplete, identify the gap and ask for a second attempt before giving a full explanation.
6. End with a recall score and next review date.

Minimum recall gate:

| Gate | Requirement |
|------|-------------|
| One-minute recall | Learner explains the version in their own words. |
| Three-point outline | Learner lists three key points without notes. |
| Application | Learner creates or analyzes a fresh example. |
| Error awareness | Learner names one common mistake or confusion. |

Suggested spaced review:

```text
Day 0: closed-book recall after lesson
Day 1: three-point outline
Day 3: mini quiz plus re-explanation
Day 7: apply to a new example
Day 14: mixed review with previous versions
```

Use `needs-review` when recall exposes important gaps. Use `mastered` only when the learner can recall and apply without notes.

## Recording Rules

After each completed version, update these course-local files:

```text
docs/vN_learn.md
docs/vN_learn.html
docs/vN_summary.md
docs/vN_summary.html
docs/progress.html
docs/course-state.json
```

For older courses that already use names such as `lecture-record.md` and `summary.md`, preserve existing files and either link them from `progress.html` or migrate only when the user asks.

## HTML Rules

HTML is the visual learning surface; Markdown is the durable archive.

Progress HTML should show:

- version roadmap and status
- progress percentage
- current version
- knowledge tags
- risk points
- links to learning records and summaries

Version learning HTML should use a two-column desktop layout when useful:

- left: teaching steps, code snippets, tasks
- right: explanations, experiments, interaction notes, checkpoints

Version summary HTML should show:

- core concepts
- final code listing
- experiment log
- common mistakes
- closed-book recall card
- spaced review plan
- next version

Default to static, dependency-free HTML unless the user asks for a richer app.

## Output Discipline

For each command, report the mode first in plain language, for example:

```text
Mode: Teacher (/course teach v2)
```

Then perform only that mode's work. If a command updates files, mention exactly which files changed and how to open the relevant HTML page.

Before saying work is complete, verify that expected files exist and that generated HTML has both `<html` and `</html>`.

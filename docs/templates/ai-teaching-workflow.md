# AI Teaching Workflow

This workflow defines how the AI should run a course in this repository.

## Phase 1: Framework Review

Before teaching, the AI reviews the user's original outline.

Required review dimensions:

1. Progressive order: prerequisites, learning curve, missing earlier versions.
2. Modern relevance: whether the outline is current for the target year.
3. Practical value: what the learner can build after completion.
4. Risk points: where learners are most likely to get stuck.
5. Revised roadmap: 6 to 14 versions with goals, code estimate, and key APIs.

Outputs:

- A revised roadmap in the chat.
- Optional `README.md` update for the course.
- Optional `docs/progress.html` draft.

## Phase 2: Progressive Teaching

Each version must follow this order:

1. Story or real-world problem.
2. Learning target for this version.
3. One small code block at a time.
4. Line-by-line explanation.
5. Small experiment for the learner to change and observe.
6. Checkpoint questions.
7. Wait for learner confirmation before the next version.

The AI should not generate a full multi-file implementation before teaching it.

## Phase 3: Recording

After a version is complete, create or update these files in the course's `docs/` directory:

- `vN_learn.md`: teaching flow and interaction record.
- `vN_summary.md`: concepts, final code, experiments, mistakes, and next step.
- `vN_learn.html`: visual teaching page.
- `vN_summary.html`: visual summary page.
- `progress.html`: course-level progress page.

## Phase 4: Visual HTML Requirements

HTML files should be static and dependency-free by default.

Recommended structure:

- Header: course name, version, status, date.
- Progress area: roadmap, percent complete, current step.
- Main content: two-column layout on desktop, single column on mobile.
- Left column: teaching steps, code blocks, tasks.
- Right column: explanations, experiments, interaction notes, checkpoints.
- Footer: links to Markdown records and next version.

## Phase 5: Naming

Use lowercase file names:

- `v1_learn.md`
- `v1_summary.md`
- `v1_learn.html`
- `v1_summary.html`
- `progress.html`

Existing older names such as `lecture-record.md` and `summary.md` may remain, but new AI courses should prefer the names above.

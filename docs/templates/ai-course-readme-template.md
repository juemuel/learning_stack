# Course Title

One sentence describing the learning goal and final project.

## Learning Goal

- Target learner: beginner / intermediate / advanced
- Final deliverable: describe the working project the learner will build
- Teaching style: progressive versions, small code steps, experiments, reflection

## AI Responsibilities

1. Review and improve the learning framework before teaching.
2. Teach one version at a time with story, code, explanation, experiment, and checkpoint.
3. Record every completed version as Markdown and HTML inside this course's `docs/` directory.

## Directory Layout

```text
data/<course-name>/
  README.md
  docs/
    progress.html
    v1_learn.md
    v1_learn.html
    v1_summary.md
    v1_summary.html
  v1_<topic>/
    README.md
    main.py
    assets/
```

## Version Roadmap

| Version | Name | Goal | Status | Estimated Code |
|---------|------|------|--------|----------------|
| V1 | <version name> | <core goal> | Not started | <lines> |
| V2 | <version name> | <core goal> | Not started | <lines> |

## Learning Rules

- Teach only the current version.
- Do not create multiple code files before the learner understands the current step.
- Explain every new concept when it first appears.
- Ask for learner confirmation before moving to the next version.
- After each version, update both Markdown records and HTML visualization files.

## Visual Outputs

- `docs/progress.html`: course roadmap, progress, knowledge map, and version cards.
- `docs/vN_learn.html`: two-column teaching view with steps, code, explanations, experiments, and interaction notes.
- `docs/vN_summary.html`: structured version summary with concepts, final code, experiment log, common mistakes, and next step.

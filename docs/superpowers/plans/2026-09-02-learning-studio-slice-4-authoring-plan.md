# Learning Studio Slice 4: Authoring and Publishing Loop Implementation Plan

> **状态（2026-09-15 MVP 收口）：Task 1–18 已完成并保留；Task 19–23 保持冻结，不再投入。**
> 本计划被 [AI-first Version Runtime 规范](../specs/2026-09-03-learning-studio-ai-first-version-runtime-design.md)（§12/§13）取代；
> 人工挂载/地图编辑/人工审核/课程发布主线退出 MVP（NL 大纲页为唯一新建入口，相关路由仅内部诊断保留）。

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.
>
> **Revision 4** — incorporates the third execution review on top of Revision 3 (runtime-semantics fixes): (1) create/publish/rollback read the post-reconcile terminal and **return the durable result** when `completed` — only an `aborted` or still-open terminal rethrows the original error, so a committed write (draft created, publish pointer, rollback pointer) never surfaces as a false 5xx; runtime-faults tests 2/4/5/8 assert the success return (Tasks 8/11/12). (2) publish runs the §6.3 dual baseline check (`PUBLISHED_CHANGED`, then `BASELINE_CHANGED`) **before** the §9.1 no-op short circuit, with a new unchanged-draft + stale-token → `PUBLISHED_CHANGED` regression test (Task 11, 10 tests). (3) an aborted publish **quarantines matching orphans before** appending `aborted`, propagating quarantine/listing errors so a failed move leaves the started event open for a same-key retry or `startupRecovery` (Task 11 `reconcileOne`). (4) `createCourse` validates the **whole** create DTO first and only then derives the id via `parseCourseId(parsedInput.data.id)`, so an invalid/missing id returns `400 INVALID_DRAFT` — with an API-level invalid-slug test (Tasks 8/14, 5 tests). Revision 3's changes remain in force: dedicated create DTO with `content: null` materialization; durable no-op publish records with restart-replay + same-key-different-body 409; complete §6.2 runtime closure with draft-baseline repair before closing the started event; runtime fault-injection tests over real calls. Task 22 (acceptance) is expected to pass on first run and must never be weakened if red.

**Goal:** Turn the 制作 workspace from a read-only import report into a complete authoring loop — create a new course, edit its map (skeleton + legacy content mounts), validate, publish immutable revisions to `.learning-studio/published/`, roll back, and have published courses appear in the 学习 workspace.

**Architecture:** A single Fastify app keeps filesystem access server-side. A new `modules/authoring/` layer owns the runtime tree (`.learning-studio/drafts/`, `.learning-studio/published/`, `.learning-studio/authoring/events.jsonl`): a draft store, a published store with an atomic `current.json` pointer, an append-only three-state idempotency event log, and an `AuthoringService` that serializes every course write behind a per-course lock. The catalog stays read-only; the learning API merges legacy + published summaries at a `CourseRegistry` layer so `data/` is never written. The React app gains an authoring sidebar, a merged course library, a three-step create wizard, a course map editor, and a publish/revisions page.

**Tech Stack:** Node.js 24.9, pnpm 11.7, TypeScript, Fastify 5, Zod 4, React 19, React Router 7, Vite, Vitest, Testing Library.

**Spec:** `docs/superpowers/specs/2026-09-02-learning-studio-slice-4-authoring-design.md`

> ⏸ **架构纠偏（2026-09-03）**：Task 19–23 已暂停，新规范批准前不得继续实施；**冲突一律以 AI-first 新规范为准**。逐 Task 处置见 [2026-09-03-learning-studio-ai-first-version-runtime-design.md](../specs/2026-09-03-learning-studio-ai-first-version-runtime-design.md) §13C 及其 §12（已完成 Task 1–18 的保留/冻结/废弃表）。Task 18 停在 UI 暂停点 #2，不再继续打磨。

## Global Constraints

- Application code lives under `apps/learning-studio/`; run pnpm commands from that directory.
- `data/` is read-only: **never** stage with `git add --all`, **never** modify anything under `data/`.
- Approved spec and this plan are read-only references; do not edit them during implementation.
- Runtime artifacts live under `.learning-studio/` (drafts, published, authoring events, quarantine, exports).
- One commit per task, strictly after the task's tests pass. Commit only the files the task touched.
- Frontend never reads the filesystem; all course access crosses HTTP APIs.
- `expectedPublishedRevisionId` is a **server-computed concurrency token**: `GET draft` computes it from `current.json` in memory and returns it — it must **not** write back `draft.json` just to "refresh the mirror".
- Legacy HTML is always sandboxed (same CSP as Slice 1); published content reads the same way.
- Keep the modular-monolith shape; no separate packages.
- `pnpm typecheck` covers `src/web` + `src/shared` + `tests/web` (via `tsconfig.json`) and `src/server` + `src/modules` + `src/shared` (via `tsconfig.server.json`). Tests under `tests/authoring`, `tests/registry`, `tests/acceptance` are **not** typechecked by that script — Vitest's own run is their type gate.

## File Structure

```text
apps/learning-studio/
├── src/
│   ├── shared/
│   │   ├── api-contracts.ts              # MODIFY: add AuthoringErrorCode + learning/authoring DTOs
│   │   └── authoring-contracts.ts        # NEW: CourseDraft/LessonContent/manifest/event types
│   ├── server/
│   │   ├── app.ts                        # MODIFY: accept runtimeRoot, register authoring + published routes
│   │   └── main.ts                       # MODIFY: pass runtimeRoot
│   ├── modules/
│   │   ├── authoring/
│   │   │   ├── fs-utils.ts               # NEW: atomicWriteJson / readJson / sha256Hex
│   │   │   ├── course-lock.ts            # NEW: in-process per-course mutex
│   │   │   ├── errors.ts                 # NEW: AuthoringError
│   │   │   ├── draft-schema.ts           # NEW: Zod schemas + business validation
│   │   │   ├── draft-store.ts            # NEW: drafts/<courseId>/draft.json + lesson files
│   │   │   ├── event-log.ts              # NEW: events.jsonl append + reads (started/terminal share an id)
│   │   │   ├── published-store.ts        # NEW: current.json pointer + revision dirs
│   │   │   ├── publish-writer.ts         # NEW: temp dir -> rev-N + manifest
│   │   │   ├── integrity.ts              # NEW: integrity check
│   │   │   ├── authoring-service.ts      # NEW: orchestration (create/save/publish/rollback/...)
│   │   │   └── authoring-routes.ts       # NEW: Fastify routes
│   │   └── registry/
│   │       ├── course-registry.ts        # NEW: merge legacy + published learning summaries
│   │       └── published-learning-routes.ts  # NEW: revision-pinned lesson meta + sandbox content
│   └── web/
│       ├── api/authoring-client.ts       # NEW: typed fetch client
│       ├── api/catalog-client.ts         # MODIFY: widen learning DTOs
│       ├── app/App.tsx                   # MODIFY: routes + sidebar nav
│       └── pages/
│           ├── AuthoringCoursesPage.tsx  # MODIFY: merged course library
│           ├── CreateCourseWizardPage.tsx# NEW
│           ├── CourseMapEditorPage.tsx   # NEW
│           ├── AuthorRevisionsPage.tsx   # NEW
│           ├── CourseCatalogPage.tsx     # MODIFY: published cards
│           ├── CourseDetailPage.tsx      # MODIFY: published branch
│           └── PublishedLessonPage.tsx   # NEW
└── tests/
    ├── authoring/                        # NEW unit tests per module (+ §9.2 crash points + runtime fault injection)
    ├── registry/                         # NEW registry + published learning routes tests
    ├── server/                           # MODIFY: keep existing tests green
    ├── web/                              # MODIFY: keep legacy coverage green
    └── acceptance/slice-4.test.ts        # NEW full-chain acceptance
```

## Shared Contracts

All later tasks use these names exactly. Authoring types go in `src/shared/authoring-contracts.ts`; the DTO/error-code additions go in `src/shared/api-contracts.ts`.

```ts
// ---- src/shared/authoring-contracts.ts ----
export type LayoutPreset = "workbook-two-column";

export type LessonContent =
  | { type: "legacy-html"; assetId: string; file: `lessons/${string}.html` }
  | { type: "structured"; file: `lessons/${string}.json` };

export interface LessonDraft {
  id: string;
  title: string;
  goal?: string;
  /** Always present on a stored draft; null means the lesson is not yet mounted. */
  content: LessonContent | null;
}

export interface ModuleDraft {
  id: string;
  title: string;
  lessons: LessonDraft[];
}

export interface CourseDraft {
  id: string;
  title: string;
  description: string;
  language: string;
  layoutPreset: LayoutPreset;
  modules: ModuleDraft[];
  draftRevision: number;
  createdByIdempotency: { key: string; requestHash: string };
  /** Fork base, persisted; unchanged by reads/saves/rollbacks. */
  baseContentRevisionId: string | null;
  /** Informational mirror; the authoritative token is computed on GET draft. */
  expectedPublishedRevisionId: string | null;
  updatedAt: string;
}

export type AuthoringAction = "create" | "publish" | "rollback";
export type EventPhase = "started" | "completed" | "aborted";

export interface IdempotencyEvent {
  id: string;
  ts: string;
  key: string;
  courseId: string;
  action: AuthoringAction;
  requestHash: string;
  phase: EventPhase;
  result?: unknown;
}

export interface CurrentPointer {
  revisionId: string | null;
  idempotency: { key: string; requestHash: string } | null;
}

export interface PublishedManifest {
  schemaVersion: 1;
  contentRevisionId: string;
  draftRevision: number;
  idempotency: { key: string; requestHash: string };
  publishedAt: string;
  course: {
    id: string;
    title: string;
    description: string;
    language: string;
    layoutPreset: LayoutPreset;
    modules: ModuleDraft[];
  };
  files: Array<{ path: string; size: number; sha256: string }>;
}

/**
 * Create payload — lessons deliberately carry NO content: a new course is an
 * unmounted skeleton and the service materializes content: null when writing
 * the draft (mounting happens later in the map editor). Reusing CreateModuleInput
 * here keeps the type system from demanding a content field that the wizard,
 * route tests, and acceptance flow never send.
 */
export interface CreateLessonInput {
  id: string;
  title: string;
  goal?: string;
}

export interface CreateModuleInput {
  id: string;
  title: string;
  lessons: CreateLessonInput[];
}

export interface CreateCourseInput {
  id: string;
  title: string;
  description: string;
  language: string;
  layoutPreset: LayoutPreset;
  modules: CreateModuleInput[];
}

export interface PublishInput {
  draftRevision: number;
  expectedPublishedRevisionId: string | null;
}

export interface PublishResult {
  revisionId: string;
  publishedAt: string;
}
```

```ts
// ---- additions to src/shared/api-contracts.ts ----
export type AuthoringErrorCode =
  | "COURSE_ID_TAKEN"
  | "DRAFT_NOT_FOUND"
  | "DRAFT_STALE"
  | "PUBLISHED_CHANGED"
  | "BASELINE_CHANGED"
  | "IDEMPOTENCY_KEY_REUSED"
  | "ASSET_NOT_FOUND"
  | "LESSON_NOT_FOUND"
  | "REVISION_NOT_FOUND"
  | "INVALID_DRAFT";

/** Legacy entries reuse the full Slice 1 CourseSummary shape, tagged with source. */
export type LegacyLearningCourseSummary = CourseSummary & { source: "legacy" };

export interface PublishedLearningCourseSummary {
  source: "published";
  id: string;
  title: string;
  status: LearningStatus; // always "not-started" in Slice 4
  publishedRevisionId: string;
  publishedAt: string;
  language: string;
  layoutPreset: string;
  modules: Array<{ id: string; title: string; lessons: Array<{ id: string; title: string }> }>;
}

export type LearningCourseSummary = LegacyLearningCourseSummary | PublishedLearningCourseSummary;

export interface PublishedLessonMeta {
  id: string;
  title: string;
  goal?: string;
  renderer: "legacy-html" | "structured";
  contentRef: { assetId: string };
}

export interface AuthoringCourseSummary {
  id: string;
  title: string;
  kind: "legacy" | "authored";
  legacy?: { importWarningCount: number };
  draft?: { draftRevision: number; updatedAt: string };
  published?: { revisionId: string; publishedAt: string };
  hasUnpublishedChanges: boolean;
}

export interface IntegrityCourseResult {
  courseId: string;
  ok: boolean;
  warnings: string[];
  errors: string[];
}

export interface IntegrityResult {
  courses: IntegrityCourseResult[];
}
```

> **Note on existing DTOs:** `CourseSummary` (Slice 1) is the legacy list **and** detail DTO with `sourcePath` / `legacyAssets` / `versions` / `warningCount`. Slice 4 keeps that shape intact and tags it `source: "legacy"` in the registry; it never re-maps the fields. `GET /api/courses` becomes `LearningCourseSummary[]`.

> **Note on id charsets (spec §3.3):** Author-supplied `courseId`/`moduleId`/`lessonId` slugs use `^[a-z0-9][a-z0-9-]*$` — **no underscore**. Legacy catalog ids come from `data/` directory names, which may contain `_` (e.g. `bitcoin--v1_core_chain`); those are read-only, originate from the catalog scan, and never pass through `parseCourseId` / `courseDraftSchema`. Create-course collision semantics catch them via the occupancy check (`data/` is always occupied).

---

## Task 1: Authoring errors, fs utilities, and the course lock

**Files:**
- Create: `src/modules/authoring/errors.ts`
- Create: `src/modules/authoring/fs-utils.ts`
- Create: `src/modules/authoring/course-lock.ts`
- Test: `tests/authoring/course-lock.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// tests/authoring/course-lock.test.ts
import { describe, expect, it } from "vitest";
import { CourseLock } from "../../src/modules/authoring/course-lock.js";

describe("CourseLock", () => {
  it("serializes work on the same course and allows parallel courses", async () => {
    const lock = new CourseLock();
    const order: string[] = [];
    const slow = async (name: string) => {
      await new Promise((resolve) => setTimeout(resolve, 20));
      order.push(name);
    };
    const first = lock.withLock("c1", () => slow("a"));
    const second = lock.withLock("c1", () => slow("b"));
    const other = lock.withLock("c2", () => slow("c"));
    await Promise.all([first, second, other]);
    expect(order.indexOf("a")).toBeLessThan(order.indexOf("b")); // same course serialized
    expect(order).toContain("c"); // different course not blocked
  });

  it("releases the lock after an action throws", async () => {
    const lock = new CourseLock();
    await expect(lock.withLock("c1", () => Promise.reject(new Error("boom")))).rejects.toThrow("boom");
    await lock.withLock("c1", () => Promise.resolve(42)); // must not deadlock
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `cd apps/learning-studio && pnpm exec vitest run tests/authoring/course-lock.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Write the implementation**

```ts
// src/modules/authoring/errors.ts
import type { AuthoringErrorCode } from "../../shared/api-contracts.js";

export class AuthoringError extends Error {
  constructor(
    readonly status: number,
    readonly code: AuthoringErrorCode,
    message?: string
  ) {
    super(message ?? code);
    this.name = "AuthoringError";
  }
}
```

```ts
// src/modules/authoring/fs-utils.ts
import { createHash, randomUUID } from "node:crypto";
import { readFile, rename, writeFile } from "node:fs/promises";

/** Atomically replace a JSON file: write to a temp sibling, then rename over it. */
export async function atomicWriteJson(filePath: string, value: unknown): Promise<void> {
  const tmp = `${filePath}.${randomUUID()}.tmp`;
  await writeFile(tmp, JSON.stringify(value, null, 2), "utf8");
  await rename(tmp, filePath);
}

/** Read and parse a JSON file; returns null when missing or unparsable. */
export async function readJson<T>(filePath: string): Promise<T | null> {
  try {
    return JSON.parse(await readFile(filePath, "utf8")) as T;
  } catch {
    return null;
  }
}

/** Stable sha256 hex of a buffer. */
export function sha256Hex(buffer: Buffer): string {
  return createHash("sha256").update(buffer).digest("hex");
}
```

```ts
// src/modules/authoring/course-lock.ts
/**
 * In-process per-course mutex. All writes that touch a course (create, draft
 * saves, publish, rollback, rebase) run inside withLock so the
 * "check occupancy then write" and publish sequences are serialized.
 */
export class CourseLock {
  private tails = new Map<string, Promise<void>>();

  async withLock<T>(courseId: string, action: () => Promise<T>): Promise<T> {
    const prev = this.tails.get(courseId) ?? Promise.resolve();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const tail = prev.then(() => gate);
    this.tails.set(courseId, tail);
    await prev.catch(() => {});
    try {
      return await action();
    } finally {
      release();
      if (this.tails.get(courseId) === tail) {
        this.tails.delete(courseId);
      }
    }
  }
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `cd apps/learning-studio && pnpm exec vitest run tests/authoring/course-lock.test.ts`
Expected: PASS (2 tests).

- [ ] **Step 5: Run typecheck**

Run: `cd apps/learning-studio && pnpm typecheck`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
cd /d/proj/learning_stack
git add apps/learning-studio/src/modules/authoring/errors.ts apps/learning-studio/src/modules/authoring/fs-utils.ts apps/learning-studio/src/modules/authoring/course-lock.ts apps/learning-studio/tests/authoring/course-lock.test.ts
git commit -m "feat(authoring): add course lock, fs utils, and AuthoringError"
```

---

## Task 2: Authoring contracts + draft Zod schema

**Files:**
- Create: `src/shared/authoring-contracts.ts`
- Modify: `src/shared/api-contracts.ts` (add `AuthoringErrorCode` and the new DTOs from "Shared Contracts" above)
- Create: `src/modules/authoring/draft-schema.ts`
- Test: `tests/authoring/draft-schema.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// tests/authoring/draft-schema.test.ts
import { describe, expect, it } from "vitest";
import { courseDraftSchema, createCourseInputSchema, parseCourseId } from "../../src/modules/authoring/draft-schema.js";
import type { CourseDraft } from "../../src/shared/authoring-contracts.js";

// A stored draft ALWAYS carries an explicit content key on every lesson
// (null = unmounted). Fixtures below include content: null where applicable.
const validDraft: CourseDraft = {
  id: "my-course",
  title: "示例课程",
  description: "",
  language: "zh-CN",
  layoutPreset: "workbook-two-column",
  modules: [
    { id: "m1", title: "模块一", lessons: [{ id: "m1--l1", title: "第一课", goal: "", content: null }] }
  ],
  draftRevision: 1,
  createdByIdempotency: { key: "k1", requestHash: "h1" },
  baseContentRevisionId: null,
  expectedPublishedRevisionId: null,
  updatedAt: "2026-09-02T00:00:00.000Z"
};

describe("parseCourseId", () => {
  it("accepts the spec §3.3 author slug charset (lowercase letters, digits, hyphens)", () => {
    expect(parseCourseId("my-course-2")).toBe("my-course-2");
    expect(parseCourseId("jlpt-n5")).toBe("jlpt-n5");
    expect(parseCourseId("m1--l1")).toBe("m1--l1");
  });
  it("rejects invalid slugs including underscores", () => {
    for (const bad of ["", "-lead", "UPPER", "has space", "a/b", "a.", "bitcoin--v1_core_chain", "my_course"]) {
      expect(() => parseCourseId(bad)).toThrow();
    }
  });
});

describe("courseDraftSchema", () => {
  it("parses a valid draft", () => {
    expect(courseDraftSchema.safeParse(validDraft).success).toBe(true);
  });
  it("rejects duplicate lesson ids across modules", () => {
    const dup: CourseDraft = {
      ...validDraft,
      modules: [
        { id: "m1", title: "M1", lessons: [{ id: "l", title: "L1", content: null }] },
        { id: "m2", title: "M2", lessons: [{ id: "l", title: "L2", content: null }] }
      ]
    };
    expect(courseDraftSchema.safeParse(dup).success).toBe(false);
  });
  it("rejects a draft whose lesson omits the content key entirely", () => {
    const missingContent = {
      ...validDraft,
      modules: [{ id: "m1", title: "M1", lessons: [{ id: "l1", title: "L1" }] }]
    };
    expect(courseDraftSchema.safeParse(missingContent).success).toBe(false);
  });
  it("accepts legacy-html content with a lessons/ file path", () => {
    const withLegacy: CourseDraft = {
      ...validDraft,
      modules: [
        {
          id: "m1",
          title: "M",
          lessons: [{ id: "m1--l1", title: "L", content: { type: "legacy-html", assetId: "a1", file: "lessons/m1--l1.html" } }]
        }
      ]
    };
    expect(courseDraftSchema.safeParse(withLegacy).success).toBe(true);
  });
});

describe("createCourseInputSchema", () => {
  it("accepts a skeleton whose lessons omit content (mounting comes later)", () => {
    const skeleton = {
      id: "my-course",
      title: "T",
      description: "",
      language: "zh-CN",
      layoutPreset: "workbook-two-column",
      modules: [{ id: "m1", title: "M", lessons: [{ id: "m1--l1", title: "L", goal: "" }] }]
    };
    expect(createCourseInputSchema.safeParse(skeleton).success).toBe(true);
  });
  it("rejects an invalid course id slug", () => {
    const bad = {
      id: "my_course",
      title: "T",
      description: "",
      language: "zh-CN",
      layoutPreset: "workbook-two-column",
      modules: []
    };
    expect(createCourseInputSchema.safeParse(bad).success).toBe(false);
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `cd apps/learning-studio && pnpm exec vitest run tests/authoring/draft-schema.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Write the implementation**

Create `src/shared/authoring-contracts.ts` with exactly the content in the "Shared Contracts" section above.

Add to `src/shared/api-contracts.ts` the `AuthoringErrorCode` union and the DTO interfaces from the "Shared Contracts" section.

```ts
// src/modules/authoring/draft-schema.ts
import { z } from "zod";
import type { CourseDraft } from "../../shared/authoring-contracts.js";

/** Spec §3.3 author slug charset — lowercase letters, digits, hyphens. No underscore. */
const COURSE_ID_RE = /^[a-z0-9][a-z0-9-]*$/;
const CHILD_ID_RE = /^[a-z0-9][a-z0-9-]*$/;

export function parseCourseId(raw: string): string {
  if (!COURSE_ID_RE.test(raw)) {
    throw new Error(`Invalid course id "${raw}": expected ^[a-z0-9][a-z0-9-]*$`);
  }
  return raw;
}

const childIdSchema = z
  .string()
  .min(1)
  .max(64)
  .regex(CHILD_ID_RE);

const lessonContentSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("legacy-html"),
    assetId: z.string().min(1),
    file: z.string().regex(/^lessons\/[a-z0-9][a-z0-9-]*\.html$/)
  }),
  z.object({ type: z.literal("structured"), file: z.string().min(1) })
]);

const lessonDraftSchema = z.object({
  id: childIdSchema,
  title: z.string(),
  goal: z.string().optional(),
  content: lessonContentSchema.nullable()
});

const moduleDraftSchema = z.object({
  id: childIdSchema,
  title: z.string(),
  lessons: z.array(lessonDraftSchema)
});

export const courseDraftSchema = z
  .object({
    id: z.string().min(1).max(64).regex(COURSE_ID_RE),
    title: z.string(),
    description: z.string(),
    language: z.string(),
    layoutPreset: z.literal("workbook-two-column"),
    modules: z.array(moduleDraftSchema),
    draftRevision: z.number().int().nonnegative(),
    createdByIdempotency: z.object({ key: z.string(), requestHash: z.string() }),
    baseContentRevisionId: z.string().nullable(),
    expectedPublishedRevisionId: z.string().nullable(),
    updatedAt: z.string()
  })
  .superRefine((draft, ctx) => {
    const lessonIds = new Set<string>();
    for (const module of draft.modules) {
      for (const lesson of module.lessons) {
        if (lessonIds.has(lesson.id)) {
          ctx.addIssue({ code: "custom", message: `Duplicate lesson id "${lesson.id}"` });
        }
        lessonIds.add(lesson.id);
      }
    }
  });

/**
 * Create payload schema — mirrors CreateCourseInput. Lessons carry NO content
 * field: a created course is an unmounted skeleton, and the service validates
 * the create payload with this schema before materializing each lesson with
 * content: null in the CourseDraft it stores.
 */
export const createLessonSchema = z.object({
  id: childIdSchema,
  title: z.string(),
  goal: z.string().optional()
});

export const createModuleSchema = z.object({
  id: childIdSchema,
  title: z.string(),
  lessons: z.array(createLessonSchema)
});

export const createCourseInputSchema = z.object({
  id: z.string().min(1).max(64).regex(COURSE_ID_RE),
  title: z.string(),
  description: z.string(),
  language: z.string(),
  layoutPreset: z.literal("workbook-two-column"),
  modules: z.array(createModuleSchema)
});

export type DraftValidationError = { code: string; message: string };

/**
 * Business validation from spec §5. `filesExist(lessonId)` reports whether the
 * draft package holds a non-empty lesson snapshot. Errors array empty == valid.
 */
export function validateDraft(
  draft: CourseDraft,
  filesExist: (lessonId: string) => boolean
): DraftValidationError[] {
  const errors: DraftValidationError[] = [];
  if (!draft.title.trim()) errors.push({ code: "EMPTY_TITLE", message: "课程标题不能为空" });
  if (draft.modules.length === 0) errors.push({ code: "EMPTY_MODULES", message: "至少需要 1 个模块" });
  const moduleIds = new Set<string>();
  draft.modules.forEach((module, mi) => {
    if (!module.title.trim()) errors.push({ code: "EMPTY_MODULE_TITLE", message: `模块 ${mi + 1} 标题不能为空` });
    if (moduleIds.has(module.id)) errors.push({ code: "DUP_MODULE_ID", message: `模块 ID "${module.id}" 重复` });
    moduleIds.add(module.id);
    if (module.lessons.length === 0) {
      errors.push({ code: "EMPTY_MODULE_LESSONS", message: `模块 "${module.title}" 至少需要 1 个章节` });
    }
    module.lessons.forEach((lesson) => {
      if (!lesson.title.trim()) errors.push({ code: "EMPTY_LESSON_TITLE", message: `章节 "${lesson.id}" 标题不能为空` });
      if (lesson.content === null) {
        errors.push({ code: "NO_CONTENT", message: `章节 "${lesson.id}" 没有可渲染内容` });
      } else if (lesson.content.type === "structured") {
        errors.push({ code: "STRUCTURED_UNSUPPORTED", message: `章节 "${lesson.id}"：结构化内容由后续切片支持` });
      } else if (!filesExist(lesson.id)) {
        errors.push({ code: "MISSING_CONTENT_FILE", message: `章节 "${lesson.id}" 的内容文件不存在或为空` });
      }
    });
  });
  return errors;
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `cd apps/learning-studio && pnpm exec vitest run tests/authoring/draft-schema.test.ts`
Expected: PASS (8 tests).

- [ ] **Step 5: Run typecheck + full suite**

Run: `cd apps/learning-studio && pnpm typecheck && pnpm test`
Expected: PASS (existing Slice 1 tests still green).

- [ ] **Step 6: Commit**

```bash
cd /d/proj/learning_stack
git add apps/learning-studio/src/shared/authoring-contracts.ts apps/learning-studio/src/shared/api-contracts.ts apps/learning-studio/src/modules/authoring/draft-schema.ts apps/learning-studio/tests/authoring/draft-schema.test.ts
git commit -m "feat(authoring): add shared contracts and draft schema"
```

---

## Task 3: Event log (three-state idempotency persistence)

**Files:**
- Create: `src/modules/authoring/event-log.ts`
- Test: `tests/authoring/event-log.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// tests/authoring/event-log.test.ts
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { EventLog } from "../../src/modules/authoring/event-log.js";

const tempRoots: string[] = [];
afterAll(async () => {
  await Promise.all(tempRoots.map((root) => rm(root, { recursive: true, force: true })));
});

async function makeLog(): Promise<EventLog> {
  const root = await mkdtemp(join(tmpdir(), "authoring-events-"));
  tempRoots.push(root);
  // Parent "authoring/" does NOT exist yet — the EventLog must create it.
  return new EventLog(join(root, "authoring", "events.jsonl"));
}

describe("EventLog", () => {
  it("started and terminal events share one id, and the authoring/ dir is auto-created", async () => {
    const log = await makeLog();
    const started = await log.appendStarted({ key: "k1", courseId: "c1", action: "publish", requestHash: "h1" });
    await log.appendTerminal(started, "completed", { revisionId: "rev-1" });

    const all = await log.readAll();
    expect(all).toHaveLength(2);
    expect(all[0].phase).toBe("started");
    expect(all[0].id).toBe(started.id);
    expect(all[1].phase).toBe("completed");
    expect(all[1].id).toBe(started.id); // SAME id (spec §6.2)
    expect(all[1].result).toEqual({ revisionId: "rev-1" });
  });

  it("returns the latest completed event for a key", async () => {
    const log = await makeLog();
    const started = await log.appendStarted({ key: "k1", courseId: "c1", action: "create", requestHash: "h1" });
    await log.appendTerminal(started, "completed", { draftRevision: 1 });
    expect((await log.completedEvent("k1"))?.result).toEqual({ draftRevision: 1 });
    expect(await log.completedEvent("missing")).toBeNull();
  });

  it("latestTerminal exposes aborted events while completedEvent does not", async () => {
    const log = await makeLog();
    const started = await log.appendStarted({ key: "k1", courseId: "c1", action: "create", requestHash: "h1" });
    await log.appendTerminal(started, "aborted");
    expect((await log.latestTerminal("k1"))?.phase).toBe("aborted");
    expect(await log.completedEvent("k1")).toBeNull();
  });

  it("reconstructs the same events after reopening the file (persistence)", async () => {
    const root = await mkdtemp(join(tmpdir(), "authoring-events-"));
    tempRoots.push(root);
    const file = join(root, "authoring", "events.jsonl");
    const log = new EventLog(file);
    const started = await log.appendStarted({ key: "k1", courseId: "c1", action: "create", requestHash: "h1" });
    await log.appendTerminal(started, "completed", { draftRevision: 1 });
    const reopened = new EventLog(file);
    const all = await reopened.readAll();
    expect(all.map((event) => event.phase)).toEqual(["started", "completed"]);
    expect(all[0].id).toBe(all[1].id);
  });

  it("lists started events that never reached a terminal phase", async () => {
    const log = await makeLog();
    await log.appendStarted({ key: "k1", courseId: "c1", action: "publish", requestHash: "h1" });
    const done = await log.appendStarted({ key: "k2", courseId: "c2", action: "publish", requestHash: "h2" });
    await log.appendTerminal(done, "completed");
    const started = await log.startedEvents();
    expect(started).toHaveLength(1);
    expect(started[0].key).toBe("k1");
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `cd apps/learning-studio && pnpm exec vitest run tests/authoring/event-log.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Write the implementation**

```ts
// src/modules/authoring/event-log.ts
import { randomUUID } from "node:crypto";
import { appendFile, mkdir, readFile } from "node:fs/promises";
import { dirname } from "node:path";
import type { AuthoringAction, IdempotencyEvent } from "../../shared/authoring-contracts.js";

export interface StartedEventInput {
  key: string;
  courseId: string;
  action: AuthoringAction;
  requestHash: string;
}

export type TerminalPhase = "completed" | "aborted";

/**
 * Append-only idempotency log (spec §6.2). Every create/publish/rollback first
 * appends a "started" event (appendStarted generates the event id and returns
 * the full event), then resolves it with appendTerminal under the SAME id — a
 * terminal event explicitly carries its started event. A started event with no
 * terminal sibling is the crash signal startup recovery reconciles.
 *
 * The parent directory is created on first write, so callers may point at
 * .learning-studio/authoring/events.jsonl without pre-creating it.
 */
export class EventLog {
  constructor(private readonly filePath: string) {}

  private async write(event: IdempotencyEvent): Promise<void> {
    await mkdir(dirname(this.filePath), { recursive: true });
    await appendFile(this.filePath, JSON.stringify(event) + "\n", "utf8");
  }

  async appendStarted(input: StartedEventInput): Promise<IdempotencyEvent> {
    const event: IdempotencyEvent = {
      id: randomUUID(),
      ts: new Date().toISOString(),
      ...input,
      phase: "started"
    };
    await this.write(event);
    return event;
  }

  /** Resolve a started event; terminal events reuse the started event's id. */
  async appendTerminal(started: IdempotencyEvent, phase: TerminalPhase, result?: unknown): Promise<void> {
    await this.write({ ...started, phase, result });
  }

  async readAll(): Promise<IdempotencyEvent[]> {
    let content: string;
    try {
      content = await readFile(this.filePath, "utf8");
    } catch {
      return [];
    }
    return content
      .split("\n")
      .filter((line) => line.trim() !== "")
      .map((line) => JSON.parse(line) as IdempotencyEvent);
  }

  /** Latest completed event for a key, or null. Used to detect durable commits. */
  async completedEvent(key: string): Promise<IdempotencyEvent | null> {
    const all = await this.readAll();
    const completed = all.filter((event) => event.key === key && event.phase === "completed");
    return completed[completed.length - 1] ?? null;
  }

  /** Latest terminal event (completed OR aborted) for a key, or null. */
  async latestTerminal(key: string): Promise<IdempotencyEvent | null> {
    const all = await this.readAll();
    const terminal = all.filter((event) => event.key === key && (event.phase === "completed" || event.phase === "aborted"));
    return terminal[terminal.length - 1] ?? null;
  }

  /** Started events that never reached a terminal phase (for reconciliation). */
  async startedEvents(): Promise<IdempotencyEvent[]> {
    const all = await this.readAll();
    const terminalIds = new Set(all.filter((event) => event.phase !== "started").map((event) => event.id));
    const byId = new Map(all.map((event) => [event.id, event]));
    const unclosed = all
      .filter((event) => event.phase === "started" && !terminalIds.has(event.id))
      .map((event) => event.id);
    return [...new Set(unclosed)]
      .map((id) => byId.get(id)!)
      .sort((a, b) => a.ts.localeCompare(b.ts));
  }
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `cd apps/learning-studio && pnpm exec vitest run tests/authoring/event-log.test.ts`
Expected: PASS (5 tests).

- [ ] **Step 5: Run typecheck**

Run: `cd apps/learning-studio && pnpm typecheck`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
cd /d/proj/learning_stack
git add apps/learning-studio/src/modules/authoring/event-log.ts apps/learning-studio/tests/authoring/event-log.test.ts
git commit -m "feat(authoring): add three-state idempotency event log with shared event ids"
```

---

## Task 4: Draft store (atomic create, lesson snapshots)

**Files:**
- Create: `src/modules/authoring/draft-store.ts`
- Test: `tests/authoring/draft-store.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// tests/authoring/draft-store.test.ts
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { DraftStore } from "../../src/modules/authoring/draft-store.js";
import type { CourseDraft } from "../../src/shared/authoring-contracts.js";

const tempRoots: string[] = [];
afterAll(async () => {
  await Promise.all(tempRoots.map((root) => rm(root, { recursive: true, force: true })));
});

async function makeStore(): Promise<DraftStore> {
  const root = await mkdtemp(join(tmpdir(), "authoring-drafts-"));
  tempRoots.push(root);
  return new DraftStore(root);
}

function makeDraft(overrides: Partial<CourseDraft> = {}): CourseDraft {
  return {
    id: "my-course",
    title: "示例课程",
    description: "",
    language: "zh-CN",
    layoutPreset: "workbook-two-column",
    modules: [],
    draftRevision: 1,
    createdByIdempotency: { key: "k1", requestHash: "h1" },
    baseContentRevisionId: null,
    expectedPublishedRevisionId: null,
    updatedAt: "2026-09-02T00:00:00.000Z",
    ...overrides
  };
}

describe("DraftStore", () => {
  it("create returns the draft; a second create returns null (atomic dir), then get still reads it", async () => {
    const store = await makeStore();
    const draft = makeDraft();
    expect(await store.create("my-course", draft)).toEqual(draft);
    expect(await store.create("my-course", makeDraft())).toBeNull();
    expect(await store.get("my-course")).toEqual(draft);
  });

  it("get returns null for missing drafts", async () => {
    const store = await makeStore();
    expect(await store.get("nope")).toBeNull();
  });

  it("save overwrites and get returns the new revision", async () => {
    const store = await makeStore();
    await store.create("my-course", makeDraft());
    const updated = makeDraft({ draftRevision: 2, title: "改过的" });
    await store.save("my-course", updated);
    expect(await store.get("my-course")).toEqual(updated);
  });

  it("writes and removes lesson content files inside the draft package", async () => {
    const store = await makeStore();
    await store.create("my-course", makeDraft());
    await store.writeLessonFile("my-course", "m1--l1", "<!doctype html><title>l1</title>");
    expect(await store.readLessonFile("my-course", "m1--l1")).toContain("<title>l1</title>");
    await store.removeLessonFile("my-course", "m1--l1");
    expect(await store.readLessonFile("my-course", "m1--l1")).toBeNull();
  });

  it("persists drafts as readable JSON on disk", async () => {
    const store = await makeStore();
    await store.create("my-course", makeDraft());
    const raw = JSON.parse(await readFile(join(store.draftsRoot, "my-course", "draft.json"), "utf8"));
    expect(raw.draftRevision).toBe(1);
  });
});
```

> Expose `readonly draftsRoot: string` on `DraftStore` so the test can inspect the layout.

- [ ] **Step 2: Run the test to verify it fails**

Run: `cd apps/learning-studio && pnpm exec vitest run tests/authoring/draft-store.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Write the implementation**

```ts
// src/modules/authoring/draft-store.ts
import { readFileSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { CourseDraft } from "../../shared/authoring-contracts.js";
import { courseDraftSchema } from "./draft-schema.js";
import { atomicWriteJson, readJson } from "./fs-utils.js";

/**
 * Persists CourseDraft as .learning-studio/drafts/<courseId>/draft.json plus
 * mounted lesson snapshots under .../lessons/<lessonId>.html. create() uses a
 * non-recursive mkdir so two concurrent creates for the same slug cannot both
 * succeed: the loser gets null.
 */
export class DraftStore {
  constructor(readonly draftsRoot: string) {}

  private courseDir(courseId: string): string {
    return join(this.draftsRoot, courseId);
  }

  private draftFile(courseId: string): string {
    return join(this.courseDir(courseId), "draft.json");
  }

  /** Returns the stored draft, or null when the directory already exists. */
  async create(courseId: string, draft: CourseDraft): Promise<CourseDraft | null> {
    await mkdir(this.draftsRoot, { recursive: true });
    try {
      await mkdir(this.courseDir(courseId));
    } catch {
      return null; // EEXIST — a concurrent create won the slug
    }
    try {
      await writeFile(this.draftFile(courseId), JSON.stringify(draft, null, 2), "utf8");
      return draft;
    } catch (error) {
      await rm(this.courseDir(courseId), { recursive: true, force: true });
      throw error;
    }
  }

  async get(courseId: string): Promise<CourseDraft | null> {
    const raw = await readJson<unknown>(this.draftFile(courseId));
    if (raw === null) return null;
    const parsed = courseDraftSchema.safeParse(raw);
    return parsed.success ? parsed.data : null;
  }

  async save(courseId: string, draft: CourseDraft): Promise<void> {
    await mkdir(this.courseDir(courseId), { recursive: true });
    await atomicWriteJson(this.draftFile(courseId), draft);
  }

  async delete(courseId: string): Promise<void> {
    await rm(this.courseDir(courseId), { recursive: true, force: true });
  }

  async writeLessonFile(courseId: string, lessonId: string, html: string): Promise<void> {
    const file = join(this.courseDir(courseId), "lessons", `${lessonId}.html`);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, html, "utf8");
  }

  async readLessonFile(courseId: string, lessonId: string): Promise<string | null> {
    try {
      return await readFile(join(this.courseDir(courseId), "lessons", `${lessonId}.html`), "utf8");
    } catch {
      return null;
    }
  }

  /** Synchronous existence check used by validation. */
  readLessonFileSync(courseId: string, lessonId: string): string | null {
    try {
      return readFileSync(join(this.courseDir(courseId), "lessons", `${lessonId}.html`), "utf8");
    } catch {
      return null;
    }
  }

  async removeLessonFile(courseId: string, lessonId: string): Promise<void> {
    await rm(join(this.courseDir(courseId), "lessons", `${lessonId}.html`), { force: true });
  }
}
```

> Note the split import: synchronous `readFileSync` comes from `node:fs`; promise-based `mkdir` / `readFile` / `rm` / `writeFile` come from `node:fs/promises`. Importing the async functions from `node:fs` would make every await return a promise of a promise — a hard-to-find bug.

- [ ] **Step 4: Run the test to verify it passes**

Run: `cd apps/learning-studio && pnpm exec vitest run tests/authoring/draft-store.test.ts`
Expected: PASS (5 tests).

- [ ] **Step 5: Run typecheck**

Run: `cd apps/learning-studio && pnpm typecheck`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
cd /d/proj/learning_stack
git add apps/learning-studio/src/modules/authoring/draft-store.ts apps/learning-studio/tests/authoring/draft-store.test.ts
git commit -m "feat(authoring): add draft store with atomic create"
```

---

## Task 5: Published store (atomic current.json pointer + revision listing)

**Files:**
- Create: `src/modules/authoring/published-store.ts`
- Test: `tests/authoring/published-store.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// tests/authoring/published-store.test.ts
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { PublishedStore } from "../../src/modules/authoring/published-store.js";
import type { PublishedManifest } from "../../src/shared/authoring-contracts.js";

const tempRoots: string[] = [];
afterAll(async () => {
  await Promise.all(tempRoots.map((root) => rm(root, { recursive: true, force: true })));
});

async function makeStore(): Promise<PublishedStore> {
  const root = await mkdtemp(join(tmpdir(), "authoring-published-"));
  tempRoots.push(root);
  return new PublishedStore(root);
}

const MANIFEST: PublishedManifest = {
  schemaVersion: 1,
  contentRevisionId: "rev-1",
  draftRevision: 3,
  idempotency: { key: "k1", requestHash: "h1" },
  publishedAt: "2026-09-02T00:00:00.000Z",
  course: { id: "my-course", title: "示例课程", description: "", language: "zh-CN", layoutPreset: "workbook-two-column", modules: [] },
  files: [{ path: "lessons/l1.html", size: 4, sha256: "abc" }]
};

describe("PublishedStore", () => {
  it("reads an empty pointer for never-published courses", async () => {
    const store = await makeStore();
    expect(await store.readPointer("my-course")).toEqual({ revisionId: null, idempotency: null });
  });

  it("writes and reads back the pointer with its idempotency record", async () => {
    const store = await makeStore();
    await store.writePointer("my-course", { revisionId: "rev-1", idempotency: { key: "k1", requestHash: "h1" } });
    expect(await store.readPointer("my-course")).toEqual({ revisionId: "rev-1", idempotency: { key: "k1", requestHash: "h1" } });
  });

  it("lists revision directories sorted numerically and reads manifests", async () => {
    const store = await makeStore();
    const courseDir = join(store.publishedRoot, "my-course");
    for (const rev of ["rev-1", "rev-2"]) {
      await mkdir(join(courseDir, rev), { recursive: true });
    }
    await writeFile(join(courseDir, "rev-1", "manifest.json"), JSON.stringify(MANIFEST), "utf8");
    expect(await store.listRevisions("my-course")).toEqual(["rev-1", "rev-2"]);
    expect(await store.readManifest("my-course", "rev-1")).toEqual(MANIFEST);
    expect(await store.readManifest("my-course", "rev-9")).toBeNull();
  });
});
```

> Expose `readonly publishedRoot: string` on `PublishedStore`.

- [ ] **Step 2: Run the test to verify it fails**

Run: `cd apps/learning-studio && pnpm exec vitest run tests/authoring/published-store.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Write the implementation**

```ts
// src/modules/authoring/published-store.ts
import { mkdir, readdir } from "node:fs/promises";
import { join } from "node:path";
import type { CurrentPointer, PublishedManifest } from "../../shared/authoring-contracts.js";
import { atomicWriteJson, readJson } from "./fs-utils.js";

export function revisionNumber(revisionId: string): number {
  return Number(revisionId.replace("rev-", ""));
}

export class PublishedStore {
  constructor(readonly publishedRoot: string) {}

  private courseDir(courseId: string): string {
    return join(this.publishedRoot, courseId);
  }

  private pointerFile(courseId: string): string {
    return join(this.courseDir(courseId), "current.json");
  }

  async readPointer(courseId: string): Promise<CurrentPointer> {
    const pointer = await readJson<CurrentPointer>(this.pointerFile(courseId));
    return pointer?.revisionId ? pointer : { revisionId: null, idempotency: null };
  }

  async writePointer(courseId: string, pointer: CurrentPointer): Promise<void> {
    await mkdir(this.courseDir(courseId), { recursive: true });
    await atomicWriteJson(this.pointerFile(courseId), pointer);
  }

  async listRevisions(courseId: string): Promise<string[]> {
    try {
      const entries = await readdir(this.courseDir(courseId), { withFileTypes: true });
      return entries
        .filter((entry) => entry.isDirectory() && /^rev-\d+$/.test(entry.name))
        .map((entry) => entry.name)
        .sort((a, b) => revisionNumber(a) - revisionNumber(b));
    } catch {
      return [];
    }
  }

  async readManifest(courseId: string, revisionId: string): Promise<PublishedManifest | null> {
    if (!/^rev-\d+$/.test(revisionId)) return null;
    return readJson<PublishedManifest>(join(this.courseDir(courseId), revisionId, "manifest.json"));
  }
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `cd apps/learning-studio && pnpm exec vitest run tests/authoring/published-store.test.ts`
Expected: PASS (3 tests).

- [ ] **Step 5: Run typecheck**

Run: `cd apps/learning-studio && pnpm typecheck`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
cd /d/proj/learning_stack
git add apps/learning-studio/src/modules/authoring/published-store.ts apps/learning-studio/tests/authoring/published-store.test.ts
git commit -m "feat(authoring): add published store with atomic pointer"
```

---

## Task 6: Publish writer (temp dir -> rev-N package + manifest)

**Files:**
- Create: `src/modules/authoring/publish-writer.ts`
- Test: `tests/authoring/publish-writer.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// tests/authoring/publish-writer.test.ts
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { writePublishedRevision } from "../../src/modules/authoring/publish-writer.js";
import type { CourseDraft, PublishedManifest } from "../../src/shared/authoring-contracts.js";

const tempRoots: string[] = [];
afterAll(async () => {
  await Promise.all(tempRoots.map((root) => rm(root, { recursive: true, force: true })));
});

const DRAFT: CourseDraft = {
  id: "my-course",
  title: "示例课程",
  description: "描述",
  language: "zh-CN",
  layoutPreset: "workbook-two-column",
  modules: [{ id: "m1", title: "M", lessons: [{ id: "m1--l1", title: "L", content: { type: "legacy-html", assetId: "a1", file: "lessons/m1--l1.html" } }] }],
  draftRevision: 7,
  createdByIdempotency: { key: "ck", requestHash: "ch" },
  baseContentRevisionId: null,
  expectedPublishedRevisionId: null,
  updatedAt: "2026-09-02T00:00:00.000Z"
};

describe("writePublishedRevision", () => {
  it("writes an immutable package and manifest with sha256, leaving no temp dir", async () => {
    const root = await mkdtemp(join(tmpdir(), "authoring-publish-"));
    tempRoots.push(root);
    const courseDir = join(root, "my-course");
    await writePublishedRevision({
      publishedRoot: root,
      courseId: "my-course",
      revisionId: "rev-1",
      draft: DRAFT,
      files: new Map([["lessons/m1--l1.html", Buffer.from("<!doctype html><title>L</title>")]]),
      idempotency: { key: "k1", requestHash: "h1" },
      publishedAt: "2026-09-02T00:00:00.000Z"
    });

    const entries = await readdir(courseDir);
    expect(entries).toEqual(["rev-1"]);
    expect(entries.some((name) => name.startsWith(".publishing-"))).toBe(false);

    const html = await readFile(join(courseDir, "rev-1", "lessons", "m1--l1.html"), "utf8");
    expect(html).toContain("<title>L</title>");

    const manifest = JSON.parse(await readFile(join(courseDir, "rev-1", "manifest.json"), "utf8")) as PublishedManifest;
    expect(manifest.contentRevisionId).toBe("rev-1");
    expect(manifest.draftRevision).toBe(7);
    expect(manifest.idempotency).toEqual({ key: "k1", requestHash: "h1" });
    expect(manifest.files).toEqual([
      { path: "lessons/m1--l1.html", size: Buffer.byteLength("<!doctype html><title>L</title>"), sha256: expect.stringMatching(/^[0-9a-f]{64}$/) }
    ]);
    expect(manifest.course.modules[0].lessons[0].content).toEqual({ type: "legacy-html", assetId: "a1", file: "lessons/m1--l1.html" });
  });

  it("rejects a pre-existing revision id (packages are immutable)", async () => {
    const root = await mkdtemp(join(tmpdir(), "authoring-publish-"));
    tempRoots.push(root);
    await writePublishedRevision({ publishedRoot: root, courseId: "c", revisionId: "rev-1", draft: DRAFT, files: new Map(), idempotency: { key: "k1", requestHash: "h1" }, publishedAt: "2026-09-02T00:00:00.000Z" });
    await expect(
      writePublishedRevision({ publishedRoot: root, courseId: "c", revisionId: "rev-1", draft: DRAFT, files: new Map(), idempotency: { key: "k1", requestHash: "h1" }, publishedAt: "2026-09-02T00:00:00.000Z" })
    ).rejects.toThrow();
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `cd apps/learning-studio && pnpm exec vitest run tests/authoring/publish-writer.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Write the implementation**

```ts
// src/modules/authoring/publish-writer.ts
import { randomUUID } from "node:crypto";
import { mkdir, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { CourseDraft, PublishedManifest } from "../../shared/authoring-contracts.js";
import { sha256Hex } from "./fs-utils.js";

export interface PublishWriterInput {
  publishedRoot: string;
  courseId: string;
  revisionId: string;
  draft: CourseDraft;
  files: Map<string, Buffer>;
  idempotency: { key: string; requestHash: string };
  publishedAt: string;
}

/**
 * Writes a self-contained immutable revision package: build into a temp dir
 * (.publishing-<courseId>-<uuid>), then atomically rename it to rev-N. If a
 * rev-N already exists the rename throws — packages are immutable and a second
 * writer must never overwrite.
 */
export async function writePublishedRevision(input: PublishWriterInput): Promise<void> {
  const { publishedRoot, courseId, revisionId, draft, files, idempotency, publishedAt } = input;
  const courseDir = join(publishedRoot, courseId);
  await mkdir(courseDir, { recursive: true });

  const tempDir = join(courseDir, `.publishing-${courseId}-${randomUUID()}`);
  await mkdir(tempDir, { recursive: true });

  const manifestFiles: PublishedManifest["files"] = [];
  for (const [path, buffer] of files) {
    const abs = join(tempDir, path);
    await mkdir(dirname(abs), { recursive: true });
    await writeFile(abs, buffer);
    manifestFiles.push({ path, size: buffer.byteLength, sha256: sha256Hex(buffer) });
  }

  const manifest: PublishedManifest = {
    schemaVersion: 1,
    contentRevisionId: revisionId,
    draftRevision: draft.draftRevision,
    idempotency,
    publishedAt,
    course: {
      id: draft.id,
      title: draft.title,
      description: draft.description,
      language: draft.language,
      layoutPreset: draft.layoutPreset,
      modules: draft.modules
    },
    files: manifestFiles.sort((a, b) => a.path.localeCompare(b.path))
  };

  await writeFile(join(tempDir, "manifest.json"), JSON.stringify(manifest, null, 2), "utf8");
  await rename(tempDir, join(courseDir, revisionId));
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `cd apps/learning-studio && pnpm exec vitest run tests/authoring/publish-writer.test.ts`
Expected: PASS (2 tests).

- [ ] **Step 5: Run typecheck**

Run: `cd apps/learning-studio && pnpm typecheck`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
cd /d/proj/learning_stack
git add apps/learning-studio/src/modules/authoring/publish-writer.ts apps/learning-studio/tests/authoring/publish-writer.test.ts
git commit -m "feat(authoring): add immutable publish package writer"
```

---

## Task 7: Integrity checker (path safety, identity, sha256, orphans)

**Files:**
- Create: `src/modules/authoring/integrity.ts`
- Test: `tests/authoring/integrity.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// tests/authoring/integrity.test.ts
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { checkPublishedIntegrity } from "../../src/modules/authoring/integrity.js";
import type { PublishedManifest } from "../../src/shared/authoring-contracts.js";

const tempRoots: string[] = [];
afterAll(async () => {
  await Promise.all(tempRoots.map((root) => rm(root, { recursive: true, force: true })));
});

function manifest(courseId: string, revisionId: string, overrides: Partial<PublishedManifest> = {}): PublishedManifest {
  return {
    schemaVersion: 1,
    contentRevisionId: revisionId,
    draftRevision: 1,
    idempotency: { key: "k1", requestHash: "h1" },
    publishedAt: "2026-09-02T00:00:00.000Z",
    course: { id: courseId, title: "T", description: "", language: "zh-CN", layoutPreset: "workbook-two-column", modules: [] },
    files: [],
    ...overrides
  };
}

const LESSON_HTML = "<!doctype html><title>L</title>";
const LESSON_HASH = createHash("sha256").update(LESSON_HTML).digest("hex");

async function writeCourse(root: string, courseId: string, rev: string, m: PublishedManifest): Promise<void> {
  const dir = join(root, courseId, rev);
  await mkdir(join(dir, "lessons"), { recursive: true });
  await writeFile(join(dir, "manifest.json"), JSON.stringify(m), "utf8");
  await writeFile(join(dir, "lessons", "l1.html"), LESSON_HTML, "utf8");
  await writeFile(join(root, courseId, "current.json"), JSON.stringify({ revisionId: rev, idempotency: null }), "utf8");
}

describe("checkPublishedIntegrity", () => {
  it("reports ok for a consistent package", async () => {
    const root = await mkdtemp(join(tmpdir(), "authoring-integrity-"));
    tempRoots.push(root);
    const m = manifest("my-course", "rev-1", {
      files: [{ path: "lessons/l1.html", size: Buffer.byteLength(LESSON_HTML), sha256: LESSON_HASH }]
    });
    await writeCourse(root, "my-course", "rev-1", m);
    const result = await checkPublishedIntegrity(root);
    expect(result.courses).toHaveLength(1);
    expect(result.courses[0].ok).toBe(true);
    expect(result.courses[0].errors).toEqual([]);
  });

  it("rejects identity mismatches, traversal paths, bad hashes, and orphans", async () => {
    const root = await mkdtemp(join(tmpdir(), "authoring-integrity-"));
    tempRoots.push(root);

    // Course A: identity mismatch (course.id != dir name).
    await writeCourse(root, "a", "rev-1", manifest("other-id", "rev-1"));

    // Course B: traversal path + wrong hash + an undeclared orphan file.
    await writeCourse(root, "b", "rev-1", manifest("b", "rev-1", {
      files: [
        { path: "../evil", size: 1, sha256: "abc" },
        { path: "lessons/l1.html", size: Buffer.byteLength(LESSON_HTML), sha256: "wrong" }
      ]
    }));
    await writeFile(join(root, "b", "rev-1", "lessons", "orphan.txt"), "x", "utf8");

    const result = await checkPublishedIntegrity(root);
    const byId = new Map(result.courses.map((course) => [course.courseId, course]));
    expect(byId.get("a")?.ok).toBe(false);
    expect(byId.get("a")?.errors.join(" ")).toContain("course.id");
    expect(byId.get("b")?.ok).toBe(false);
    const errs = byId.get("b")?.errors.join(" ") ?? "";
    expect(errs).toContain("escape");
    expect(errs).toContain("sha256");
    expect(errs).toContain("orphan");
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `cd apps/learning-studio && pnpm exec vitest run tests/authoring/integrity.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Write the implementation**

```ts
// src/modules/authoring/integrity.ts
import { createHash } from "node:crypto";
import { readdir, readFile, realpath } from "node:fs/promises";
import { resolve, sep } from "node:path";
import type { IntegrityCourseResult, IntegrityResult } from "../../shared/api-contracts.js";
import type { PublishedManifest } from "../../shared/authoring-contracts.js";
import { PublishedStore } from "./published-store.js";
import { readJson } from "./fs-utils.js";

const MANIFEST_FILE = "manifest.json";

function isPathSafe(relativePath: string): boolean {
  if (relativePath.length === 0) return false;
  if (relativePath.startsWith("/") || /^[A-Za-z]:/.test(relativePath)) return false;
  const normalized = relativePath.split(/[\\/]/).filter((part) => part !== "");
  if (normalized.some((part) => part === ".." || part === ".")) return false;
  return normalized.join("/") === relativePath.replaceAll("\\", "/");
}

/** Verify one revision directory. Returns errors; non-empty means broken. */
async function checkRevision(
  courseId: string,
  revisionId: string,
  revDir: string,
  manifest: PublishedManifest
): Promise<string[]> {
  const errors: string[] = [];

  if (manifest.course.id !== courseId) {
    errors.push(`course.id "${manifest.course.id}" does not match course directory "${courseId}"`);
  }
  if (manifest.contentRevisionId !== revisionId) {
    errors.push(`contentRevisionId "${manifest.contentRevisionId}" does not match directory "${revisionId}"`);
  }

  const revReal = await realpath(revDir).catch(() => null);
  const seenPaths = new Set<string>();
  for (const entry of manifest.files) {
    if (!isPathSafe(entry.path)) {
      errors.push(`file path "${entry.path}" is not a safe relative path`);
      continue;
    }
    if (seenPaths.has(entry.path)) {
      errors.push(`duplicate file path "${entry.path}"`);
      continue;
    }
    seenPaths.add(entry.path);

    const abs = resolve(revDir, ...entry.path.split("/"));
    const real = await realpath(abs).catch(() => null);
    if (real === null) {
      errors.push(`file "${entry.path}" is missing`);
      continue;
    }
    if (revReal === null || (real !== revReal && !real.startsWith(revReal + sep))) {
      errors.push(`file "${entry.path}" resolves outside the revision (symlink/junction escape)`);
      continue;
    }
    const content = await readFile(real);
    if (content.byteLength !== entry.size) errors.push(`file "${entry.path}" size mismatch`);
    const actualHash = createHash("sha256").update(content).digest("hex");
    if (actualHash !== entry.sha256) errors.push(`file "${entry.path}" sha256 mismatch`);
  }

  // Orphan files: everything in the revision except manifest.json must be declared.
  const allEntries = await readdir(revDir, { recursive: true });
  for (const rel of allEntries) {
    if (rel === MANIFEST_FILE) continue;
    const norm = rel.replaceAll("\\", "/");
    if (!seenPaths.has(norm)) errors.push(`undeclared file "${norm}" (orphan)`);
  }

  return errors;
}

/** Full-library integrity check over every published course. */
export async function checkPublishedIntegrity(publishedRoot: string): Promise<IntegrityResult> {
  const store = new PublishedStore(publishedRoot);
  const courseDirs = await readdir(publishedRoot, { withFileTypes: true }).catch(() => []);
  const results: IntegrityCourseResult[] = [];

  for (const entry of courseDirs) {
    if (!entry.isDirectory()) continue;
    const courseId = entry.name;
    const pointer = await store.readPointer(courseId);
    const warnings: string[] = [];
    const errors: string[] = [];

    const revisions = await store.listRevisions(courseId);
    if (pointer.revisionId && !revisions.includes(pointer.revisionId)) {
      errors.push(`current pointer "${pointer.revisionId}" does not exist`);
    }

    // Non-contiguous revision numbers are a warning only.
    const numbers = revisions.map((rev) => Number(rev.replace("rev-", ""))).sort((a, b) => a - b);
    for (let i = 1; i < numbers.length; i += 1) {
      if (numbers[i] !== numbers[i - 1] + 1) {
        warnings.push(`non-contiguous revision numbering (${numbers[i - 1]} -> ${numbers[i]})`);
      }
    }

    for (const rev of revisions) {
      const manifest = await readJson<PublishedManifest>(join(publishedRoot, courseId, rev, MANIFEST_FILE));
      if (manifest === null) {
        errors.push(`revision "${rev}" has no parseable manifest`);
        continue;
      }
      errors.push(...(await checkRevision(courseId, rev, join(publishedRoot, courseId, rev), manifest)));
    }

    results.push({ courseId, ok: errors.length === 0, warnings, errors });
  }

  return { courses: results };
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `cd apps/learning-studio && pnpm exec vitest run tests/authoring/integrity.test.ts`
Expected: PASS (2 tests).

- [ ] **Step 5: Run typecheck**

Run: `cd apps/learning-studio && pnpm typecheck`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
cd /d/proj/learning_stack
git add apps/learning-studio/src/modules/authoring/integrity.ts apps/learning-studio/tests/authoring/integrity.test.ts
git commit -m "feat(authoring): add published-content integrity checker"
```

---

## Task 8: Authoring service — create (idempotent, locked, atomic)

**Files:**
- Create: `src/modules/authoring/authoring-service.ts` (create + replayGate + reconcileOne(create) + getDraft)
- Create: `tests/authoring/fake-catalog.ts` (test helper)
- Test: `tests/authoring/authoring-service-create.test.ts`

- [ ] **Step 1: Write the test helper `fake-catalog.ts`**

```ts
// tests/authoring/fake-catalog.ts
import type { CatalogSnapshot, CourseCatalog, CourseSummary, ResolvedLegacyAsset } from "../../src/shared/api-contracts.js";

/** Minimal in-memory CourseCatalog for authoring tests. */
export function createFakeCatalog(options: {
  courses?: CourseSummary[];
  assets?: Map<string, ResolvedLegacyAsset>;
} = {}): CourseCatalog {
  const courses = options.courses ?? [];
  const assets = options.assets ?? new Map<string, ResolvedLegacyAsset>();
  return {
    async scan(): Promise<CatalogSnapshot> {
      return { courses, warnings: [], scannedAt: "2026-09-02T00:00:00.000Z" };
    },
    async getCourse(courseId: string): Promise<CourseSummary | null> {
      return courses.find((course) => course.id === courseId) ?? null;
    },
    async getLegacyAsset(courseId: string, assetId: string): Promise<ResolvedLegacyAsset | null> {
      return assets.get(`${courseId}/${assetId}`) ?? null;
    }
  };
}
```

- [ ] **Step 2: Write the failing test**

```ts
// tests/authoring/authoring-service-create.test.ts
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { AuthoringService } from "../../src/modules/authoring/authoring-service.js";
import { CourseLock } from "../../src/modules/authoring/course-lock.js";
import { DraftStore } from "../../src/modules/authoring/draft-store.js";
import { EventLog } from "../../src/modules/authoring/event-log.js";
import { PublishedStore } from "../../src/modules/authoring/published-store.js";
import { createFakeCatalog } from "./fake-catalog.js";
import type { CreateCourseInput } from "../../src/shared/authoring-contracts.js";

const tempRoots: string[] = [];
afterAll(async () => {
  await Promise.all(tempRoots.map((root) => rm(root, { recursive: true, force: true })));
});

async function makeService() {
  const root = await mkdtemp(join(tmpdir(), "authoring-svc-"));
  tempRoots.push(root);
  const service = new AuthoringService({
    catalog: createFakeCatalog(),
    drafts: new DraftStore(join(root, "drafts")),
    published: new PublishedStore(join(root, "published")),
    events: new EventLog(join(root, "authoring", "events.jsonl")),
    lock: new CourseLock(),
    runtimeRoot: root
  });
  return { service, root };
}

const INPUT: CreateCourseInput = {
  id: "my-course",
  title: "示例课程",
  description: "",
  language: "zh-CN",
  layoutPreset: "workbook-two-column",
  modules: [{ id: "m1", title: "模块一", lessons: [{ id: "m1--l1", title: "第一课", goal: "" }] }]
};

describe("AuthoringService.createCourse", () => {
  it("creates a draft with draftRevision 1 and records create idempotency", async () => {
    const { service } = await makeService();
    const draft = await service.createCourse(INPUT, "key-create-1");
    expect(draft.id).toBe("my-course");
    expect(draft.draftRevision).toBe(1);
    expect(draft.baseContentRevisionId).toBeNull();
    expect(draft.createdByIdempotency).toEqual({ key: "key-create-1", requestHash: expect.any(String) });
  });

  it("replays the same draft for the same idempotency key", async () => {
    const { service } = await makeService();
    const first = await service.createCourse(INPUT, "key-replay");
    const second = await service.createCourse(INPUT, "key-replay");
    expect(second).toEqual(first);
  });

  it("rejects a second create with a different key for the same slug", async () => {
    const { service } = await makeService();
    await service.createCourse(INPUT, "key-a");
    await expect(service.createCourse(INPUT, "key-b")).rejects.toMatchObject({ status: 409, code: "COURSE_ID_TAKEN" });
  });

  it("rejects the same key with a different request body (reuse)", async () => {
    const { service } = await makeService();
    await service.createCourse(INPUT, "key-reuse");
    await expect(
      service.createCourse({ ...INPUT, title: "不同标题" }, "key-reuse")
    ).rejects.toMatchObject({ status: 409, code: "IDEMPOTENCY_KEY_REUSED" });
  });

  it("rejects invalid course ids", async () => {
    const { service } = await makeService();
    await expect(service.createCourse({ ...INPUT, id: "Bad ID" }, "k1")).rejects.toThrow();
  });

  it("concurrent creates with different keys produce exactly one draft", async () => {
    const { service } = await makeService();
    const results = await Promise.allSettled([
      service.createCourse(INPUT, "key-c1"),
      service.createCourse(INPUT, "key-c2")
    ]);
    const fulfilled = results.filter((result) => result.status === "fulfilled");
    const rejected = results.filter((result) => result.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect((rejected[0] as PromiseRejectedResult).reason).toMatchObject({ status: 409, code: "COURSE_ID_TAKEN" });
    expect((await service.getDraft("my-course"))?.draftRevision).toBe(1);
  });
});
```

- [ ] **Step 3: Run the test to verify it fails**

Run: `cd apps/learning-studio && pnpm exec vitest run tests/authoring/authoring-service-create.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 4: Write the implementation**

```ts
// src/modules/authoring/authoring-service.ts (Task 8 portion)
import { createHash } from "node:crypto";
import type { CourseCatalog } from "../../shared/api-contracts.js";
import type { CreateCourseInput, CourseDraft, IdempotencyEvent } from "../../shared/authoring-contracts.js";
import { AuthoringError } from "./errors.js";
import { DraftStore } from "./draft-store.js";
import { EventLog } from "./event-log.js";
import { PublishedStore } from "./published-store.js";
import { CourseLock } from "./course-lock.js";
import { courseDraftSchema, createCourseInputSchema, parseCourseId } from "./draft-schema.js";

export interface AuthoringServiceDeps {
  catalog: CourseCatalog;
  drafts: DraftStore;
  published: PublishedStore;
  events: EventLog;
  lock: CourseLock;
  runtimeRoot: string;
}

export function hashRequest(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

export class AuthoringService {
  constructor(protected readonly deps: AuthoringServiceDeps) {}

  // ---- create ----

  async createCourse(input: CreateCourseInput, idempotencyKey: string): Promise<CourseDraft> {
    // Validate the WHOLE create DTO first: an invalid or missing id must fail
    // as 400 INVALID_DRAFT, never as a raw parseCourseId throw (that would
    // bypass AuthoringError and surface as 500 at the HTTP layer).
    const parsedInput = createCourseInputSchema.safeParse(input);
    if (!parsedInput.success) {
      throw new AuthoringError(400, "INVALID_DRAFT", "create payload failed validation");
    }
    // The schema enforces COURSE_ID_RE (spec §3.3), so parseCourseId is total.
    const courseId = parseCourseId(parsedInput.data.id);
    const requestHash = hashRequest({ courseId, action: "create", body: parsedInput.data });

    return this.deps.lock.withLock(courseId, async () => {
      const outcome = await this.replayGate(idempotencyKey, requestHash);
      if (outcome) {
        // Completed create: the durable draft is authoritative for the replay.
        const draft = await this.deps.drafts.get(courseId);
        if (draft) return draft;
        throw new AuthoringError(409, "IDEMPOTENCY_KEY_REUSED", "completed create lost its durable draft");
      }

      if (await this.isOccupied(courseId)) {
        throw new AuthoringError(409, "COURSE_ID_TAKEN");
      }

      // Spec §3: a created course is an unmounted skeleton — every lesson is
      // materialized with content: null. Content is attached later by the map
      // editor via mount/unmount, never in the create payload.
      const draft: CourseDraft = {
        id: courseId,
        title: parsedInput.data.title,
        description: parsedInput.data.description,
        language: parsedInput.data.language,
        layoutPreset: parsedInput.data.layoutPreset,
        modules: parsedInput.data.modules.map((module) => ({
          id: module.id,
          title: module.title,
          lessons: module.lessons.map((lesson) => ({
            id: lesson.id,
            title: lesson.title,
            goal: lesson.goal,
            content: null
          }))
        })),
        draftRevision: 1,
        createdByIdempotency: { key: idempotencyKey, requestHash },
        baseContentRevisionId: null,
        expectedPublishedRevisionId: null,
        updatedAt: new Date().toISOString()
      };
      courseDraftSchema.parse(draft);

      const started = await this.deps.events.appendStarted({ key: idempotencyKey, courseId, action: "create", requestHash });
      try {
        const created = await this.deps.drafts.create(courseId, draft);
        if (created === null) {
          // Atomic dir lost the race: nothing of ours is committed.
          await this.deps.events.appendTerminal(started, "aborted").catch(() => {});
          throw new AuthoringError(409, "COURSE_ID_TAKEN");
        }
        await this.deps.events.appendTerminal(started, "completed", { draftRevision: created.draftRevision });
        return created;
      } catch (error) {
        if (error instanceof AuthoringError && error.code === "COURSE_ID_TAKEN") throw error;
        // §6.2 runtime closure: the draft write or the completed-log write
        // failed. Decide the outcome from durable state NOW — draft.json
        // present with our createdByIdempotency means committed (reconcileOne
        // appends completed), otherwise aborted. reconcileOne is best-effort
        // here: if IT fails, the started event stays open and a later recovery
        // pass retries it.
        await this.reconcileOne(started).catch(() => {});
        // Report the DURABLE truth, not the transient write error: a committed
        // create must return its draft, never a 5xx the caller would read as
        // failure. Only an aborted or still-open outcome rethrows.
        const terminal = await this.deps.events.latestTerminal(idempotencyKey);
        if (terminal !== null && terminal.phase === "completed") {
          const committed = await this.deps.drafts.get(courseId);
          if (committed !== null) return committed;
        }
        throw error;
      }
    });
  }

  private async isOccupied(courseId: string): Promise<boolean> {
    if ((await this.deps.catalog.getCourse(courseId)) !== null) return true;
    if ((await this.deps.drafts.get(courseId)) !== null) return true;
    const pointer = await this.deps.published.readPointer(courseId);
    return pointer.revisionId !== null;
  }

  /**
   * Spec §6.2/§6.3 step 1 shared gate: reconcile any started attempt, then
   * decide replay / retry / conflict. Returns a safely replayable completed
   * terminal event, or null when the operation may start fresh. Throws 409
   * IDEMPOTENCY_KEY_REUSED when the key was used with a different request.
   */
  protected async replayGate(idempotencyKey: string, requestHash: string): Promise<IdempotencyEvent | null> {
    const started = (await this.deps.events.startedEvents()).find((event) => event.key === idempotencyKey);
    if (started) {
      await this.reconcileOne(started); // never execute past a started event without reconciling
    }
    const terminal = await this.deps.events.latestTerminal(idempotencyKey);
    if (terminal === null) return null;
    if (terminal.requestHash !== requestHash) throw new AuthoringError(409, "IDEMPOTENCY_KEY_REUSED");
    return terminal.phase === "completed" ? terminal : null; // aborted → same key may retry
  }

  // ---- draft reads (shared by later tasks) ----

  async getDraft(courseId: string): Promise<CourseDraft> {
    const draft = await this.deps.drafts.get(courseId);
    if (draft === null) throw new AuthoringError(404, "DRAFT_NOT_FOUND");
    return draft;
  }

  /**
   * Reconcile a single started event from durable state. Create branch lands in
   * this task; publish + rollback branches are added in Task 11.
   */
  protected async reconcileOne(event: IdempotencyEvent): Promise<void> {
    if (event.phase !== "started") return;
    const { key, courseId, action, requestHash } = event;

    if (action === "create") {
      const draft = await this.deps.drafts.get(courseId);
      const committed =
        draft !== null &&
        draft.createdByIdempotency.key === key &&
        draft.createdByIdempotency.requestHash === requestHash;
      await this.deps.events.appendTerminal(
        event,
        committed ? "completed" : "aborted",
        committed ? { draftRevision: draft.draftRevision } : undefined
      );
    }
  }
}
```

- [ ] **Step 5: Run the test to verify it passes**

Run: `cd apps/learning-studio && pnpm exec vitest run tests/authoring/authoring-service-create.test.ts`
Expected: PASS (6 tests).

- [ ] **Step 6: Run typecheck + full suite**

Run: `cd apps/learning-studio && pnpm typecheck && pnpm test`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
cd /d/proj/learning_stack
git add apps/learning-studio/src/modules/authoring/authoring-service.ts apps/learning-studio/tests/authoring/authoring-service-create.test.ts apps/learning-studio/tests/authoring/fake-catalog.ts
git commit -m "feat(authoring): create course with idempotency, lock, and atomic dir"
```

---

## Task 9: Authoring service — draft save / mount / unmount / rebase

**Files:**
- Modify: `src/modules/authoring/authoring-service.ts`
- Test: `tests/authoring/authoring-service-draft.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// tests/authoring/authoring-service-draft.test.ts
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { AuthoringService } from "../../src/modules/authoring/authoring-service.js";
import { CourseLock } from "../../src/modules/authoring/course-lock.js";
import { DraftStore } from "../../src/modules/authoring/draft-store.js";
import { EventLog } from "../../src/modules/authoring/event-log.js";
import { PublishedStore } from "../../src/modules/authoring/published-store.js";
import { createFakeCatalog } from "./fake-catalog.js";
import type { CourseSummary, ResolvedLegacyAsset } from "../../src/shared/api-contracts.js";
import type { CreateCourseInput } from "../../src/shared/authoring-contracts.js";

const tempRoots: string[] = [];
afterAll(async () => {
  await Promise.all(tempRoots.map((root) => rm(root, { recursive: true, force: true })));
});

async function makeService(withAsset = false) {
  const root = await mkdtemp(join(tmpdir(), "authoring-svc-draft-"));
  tempRoots.push(root);
  const assetPath = join(root, "legacy-l1.html");
  if (withAsset) await writeFile(assetPath, "<!doctype html><title>旧页</title>", "utf8");

  // The mountable asset belongs to a *different* legacy course (cross-course mount).
  const courses: CourseSummary[] = withAsset
    ? [{
        id: "src-course",
        title: "旧课程",
        sourcePath: "src-course",
        status: "not-started",
        currentVersion: null,
        legacyAssets: [{ id: "legacy-1", kind: "lesson", label: "旧学习页" }],
        versions: [],
        warningCount: 0
      }]
    : [];
  const assets = withAsset
    ? new Map<string, ResolvedLegacyAsset>([["src-course/legacy-1", { id: "legacy-1", courseId: "src-course", absolutePath: assetPath, contentType: "text/html; charset=utf-8" }]])
    : new Map<string, ResolvedLegacyAsset>();

  const service = new AuthoringService({
    catalog: createFakeCatalog({ courses, assets }),
    drafts: new DraftStore(join(root, "drafts")),
    published: new PublishedStore(join(root, "published")),
    events: new EventLog(join(root, "authoring", "events.jsonl")),
    lock: new CourseLock(),
    runtimeRoot: root
  });
  return service;
}

const INPUT: CreateCourseInput = {
  id: "my-course",
  title: "示例课程",
  description: "",
  language: "zh-CN",
  layoutPreset: "workbook-two-column",
  modules: [{ id: "m1", title: "模块一", lessons: [{ id: "m1--l1", title: "第一课", goal: "" }] }]
};

describe("AuthoringService draft writes", () => {
  it("saveDraft bumps the revision and keeps the baseline untouched", async () => {
    const service = await makeService();
    await service.createCourse(INPUT, "k-create");
    const updated = await service.saveDraft("my-course", 1, { title: "改标题", description: "新描述" });
    expect(updated.draftRevision).toBe(2);
    expect(updated.title).toBe("改标题");
    expect(updated.baseContentRevisionId).toBeNull();
    await expect(service.saveDraft("my-course", 1, { title: "旧", description: "" })).rejects.toMatchObject({ status: 409, code: "DRAFT_STALE" });
  });

  it("mountContent snapshots a cross-course legacy asset into the draft; unmount clears it", async () => {
    const service = await makeService(true);
    await service.createCourse(INPUT, "k-create");
    const mounted = await service.mountContent("my-course", "m1--l1", "legacy-1", 1);
    expect(mounted.draftRevision).toBe(2);
    expect(mounted.modules[0].lessons[0].content).toEqual({ type: "legacy-html", assetId: "legacy-1", file: "lessons/m1--l1.html" });
    expect(await service.readDraftLessonFile("my-course", "m1--l1")).toContain("旧页");

    const unmounted = await service.unmountContent("my-course", "m1--l1", 2);
    expect(unmounted.modules[0].lessons[0].content).toBeNull();
    expect(await service.readDraftLessonFile("my-course", "m1--l1")).toBeNull();
  });

  it("mount rejects unknown assets and unknown lessons", async () => {
    const service = await makeService(false);
    await service.createCourse(INPUT, "k-create");
    await expect(service.mountContent("my-course", "m1--l1", "missing-asset", 1)).rejects.toMatchObject({ status: 404, code: "ASSET_NOT_FOUND" });
    await expect(service.mountContent("my-course", "nope", "legacy-1", 1)).rejects.toMatchObject({ status: 404, code: "LESSON_NOT_FOUND" });
  });

  it("rebase sets the baseline to the current pointer; never-published stays null", async () => {
    const service = await makeService();
    await service.createCourse(INPUT, "k-create");
    const rebased = await service.rebase("my-course", 1);
    expect(rebased.baseContentRevisionId).toBeNull();

    await service.writePointerForTest("my-course", "rev-3");
    const draft2 = await service.getDraft("my-course");
    const rebased2 = await service.rebase("my-course", draft2.draftRevision);
    expect(rebased2.baseContentRevisionId).toBe("rev-3");
  });
});
```

> The test relies on a test-only helper `writePointerForTest(courseId, revisionId, idempotency?)` added to `AuthoringService` (writes `current.json` directly); it is also used by the crash-point tests in Task 12.

- [ ] **Step 2: Run the test to verify it fails**

Run: `cd apps/learning-studio && pnpm exec vitest run tests/authoring/authoring-service-draft.test.ts`
Expected: FAIL — methods missing.

- [ ] **Step 3: Write the implementation (append to authoring-service.ts)**

Add imports: `import { readFile } from "node:fs/promises";` and `import type { ResolvedLegacyAsset } from "../../shared/api-contracts.js";`

```ts
  // ---- draft writes ----

  private async commitDraft(draft: CourseDraft): Promise<CourseDraft> {
    const pointer = await this.deps.published.readPointer(draft.id);
    const next: CourseDraft = {
      ...draft,
      expectedPublishedRevisionId: pointer.revisionId, // informational mirror only
      draftRevision: draft.draftRevision + 1,
      updatedAt: new Date().toISOString()
    };
    await this.deps.drafts.save(draft.id, next);
    return next;
  }

  async saveDraft(courseId: string, expectedDraftRevision: number, body: { title: string; description: string }): Promise<CourseDraft> {
    return this.deps.lock.withLock(courseId, async () => {
      const draft = await this.getDraft(courseId);
      if (draft.draftRevision !== expectedDraftRevision) throw new AuthoringError(409, "DRAFT_STALE");
      draft.title = body.title;
      draft.description = body.description;
      courseDraftSchema.parse(draft);
      return this.commitDraft(draft);
    });
  }

  async saveDraftStructure(courseId: string, expectedDraftRevision: number, modules: CourseDraft["modules"]): Promise<CourseDraft> {
    return this.deps.lock.withLock(courseId, async () => {
      const draft = await this.getDraft(courseId);
      if (draft.draftRevision !== expectedDraftRevision) throw new AuthoringError(409, "DRAFT_STALE");
      draft.modules = modules;
      courseDraftSchema.parse(draft);
      return this.commitDraft(draft);
    });
  }

  /** Resolve a catalog asset by id across ALL legacy courses (cross-course mount). */
  private async resolveAsset(assetId: string): Promise<ResolvedLegacyAsset | null> {
    const snapshot = await this.deps.catalog.scan();
    for (const course of snapshot.courses) {
      const owned =
        course.legacyAssets.some((asset) => asset.id === assetId) ||
        course.versions.some((version) => version.legacyAssets.some((asset) => asset.id === assetId));
      if (owned) {
        return this.deps.catalog.getLegacyAsset(course.id, assetId);
      }
    }
    return null;
  }

  async mountContent(courseId: string, lessonId: string, assetId: string, expectedDraftRevision: number): Promise<CourseDraft> {
    return this.deps.lock.withLock(courseId, async () => {
      const draft = await this.getDraft(courseId);
      if (draft.draftRevision !== expectedDraftRevision) throw new AuthoringError(409, "DRAFT_STALE");
      const lesson = this.findLesson(draft, lessonId);
      if (!lesson) throw new AuthoringError(404, "LESSON_NOT_FOUND");
      const asset = await this.resolveAsset(assetId);
      if (!asset) throw new AuthoringError(404, "ASSET_NOT_FOUND");
      const html = await readFile(asset.absolutePath, "utf8");
      await this.deps.drafts.writeLessonFile(courseId, lessonId, html);
      lesson.content = { type: "legacy-html", assetId, file: `lessons/${lessonId}.html` };
      return this.commitDraft(draft);
    });
  }

  async unmountContent(courseId: string, lessonId: string, expectedDraftRevision: number): Promise<CourseDraft> {
    return this.deps.lock.withLock(courseId, async () => {
      const draft = await this.getDraft(courseId);
      if (draft.draftRevision !== expectedDraftRevision) throw new AuthoringError(409, "DRAFT_STALE");
      const lesson = this.findLesson(draft, lessonId);
      if (!lesson) throw new AuthoringError(404, "LESSON_NOT_FOUND");
      lesson.content = null;
      await this.deps.drafts.removeLessonFile(courseId, lessonId);
      return this.commitDraft(draft);
    });
  }

  async rebase(courseId: string, expectedDraftRevision: number): Promise<CourseDraft> {
    return this.deps.lock.withLock(courseId, async () => {
      const draft = await this.getDraft(courseId);
      if (draft.draftRevision !== expectedDraftRevision) throw new AuthoringError(409, "DRAFT_STALE");
      const pointer = await this.deps.published.readPointer(courseId);
      if (pointer.revisionId !== null) {
        draft.baseContentRevisionId = pointer.revisionId; // no-op when never published
      }
      return this.commitDraft(draft);
    });
  }

  async readDraftLessonFile(courseId: string, lessonId: string): Promise<string | null> {
    return this.deps.drafts.readLessonFile(courseId, lessonId);
  }

  /** Test helper: write the current pointer directly (also used by Task 12 crash-point tests). */
  async writePointerForTest(courseId: string, revisionId: string, idempotency?: { key: string; requestHash: string }): Promise<void> {
    await this.deps.published.writePointer(courseId, { revisionId, idempotency: idempotency ?? null });
  }

  private findLesson(draft: CourseDraft, lessonId: string): CourseDraft["modules"][number]["lessons"][number] | null {
    for (const module of draft.modules) {
      const lesson = module.lessons.find((entry) => entry.id === lessonId);
      if (lesson) return lesson;
    }
    return null;
  }
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `cd apps/learning-studio && pnpm exec vitest run tests/authoring/authoring-service-draft.test.ts`
Expected: PASS (4 tests).

- [ ] **Step 5: Run typecheck**

Run: `cd apps/learning-studio && pnpm typecheck`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
cd /d/proj/learning_stack
git add apps/learning-studio/src/modules/authoring/authoring-service.ts apps/learning-studio/tests/authoring/authoring-service-draft.test.ts
git commit -m "feat(authoring): draft save, mount, unmount, and rebase"
```

---

## Task 10: Authoring service — validate + preview

**Files:**
- Modify: `src/modules/authoring/authoring-service.ts`
- Test: `tests/authoring/authoring-service-validate.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// tests/authoring/authoring-service-validate.test.ts
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { AuthoringService } from "../../src/modules/authoring/authoring-service.js";
import { CourseLock } from "../../src/modules/authoring/course-lock.js";
import { DraftStore } from "../../src/modules/authoring/draft-store.js";
import { EventLog } from "../../src/modules/authoring/event-log.js";
import { PublishedStore } from "../../src/modules/authoring/published-store.js";
import { createFakeCatalog } from "./fake-catalog.js";
import type { CourseSummary, ResolvedLegacyAsset } from "../../src/shared/api-contracts.js";
import type { CreateCourseInput } from "../../src/shared/authoring-contracts.js";

const tempRoots: string[] = [];
afterAll(async () => {
  await Promise.all(tempRoots.map((root) => rm(root, { recursive: true, force: true })));
});

async function makeService() {
  const root = await mkdtemp(join(tmpdir(), "authoring-svc-val-"));
  tempRoots.push(root);
  const assetPath = join(root, "legacy.html");
  await writeFile(assetPath, "<!doctype html><title>旧页</title>", "utf8");
  const courses: CourseSummary[] = [{
    id: "src-course",
    title: "旧课程",
    sourcePath: "src-course",
    status: "not-started",
    currentVersion: null,
    legacyAssets: [{ id: "legacy-1", kind: "lesson", label: "旧学习页" }],
    versions: [],
    warningCount: 0
  }];
  const assets = new Map<string, ResolvedLegacyAsset>([["src-course/legacy-1", { id: "legacy-1", courseId: "src-course", absolutePath: assetPath, contentType: "text/html; charset=utf-8" }]]);
  return new AuthoringService({
    catalog: createFakeCatalog({ courses, assets }),
    drafts: new DraftStore(join(root, "drafts")),
    published: new PublishedStore(join(root, "published")),
    events: new EventLog(join(root, "authoring", "events.jsonl")),
    lock: new CourseLock(),
    runtimeRoot: root
  });
}

describe("AuthoringService.validateDraft", () => {
  it("rejects a skeleton without content, then accepts it after mounting", async () => {
    const service = await makeService();
    const input: CreateCourseInput = {
      id: "c",
      title: "T",
      description: "",
      language: "zh-CN",
      layoutPreset: "workbook-two-column",
      modules: [{ id: "m1", title: "M", lessons: [{ id: "m1--l1", title: "L" }] }]
    };
    await service.createCourse(input, "k-create");

    let result = await service.validateDraft("c");
    expect(result.valid).toBe(false);
    expect(result.errors.some((error) => error.code === "NO_CONTENT")).toBe(true);

    await service.mountContent("c", "m1--l1", "legacy-1", 1);
    result = await service.validateDraft("c");
    expect(result.valid).toBe(true);
    expect(result.errors).toEqual([]);
  });

  it("rejects structured content as unsupported in Slice 4", async () => {
    const service = await makeService();
    const input: CreateCourseInput = {
      id: "c",
      title: "T",
      description: "",
      language: "zh-CN",
      layoutPreset: "workbook-two-column",
      modules: [{ id: "m1", title: "M", lessons: [{ id: "m1--l1", title: "L" }] }]
    };
    await service.createCourse(input, "k-create");
    // Structured content cannot arrive through the create payload (which has no
    // content field); it reaches a draft via the map editor's structure save,
    // which is exactly what Slice 4 validation must reject.
    await service.saveDraftStructure("c", 1, [
      { id: "m1", title: "M", lessons: [{ id: "m1--l1", title: "L", content: { type: "structured", file: "lessons/m1--l1.json" } }] }
    ]);
    const result = await service.validateDraft("c");
    expect(result.errors.some((error) => error.code === "STRUCTURED_UNSUPPORTED")).toBe(true);
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `cd apps/learning-studio && pnpm exec vitest run tests/authoring/authoring-service-validate.test.ts`
Expected: FAIL — method missing.

- [ ] **Step 3: Write the implementation (append to authoring-service.ts)**

Add import: `import { validateDraft } from "./draft-schema.js";`

```ts
  // ---- validation ----

  async validateDraft(courseId: string): Promise<{ valid: boolean; errors: Array<{ code: string; message: string }> }> {
    const draft = await this.getDraft(courseId);
    const errors = validateDraft(draft, (lessonId) => {
      const file = this.deps.drafts.readLessonFileSync(courseId, lessonId);
      return file !== null && file.trim() !== "";
    });
    return { valid: errors.length === 0, errors };
  }

  async previewLessonMeta(courseId: string, lessonId: string) {
    const draft = await this.getDraft(courseId);
    const lesson = this.findLesson(draft, lessonId);
    if (!lesson) return null;
    if (!lesson.content) return { id: lesson.id, title: lesson.title, goal: lesson.goal, renderer: "legacy-html", contentRef: { assetId: "" } };
    return {
      id: lesson.id,
      title: lesson.title,
      goal: lesson.goal,
      renderer: lesson.content.type,
      contentRef: { assetId: lesson.content.type === "legacy-html" ? lesson.content.assetId : lessonId }
    };
  }
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `cd apps/learning-studio && pnpm exec vitest run tests/authoring/authoring-service-validate.test.ts`
Expected: PASS (2 tests).

- [ ] **Step 5: Run typecheck + full suite**

Run: `cd apps/learning-studio && pnpm typecheck && pnpm test`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
cd /d/proj/learning_stack
git add apps/learning-studio/src/modules/authoring/authoring-service.ts apps/learning-studio/tests/authoring/authoring-service-validate.test.ts
git commit -m "feat(authoring): draft validation and lesson preview meta"
```

---

## Task 11: Authoring service — publish with dual baseline check, no-op for unchanged drafts, runtime-I/O closure + rollback

**Files:**
- Modify: `src/modules/authoring/authoring-service.ts` (publish / rollback / reconcileOne publish+rollback branches)
- Test: `tests/authoring/authoring-service-publish.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// tests/authoring/authoring-service-publish.test.ts
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { AuthoringService } from "../../src/modules/authoring/authoring-service.js";
import { CourseLock } from "../../src/modules/authoring/course-lock.js";
import { DraftStore } from "../../src/modules/authoring/draft-store.js";
import { EventLog } from "../../src/modules/authoring/event-log.js";
import { PublishedStore } from "../../src/modules/authoring/published-store.js";
import { createFakeCatalog } from "./fake-catalog.js";
import type { CourseSummary, ResolvedLegacyAsset } from "../../src/shared/api-contracts.js";
import type { CreateCourseInput } from "../../src/shared/authoring-contracts.js";

const tempRoots: string[] = [];
afterAll(async () => {
  await Promise.all(tempRoots.map((root) => rm(root, { recursive: true, force: true })));
});

/** Build a service over an EXISTING runtime tree (used to simulate a restart). */
async function makeServiceOver(runtimeRoot: string): Promise<AuthoringService> {
  const assetPath = join(runtimeRoot, "legacy.html");
  await writeFile(assetPath, "<!doctype html><title>旧页</title>", "utf8");
  const courses: CourseSummary[] = [{
    id: "src-course",
    title: "旧课程",
    sourcePath: "src-course",
    status: "not-started",
    currentVersion: null,
    legacyAssets: [{ id: "legacy-1", kind: "lesson", label: "旧学习页" }],
    versions: [],
    warningCount: 0
  }];
  const assets = new Map<string, ResolvedLegacyAsset>([["src-course/legacy-1", { id: "legacy-1", courseId: "src-course", absolutePath: assetPath, contentType: "text/html; charset=utf-8" }]]);
  return new AuthoringService({
    catalog: createFakeCatalog({ courses, assets }),
    drafts: new DraftStore(join(runtimeRoot, "drafts")),
    published: new PublishedStore(join(runtimeRoot, "published")),
    events: new EventLog(join(runtimeRoot, "authoring", "events.jsonl")),
    lock: new CourseLock(),
    runtimeRoot
  });
}

/**
 * A course ready to publish: draft exists (draftRevision 1) and one lesson is
 * mounted (draftRevision 2). Subsequent draft changes go through saveDraft so
 * each bump is unambiguous.
 */
async function makePublishedCourse(): Promise<{ service: AuthoringService; runtimeRoot: string }> {
  const runtimeRoot = await mkdtemp(join(tmpdir(), "authoring-svc-pub-"));
  tempRoots.push(runtimeRoot);
  const service = await makeServiceOver(runtimeRoot);
  const input: CreateCourseInput = {
    id: "c",
    title: "课程",
    description: "",
    language: "zh-CN",
    layoutPreset: "workbook-two-column",
    modules: [{ id: "m1", title: "M", lessons: [{ id: "m1--l1", title: "L" }] }]
  };
  await service.createCourse(input, "create-1");                    // draftRevision 1
  await service.mountContent("c", "m1--l1", "legacy-1", 1);          // draftRevision 2
  return { service, runtimeRoot };
}

async function bumpDraft(service: AuthoringService, from: number, title: string): Promise<void> {
  await service.saveDraft("c", from, { title, description: "" });
}

describe("AuthoringService.publish", () => {
  it("first publish succeeds when baseline, token, and pointer are all null", async () => {
    const { service } = await makePublishedCourse();
    const result = await service.publish("c", { draftRevision: 2, expectedPublishedRevisionId: null }, "publish-1");
    expect(result.revisionId).toBe("rev-1");
    expect(typeof result.publishedAt).toBe("string");

    const after = await service.getDraft("c");
    expect(after.baseContentRevisionId).toBe("rev-1");
    const dirs = await readdir(join(await service.publishedRootForTest(), "c"));
    expect(dirs).toContain("rev-1");
  });

  it("replays the same revision for the same idempotency key", async () => {
    const { service } = await makePublishedCourse();
    const first = await service.publish("c", { draftRevision: 2, expectedPublishedRevisionId: null }, "publish-replay");
    const second = await service.publish("c", { draftRevision: 2, expectedPublishedRevisionId: null }, "publish-replay");
    expect(second).toEqual(first);
  });

  it("rejects a stale draft revision with DRAFT_STALE", async () => {
    const { service } = await makePublishedCourse();
    await expect(service.publish("c", { draftRevision: 0, expectedPublishedRevisionId: null }, "publish-stale")).rejects.toMatchObject({ status: 409, code: "DRAFT_STALE" });
  });

  it("publishing an unchanged draft returns the current revision without creating a new one (spec §9.1)", async () => {
    const { service, runtimeRoot } = await makePublishedCourse();
    await service.publish("c", { draftRevision: 2, expectedPublishedRevisionId: null }, "publish-1"); // rev-1

    // Same draft, NEW key → existing revision returned, no rev-2.
    const again = await service.publish("c", { draftRevision: 2, expectedPublishedRevisionId: "rev-1" }, "publish-1b");
    expect(again.revisionId).toBe("rev-1");

    const dirs = await readdir(join(runtimeRoot, "published", "c"));
    expect(dirs.filter((name) => /^rev-\d+$/.test(name))).toEqual(["rev-1"]);
  });

  it("no-op publish is durable: restart replay works and a different body on the same key returns 409", async () => {
    const { service, runtimeRoot } = await makePublishedCourse();
    await service.publish("c", { draftRevision: 2, expectedPublishedRevisionId: null }, "publish-1"); // rev-1

    // Same draft, NEW key → no-op returns rev-1, creates no rev-2, and records
    // a shared-id started→completed event under publish-1b.
    const noop = await service.publish("c", { draftRevision: 2, expectedPublishedRevisionId: "rev-1" }, "publish-1b");
    expect(noop.revisionId).toBe("rev-1");

    // Restart: a brand-new service over the same runtime tree.
    const restarted = await makeServiceOver(runtimeRoot);

    // Same key + same body replays the completed event (rev-1 back, no error).
    const replay = await restarted.publish("c", { draftRevision: 2, expectedPublishedRevisionId: "rev-1" }, "publish-1b");
    expect(replay.revisionId).toBe("rev-1");

    // Same key + DIFFERENT body → the durable record is detected: 409 reuse.
    await expect(
      restarted.publish("c", { draftRevision: 2, expectedPublishedRevisionId: null }, "publish-1b")
    ).rejects.toMatchObject({ status: 409, code: "IDEMPOTENCY_KEY_REUSED" });

    const dirs = await readdir(join(runtimeRoot, "published", "c"));
    expect(dirs.filter((name) => /^rev-\d+$/.test(name))).toEqual(["rev-1"]);
  });

  it("rejects a stale concurrency token even when the draft is unchanged (the §9.1 no-op must not bypass §6.3 checks)", async () => {
    const { service } = await makePublishedCourse();
    await service.publish("c", { draftRevision: 2, expectedPublishedRevisionId: null }, "publish-1"); // rev-1

    // Same draft, but the caller's token points at a revision that is no longer
    // current. The no-op short circuit must NOT mask the mismatch: the §6.3
    // step-3 token + baseline checks run BEFORE the §9.1 unchanged-draft path.
    await expect(
      service.publish("c", { draftRevision: 2, expectedPublishedRevisionId: "rev-9" }, "publish-stale-token")
    ).rejects.toMatchObject({ status: 409, code: "PUBLISHED_CHANGED" });
  });

  it("rejects a stale concurrency token with PUBLISHED_CHANGED once the pointer moved AND the draft changed", async () => {
    const { service } = await makePublishedCourse();
    await service.publish("c", { draftRevision: 2, expectedPublishedRevisionId: null }, "publish-1"); // rev-1
    await bumpDraft(service, 2, "标题 2");                                                            // draftRevision 3
    await service.publish("c", { draftRevision: 3, expectedPublishedRevisionId: "rev-1" }, "publish-2"); // rev-2
    await bumpDraft(service, 3, "标题 3");                                                            // draftRevision 4
    await expect(
      service.publish("c", { draftRevision: 4, expectedPublishedRevisionId: "rev-1" }, "publish-3")
    ).rejects.toMatchObject({ status: 409, code: "PUBLISHED_CHANGED" });
  });

  it("rejects publishing after a rollback with BASELINE_CHANGED, then succeeds after rebase", async () => {
    const { service } = await makePublishedCourse();
    await service.publish("c", { draftRevision: 2, expectedPublishedRevisionId: null }, "publish-1"); // rev-1
    await bumpDraft(service, 2, "标题 2");                                                            // draftRevision 3
    await service.publish("c", { draftRevision: 3, expectedPublishedRevisionId: "rev-1" }, "publish-2"); // rev-2
    await service.rollback("c", { fromRevisionId: "rev-2" }, "rollback-1");                          // pointer -> rev-1
    expect((await service.getDraft("c")).baseContentRevisionId).toBe("rev-2");                        // unchanged by rollback

    await expect(
      service.publish("c", { draftRevision: 3, expectedPublishedRevisionId: "rev-1" }, "publish-3")
    ).rejects.toMatchObject({ status: 409, code: "BASELINE_CHANGED" });

    const rebased = await service.rebase("c", 3);                                                     // draftRevision 4, base rev-1
    const result = await service.publish("c", { draftRevision: rebased.draftRevision, expectedPublishedRevisionId: "rev-1" }, "publish-4");
    expect(result.revisionId).toBe("rev-3");                                                          // rev-2 still kept
    const dirs = await readdir(join(await service.publishedRootForTest(), "c"));
    expect(dirs).toContain("rev-2");
  });

  it("rollback moves the pointer backward and keeps old revisions", async () => {
    const { service } = await makePublishedCourse();
    await service.publish("c", { draftRevision: 2, expectedPublishedRevisionId: null }, "publish-1");
    await bumpDraft(service, 2, "标题 2");
    await service.publish("c", { draftRevision: 3, expectedPublishedRevisionId: "rev-1" }, "publish-2");
    const result = await service.rollback("c", { fromRevisionId: "rev-2" }, "rollback-1");
    expect(result.revisionId).toBe("rev-1");
    const dirs = await readdir(join(await service.publishedRootForTest(), "c"));
    expect(dirs).toContain("rev-1");
    expect(dirs).toContain("rev-2");
    expect(dirs.some((name) => name.startsWith(".publishing-"))).toBe(false);
  });

  it("rejects rollback when fromRevisionId does not match the pointer", async () => {
    const { service } = await makePublishedCourse();
    await service.publish("c", { draftRevision: 2, expectedPublishedRevisionId: null }, "publish-1");
    await expect(service.rollback("c", { fromRevisionId: "rev-9" }, "rollback-x")).rejects.toMatchObject({ status: 409, code: "PUBLISHED_CHANGED" });
  });
});
```

> The test uses a test-only accessor `publishedRootForTest(): Promise<string>` returning `<runtimeRoot>/published`.

- [ ] **Step 2: Run the test to verify it fails**

Run: `cd apps/learning-studio && pnpm exec vitest run tests/authoring/authoring-service-publish.test.ts`
Expected: FAIL — method missing.

- [ ] **Step 3: Write the implementation (append to authoring-service.ts)**

Add imports: `import { writePublishedRevision } from "./publish-writer.js";`, `import { revisionNumber } from "./published-store.js";`, `import type { PublishResult } from "../../shared/authoring-contracts.js";`, and add `mkdir`, `rename`, `rm` to the existing `node:fs/promises` import (required by the orphan-quarantine helper below).

```ts
  // ---- publish ----

  async publish(courseId: string, input: { draftRevision: number; expectedPublishedRevisionId: string | null }, idempotencyKey: string): Promise<PublishResult> {
    const requestHash = hashRequest({ courseId, action: "publish", body: input });
    return this.deps.lock.withLock(courseId, async () => {
      const outcome = await this.replayGate(idempotencyKey, requestHash);
      if (outcome) {
        return outcome.result as PublishResult; // completed publish: replay its revision
      }

      const draft = await this.getDraft(courseId);
      if (draft.draftRevision !== input.draftRevision) throw new AuthoringError(409, "DRAFT_STALE");

      const pointer = await this.deps.published.readPointer(courseId);
      const currentManifest = pointer.revisionId !== null
        ? await this.deps.published.readManifest(courseId, pointer.revisionId)
        : null;

      // Spec §6.3 step 3: dual baseline check runs BEFORE the §9.1 no-op short
      // circuit, so a stale concurrency token or a forked baseline can never be
      // silently accepted just because the draft happens to be unchanged.
      if (input.expectedPublishedRevisionId !== pointer.revisionId) {
        throw new AuthoringError(409, "PUBLISHED_CHANGED");
      }
      if (draft.baseContentRevisionId !== pointer.revisionId) {
        throw new AuthoringError(409, "BASELINE_CHANGED");
      }

      // Spec §9.1: only now — token and baseline verified — may an unchanged
      // draft short-circuit to the current revision. It MUST still emit a
      // shared-id started→completed record under the request key, so the key
      // survives a restart (durable replay) and a later reuse with a different
      // body returns 409 instead of being silently accepted.
      if (currentManifest !== null && currentManifest.draftRevision === draft.draftRevision) {
        const result: PublishResult = {
          revisionId: pointer.revisionId!,
          publishedAt: currentManifest.publishedAt
        };
        const started = await this.deps.events.appendStarted({ key: idempotencyKey, courseId, action: "publish", requestHash });
        try {
          await this.deps.events.appendTerminal(started, "completed", result);
          return result;
        } catch (error) {
          // No durable mutation happened; if the terminal write itself failed,
          // close the started event (reconcileOne marks it aborted because the
          // pointer's idempotency cannot match a fresh key) and surface.
          await this.reconcileOne(started).catch(() => {});
          throw error;
        }
      }

      const validation = await this.validateDraft(courseId);
      if (!validation.valid) {
        throw new AuthoringError(400, "INVALID_DRAFT", validation.errors.map((error) => error.message).join("; "));
      }
      // Read + validate the lesson snapshots BEFORE the started event so a bad
      // package can never leave a dangling started event.
      const files = await this.collectLessonFiles(draft);

      const revisions = await this.deps.published.listRevisions(courseId);
      const maxNumber = revisions.reduce((max, rev) => Math.max(max, Number(rev.replace("rev-", ""))), 0);
      const revisionId = `rev-${maxNumber + 1}`;
      const publishedAt = new Date().toISOString();
      const idempotency = { key: idempotencyKey, requestHash };

      const started = await this.deps.events.appendStarted({ key: idempotencyKey, courseId, action: "publish", requestHash });
      try {
        await writePublishedRevision({
          publishedRoot: join(this.deps.runtimeRoot, "published"),
          courseId,
          revisionId,
          draft,
          files,
          idempotency,
          publishedAt
        });
        await this.deps.published.writePointer(courseId, { revisionId, idempotency });
        const updated: CourseDraft = {
          ...draft,
          baseContentRevisionId: revisionId,
          expectedPublishedRevisionId: revisionId,
          updatedAt: new Date().toISOString()
        };
        await this.deps.drafts.save(courseId, updated);
        const result: PublishResult = { revisionId, publishedAt };
        await this.deps.events.appendTerminal(started, "completed", result);
        return result;
      } catch (error) {
        // Spec §6.2 runtime-I/O closure: a mid-flight write error leaves the
        // outcome uncertain, so decide it from durable state NOW — committed if
        // current.json carries our idempotency (reconcileOne completes AND
        // repairs the draft baseline), otherwise aborted (reconcileOne also
        // quarantines any revision package we already wrote). reconcileOne is
        // best-effort here. Then report the DURABLE truth: a committed publish
        // returns its persistent result instead of surfacing the transient
        // write error as a false 5xx; only an aborted or still-open terminal
        // rethrows the original error.
        await this.reconcileOne(started).catch(() => {});
        const terminal = await this.deps.events.latestTerminal(idempotencyKey);
        if (terminal !== null && terminal.phase === "completed") {
          return terminal.result as PublishResult; // durable success
        }
        throw error;
      }
    });
  }

  private async collectLessonFiles(draft: CourseDraft): Promise<Map<string, Buffer>> {
    const files = new Map<string, Buffer>();
    for (const module of draft.modules) {
      for (const lesson of module.lessons) {
        if (lesson.content?.type === "legacy-html") {
          const html = await this.deps.drafts.readLessonFile(draft.id, lesson.id);
          if (html === null || html.trim() === "") {
            throw new AuthoringError(400, "INVALID_DRAFT", `lesson "${lesson.id}" content file missing or empty`);
          }
          files.set(`lessons/${lesson.id}.html`, Buffer.from(html, "utf8"));
        }
      }
    }
    return files;
  }

  /**
   * Move an orphan revision package out of the live published tree. Called by
   * reconcileOne the moment an aborted publish is detected — so the orphan is
   * quarantined immediately, not only at the next startup — and reused by
   * startupRecovery's step-3 sweep for orphans without an open started event.
   */
  private async quarantineRevision(courseId: string, revisionId: string): Promise<void> {
    const publishedRoot = join(this.deps.runtimeRoot, "published");
    const quarantineRoot = join(this.deps.runtimeRoot, "quarantine");
    await mkdir(quarantineRoot, { recursive: true });
    const source = join(publishedRoot, courseId, revisionId);
    const dest = join(quarantineRoot, `${courseId}-${revisionId}`);
    await rm(dest, { recursive: true, force: true });
    await rename(source, dest);
  }

  // ---- rollback ----

  async rollback(courseId: string, input: { fromRevisionId: string }, idempotencyKey: string): Promise<{ revisionId: string }> {
    const requestHash = hashRequest({ courseId, action: "rollback", body: input });
    return this.deps.lock.withLock(courseId, async () => {
      const outcome = await this.replayGate(idempotencyKey, requestHash);
      if (outcome) {
        return outcome.result as { revisionId: string };
      }

      const pointer = await this.deps.published.readPointer(courseId);
      if (!pointer.revisionId) throw new AuthoringError(404, "REVISION_NOT_FOUND");
      if (input.fromRevisionId !== pointer.revisionId) throw new AuthoringError(409, "PUBLISHED_CHANGED");

      const revisions = await this.deps.published.listRevisions(courseId);
      const fromNumber = revisionNumber(input.fromRevisionId);
      const lower = revisions.filter((rev) => revisionNumber(rev) < fromNumber);
      const previous = lower[lower.length - 1]; // nearest older revision (list is ascending)
      if (!previous) throw new AuthoringError(404, "REVISION_NOT_FOUND");

      const started = await this.deps.events.appendStarted({ key: idempotencyKey, courseId, action: "rollback", requestHash });
      try {
        await this.deps.published.writePointer(courseId, { revisionId: previous, idempotency: { key: idempotencyKey, requestHash } });
        const result = { revisionId: previous };
        await this.deps.events.appendTerminal(started, "completed", result);
        return result;
      } catch (error) {
        await this.reconcileOne(started).catch(() => {}); // same §6.2 closure as publish
        // A committed rollback (pointer already under our idempotency) returns
        // its durable result; only an aborted or still-open terminal rethrows.
        const terminal = await this.deps.events.latestTerminal(idempotencyKey);
        if (terminal !== null && terminal.phase === "completed") {
          return terminal.result as { revisionId: string }; // durable success
        }
        throw error;
      }
    });
  }

  async publishedRootForTest(): Promise<string> {
    return join(this.deps.runtimeRoot, "published");
  }
```

Then **replace** the Task 8 create-only `reconcileOne` with the three-branch version (create + publish + rollback):

```ts
  /**
   * Reconcile a started event from durable state (spec §6.5 step 2). Terminal
   * events are appended under the started event's id. This runs from three
   * places: a runtime catch (best-effort, §6.2), a same-key retry's replayGate,
   * and startupRecovery.
   */
  protected async reconcileOne(event: IdempotencyEvent): Promise<void> {
    if (event.phase !== "started") return;
    const { key, courseId, action, requestHash } = event;

    if (action === "create") {
      const draft = await this.deps.drafts.get(courseId);
      const committed =
        draft !== null &&
        draft.createdByIdempotency.key === key &&
        draft.createdByIdempotency.requestHash === requestHash;
      await this.deps.events.appendTerminal(
        event,
        committed ? "completed" : "aborted",
        committed ? { draftRevision: draft.draftRevision } : undefined
      );
      return;
    }

    if (action === "publish") {
      const pointer = await this.deps.published.readPointer(courseId);
      const committed =
        pointer.revisionId !== null &&
        pointer.idempotency !== null &&
        pointer.idempotency.key === key &&
        pointer.idempotency.requestHash === requestHash;
      if (committed) {
        // Crash point ⑤ (§6.3 step 8): the pointer is committed but the draft
        // baseline metadata may never have been saved. Repair it BEFORE closing
        // the started event, so a repair failure leaves the event open and a
        // later pass (startupRecovery or a same-key retry) retries the repair.
        const draft = await this.deps.drafts.get(courseId);
        if (draft && draft.baseContentRevisionId !== pointer.revisionId) {
          draft.baseContentRevisionId = pointer.revisionId;
          draft.updatedAt = new Date().toISOString();
          await this.deps.drafts.save(courseId, draft);
        }
        const manifest = await this.deps.published.readManifest(courseId, pointer.revisionId);
        await this.deps.events.appendTerminal(event, "completed", {
          revisionId: pointer.revisionId,
          publishedAt: manifest?.publishedAt ?? ""
        });
      } else {
        // Crash point ① (§9.2): not committed — the pointer never carried our
        // idempotency. Quarantine any orphan revision package we wrote BEFORE
        // closing the started event, so an orphan can never survive with its
        // event already closed. Quarantine/listing errors therefore PROPAGATE,
        // leaving the event OPEN for a later pass (startupRecovery or a same-key
        // retry) to retry the move; only after every matching orphan is safely
        // quarantined is aborted appended. Each listRevisions is a fresh read,
        // so a revision already moved earlier in the loop simply vanishes from
        // the next read — no double-move.
        const revisions = await this.deps.published.listRevisions(courseId);
        for (const rev of revisions) {
          if (rev === pointer.revisionId) continue;
          const manifest = await this.deps.published.readManifest(courseId, rev);
          if (manifest === null) continue;
          if (manifest.idempotency.key === key && manifest.idempotency.requestHash === requestHash) {
            await this.quarantineRevision(courseId, rev);
          }
        }
        await this.deps.events.appendTerminal(event, "aborted");
      }
      return;
    }

    if (action === "rollback") {
      const pointer = await this.deps.published.readPointer(courseId);
      const committed =
        pointer.idempotency !== null &&
        pointer.idempotency.key === key &&
        pointer.idempotency.requestHash === requestHash;
      await this.deps.events.appendTerminal(
        event,
        committed ? "completed" : "aborted",
        committed ? { revisionId: pointer.revisionId } : undefined
      );
    }
  }
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `cd apps/learning-studio && pnpm exec vitest run tests/authoring/authoring-service-publish.test.ts`
Expected: PASS (10 tests).

- [ ] **Step 5: Run typecheck + full suite**

Run: `cd apps/learning-studio && pnpm typecheck && pnpm test`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
cd /d/proj/learning_stack
git add apps/learning-studio/src/modules/authoring/authoring-service.ts apps/learning-studio/tests/authoring/authoring-service-publish.test.ts
git commit -m "feat(authoring): publish with dual baseline check, no-op replay, and rollback"
```

---

## Task 12: Authoring service — startup recovery + crash-point fault injection + summarize + integrity

**Files:**
- Modify: `src/modules/authoring/authoring-service.ts` (startupRecovery / summarize / integrity / export / reads)
- Test: `tests/authoring/authoring-service-recovery.test.ts` (rewrite)
- Test: `tests/authoring/authoring-service-crashpoints.test.ts` (NEW — the five §9.2 crash-points, each hand-built post-crash durable state)
- Test: `tests/authoring/authoring-service-runtime-faults.test.ts` (NEW — I/O faults injected into real publish/create/rollback calls)

> `reconcileOne` already handles all three actions (create from Task 8; publish + rollback from Task 11). This task adds `startupRecovery`, which drives it, plus summary/integrity/export reads. Three test files prove the closure: the rewrite exercises recovery + summarize on hand-built states; the crash-points file hand-builds each §9.2 post-crash state and runs `startupRecovery`; the runtime-faults file injects real I/O failures into live create/publish/rollback calls so the runtime catch → reconcileOne closure is proven, not just the startup path.

- [ ] **Step 1: Write the failing tests**

```ts
// tests/authoring/authoring-service-recovery.test.ts
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { AuthoringService, hashRequest } from "../../src/modules/authoring/authoring-service.js";
import { CourseLock } from "../../src/modules/authoring/course-lock.js";
import { DraftStore } from "../../src/modules/authoring/draft-store.js";
import { EventLog } from "../../src/modules/authoring/event-log.js";
import { PublishedStore } from "../../src/modules/authoring/published-store.js";
import { writePublishedRevision } from "../../src/modules/authoring/publish-writer.js";
import { createFakeCatalog } from "./fake-catalog.js";
import type { CourseDraft, CreateCourseInput } from "../../src/shared/authoring-contracts.js";

const tempRoots: string[] = [];
afterAll(async () => {
  await Promise.all(tempRoots.map((root) => rm(root, { recursive: true, force: true })));
});

async function makeService() {
  const root = await mkdtemp(join(tmpdir(), "authoring-svc-rec-"));
  tempRoots.push(root);
  const service = new AuthoringService({
    catalog: createFakeCatalog(),
    drafts: new DraftStore(join(root, "drafts")),
    published: new PublishedStore(join(root, "published")),
    events: new EventLog(join(root, "authoring", "events.jsonl")),
    lock: new CourseLock(),
    runtimeRoot: root
  });
  return { service, root };
}

const INPUT: CreateCourseInput = {
  id: "c",
  title: "课程",
  description: "",
  language: "zh-CN",
  layoutPreset: "workbook-two-column",
  modules: [{ id: "m1", title: "M", lessons: [{ id: "m1--l1", title: "L" }] }]
};

describe("AuthoringService recovery and summary", () => {
  it("aborts a create whose draft was never written (latestTerminal exposes the aborted phase)", async () => {
    const { service, root } = await makeService();
    const events = new EventLog(join(root, "authoring", "events.jsonl"));
    const hash = hashRequest({ courseId: "c", action: "create", body: INPUT });
    await events.appendStarted({ key: "create-crash", courseId: "c", action: "create", requestHash: hash });

    await service.startupRecovery();

    const terminal = await events.latestTerminal("create-crash");
    expect(terminal?.phase).toBe("aborted");
    // Same key + same body may now retry (never treated as completed replay).
    await expect(service.createCourse(INPUT, "create-crash")).resolves.toMatchObject({ id: "c" });
  });

  it("quarantines an orphan revision that never completed", async () => {
    const { service, root } = await makeService();
    const strayDraft: CourseDraft = {
      id: "c",
      title: "T",
      description: "",
      language: "zh-CN",
      layoutPreset: "workbook-two-column",
      modules: [],
      draftRevision: 1,
      createdByIdempotency: { key: "create-1", requestHash: "h" },
      baseContentRevisionId: null,
      expectedPublishedRevisionId: null,
      updatedAt: "2026-09-02T00:00:00.000Z"
    };
    await writePublishedRevision({
      publishedRoot: join(root, "published"),
      courseId: "c",
      revisionId: "rev-9",
      draft: strayDraft,
      files: new Map(),
      idempotency: { key: "never-completed", requestHash: "h" },
      publishedAt: "2026-09-02T00:00:00.000Z"
    });

    await service.startupRecovery();

    const quarantine = await readdir(join(root, "quarantine"));
    expect(quarantine).toContain("c-rev-9");
    expect(await readdir(join(root, "published", "c"))).not.toContain("rev-9");
  });

  it("summarize merges authored rows with hasUnpublishedChanges", async () => {
    const { service } = await makeService();
    await service.createCourse(INPUT, "create-1");
    const rows = await service.summarize();
    expect(rows.some((row) => row.id === "c" && row.kind === "authored" && row.hasUnpublishedChanges === true)).toBe(true);
  });
});
```

```ts
// tests/authoring/authoring-service-crashpoints.test.ts
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { AuthoringService, hashRequest } from "../../src/modules/authoring/authoring-service.js";
import { CourseLock } from "../../src/modules/authoring/course-lock.js";
import { DraftStore } from "../../src/modules/authoring/draft-store.js";
import { EventLog } from "../../src/modules/authoring/event-log.js";
import { PublishedStore } from "../../src/modules/authoring/published-store.js";
import { writePublishedRevision } from "../../src/modules/authoring/publish-writer.js";
import { createFakeCatalog } from "./fake-catalog.js";
import type { CourseDraft, CreateCourseInput } from "../../src/shared/authoring-contracts.js";

const tempRoots: string[] = [];
afterAll(async () => {
  await Promise.all(tempRoots.map((root) => rm(root, { recursive: true, force: true })));
});

/**
 * Each test hand-builds the durable state left by a crash at one of the five
 * §9.2 fault-injection points, then runs startupRecovery and asserts the
 * correct terminal outcome (completed / aborted), quarantine behavior, and that
 * the same key retries replay the original result instead of conflicting.
 */
async function makeHarness() {
  const runtimeRoot = await mkdtemp(join(tmpdir(), "authoring-crash-"));
  tempRoots.push(runtimeRoot);
  const service = new AuthoringService({
    catalog: createFakeCatalog(),
    drafts: new DraftStore(join(runtimeRoot, "drafts")),
    published: new PublishedStore(join(runtimeRoot, "published")),
    events: new EventLog(join(runtimeRoot, "authoring", "events.jsonl")),
    lock: new CourseLock(),
    runtimeRoot
  });
  return { service, runtimeRoot, events: new EventLog(join(runtimeRoot, "authoring", "events.jsonl")) };
}

const INPUT: CreateCourseInput = {
  id: "c",
  title: "课程",
  description: "",
  language: "zh-CN",
  layoutPreset: "workbook-two-column",
  modules: []
};

function synthDraft(overrides: Partial<CourseDraft> = {}): CourseDraft {
  return {
    id: "c",
    title: "课程",
    description: "",
    language: "zh-CN",
    layoutPreset: "workbook-two-column",
    modules: [],
    draftRevision: 1,
    createdByIdempotency: { key: "create-1", requestHash: "create-h" },
    baseContentRevisionId: null,
    expectedPublishedRevisionId: null,
    updatedAt: "2026-09-02T00:00:00.000Z",
    ...overrides
  };
}

describe("Slice 4 crash-point fault injection (§9.2)", () => {
  it("① revision written before the pointer → publish aborted + rev-N quarantined", async () => {
    const { service, runtimeRoot, events } = await makeHarness();
    const key = "pub-crash-1";
    const hash = hashRequest({ courseId: "c", action: "publish", body: { draftRevision: 1, expectedPublishedRevisionId: null } });
    await events.appendStarted({ key, courseId: "c", action: "publish", requestHash: hash });
    await writePublishedRevision({
      publishedRoot: join(runtimeRoot, "published"),
      courseId: "c",
      revisionId: "rev-1",
      draft: synthDraft(),
      files: new Map(),
      idempotency: { key, requestHash: hash },
      publishedAt: "2026-09-02T00:00:00.000Z"
    });
    // pointer intentionally NOT written (crash between §6.3 step 6 and step 7)

    await service.startupRecovery();

    expect((await events.latestTerminal(key))?.phase).toBe("aborted");
    expect(await readdir(join(runtimeRoot, "published", "c"))).not.toContain("rev-1");
    expect(await readdir(join(runtimeRoot, "quarantine"))).toContain("c-rev-1");
  });

  it("② pointer updated, completed event not written, baseline already saved → completed, nothing quarantined", async () => {
    const { service, runtimeRoot, events } = await makeHarness();
    const drafts = new DraftStore(join(runtimeRoot, "drafts"));
    const draft = synthDraft();
    await drafts.create("c", draft);
    const key = "pub-crash-2";
    const hash = hashRequest({ courseId: "c", action: "publish", body: { draftRevision: 1, expectedPublishedRevisionId: null } });
    await events.appendStarted({ key, courseId: "c", action: "publish", requestHash: hash });
    await writePublishedRevision({
      publishedRoot: join(runtimeRoot, "published"),
      courseId: "c",
      revisionId: "rev-1",
      draft,
      files: new Map(),
      idempotency: { key, requestHash: hash },
      publishedAt: "2026-09-02T00:00:00.000Z"
    });
    await service.writePointerForTest("c", "rev-1", { key, requestHash: hash });
    // baseline already saved before the crash (publish §6.3 step 8 finished)
    await drafts.save("c", { ...draft, baseContentRevisionId: "rev-1" });

    await service.startupRecovery();

    expect((await events.latestTerminal(key))?.phase).toBe("completed");
    expect((await service.getDraft("c")).baseContentRevisionId).toBe("rev-1");
    expect(await readdir(join(runtimeRoot, "published", "c"))).toContain("rev-1");
    expect(await readdir(join(runtimeRoot, "quarantine")).catch(() => [])).toHaveLength(0);
  });

  it("③ rollback pointer moved, completed event not written → completed, old revisions preserved", async () => {
    const { service, runtimeRoot, events } = await makeHarness();
    const draft = synthDraft();
    // Two legitimate prior publishes (rev-1, rev-2), each with a completed event.
    const published: Array<[string, string]> = [["rev-1", "prev-1"], ["rev-2", "prev-2"]];
    for (const [rev, key] of published) {
      const hash = `hash-${rev}`;
      const started = await events.appendStarted({ key, courseId: "c", action: "publish", requestHash: hash });
      await writePublishedRevision({
        publishedRoot: join(runtimeRoot, "published"),
        courseId: "c",
        revisionId: rev,
        draft,
        files: new Map(),
        idempotency: { key, requestHash: hash },
        publishedAt: "2026-09-02T00:00:00.000Z"
      });
      await events.appendTerminal(started, "completed", { revisionId: rev, publishedAt: "" });
      await service.writePointerForTest("c", rev, { key, requestHash: hash });
    }
    // Crash point ③: rollback pointer already moved to rev-1, completed not written.
    const rbKey = "rollback-crash";
    const rbHash = hashRequest({ courseId: "c", action: "rollback", body: { fromRevisionId: "rev-2" } });
    await events.appendStarted({ key: rbKey, courseId: "c", action: "rollback", requestHash: rbHash });
    await service.writePointerForTest("c", "rev-1", { key: rbKey, requestHash: rbHash });

    await service.startupRecovery();

    const terminal = await events.latestTerminal(rbKey);
    expect(terminal?.phase).toBe("completed");
    expect(terminal?.result).toEqual({ revisionId: "rev-1" });
    const dirs = await readdir(join(runtimeRoot, "published", "c"));
    expect(dirs).toEqual(expect.arrayContaining(["rev-1", "rev-2"]));
    expect(await readdir(join(runtimeRoot, "quarantine")).catch(() => [])).toHaveLength(0);
  });

  it("④ create draft written, completed event not written → completed; same key retry replays the draft", async () => {
    const { service, runtimeRoot, events } = await makeHarness();
    const drafts = new DraftStore(join(runtimeRoot, "drafts"));
    const hash = hashRequest({ courseId: "c", action: "create", body: INPUT });
    await events.appendStarted({ key: "create-crash", courseId: "c", action: "create", requestHash: hash });
    await drafts.create("c", synthDraft({ createdByIdempotency: { key: "create-crash", requestHash: hash } }));

    await service.startupRecovery();

    expect((await events.latestTerminal("create-crash"))?.phase).toBe("completed");
    // Same key retry returns the original draft — never 409 COURSE_ID_TAKEN.
    const replay = await service.createCourse(INPUT, "create-crash");
    expect(replay.id).toBe("c");
  });

  it("⑤ pointer updated, draft baseline not saved → completed + baseline repaired", async () => {
    const { service, runtimeRoot, events } = await makeHarness();
    const drafts = new DraftStore(join(runtimeRoot, "drafts"));
    const draft = synthDraft(); // baseContentRevisionId stays null (metadata never written)
    await drafts.create("c", draft);
    const key = "pub-crash-5";
    const hash = hashRequest({ courseId: "c", action: "publish", body: { draftRevision: 1, expectedPublishedRevisionId: null } });
    await events.appendStarted({ key, courseId: "c", action: "publish", requestHash: hash });
    await writePublishedRevision({
      publishedRoot: join(runtimeRoot, "published"),
      courseId: "c",
      revisionId: "rev-1",
      draft,
      files: new Map(),
      idempotency: { key, requestHash: hash },
      publishedAt: "2026-09-02T00:00:00.000Z"
    });
    await service.writePointerForTest("c", "rev-1", { key, requestHash: hash });

    await service.startupRecovery();

    expect((await events.latestTerminal(key))?.phase).toBe("completed");
    expect((await service.getDraft("c")).baseContentRevisionId).toBe("rev-1"); // repaired by reconcileOne
    expect(await readdir(join(runtimeRoot, "quarantine")).catch(() => [])).toHaveLength(0);
  });
});
```

```ts
// tests/authoring/authoring-service-runtime-faults.test.ts
// Spec §6.2 runtime-I/O closure. Unlike the crash-point tests above (which
// hand-build a post-crash durable state and then run startupRecovery), these
// inject real I/O failures at individual store calls DURING real
// create/publish/rollback calls via vi.spyOn on the actual store instances.
// They prove the runtime catch closure closes each started event immediately
// (reconcileOne), quarantines an orphan the moment an aborted publish is
// detected, and leaves the event open when the reconcile repair itself fails so
// a later startupRecovery pass can retry it.
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";
import { AuthoringService } from "../../src/modules/authoring/authoring-service.js";
import { CourseLock } from "../../src/modules/authoring/course-lock.js";
import { DraftStore } from "../../src/modules/authoring/draft-store.js";
import { EventLog } from "../../src/modules/authoring/event-log.js";
import { PublishedStore } from "../../src/modules/authoring/published-store.js";
import { createFakeCatalog } from "./fake-catalog.js";
import type { CourseSummary, ResolvedLegacyAsset } from "../../src/shared/api-contracts.js";
import type { CreateCourseInput } from "../../src/shared/authoring-contracts.js";

const tempRoots: string[] = [];
afterAll(async () => {
  await Promise.all(tempRoots.map((root) => rm(root, { recursive: true, force: true })));
});

async function makeHarness() {
  const runtimeRoot = await mkdtemp(join(tmpdir(), "authoring-fault-"));
  tempRoots.push(runtimeRoot);
  // The tree carries one legacy asset course so real mountContent/publish calls
  // have content to copy into the revision package.
  const assetPath = join(runtimeRoot, "legacy.html");
  await writeFile(assetPath, "<!doctype html><title>旧页</title>", "utf8");
  const courses: CourseSummary[] = [{
    id: "src-course",
    title: "旧课程",
    sourcePath: "src-course",
    status: "not-started",
    currentVersion: null,
    legacyAssets: [{ id: "legacy-1", kind: "lesson", label: "旧学习页" }],
    versions: [],
    warningCount: 0
  }];
  const assets = new Map<string, ResolvedLegacyAsset>([["src-course/legacy-1", { id: "legacy-1", courseId: "src-course", absolutePath: assetPath, contentType: "text/html; charset=utf-8" }]]);
  const drafts = new DraftStore(join(runtimeRoot, "drafts"));
  const published = new PublishedStore(join(runtimeRoot, "published"));
  const events = new EventLog(join(runtimeRoot, "authoring", "events.jsonl"));
  const service = new AuthoringService({
    catalog: createFakeCatalog({ courses, assets }),
    drafts,
    published,
    events,
    lock: new CourseLock(),
    runtimeRoot
  });
  return { service, runtimeRoot, drafts, published, events };
}

const INPUT: CreateCourseInput = {
  id: "c",
  title: "课程",
  description: "",
  language: "zh-CN",
  layoutPreset: "workbook-two-column",
  modules: [{ id: "m1", title: "M", lessons: [{ id: "m1--l1", title: "L" }] }]
};

/** Bring a course to draftRevision 2 with one mounted lesson so publish can run. */
async function publishable(h: Awaited<ReturnType<typeof makeHarness>>): Promise<void> {
  await h.service.createCourse(INPUT, "create-1");                 // draftRevision 1
  await h.service.mountContent("c", "m1--l1", "legacy-1", 1);       // draftRevision 2
}

describe("AuthoringService runtime I/O closure (§6.2)", () => {
  it("create: a draft-write failure aborts the started event and the same key may retry", async () => {
    const h = await makeHarness();
    vi.spyOn(h.drafts, "create").mockRejectedValueOnce(new Error("disk full"));
    await expect(h.service.createCourse(INPUT, "create-1")).rejects.toThrow("disk full");
    vi.mocked(h.drafts.create).mockRestore();

    expect((await h.events.latestTerminal("create-1"))?.phase).toBe("aborted");
    // The started event was closed as aborted → the same key may retry cleanly.
    await expect(h.service.createCourse(INPUT, "create-1")).resolves.toMatchObject({ id: "c" });
    expect((await h.events.latestTerminal("create-1"))?.phase).toBe("completed");
  });

  it("create: a completed-log failure still commits — the call returns the durable draft", async () => {
    const h = await makeHarness();
    vi.spyOn(h.events, "appendTerminal").mockRejectedValueOnce(new Error("log full"));
    // The draft was already written before the completed-log write failed;
    // reconcileOne closes the event as completed, so the caller sees SUCCESS
    // with the durable draft — never a false 5xx for a committed create.
    const created = await h.service.createCourse(INPUT, "create-1");
    expect(created.id).toBe("c");
    vi.mocked(h.events.appendTerminal).mockRestore();

    expect((await h.events.latestTerminal("create-1"))?.phase).toBe("completed");
    const replay = await h.service.createCourse(INPUT, "create-1"); // same key → replay, never COURSE_ID_TAKEN
    expect(replay.id).toBe("c");
  });

  it("publish: a pointer-write failure aborts and immediately quarantines the orphan revision", async () => {
    const h = await makeHarness();
    await publishable(h);
    vi.spyOn(h.published, "writePointer").mockRejectedValueOnce(new Error("disk full"));
    await expect(
      h.service.publish("c", { draftRevision: 2, expectedPublishedRevisionId: null }, "publish-1")
    ).rejects.toThrow("disk full");
    vi.mocked(h.published.writePointer).mockRestore();

    // rev-1 was written before the pointer step failed → an orphan. reconcileOne
    // closes publish-1 as aborted and moves rev-1 to quarantine immediately — no
    // startup pass required.
    expect((await h.events.latestTerminal("publish-1"))?.phase).toBe("aborted");
    expect(await readdir(join(h.runtimeRoot, "published", "c"))).not.toContain("rev-1");
    expect(await readdir(join(h.runtimeRoot, "quarantine"))).toContain("c-rev-1");
    expect(await h.service.getDraft("c")).toMatchObject({ draftRevision: 2, baseContentRevisionId: null });
  });

  it("publish: a completed-log failure after the pointer commits → the call returns rev-1, nothing quarantined", async () => {
    const h = await makeHarness();
    await publishable(h);
    vi.spyOn(h.events, "appendTerminal").mockRejectedValueOnce(new Error("log full"));
    // current.json carries publish-1's idempotency, so reconcileOne closes the
    // event as completed (and repairs the draft baseline) — the committed
    // publish returns its durable result, not a false failure.
    const result = await h.service.publish("c", { draftRevision: 2, expectedPublishedRevisionId: null }, "publish-1");
    expect(result.revisionId).toBe("rev-1");
    vi.mocked(h.events.appendTerminal).mockRestore();

    expect((await h.events.latestTerminal("publish-1"))?.phase).toBe("completed");
    expect(await readdir(join(h.runtimeRoot, "quarantine")).catch(() => [])).toHaveLength(0);
    expect(await h.service.getDraft("c")).toMatchObject({ baseContentRevisionId: "rev-1" });
  });

  it("publish: a one-off baseline-save failure is repaired by reconcileOne — the call returns rev-1", async () => {
    const h = await makeHarness();
    await publishable(h);
    // The main path saves the baseline after the pointer commit (spec §9.2 ⑤).
    // Make exactly that one save fail; reconcileOne's repair retries it and the
    // committed publish returns its durable result, not a false failure.
    vi.spyOn(h.drafts, "save").mockRejectedValueOnce(new Error("disk full"));
    const result = await h.service.publish("c", { draftRevision: 2, expectedPublishedRevisionId: null }, "publish-1");
    expect(result.revisionId).toBe("rev-1");
    vi.mocked(h.drafts.save).mockRestore();

    expect((await h.events.latestTerminal("publish-1"))?.phase).toBe("completed");
    expect((await h.service.getDraft("c")).baseContentRevisionId).toBe("rev-1");
    expect(await readdir(join(h.runtimeRoot, "quarantine")).catch(() => [])).toHaveLength(0);
  });

  it("publish: when the reconcile repair ALSO fails, the started event stays open and startupRecovery retries it", async () => {
    const h = await makeHarness();
    await publishable(h);
    // Persistent failure: both the main-path baseline save AND reconcileOne's
    // repair throw, so the started event can never be closed right now.
    const saveSpy = vi.spyOn(h.drafts, "save").mockImplementation(async () => {
      throw new Error("disk still full");
    });
    await expect(
      h.service.publish("c", { draftRevision: 2, expectedPublishedRevisionId: null }, "publish-1")
    ).rejects.toThrow("disk still full");
    saveSpy.mockRestore();

    // Started event is still OPEN (reconcileOne must NOT have closed it before
    // the repair succeeded — that is the ordering fix). A later recovery pass on
    // a healthy disk completes it.
    expect((await h.events.latestTerminal("publish-1"))?.phase).toBeUndefined();
    await h.service.startupRecovery();
    expect((await h.events.latestTerminal("publish-1"))?.phase).toBe("completed");
    expect((await h.service.getDraft("c")).baseContentRevisionId).toBe("rev-1");
  });

  it("rollback: a pointer-write failure aborts and leaves the pointer untouched", async () => {
    const h = await makeHarness();
    await publishable(h);
    await h.service.publish("c", { draftRevision: 2, expectedPublishedRevisionId: null }, "publish-1");   // rev-1
    const rebased = await h.service.rebase("c", 2);                                                       // draftRevision 3
    await h.service.publish("c", { draftRevision: rebased.draftRevision, expectedPublishedRevisionId: "rev-1" }, "publish-2"); // rev-2

    vi.spyOn(h.published, "writePointer").mockRejectedValueOnce(new Error("disk full"));
    await expect(h.service.rollback("c", { fromRevisionId: "rev-2" }, "rollback-1")).rejects.toThrow("disk full");
    vi.mocked(h.published.writePointer).mockRestore();

    expect((await h.events.latestTerminal("rollback-1"))?.phase).toBe("aborted");
    expect((await h.service.readPointer("c")).revisionId).toBe("rev-2"); // rollback never committed
    expect(await readdir(join(h.runtimeRoot, "published", "c"))).toEqual(expect.arrayContaining(["rev-1", "rev-2"]));
  });

  it("rollback: a completed-log failure after the pointer moved → the call returns rev-1", async () => {
    const h = await makeHarness();
    await publishable(h);
    await h.service.publish("c", { draftRevision: 2, expectedPublishedRevisionId: null }, "publish-1");   // rev-1
    const rebased = await h.service.rebase("c", 2);                                                       // draftRevision 3
    await h.service.publish("c", { draftRevision: rebased.draftRevision, expectedPublishedRevisionId: "rev-1" }, "publish-2"); // rev-2

    vi.spyOn(h.events, "appendTerminal").mockRejectedValueOnce(new Error("log full"));
    // current.json already points at rev-1 under rollback-1's idempotency, so
    // reconcileOne completes it and the committed rollback returns rev-1.
    const result = await h.service.rollback("c", { fromRevisionId: "rev-2" }, "rollback-1");
    expect(result.revisionId).toBe("rev-1");
    vi.mocked(h.events.appendTerminal).mockRestore();

    const terminal = await h.events.latestTerminal("rollback-1");
    expect(terminal?.phase).toBe("completed");
    expect(terminal?.result).toEqual({ revisionId: "rev-1" });
    expect(await readdir(join(h.runtimeRoot, "quarantine")).catch(() => [])).toHaveLength(0);
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `cd apps/learning-studio && pnpm exec vitest run tests/authoring/authoring-service-recovery.test.ts tests/authoring/authoring-service-crashpoints.test.ts tests/authoring/authoring-service-runtime-faults.test.ts`
Expected: FAIL — `startupRecovery` / `summarize` missing (imports of `synthDraft` / helpers are fine).

- [ ] **Step 3: Write the implementation**

Add imports to `authoring-service.ts`: `import { checkPublishedIntegrity } from "./integrity.js";`, `import type { AuthoringCourseSummary, IntegrityResult } from "../../shared/api-contracts.js";`, and add `cp` and `readdir` to the existing `node:fs/promises` import (`mkdir` / `rename` / `rm` are already there from the Task 11 quarantine helper, and `mkdir` is reused by `exportCourse`). Keep `import { join } from "node:path";`.

```ts
  // ---- startup recovery ----

  /**
   * Spec §6.5. `reconcileOne` (create/publish/rollback, Tasks 8/11) already
   * decides each started event's outcome from durable state; this orchestrates
   * the four steps and the non-blocking integrity pass.
   */
  async startupRecovery(): Promise<{ reconciled: number; quarantined: string[] }> {
    const { runtimeRoot } = this.deps;
    const publishedRoot = join(runtimeRoot, "published");

    // 1. Clean .publishing-* temp dirs left by a crashed publish.
    const courseDirs = await readdir(publishedRoot, { withFileTypes: true }).catch(() => []);
    for (const entry of courseDirs) {
      if (!entry.isDirectory()) continue;
      const courseDir = join(publishedRoot, entry.name);
      const children = await readdir(courseDir).catch(() => []);
      for (const child of children) {
        if (child.startsWith(".publishing-")) {
          await rm(join(courseDir, child), { recursive: true, force: true });
        }
      }
    }

    // 2. Reconcile started events (§6.5 step 2).
    const started = await this.deps.events.startedEvents();
    for (const event of started) {
      await this.reconcileOne(event);
    }

    // 3. Quarantine orphan revisions: not the current pointer AND no completed
    //    event for their manifest idempotency (§6.5 step 3). Reuses the same
    //    quarantineRevision helper reconcileOne calls on an aborted publish, so
    //    runtime closure and startup recovery move orphans the same way.
    const quarantined: string[] = [];
    for (const entry of courseDirs) {
      if (!entry.isDirectory()) continue;
      const courseId = entry.name;
      const pointer = await this.deps.published.readPointer(courseId);
      const revisions = await this.deps.published.listRevisions(courseId);
      for (const rev of revisions) {
        if (rev === pointer.revisionId) continue; // current revision is handled by reconcile
        const manifest = await this.deps.published.readManifest(courseId, rev);
        if (manifest === null) continue;
        const completed = await this.deps.events.completedEvent(manifest.idempotency.key);
        const committed = completed !== null && completed.requestHash === manifest.idempotency.requestHash;
        if (!committed) {
          await this.quarantineRevision(courseId, rev).catch(() => {});
          quarantined.push(`${courseId}-${rev}`);
        }
      }
    }

    // 4. Rebuild nothing in memory (readAll is stateless) and run a
    //    warning-level integrity pass that does not block startup (§6.5 step 5).
    await this.runIntegrity();

    return { reconciled: started.length, quarantined };
  }

  // ---- summary ----

  private async listDraftIds(): Promise<string[]> {
    return (await readdir(join(this.deps.runtimeRoot, "drafts"), { withFileTypes: true }).catch(() => []))
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
  }

  private async listPublishedIds(): Promise<string[]> {
    return (await readdir(join(this.deps.runtimeRoot, "published"), { withFileTypes: true }).catch(() => []))
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
  }

  async summarize(): Promise<AuthoringCourseSummary[]> {
    const scan = await this.deps.catalog.scan();
    const legacyById = new Map(scan.courses.map((course) => [course.id, course]));
    const draftIds = new Set(await this.listDraftIds());
    const publishedIds = new Set(await this.listPublishedIds());
    const allIds = new Set([...legacyById.keys(), ...draftIds, ...publishedIds]);

    const rows: AuthoringCourseSummary[] = [];
    for (const id of allIds) {
      const legacy = legacyById.get(id);
      const draft = draftIds.has(id) ? await this.deps.drafts.get(id) : null;
      const pointer = publishedIds.has(id) ? await this.deps.published.readPointer(id) : null;
      const manifest = pointer?.revisionId ? await this.deps.published.readManifest(id, pointer.revisionId) : null;
      rows.push({
        id,
        title: draft?.title ?? manifest?.course.title ?? legacy?.title ?? id,
        kind: legacy ? "legacy" : "authored",
        legacy: legacy ? { importWarningCount: legacy.warningCount } : undefined,
        draft: draft ? { draftRevision: draft.draftRevision, updatedAt: draft.updatedAt } : undefined,
        published: pointer?.revisionId && manifest ? { revisionId: pointer.revisionId, publishedAt: manifest.publishedAt } : undefined,
        // Spec §6.7: derived, never persisted. Never-published with a draft → true.
        hasUnpublishedChanges: draft ? draft.draftRevision !== (manifest?.draftRevision ?? -1) : false
      });
    }
    rows.sort((a, b) => a.id.localeCompare(b.id));
    return rows;
  }

  // ---- integrity + export + reads ----

  async runIntegrity(): Promise<IntegrityResult> {
    return checkPublishedIntegrity(join(this.deps.runtimeRoot, "published"));
  }

  async exportCourse(courseId: string, revisionId: string): Promise<{ exportPath: string }> {
    const source = join(this.deps.runtimeRoot, "published", courseId, revisionId);
    const dest = join(this.deps.runtimeRoot, "exports", courseId, revisionId);
    await mkdir(dest, { recursive: true });
    await cp(source, dest, { recursive: true });
    return { exportPath: dest };
  }

  async readPointer(courseId: string) {
    return this.deps.published.readPointer(courseId);
  }

  async listPublishedRevisions(courseId: string): Promise<Array<{ revisionId: string; publishedAt: string }>> {
    const revisions = await this.deps.published.listRevisions(courseId);
    const rows: Array<{ revisionId: string; publishedAt: string }> = [];
    for (const rev of revisions) {
      const manifest = await this.deps.published.readManifest(courseId, rev);
      rows.push({ revisionId: rev, publishedAt: manifest?.publishedAt ?? "" });
    }
    return rows;
  }
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `cd apps/learning-studio && pnpm exec vitest run tests/authoring/authoring-service-recovery.test.ts tests/authoring/authoring-service-crashpoints.test.ts tests/authoring/authoring-service-runtime-faults.test.ts`
Expected: PASS (3 recovery tests + 5 crash-point tests + 8 runtime-fault tests).

- [ ] **Step 5: Run typecheck + full suite**

Run: `cd apps/learning-studio && pnpm typecheck && pnpm test`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
cd /d/proj/learning_stack
git add apps/learning-studio/src/modules/authoring/authoring-service.ts apps/learning-studio/tests/authoring/authoring-service-recovery.test.ts apps/learning-studio/tests/authoring/authoring-service-crashpoints.test.ts apps/learning-studio/tests/authoring/authoring-service-runtime-faults.test.ts
git commit -m "feat(authoring): startup recovery with §9.2 crash-point reconciliation"
```

---

## Task 13: Course registry + published learning routes

**Files:**
- Create: `src/modules/registry/course-registry.ts`
- Create: `src/modules/registry/published-learning-routes.ts`
- Modify: `src/modules/catalog/catalog-routes.ts`
- Modify: `src/server/app.ts`
- Test: `tests/registry/published-learning-routes.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// tests/registry/published-learning-routes.test.ts
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { buildServer } from "../../src/server/app.js";
import { createFakeCatalog } from "../authoring/fake-catalog.js";
import type { PublishedManifest } from "../../src/shared/authoring-contracts.js";

const tempRoots: string[] = [];
afterAll(async () => {
  await Promise.all(tempRoots.map((root) => rm(root, { recursive: true, force: true })));
});

const MANIFEST: PublishedManifest = {
  schemaVersion: 1,
  contentRevisionId: "rev-1",
  draftRevision: 2,
  idempotency: { key: "k1", requestHash: "h1" },
  publishedAt: "2026-09-02T00:00:00.000Z",
  course: {
    id: "pub-course",
    title: "已发布课程",
    description: "",
    language: "zh-CN",
    layoutPreset: "workbook-two-column",
    modules: [{ id: "m1", title: "模块", lessons: [{ id: "m1--l1", title: "第一课", goal: "目标", content: { type: "legacy-html", assetId: "a1", file: "lessons/m1--l1.html" } }] }]
  },
  files: [{ path: "lessons/m1--l1.html", size: 30, sha256: "nope" }]
};

async function makeApp() {
  const runtimeRoot = await mkdtemp(join(tmpdir(), "registry-routes-"));
  tempRoots.push(runtimeRoot);
  const pubDir = join(runtimeRoot, "published", "pub-course", "rev-1");
  await mkdir(join(pubDir, "lessons"), { recursive: true });
  await writeFile(join(pubDir, "manifest.json"), JSON.stringify(MANIFEST), "utf8");
  await writeFile(join(pubDir, "lessons", "m1--l1.html"), "<!doctype html><title>已发布内容</title>", "utf8");
  await writeFile(join(runtimeRoot, "published", "pub-course", "current.json"), JSON.stringify({ revisionId: "rev-1", idempotency: null }), "utf8");

  const app = await buildServer({ catalog: createFakeCatalog(), runtimeRoot });
  return app;
}

describe("published learning routes", () => {
  it("lists published courses merged with legacy and does not leak drafts", async () => {
    const app = await makeApp();
    const response = await app.inject({ method: "GET", url: "/api/courses" });
    expect(response.statusCode).toBe(200);
    const courses = response.json().courses;
    const published = courses.find((course: { id: string }) => course.id === "pub-course");
    expect(published).toMatchObject({
      source: "published",
      title: "已发布课程",
      status: "not-started",
      publishedRevisionId: "rev-1",
      language: "zh-CN",
      layoutPreset: "workbook-two-column",
      modules: [{ id: "m1", title: "模块", lessons: [{ id: "m1--l1", title: "第一课" }] }]
    });
    await app.close();
  });

  it("serves revision-pinned lesson metadata and sandboxed content", async () => {
    const app = await makeApp();
    const meta = await app.inject({ method: "GET", url: "/api/courses/pub-course/revisions/rev-1/lessons/m1--l1" });
    expect(meta.statusCode).toBe(200);
    expect(meta.json()).toMatchObject({ id: "m1--l1", title: "第一课", goal: "目标", renderer: "legacy-html", contentRef: { assetId: "m1--l1" } });

    const content = await app.inject({ method: "GET", url: "/api/content/courses/pub-course/revisions/rev-1/assets/m1--l1" });
    expect(content.statusCode).toBe(200);
    expect(content.headers["content-security-policy"]).toContain("sandbox");
    expect(content.body).toContain("已发布内容");

    const missing = await app.inject({ method: "GET", url: "/api/courses/pub-course/revisions/rev-9/lessons/m1--l1" });
    expect(missing.statusCode).toBe(404);
    expect(missing.json().code).toBe("REVISION_NOT_FOUND");
    await app.close();
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `cd apps/learning-studio && pnpm exec vitest run tests/registry/published-learning-routes.test.ts`
Expected: FAIL — modules not found.

- [ ] **Step 3: Write the implementation**

```ts
// src/modules/registry/course-registry.ts
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import type {
  CourseCatalog,
  LearningCourseSummary,
  LegacyLearningCourseSummary
} from "../../shared/api-contracts.js";
import { PublishedStore } from "../authoring/published-store.js";

/**
 * Merges legacy courses (from the read-only catalog) and published courses
 * (from .learning-studio/published) into the learning API's unified list.
 */
export class CourseRegistry {
  private readonly published: PublishedStore;

  constructor(
    private readonly catalog: CourseCatalog,
    runtimeRoot: string
  ) {
    this.published = new PublishedStore(join(runtimeRoot, "published"));
  }

  async list(): Promise<LearningCourseSummary[]> {
    const snapshot = await this.catalog.scan();
    const legacy: LegacyLearningCourseSummary[] = snapshot.courses.map((course) => ({ ...course, source: "legacy" }));
    const published: LearningCourseSummary[] = [];

    for (const courseId of await this.listPublishedIds()) {
      const pointer = await this.published.readPointer(courseId);
      if (!pointer.revisionId) continue;
      const manifest = await this.published.readManifest(courseId, pointer.revisionId);
      if (!manifest) continue;
      published.push({
        source: "published",
        id: courseId,
        title: manifest.course.title,
        status: "not-started",
        publishedRevisionId: pointer.revisionId,
        publishedAt: manifest.publishedAt,
        language: manifest.course.language,
        layoutPreset: manifest.course.layoutPreset,
        modules: manifest.course.modules.map((module) => ({
          id: module.id,
          title: module.title,
          lessons: module.lessons.map((lesson) => ({ id: lesson.id, title: lesson.title }))
        }))
      });
    }

    return [...legacy, ...published].sort((a, b) => a.id.localeCompare(b.id));
  }

  async get(courseId: string): Promise<LearningCourseSummary | null> {
    const all = await this.list();
    return all.find((course) => course.id === courseId) ?? null;
  }

  private async listPublishedIds(): Promise<string[]> {
    const entries = await readdir(this.published.publishedRoot, { withFileTypes: true }).catch(() => []);
    return entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name);
  }
}
```

```ts
// src/modules/registry/published-learning-routes.ts
import type { FastifyInstance } from "fastify";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { PublishedLessonMeta } from "../../shared/api-contracts.js";
import type { PublishedStore } from "../authoring/published-store.js";

const SANDBOX_CSP = "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:";

export async function registerPublishedLearningRoutes(app: FastifyInstance, options: { published: PublishedStore }): Promise<void> {
  const { published } = options;

  app.get<{ Params: { courseId: string; revisionId: string; lessonId: string } }>(
    "/api/courses/:courseId/revisions/:revisionId/lessons/:lessonId",
    async (request, reply) => {
      const { courseId, revisionId, lessonId } = request.params;
      const manifest = await published.readManifest(courseId, revisionId);
      if (manifest === null) return reply.code(404).send({ code: "REVISION_NOT_FOUND" });
      const lesson = manifest.course.modules.flatMap((module) => module.lessons).find((entry) => entry.id === lessonId);
      if (!lesson) return reply.code(404).send({ code: "LESSON_NOT_FOUND" });
      const meta: PublishedLessonMeta = {
        id: lesson.id,
        title: lesson.title,
        goal: lesson.goal,
        renderer: lesson.content?.type ?? "legacy-html",
        contentRef: { assetId: lessonId }
      };
      return meta;
    }
  );

  app.get<{ Params: { courseId: string; revisionId: string; assetId: string } }>(
    "/api/content/courses/:courseId/revisions/:revisionId/assets/:assetId",
    async (request, reply) => {
      const { courseId, revisionId, assetId } = request.params;
      const manifest = await published.readManifest(courseId, revisionId);
      if (manifest === null) return reply.code(404).send({ code: "REVISION_NOT_FOUND" });
      const file = join(published.publishedRoot, courseId, revisionId, "lessons", `${assetId}.html`);
      let html: string;
      try {
        html = await readFile(file, "utf8");
      } catch {
        return reply.code(404).send({ code: "ASSET_NOT_FOUND" });
      }
      return reply
        .code(200)
        .header("Content-Type", "text/html; charset=utf-8")
        .header("Content-Security-Policy", SANDBOX_CSP)
        .header("X-Content-Type-Options", "nosniff")
        .header("Referrer-Policy", "no-referrer")
        .header("Cache-Control", "no-store")
        .send(html);
    }
  );
}
```

Modify `src/modules/catalog/catalog-routes.ts` to accept an optional registry (legacy-only fallback keeps Slice 1 behavior):

```ts
import type { FastifyInstance } from "fastify";
import type { CatalogSnapshot, CourseCatalog } from "../../shared/api-contracts.js";
import type { CourseRegistry } from "../registry/course-registry.js";

export interface CatalogRouteOptions {
  catalog: CourseCatalog;
  registry?: CourseRegistry;
}

export async function registerCatalogRoutes(
  app: FastifyInstance,
  options: CatalogRouteOptions
): Promise<void> {
  let snapshot: CatalogSnapshot | null = null;

  const ensureSnapshot = async (): Promise<CatalogSnapshot> => {
    snapshot ??= await options.catalog.scan();
    return snapshot;
  };

  app.get("/api/courses", async () => {
    if (options.registry) {
      return { courses: await options.registry.list(), scannedAt: new Date().toISOString() };
    }
    const current = await ensureSnapshot();
    return { courses: current.courses, scannedAt: current.scannedAt };
  });

  app.get<{ Params: { courseId: string } }>("/api/courses/:courseId", async (request, reply) => {
    const current = await ensureSnapshot();
    if (options.registry) {
      const course = await options.registry.get(request.params.courseId);
      if (course === null) return reply.code(404).send({ code: "COURSE_NOT_FOUND" });
      const warnings = course.source === "legacy"
        ? current.warnings.filter((warning) => warning.courseId === course.id)
        : [];
      return { course, warnings };
    }
    const course = current.courses.find((entry) => entry.id === request.params.courseId) ?? null;
    if (course === null) {
      return await reply.code(404).send({ code: "COURSE_NOT_FOUND" });
    }
    return {
      course,
      warnings: current.warnings.filter((warning) => warning.courseId === course.id)
    };
  });

  app.post("/api/authoring/imports", async () => {
    const refreshed = await options.catalog.scan();
    snapshot = refreshed;
    return { dryRun: true as const, courses: refreshed.courses, warnings: refreshed.warnings };
  });
}
```

Modify `src/server/app.ts` to build the registry and register the published routes when `runtimeRoot` is set:

```ts
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import fastifyStatic from "@fastify/static";
import Fastify, { type FastifyInstance } from "fastify";
import { registerCatalogRoutes } from "../modules/catalog/catalog-routes.js";
import { registerLegacyRoutes } from "../modules/legacy/legacy-routes.js";
import { CourseRegistry } from "../modules/registry/course-registry.js";
import { registerPublishedLearningRoutes } from "../modules/registry/published-learning-routes.js";
import { PublishedStore } from "../modules/authoring/published-store.js";
import type { CourseCatalog } from "../shared/api-contracts.js";

export interface BuildServerOptions {
  catalog: CourseCatalog;
  /** When set, enables authoring + published-learning routes over this runtime tree. */
  runtimeRoot?: string;
  logger?: boolean;
  webRoot?: string;
}

export async function buildServer(options: BuildServerOptions): Promise<FastifyInstance> {
  const app = Fastify({ logger: options.logger ?? false });
  app.get("/api/health", async () => ({ status: "ok" as const }));

  const registry = options.runtimeRoot ? new CourseRegistry(options.catalog, options.runtimeRoot) : undefined;
  await registerCatalogRoutes(app, { catalog: options.catalog, registry });
  await registerLegacyRoutes(app, { catalog: options.catalog });

  if (options.runtimeRoot) {
    const published = new PublishedStore(join(options.runtimeRoot, "published"));
    await registerPublishedLearningRoutes(app, { published });
  }

  if (options.webRoot) {
    const indexHtml = join(options.webRoot, "index.html");
    if (existsSync(indexHtml)) {
      const shell = readFileSync(indexHtml, "utf8");
      await app.register(fastifyStatic, { root: options.webRoot });
      app.setNotFoundHandler((request, reply) => {
        const url = request.raw.url ?? "/";
        if (url.startsWith("/api/")) {
          return reply.code(404).type("application/json").send({ code: "NOT_FOUND" });
        }
        if (request.method !== "GET" && request.method !== "HEAD") {
          return reply.code(404).type("application/json").send({ code: "NOT_FOUND" });
        }
        return reply.type("text/html").send(shell);
      });
    }
  }

  return app;
}
```

> This replaces the whole `src/server/app.ts`. Match the existing Slice 1 route registration order (health, catalog, legacy) — do not duplicate `registerLegacyRoutes`. If the current file has additional registrations not shown here, keep them in the same relative position.

- [ ] **Step 4: Run the test to verify it passes**

Run: `cd apps/learning-studio && pnpm exec vitest run tests/registry/published-learning-routes.test.ts`
Expected: PASS (2 tests).

- [ ] **Step 5: Run typecheck + full suite**

Run: `cd apps/learning-studio && pnpm typecheck && pnpm test`
Expected: PASS (Slice 1 tests stay green — no `runtimeRoot` means no registry, so the legacy responses are byte-identical to before).

- [ ] **Step 6: Commit**

```bash
cd /d/proj/learning_stack
git add apps/learning-studio/src/modules/registry/course-registry.ts apps/learning-studio/src/modules/registry/published-learning-routes.ts apps/learning-studio/src/modules/catalog/catalog-routes.ts apps/learning-studio/src/server/app.ts apps/learning-studio/tests/registry/published-learning-routes.test.ts
git commit -m "feat(authoring): merge published courses into the learning API"
```

---

## Task 14: Authoring HTTP routes + full server stack

**Files:**
- Create: `src/modules/authoring/authoring-routes.ts`
- Modify: `src/server/app.ts`
- Test: `tests/authoring/authoring-routes.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// tests/authoring/authoring-routes.test.ts
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { buildServer } from "../../src/server/app.js";
import { createFakeCatalog } from "./fake-catalog.js";
import type { CourseSummary, ResolvedLegacyAsset } from "../../src/shared/api-contracts.js";

const tempRoots: string[] = [];
afterAll(async () => {
  await Promise.all(tempRoots.map((root) => rm(root, { recursive: true, force: true })));
});

async function makeApp() {
  const runtimeRoot = await mkdtemp(join(tmpdir(), "authoring-routes-"));
  tempRoots.push(runtimeRoot);
  const assetPath = join(runtimeRoot, "legacy.html");
  await writeFile(assetPath, "<!doctype html><title>旧页</title>", "utf8");
  const courses: CourseSummary[] = [{
    id: "src-course",
    title: "旧课程",
    sourcePath: "src-course",
    status: "not-started",
    currentVersion: null,
    legacyAssets: [{ id: "legacy-1", kind: "lesson", label: "旧学习页" }],
    versions: [],
    warningCount: 0
  }];
  const assets = new Map<string, ResolvedLegacyAsset>([["src-course/legacy-1", { id: "legacy-1", courseId: "src-course", absolutePath: assetPath, contentType: "text/html; charset=utf-8" }]]);
  const app = await buildServer({ catalog: createFakeCatalog({ courses, assets }), runtimeRoot });
  return { app };
}

const COURSE_BODY = {
  id: "my-course",
  title: "示例课程",
  description: "",
  language: "zh-CN",
  layoutPreset: "workbook-two-column",
  modules: [{ id: "m1", title: "模块一", lessons: [{ id: "m1--l1", title: "第一课", goal: "" }] }]
};

describe("authoring routes", () => {
  it("creates a draft and replays it with the same idempotency key", async () => {
    const { app } = await makeApp();
    const create = await app.inject({ method: "POST", url: "/api/authoring/courses", headers: { "idempotency-key": "k1" }, payload: COURSE_BODY });
    expect(create.statusCode).toBe(201);
    expect(create.json().draftRevision).toBe(1);

    const replay = await app.inject({ method: "POST", url: "/api/authoring/courses", headers: { "idempotency-key": "k1" }, payload: COURSE_BODY });
    expect(replay.statusCode).toBe(201);
    expect(replay.json()).toEqual(create.json());

    const list = await app.inject({ method: "GET", url: "/api/authoring/courses" });
    expect(list.statusCode).toBe(200);
    expect(list.json().courses.some((course: { id: string }) => course.id === "my-course" && course.kind === "authored")).toBe(true);
    await app.close();
  });

  it("returns 400 INVALID_DRAFT (not 500) for an invalid or missing course id", async () => {
    const { app } = await makeApp();

    // Underscore / uppercase / punctuation all violate the spec §3.3 slug
    // charset ^[a-z0-9][a-z0-9-]*$ — a payload error, never a server fault.
    const badSlug = await app.inject({ method: "POST", url: "/api/authoring/courses", headers: { "idempotency-key": "k-bad" }, payload: { ...COURSE_BODY, id: "Bad_Course!" } });
    expect(badSlug.statusCode).toBe(400);
    expect(badSlug.json().code).toBe("INVALID_DRAFT");

    const { id: _omitted, ...noId } = COURSE_BODY;
    const missingId = await app.inject({ method: "POST", url: "/api/authoring/courses", headers: { "idempotency-key": "k-no-id" }, payload: noId });
    expect(missingId.statusCode).toBe(400);
    expect(missingId.json().code).toBe("INVALID_DRAFT");
    await app.close();
  });

  it("returns 409 COURSE_ID_TAKEN for a second creator and 404 DRAFT_NOT_FOUND for missing drafts", async () => {
    const { app } = await makeApp();
    await app.inject({ method: "POST", url: "/api/authoring/courses", headers: { "idempotency-key": "k1" }, payload: COURSE_BODY });
    const second = await app.inject({ method: "POST", url: "/api/authoring/courses", headers: { "idempotency-key": "k2" }, payload: COURSE_BODY });
    expect(second.statusCode).toBe(409);
    expect(second.json().code).toBe("COURSE_ID_TAKEN");

    const missing = await app.inject({ method: "GET", url: "/api/authoring/courses/nope/draft" });
    expect(missing.statusCode).toBe(404);
    expect(missing.json().code).toBe("DRAFT_NOT_FOUND");
    await app.close();
  });

  it("mounts, validates, publishes, and serves the published revision over the learning API", async () => {
    const { app } = await makeApp();
    await app.inject({ method: "POST", url: "/api/authoring/courses", headers: { "idempotency-key": "k1" }, payload: COURSE_BODY });

    const mount = await app.inject({ method: "POST", url: "/api/authoring/courses/my-course/draft/mount", payload: { lessonId: "m1--l1", assetId: "legacy-1", draftRevision: 1 } });
    expect(mount.statusCode).toBe(200);
    expect(mount.json().draftRevision).toBe(2);

    const validate = await app.inject({ method: "POST", url: "/api/authoring/courses/my-course/validate" });
    expect(validate.json().valid).toBe(true);

    const publish = await app.inject({ method: "POST", url: "/api/authoring/courses/my-course/publish", headers: { "idempotency-key": "pub-1" }, payload: { draftRevision: 2, expectedPublishedRevisionId: null } });
    expect(publish.statusCode).toBe(200);
    expect(publish.json().revisionId).toBe("rev-1");

    const courses = await app.inject({ method: "GET", url: "/api/courses" });
    const published = courses.json().courses.find((course: { id: string }) => course.id === "my-course");
    expect(published).toMatchObject({ source: "published", publishedRevisionId: "rev-1" });

    const lessonMeta = await app.inject({ method: "GET", url: "/api/courses/my-course/revisions/rev-1/lessons/m1--l1" });
    expect(lessonMeta.statusCode).toBe(200);
    expect(lessonMeta.json()).toMatchObject({ renderer: "legacy-html" });

    const content = await app.inject({ method: "GET", url: "/api/content/courses/my-course/revisions/rev-1/assets/m1--l1" });
    expect(content.statusCode).toBe(200);
    expect(content.headers["content-security-policy"]).toContain("sandbox");
    expect(content.body).toContain("旧页");
    await app.close();
  });

  it("returns 409 BASELINE_CHANGED when publishing a rolled-back stale baseline", async () => {
    const { app } = await makeApp();
    await app.inject({ method: "POST", url: "/api/authoring/courses", headers: { "idempotency-key": "k1" }, payload: COURSE_BODY });
    await app.inject({ method: "POST", url: "/api/authoring/courses/my-course/draft/mount", payload: { lessonId: "m1--l1", assetId: "legacy-1", draftRevision: 1 } });
    await app.inject({ method: "POST", url: "/api/authoring/courses/my-course/publish", headers: { "idempotency-key": "pub-1" }, payload: { draftRevision: 2, expectedPublishedRevisionId: null } });

    // Bump the draft via a title change (PUT) so the next publish legitimately creates rev-2.
    const bump = await app.inject({ method: "PUT", url: "/api/authoring/courses/my-course/draft", payload: { draftRevision: 2, title: "示例课程", description: "改" } });
    expect(bump.json().draftRevision).toBe(3);
    await app.inject({ method: "POST", url: "/api/authoring/courses/my-course/publish", headers: { "idempotency-key": "pub-2" }, payload: { draftRevision: 3, expectedPublishedRevisionId: "rev-1" } });
    await app.inject({ method: "POST", url: "/api/authoring/courses/my-course/rollback", headers: { "idempotency-key": "rb-1" }, payload: { fromRevisionId: "rev-2" } });

    const response = await app.inject({ method: "POST", url: "/api/authoring/courses/my-course/publish", headers: { "idempotency-key": "pub-3" }, payload: { draftRevision: 3, expectedPublishedRevisionId: "rev-1" } });
    expect(response.statusCode).toBe(409);
    expect(response.json().code).toBe("BASELINE_CHANGED");
    await app.close();
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `cd apps/learning-studio && pnpm exec vitest run tests/authoring/authoring-routes.test.ts`
Expected: FAIL — routes not registered.

- [ ] **Step 3: Write the implementation**

```ts
// src/modules/authoring/authoring-routes.ts
import type { FastifyInstance } from "fastify";
import type { AuthoringService } from "./authoring-service.js";
import { AuthoringError } from "./errors.js";

const SANDBOX_CSP = "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:";

function idempotencyKey(headers: Record<string, unknown>): string {
  const raw = headers["idempotency-key"];
  if (typeof raw !== "string" || raw.trim() === "" || raw.length > 255) {
    throw new AuthoringError(400, "IDEMPOTENCY_KEY_REUSED", "Idempotency-Key header is required");
  }
  return raw;
}

async function guard(reply: { code: (code: number) => { send: (body: unknown) => unknown } }, fn: () => Promise<unknown>) {
  try {
    return await fn();
  } catch (error) {
    if (error instanceof AuthoringError) {
      return reply.code(error.status).send({ code: error.code, message: error.message });
    }
    throw error;
  }
}

export async function registerAuthoringRoutes(app: FastifyInstance, service: AuthoringService): Promise<void> {
  app.post("/api/authoring/courses", async (request, reply) => {
    return guard(reply, async () => {
      const draft = await service.createCourse(request.body as never, idempotencyKey(request.headers));
      return reply.code(201).send(draft);
    });
  });

  app.get("/api/authoring/courses", async () => ({ courses: await service.summarize() }));

  app.get("/api/authoring/courses/:courseId/draft", async (request, reply) => {
    return guard(reply, async () => {
      const { courseId } = request.params as { courseId: string };
      const draft = await service.getDraft(courseId);
      // Concurrency token: computed from current.json, never written back on read.
      const pointer = await service.readPointer(courseId);
      return { draft: { ...draft, expectedPublishedRevisionId: pointer.revisionId } };
    });
  });

  app.put("/api/authoring/courses/:courseId/draft", async (request, reply) => {
    return guard(reply, async () => {
      const { courseId } = request.params as { courseId: string };
      const body = request.body as { draftRevision: number; title?: string; description?: string; modules?: unknown };
      if (body.modules) {
        return service.saveDraftStructure(courseId, body.draftRevision, body.modules as never);
      }
      return service.saveDraft(courseId, body.draftRevision, { title: body.title ?? "", description: body.description ?? "" });
    });
  });

  app.post("/api/authoring/courses/:courseId/draft/mount", async (request, reply) => {
    return guard(reply, async () => {
      const { courseId } = request.params as { courseId: string };
      const body = request.body as { lessonId: string; assetId: string; draftRevision: number };
      return service.mountContent(courseId, body.lessonId, body.assetId, body.draftRevision);
    });
  });

  app.delete("/api/authoring/courses/:courseId/draft/lessons/:lessonId/content", async (request, reply) => {
    return guard(reply, async () => {
      const { courseId, lessonId } = request.params as { courseId: string; lessonId: string };
      const body = request.body as { draftRevision: number } | undefined;
      return service.unmountContent(courseId, lessonId, body?.draftRevision ?? 0);
    });
  });

  app.post("/api/authoring/courses/:courseId/draft/rebase", async (request, reply) => {
    return guard(reply, async () => {
      const { courseId } = request.params as { courseId: string };
      const body = request.body as { draftRevision: number };
      return service.rebase(courseId, body.draftRevision);
    });
  });

  app.post("/api/authoring/courses/:courseId/validate", async (request, reply) => {
    return guard(reply, async () => {
      const { courseId } = request.params as { courseId: string };
      return service.validateDraft(courseId);
    });
  });

  app.get("/api/authoring/courses/:courseId/preview/:lessonId", async (request, reply) => {
    return guard(reply, async () => {
      const { courseId, lessonId } = request.params as { courseId: string; lessonId: string };
      const meta = await service.previewLessonMeta(courseId, lessonId);
      if (meta === null) return reply.code(404).send({ code: "LESSON_NOT_FOUND" });
      return meta;
    });
  });

  app.get("/api/authoring/courses/:courseId/draft/assets/:assetId", async (request, reply) => {
    return guard(reply, async () => {
      const { courseId, assetId } = request.params as { courseId: string; assetId: string };
      const html = await service.readDraftLessonFile(courseId, assetId);
      if (html === null) return reply.code(404).send({ code: "ASSET_NOT_FOUND" });
      return reply
        .code(200)
        .header("Content-Type", "text/html; charset=utf-8")
        .header("Content-Security-Policy", SANDBOX_CSP)
        .header("X-Content-Type-Options", "nosniff")
        .header("Referrer-Policy", "no-referrer")
        .header("Cache-Control", "no-store")
        .send(html);
    });
  });

  app.post("/api/authoring/courses/:courseId/publish", async (request, reply) => {
    return guard(reply, async () => {
      const { courseId } = request.params as { courseId: string };
      const body = request.body as { draftRevision: number; expectedPublishedRevisionId: string | null };
      return service.publish(courseId, body, idempotencyKey(request.headers));
    });
  });

  app.post("/api/authoring/courses/:courseId/rollback", async (request, reply) => {
    return guard(reply, async () => {
      const { courseId } = request.params as { courseId: string };
      const body = request.body as { fromRevisionId: string };
      return service.rollback(courseId, body, idempotencyKey(request.headers));
    });
  });

  app.get("/api/authoring/courses/:courseId/revisions", async (request, reply) => {
    return guard(reply, async () => {
      const { courseId } = request.params as { courseId: string };
      const [revisions, pointer] = await Promise.all([
        service.listPublishedRevisions(courseId),
        service.readPointer(courseId)
      ]);
      return { revisions, current: pointer.revisionId };
    });
  });

  app.post("/api/authoring/integrity", async () => ({ result: await service.runIntegrity() }));

  app.post("/api/authoring/export", async (request, reply) => {
    return guard(reply, async () => {
      const body = request.body as { courseId: string; revisionId: string };
      return service.exportCourse(body.courseId, body.revisionId);
    });
  });
}
```

Extend the `runtimeRoot` block in `src/server/app.ts` to construct the authoring stack:

```ts
  if (options.runtimeRoot) {
    const published = new PublishedStore(join(options.runtimeRoot, "published"));
    const service = new AuthoringService({
      catalog: options.catalog,
      drafts: new DraftStore(join(options.runtimeRoot, "drafts")),
      published,
      events: new EventLog(join(options.runtimeRoot, "authoring", "events.jsonl")),
      lock: new CourseLock(),
      runtimeRoot: options.runtimeRoot
    });
    await service.startupRecovery();
    await registerAuthoringRoutes(app, service);
    await registerPublishedLearningRoutes(app, { published });
  }
```

> Add to app.ts imports: `AuthoringService`, `CourseLock`, `DraftStore`, `EventLog`, `registerAuthoringRoutes`. `PublishedStore` and `registerPublishedLearningRoutes` are already imported from Task 13.

- [ ] **Step 4: Run the test to verify it passes**

Run: `cd apps/learning-studio && pnpm exec vitest run tests/authoring/authoring-routes.test.ts`
Expected: PASS (5 tests).

- [ ] **Step 5: Run typecheck + full suite**

Run: `cd apps/learning-studio && pnpm typecheck && pnpm test`
Expected: PASS (existing tests stay green; `buildServer` without `runtimeRoot` never touches authoring).

- [ ] **Step 6: Commit**

```bash
cd /d/proj/learning_stack
git add apps/learning-studio/src/modules/authoring/authoring-routes.ts apps/learning-studio/src/server/app.ts apps/learning-studio/tests/authoring/authoring-routes.test.ts
git commit -m "feat(authoring): wire authoring HTTP routes into the server"
```

---

## Task 15: Authoring web client

**Files:**
- Create: `src/web/api/authoring-client.ts`
- Test: `tests/web/authoring-client.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// tests/web/authoring-client.test.ts
import { describe, expect, it, vi } from "vitest";
import { createAuthoringClient, ApiError } from "../../src/web/api/authoring-client.js";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

describe("authoring client", () => {
  it("posts create with an Idempotency-Key header and returns the draft", async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ id: "my-course", draftRevision: 1 }));
    vi.stubGlobal("fetch", fetchMock);
    const client = createAuthoringClient();
    const body = { id: "my-course", title: "T", description: "", language: "zh-CN", layoutPreset: "workbook-two-column" as const, modules: [] };
    const draft = await client.createCourse(body, "key-1");
    expect(draft.id).toBe("my-course");
    expect(fetchMock).toHaveBeenCalledWith("/api/authoring/courses", expect.objectContaining({ method: "POST", headers: expect.objectContaining({ "Idempotency-Key": "key-1" }) }));
    vi.unstubAllGlobals();
  });

  it("maps a 409 COURSE_ID_TAKEN into an ApiError carrying code and status", async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ code: "COURSE_ID_TAKEN" }, 409));
    vi.stubGlobal("fetch", fetchMock);
    const client = createAuthoringClient();
    await expect(client.createCourse({ id: "taken", title: "T", description: "", language: "zh-CN", layoutPreset: "workbook-two-column", modules: [] }, "k2")).rejects.toMatchObject({ status: 409, code: "COURSE_ID_TAKEN" });
    vi.unstubAllGlobals();
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `cd apps/learning-studio && pnpm exec vitest run tests/web/authoring-client.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Write the implementation**

```ts
// src/web/api/authoring-client.ts
import type { AuthoringCourseSummary } from "../../shared/api-contracts.js";
import type { CourseDraft, CreateCourseInput } from "../../shared/authoring-contracts.js";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string | null,
    message: string
  ) {
    super(message);
    this.name = "ApiError";
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, { ...init, headers: { Accept: "application/json", ...init?.headers } });
  } catch (cause) {
    throw new ApiError(0, null, cause instanceof Error ? cause.message : "网络请求失败");
  }
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { code?: unknown } | null;
    throw new ApiError(response.status, typeof body?.code === "string" ? body.code : null, `请求失败（HTTP ${response.status}）`);
  }
  return (await response.json()) as T;
}

function idempotencyHeaders(key: string): Record<string, string> {
  return { "Idempotency-Key": key, "Content-Type": "application/json" };
}

export interface AuthoringClient {
  createCourse(body: CreateCourseInput, idempotencyKey: string): Promise<CourseDraft>;
  listCourses(): Promise<AuthoringCourseSummary[]>;
  getDraft(courseId: string): Promise<CourseDraft>;
  saveDraft(courseId: string, draftRevision: number, body: { title?: string; description?: string; modules?: CourseDraft["modules"] }): Promise<CourseDraft>;
  mount(courseId: string, lessonId: string, assetId: string, draftRevision: number): Promise<CourseDraft>;
  unmount(courseId: string, lessonId: string, draftRevision: number): Promise<CourseDraft>;
  rebase(courseId: string, draftRevision: number): Promise<CourseDraft>;
  validate(courseId: string): Promise<{ valid: boolean; errors: Array<{ code: string; message: string }> }>;
  publish(courseId: string, body: { draftRevision: number; expectedPublishedRevisionId: string | null }, idempotencyKey: string): Promise<{ revisionId: string; publishedAt: string }>;
  rollback(courseId: string, fromRevisionId: string, idempotencyKey: string): Promise<{ revisionId: string }>;
  revisions(courseId: string): Promise<{ revisions: Array<{ revisionId: string; publishedAt: string }>; current: string | null }>;
}

export function createAuthoringClient(): AuthoringClient {
  const esc = encodeURIComponent;
  return {
    createCourse: (body, key) => request(`/api/authoring/courses`, { method: "POST", headers: idempotencyHeaders(key), body: JSON.stringify(body) }),
    listCourses: async () => (await request<{ courses: AuthoringCourseSummary[] }>(`/api/authoring/courses`)).courses,
    getDraft: async (courseId) => (await request<{ draft: CourseDraft }>(`/api/authoring/courses/${esc(courseId)}/draft`)).draft,
    saveDraft: (courseId, draftRevision, body) =>
      request(`/api/authoring/courses/${esc(courseId)}/draft`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ draftRevision, ...body }) }),
    mount: (courseId, lessonId, assetId, draftRevision) =>
      request(`/api/authoring/courses/${esc(courseId)}/draft/mount`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ lessonId, assetId, draftRevision }) }),
    unmount: (courseId, lessonId, draftRevision) =>
      request(`/api/authoring/courses/${esc(courseId)}/draft/lessons/${esc(lessonId)}/content`, { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ draftRevision }) }),
    rebase: (courseId, draftRevision) =>
      request(`/api/authoring/courses/${esc(courseId)}/draft/rebase`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ draftRevision }) }),
    validate: (courseId) => request(`/api/authoring/courses/${esc(courseId)}/validate`, { method: "POST" }),
    publish: (courseId, body, key) => request(`/api/authoring/courses/${esc(courseId)}/publish`, { method: "POST", headers: idempotencyHeaders(key), body: JSON.stringify(body) }),
    rollback: (courseId, fromRevisionId, key) => request(`/api/authoring/courses/${esc(courseId)}/rollback`, { method: "POST", headers: idempotencyHeaders(key), body: JSON.stringify({ fromRevisionId }) }),
    revisions: (courseId) => request(`/api/authoring/courses/${esc(courseId)}/revisions`)
  };
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `cd apps/learning-studio && pnpm exec vitest run tests/web/authoring-client.test.ts`
Expected: PASS (2 tests).

- [ ] **Step 5: Run typecheck**

Run: `cd apps/learning-studio && pnpm typecheck`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
cd /d/proj/learning_stack
git add apps/learning-studio/src/web/api/authoring-client.ts apps/learning-studio/tests/web/authoring-client.test.ts
git commit -m "feat(web): add typed authoring API client"
```

---

## Task 16: Authoring sidebar navigation + merged course library

**Files:**
- Modify: `src/web/app/App.tsx`
- Modify: `src/web/pages/AuthoringCoursesPage.tsx` (rewrite to merged library)
- Create: `src/web/pages/CreateCourseWizardPage.tsx` (placeholder)
- Create: `src/web/pages/CourseMapEditorPage.tsx` (placeholder)
- Create: `src/web/pages/AuthorRevisionsPage.tsx` (placeholder)
- Modify: `tests/web/App.test.tsx` (update the 制作 test to the merged library)
- Test: `tests/web/authoring-library.test.tsx`

- [ ] **Step 1: Write the failing test**

```tsx
// tests/web/authoring-library.test.tsx
// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../../src/web/app/App.js";
import type { AuthoringCourseSummary } from "../../src/shared/api-contracts.js";

const ROWS: AuthoringCourseSummary[] = [
  { id: "legacy-course", title: "旧课程", kind: "legacy", legacy: { importWarningCount: 2 }, hasUnpublishedChanges: false },
  { id: "my-course", title: "示例课程", kind: "authored", draft: { draftRevision: 8, updatedAt: "2026-09-02T00:00:00.000Z" }, published: { revisionId: "rev-3", publishedAt: "2026-09-02T00:00:00.000Z" }, hasUnpublishedChanges: true }
];

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

describe("authoring course library", () => {
  afterEach(() => {
    window.history.replaceState({}, "", "/");
    cleanup();
    vi.unstubAllGlobals();
  });

  it("shows the merged library with one row per course and a 新建课程 button", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "/api/authoring/courses") return json({ courses: ROWS });
      return json({ code: "NOT_FOUND" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<App />);
    await userEvent.setup().click(await screen.findByRole("link", { name: "制作" }));

    await waitFor(() => {
      expect(screen.getByText("示例课程")).toBeInTheDocument();
    });
    expect(screen.getByText(/已发布 rev-3 · 存在未发布草稿 draftRevision 8/)).toBeInTheDocument();
    expect(screen.getByText(/旧课程 · 2 条导入提醒/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "新建课程" })).toHaveAttribute("href", "/author/courses/new");
    // No fake progress or stats in the authoring library.
    expect(screen.queryByText(/连续|学习进度|统计/)).not.toBeInTheDocument();
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `cd apps/learning-studio && pnpm exec vitest run tests/web/authoring-library.test.tsx`
Expected: FAIL — old page has no 新建课程.

- [ ] **Step 3: Write the implementation**

Rewrite `src/web/pages/AuthoringCoursesPage.tsx`:

```tsx
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { createAuthoringClient, type AuthoringClient } from "../api/authoring-client.js";
import type { AuthoringCourseSummary } from "../../shared/api-contracts.js";

type LibraryState =
  | { phase: "loading" }
  | { phase: "error"; message: string }
  | { phase: "done"; courses: AuthoringCourseSummary[] };

export function AuthoringCoursesPage({ client: clientProp }: { client?: AuthoringClient }) {
  const [client] = useState<AuthoringClient>(() => clientProp ?? createAuthoringClient());
  const [state, setState] = useState<LibraryState>({ phase: "loading" });

  const load = useCallback(async () => {
    setState({ phase: "loading" });
    try {
      const courses = await client.listCourses();
      setState({ phase: "done", courses });
    } catch (error) {
      setState({ phase: "error", message: error instanceof Error ? error.message : "未知错误" });
    }
  }, [client]);

  useEffect(() => {
    void load();
  }, [load]);

  const statusText = (course: AuthoringCourseSummary): string => {
    if (course.kind === "legacy" && course.legacy) {
      return course.legacy.importWarningCount > 0
        ? `旧课程 · ${course.legacy.importWarningCount} 条导入提醒`
        : "旧课程 · 无导入提醒";
    }
    if (course.draft && course.published) {
      return course.hasUnpublishedChanges
        ? `已发布 ${course.published.revisionId} · 存在未发布草稿 draftRevision ${course.draft.draftRevision}`
        : `已发布 ${course.published.revisionId} · 草稿已同步（draftRevision ${course.draft.draftRevision}）`;
    }
    if (course.draft) return `未发布 · 草稿 draftRevision ${course.draft.draftRevision}`;
    return "";
  };

  return (
    <section>
      <h1>课程库</h1>
      <p className="page-meta">创建新课程、编辑草稿并发布；旧课程保持只读。</p>
      <p>
        <Link className="button" to="/author/courses/new">新建课程</Link>
      </p>

      {state.phase === "error" && (
        <div className="error-panel" role="alert">
          <span>加载失败：{state.message}</span>
          <button type="button" className="button secondary" onClick={() => void load()}>重试</button>
        </div>
      )}

      {state.phase === "done" && (
        <ul className="author-course-list">
          {state.courses.map((course) => (
            <li key={course.id} className="author-course-row">
              <div className="author-course-main">
                <span className="course-title">{course.title}</span>
                <span className="course-id">{course.id}</span>
              </div>
              <p className="author-course-status">{statusText(course)}</p>
              {course.kind === "authored" && (
                <p className="author-course-actions">
                  <Link to={`/author/courses/${course.id}/map`}>编辑地图</Link>
                  {course.published && <Link to={`/author/revisions?course=${course.id}`}>发布记录</Link>}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}

      {state.phase === "loading" && <p role="status">正在加载课程库…</p>}
    </section>
  );
}
```

Update `src/web/app/App.tsx`: add authoring sidebar groups and routes.

```tsx
<nav className="side-nav" aria-label="工作区导航">
  <p className="side-nav-group">学习</p>
  <NavLink to="/learn/courses">课程</NavLink>
  <p className="side-nav-group">制作</p>
  <NavLink to="/author/courses">课程库</NavLink>
  <NavLink to="/author/revisions">发布记录</NavLink>
  <span className="side-nav-disabled">AI 任务（Slice 5）</span>
</nav>
```

```tsx
<Route path="/author/courses/new" element={<CreateCourseWizardPage />} />
<Route path="/author/courses/:courseId/map" element={<CourseMapEditorPage />} />
<Route path="/author/revisions" element={<AuthorRevisionsPage />} />
```

Add imports for the three pages in App.tsx. Minimal placeholders (real bodies arrive in Tasks 17/18/20):

```tsx
// src/web/pages/CreateCourseWizardPage.tsx
export function CreateCourseWizardPage() {
  return <section><h1>新建课程</h1><p className="muted">三步向导（下一任务实现）。</p></section>;
}
// src/web/pages/CourseMapEditorPage.tsx
export function CourseMapEditorPage() {
  return <section><h1>课程地图编辑器</h1><p className="muted">地图编辑（后续任务实现）。</p></section>;
}
// src/web/pages/AuthorRevisionsPage.tsx
export function AuthorRevisionsPage() {
  return <section><h1>发布记录</h1><p className="muted">发布与回滚（后续任务实现）。</p></section>;
}
```

Update `tests/web/App.test.tsx`: the 制作 workspace no longer shows the import report. Extend `createFetchMock` to answer `/api/authoring/courses` (before the final 404):

```tsx
    if (url === "/api/authoring/courses" && method === "GET") {
      return jsonResponse({
        courses: [
          { id: JLPT_COURSE.id, title: JLPT_COURSE.title, kind: "legacy", legacy: { importWarningCount: 2 }, hasUnpublishedChanges: false },
          { id: BITCOIN_COURSE.id, title: BITCOIN_COURSE.title, kind: "legacy", legacy: { importWarningCount: 1 }, hasUnpublishedChanges: false }
        ]
      });
    }
```

Replace the "switches to the 制作 workspace..." test:

```tsx
  it("switches to the 制作 workspace with the merged course library", async () => {
    const user = await renderApp(createFetchMock());

    await user.click(screen.getByRole("link", { name: "制作" }));

    expect(screen.getByRole("heading", { name: "课程库" })).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByText("JLPT N5 日语渐进式学习课程")).toBeInTheDocument();
    });
    expect(screen.getByText(/旧课程 · 2 条导入提醒/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "新建课程" })).toHaveAttribute("href", "/author/courses/new");
    expect(screen.queryByRole("button", { name: /继续学习/ })).not.toBeInTheDocument();
  });
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `cd apps/learning-studio && pnpm exec vitest run tests/web/authoring-library.test.tsx`
Expected: PASS (1 test).

- [ ] **Step 5: Run typecheck + full suite + build**

Run: `cd apps/learning-studio && pnpm typecheck && pnpm test && pnpm build`
Expected: PASS (all Slice 1 tests pass; the import-report assertions were intentionally superseded by the approved Slice 4 spec, which replaces that placeholder page).

- [ ] **Step 6: Commit**

```bash
cd /d/proj/learning_stack
git add apps/learning-studio/src/web/app/App.tsx apps/learning-studio/src/web/pages/AuthoringCoursesPage.tsx apps/learning-studio/src/web/pages/CreateCourseWizardPage.tsx apps/learning-studio/src/web/pages/CourseMapEditorPage.tsx apps/learning-studio/src/web/pages/AuthorRevisionsPage.tsx apps/learning-studio/tests/web/authoring-library.test.tsx apps/learning-studio/tests/web/App.test.tsx
git commit -m "feat(web): merged authoring course library with sidebar nav"
```

---

## Task 17: Create course wizard (three steps)

**Files:**
- Modify: `src/web/pages/CreateCourseWizardPage.tsx`
- Test: `tests/web/create-course-wizard.test.tsx`

> **UI approval pause point #1:** After this task is committed and the dev server is running, stop and wait for the user to review the wizard before proceeding to the map editor.

- [ ] **Step 1: Write the failing test**

```tsx
// tests/web/create-course-wizard.test.tsx
// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CreateCourseWizardPage } from "../../src/web/pages/CreateCourseWizardPage.js";
import type { CourseDraft } from "../../src/shared/authoring-contracts.js";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

const SAVED_DRAFT: CourseDraft = {
  id: "my-course",
  title: "我的课程",
  description: "",
  language: "zh-CN",
  layoutPreset: "workbook-two-column",
  modules: [{ id: "m1", title: "模块一", lessons: [{ id: "m1--l1", title: "第一课", goal: "" }] }],
  draftRevision: 1,
  createdByIdempotency: { key: "k", requestHash: "h" },
  baseContentRevisionId: null,
  expectedPublishedRevisionId: null,
  updatedAt: "2026-09-02T00:00:00.000Z"
};

describe("create course wizard", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("walks through the three steps and saves with an Idempotency-Key", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "/api/authoring/courses" && init?.method === "POST") return json(SAVED_DRAFT, 201);
      return json({ code: "NOT_FOUND" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={["/author/courses/new"]}>
        <Routes>
          <Route path="/author/courses/new" element={<CreateCourseWizardPage />} />
        </Routes>
      </MemoryRouter>
    );

    // Step 1: basic info.
    expect(screen.getByRole("heading", { name: "新建课程" })).toBeInTheDocument();
    await user.type(screen.getByLabelText(/标题/), "我的课程");
    await user.type(screen.getByLabelText(/slug/), "my-course");
    await user.type(screen.getByLabelText(/语言/), "zh-CN");
    await user.click(screen.getByRole("button", { name: /下一步/ }));

    // Step 2: modules and lessons.
    expect(screen.getByRole("heading", { name: "模块与章节" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "添加模块" }));
    await user.type(screen.getByLabelText(/模块 1 标题/), "模块一");
    await user.click(screen.getByRole("button", { name: /模块一.*添加章节/ }));
    await user.type(screen.getByLabelText(/章节 1 标题/), "第一课");
    await user.click(screen.getByRole("button", { name: /下一步/ }));

    // Step 3: summary + save.
    expect(screen.getByRole("heading", { name: "确认与保存" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /保存草稿/ }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalled();
    });
    const createCall = fetchMock.mock.calls.find(([url, init]) => url === "/api/authoring/courses");
    expect(createCall).toBeTruthy();
    const headers = (createCall?.[1] as RequestInit)?.headers as Record<string, string>;
    expect(headers["Idempotency-Key"]).toBeTruthy();
    const body = JSON.parse((createCall?.[1] as RequestInit)?.body as string);
    expect(body).toMatchObject({ id: "my-course", title: "我的课程", modules: [{ title: "模块一" }] });
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `cd apps/learning-studio && pnpm exec vitest run tests/web/create-course-wizard.test.tsx`
Expected: FAIL — placeholder page.

- [ ] **Step 3: Write the implementation**

```tsx
// src/web/pages/CreateCourseWizardPage.tsx
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { createAuthoringClient, type AuthoringClient } from "../api/authoring-client.js";
import type { CreateCourseInput, CourseDraft, LayoutPreset } from "../../shared/authoring-contracts.js";

// Spec §3.3 author slug charset — no underscore.
const SLUG_RE = /^[a-z0-9][a-z0-9-]*$/;

interface NewLesson {
  key: string;
  id: string;
  title: string;
  goal: string;
}
interface NewModule {
  key: string;
  id: string;
  title: string;
  lessons: NewLesson[];
}

function makeId(parent: string | undefined, seq: number): string {
  return parent ? `${parent}--l${seq}` : `m${seq}`;
}

export function CreateCourseWizardPage({ client: clientProp }: { client?: AuthoringClient }) {
  const [client] = useState<AuthoringClient>(() => clientProp ?? createAuthoringClient());
  const navigate = useNavigate();

  // One idempotency key per logical create attempt; reused on retries.
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [title, setTitle] = useState("");
  const [slug, setSlug] = useState("");
  const [description, setDescription] = useState("");
  const [language, setLanguage] = useState("zh-CN");
  const [layoutPreset] = useState<LayoutPreset>("workbook-two-column");
  const [modules, setModules] = useState<NewModule[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const slugValid = SLUG_RE.test(slug);
  const step1Valid = title.trim() !== "" && slugValid && language.trim() !== "";
  const step2Valid =
    modules.length > 0 &&
    modules.every((module) => module.title.trim() !== "" && module.lessons.length > 0 && module.lessons.every((lesson) => lesson.title.trim() !== ""));

  const addModule = () => {
    const seq = modules.length + 1;
    setModules((prev) => [...prev, { key: crypto.randomUUID(), id: makeId(undefined, seq), title: "", lessons: [] }]);
  };

  const addLesson = (moduleKey: string) => {
    setModules((prev) =>
      prev.map((module) => {
        if (module.key !== moduleKey) return module;
        const seq = module.lessons.length + 1;
        return { ...module, lessons: [...module.lessons, { key: crypto.randomUUID(), id: makeId(module.id, seq), title: "", goal: "" }] };
      })
    );
  };

  const patch = (setter: (prev: NewModule[]) => NewModule[]) => setModules(setter);

  const save = async () => {
    setSaving(true);
    setError(null);
    const payload: CreateCourseInput = {
      id: slug,
      title,
      description,
      language,
      layoutPreset,
      modules: modules.map((module) => ({ id: module.id, title: module.title, lessons: module.lessons.map((lesson) => ({ id: lesson.id, title: lesson.title, goal: lesson.goal })) }))
    };
    try {
      const draft: CourseDraft = await client.createCourse(payload, idempotencyKey);
      navigate(`/author/courses/${draft.id}/map`, { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : "保存失败");
      setSaving(false);
    }
  };

  return (
    <section>
      <h1>新建课程</h1>
      <p className="page-meta">步骤 {step} / 3：{step === 1 ? "基本信息" : step === 2 ? "模块与章节" : "确认与保存"}</p>

      {error && (
        <div className="error-panel" role="alert">
          <span>{error}</span>
          <button type="button" className="button secondary" onClick={() => setError(null)}>关闭</button>
        </div>
      )}

      {step === 1 && (
        <div className="wizard-step">
          <label>标题 *<input type="text" value={title} onChange={(event) => setTitle(event.target.value)} /></label>
          <label>
            slug（课程 ID）*
            <input
              type="text"
              value={slug}
              onChange={(event) => setSlug(event.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))}
              aria-describedby="slug-hint"
            />
          </label>
          <p id="slug-hint" className="muted">{slugValid ? `完整 ID：${slug}` : "（需小写字母/数字/连字符，不含下划线）"}</p>
          <label>描述<textarea value={description} onChange={(event) => setDescription(event.target.value)} /></label>
          <label>语言 *<input type="text" value={language} onChange={(event) => setLanguage(event.target.value)} /></label>
          <p>
            <button type="button" className="button" disabled={!step1Valid} onClick={() => setStep(2)}>下一步</button>
          </p>
        </div>
      )}

      {step === 2 && (
        <div className="wizard-step">
          <h2>模块与章节</h2>
          {modules.length === 0 && <p className="muted">还没有模块，先添加一个。</p>}
          {modules.map((module, mi) => (
            <fieldset key={module.key} className="module-block">
              <legend>模块 {mi + 1}</legend>
              <label>
                模块 {mi + 1} 标题 *
                <input
                  type="text"
                  value={module.title}
                  onChange={(event) => patch((prev) => prev.map((m) => (m.key === module.key ? { ...m, title: event.target.value } : m)))}
                />
              </label>
              <button type="button" className="button secondary" aria-label={`${module.title || `模块 ${mi + 1}`} 添加章节`} onClick={() => addLesson(module.key)}>
                添加章节
              </button>
              <button type="button" className="button link-danger" onClick={() => patch((prev) => prev.filter((m) => m.key !== module.key))}>
                删除模块
              </button>
              <ul className="lesson-list">
                {module.lessons.map((lesson, li) => (
                  <li key={lesson.key}>
                    <label>
                      章节 {li + 1} 标题 *
                      <input
                        type="text"
                        value={lesson.title}
                        onChange={(event) =>
                          patch((prev) => prev.map((m) => (m.key === module.key ? { ...m, lessons: m.lessons.map((l) => (l.key === lesson.key ? { ...l, title: event.target.value } : l)) } : m)))
                        }
                      />
                    </label>
                    <button
                      type="button"
                      className="button link-danger"
                      onClick={() => patch((prev) => prev.map((m) => (m.key === module.key ? { ...m, lessons: m.lessons.filter((l) => l.key !== lesson.key) } : m)))}
                    >
                      删除
                    </button>
                  </li>
                ))}
              </ul>
            </fieldset>
          ))}
          <p>
            <button type="button" className="button secondary" onClick={addModule}>添加模块</button>
          </p>
          <p>
            <button type="button" className="button secondary" onClick={() => setStep(1)}>上一步</button>
            <button type="button" className="button" disabled={!step2Valid} onClick={() => setStep(3)}>下一步</button>
          </p>
        </div>
      )}

      {step === 3 && (
        <div className="wizard-step">
          <h2>确认与保存</h2>
          <dl className="summary-list">
            <dt>标题</dt><dd>{title}</dd>
            <dt>完整 ID</dt><dd>{slug}</dd>
            <dt>语言</dt><dd>{language}</dd>
            <dt>布局</dt><dd>{layoutPreset}</dd>
            <dt>模块</dt>
            <dd>
              <ul>
                {modules.map((module) => (
                  <li key={module.key}>{module.title} · {module.lessons.length} 个章节</li>
                ))}
              </ul>
            </dd>
          </dl>
          <p>
            <button type="button" className="button secondary" onClick={() => setStep(2)}>上一步</button>
            <button type="button" className="button" disabled={saving} onClick={() => void save()}>
              {saving ? "保存中…" : "保存草稿"}
            </button>
          </p>
          <p className="muted"><Link to="/author/courses">返回课程库</Link></p>
        </div>
      )}
    </section>
  );
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `cd apps/learning-studio && pnpm exec vitest run tests/web/create-course-wizard.test.tsx`
Expected: PASS (1 test).

- [ ] **Step 5: Run typecheck + full suite + build**

Run: `cd apps/learning-studio && pnpm typecheck && pnpm test && pnpm build`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
cd /d/proj/learning_stack
git add apps/learning-studio/src/web/pages/CreateCourseWizardPage.tsx apps/learning-studio/tests/web/create-course-wizard.test.tsx
git commit -m "feat(web): three-step create course wizard"
```

- [ ] **Step 7: STOP — UI review pause point #1**

Run `pnpm dev` in `apps/learning-studio` and hand the wizard to the user for visual/UX review (390px and 1280px). Do not proceed to the map editor until the user approves.

---

## Task 18: Course map editor (module/lesson tree + save)

**Files:**
- Modify: `src/web/pages/CourseMapEditorPage.tsx`
- Test: `tests/web/course-map-editor.test.tsx`

> **UI approval pause point #2:** After this task is committed, stop and wait for the user to review the map editor before building publish/revisions UI.

- [ ] **Step 1: Write the failing test**

```tsx
// tests/web/course-map-editor.test.tsx
// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CourseMapEditorPage } from "../../src/web/pages/CourseMapEditorPage.js";
import type { CourseDraft } from "../../src/shared/authoring-contracts.js";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

const DRAFT: CourseDraft = {
  id: "my-course",
  title: "我的课程",
  description: "",
  language: "zh-CN",
  layoutPreset: "workbook-two-column",
  modules: [{ id: "m1", title: "模块一", lessons: [{ id: "m1--l1", title: "第一课", goal: "", content: null }] }],
  draftRevision: 3,
  createdByIdempotency: { key: "k", requestHash: "h" },
  baseContentRevisionId: null,
  expectedPublishedRevisionId: null,
  updatedAt: "2026-09-02T00:00:00.000Z"
};

describe("course map editor", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("loads the draft, edits a lesson title, saves, and surfaces a stale save", async () => {
    let current = DRAFT;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "/api/authoring/courses/my-course/draft" && !init?.method) {
        return json({ draft: { ...current, expectedPublishedRevisionId: null } });
      }
      if (url === "/api/authoring/courses/my-course/draft" && init?.method === "PUT") {
        const body = JSON.parse(String(init.body)) as { draftRevision: number };
        if (body.draftRevision !== current.draftRevision) return json({ code: "DRAFT_STALE" }, 409);
        current = { ...current, draftRevision: current.draftRevision + 1, modules: (JSON.parse(String(init.body)) as { modules: CourseDraft["modules"] }).modules };
        return json(current);
      }
      return json({ code: "NOT_FOUND" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={["/author/courses/my-course/map"]}>
        <Routes>
          <Route path="/author/courses/:courseId/map" element={<CourseMapEditorPage />} />
        </Routes>
      </MemoryRouter>
    );

    expect(await screen.findByRole("heading", { name: "课程地图 · 我的课程" })).toBeInTheDocument();
    expect(screen.getByText("模块一")).toBeInTheDocument();

    const titleInput = screen.getByLabelText(/模块 1 章节 1 标题/) as HTMLInputElement;
    await user.clear(titleInput);
    await user.type(titleInput, "改后的章节");
    await user.click(screen.getByRole("button", { name: "保存" }));

    await waitFor(() => {
      expect(screen.getByText(/已保存/)).toBeInTheDocument();
    });
    const putCall = fetchMock.mock.calls.find(([url, init]) => url === "/api/authoring/courses/my-course/draft" && init?.method === "PUT");
    expect(putCall).toBeTruthy();
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `cd apps/learning-studio && pnpm exec vitest run tests/web/course-map-editor.test.tsx`
Expected: FAIL — placeholder page.

- [ ] **Step 3: Write the implementation**

```tsx
// src/web/pages/CourseMapEditorPage.tsx
import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { createAuthoringClient, type AuthoringClient, ApiError } from "../api/authoring-client.js";
import type { CourseDraft, ModuleDraft } from "../../shared/authoring-contracts.js";

type EditorState =
  | { phase: "loading" }
  | { phase: "error"; message: string }
  | { phase: "ready"; draft: CourseDraft; working: ModuleDraft[]; dirty: boolean; saving: boolean };

export function CourseMapEditorPage({ client: clientProp }: { client?: AuthoringClient }) {
  const { courseId = "" } = useParams();
  const [client] = useState<AuthoringClient>(() => clientProp ?? createAuthoringClient());
  const [state, setState] = useState<EditorState>({ phase: "loading" });
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setState({ phase: "loading" });
    try {
      const draft = await client.getDraft(courseId);
      setState({ phase: "ready", draft, working: structuredClone(draft.modules), dirty: false, saving: false });
    } catch (error) {
      setState({ phase: "error", message: error instanceof Error ? error.message : "未知错误" });
    }
  }, [client, courseId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (state.phase === "loading") return <p role="status">正在加载草稿…</p>;
  if (state.phase === "error") {
    return (
      <section>
        <h1>课程地图</h1>
        <div className="error-panel" role="alert">
          <span>{state.message}</span>
          <button type="button" className="button secondary" onClick={() => void load()}>重试</button>
        </div>
      </section>
    );
  }

  const updateModuleTitle = (index: number, value: string) => {
    setState((prev) => {
      if (prev.phase !== "ready") return prev;
      const working = structuredClone(prev.working);
      working[index].title = value;
      return { ...prev, working, dirty: true };
    });
  };

  const updateLessonTitle = (mi: number, li: number, value: string) => {
    setState((prev) => {
      if (prev.phase !== "ready") return prev;
      const working = structuredClone(prev.working);
      working[mi].lessons[li].title = value;
      return { ...prev, working, dirty: true };
    });
  };

  const addModule = () => {
    setState((prev) => {
      if (prev.phase !== "ready") return prev;
      const seq = prev.working.length + 1;
      return { ...prev, working: [...prev.working, { id: `m${seq}`, title: "", lessons: [] }], dirty: true };
    });
  };

  const addLesson = (mi: number) => {
    setState((prev) => {
      if (prev.phase !== "ready") return prev;
      const working = structuredClone(prev.working);
      const seq = working[mi].lessons.length + 1;
      working[mi].lessons.push({ id: `${working[mi].id}--l${seq}`, title: "", goal: "", content: null });
      return { ...prev, working, dirty: true };
    });
  };

  const removeModule = (mi: number) => {
    setState((prev) => (prev.phase === "ready" ? { ...prev, working: prev.working.filter((_, i) => i !== mi), dirty: true } : prev));
  };

  const removeLesson = (mi: number, li: number) => {
    setState((prev) => {
      if (prev.phase !== "ready") return prev;
      const working = structuredClone(prev.working);
      working[mi].lessons = working[mi].lessons.filter((_, i) => i !== li);
      return { ...prev, working, dirty: true };
    });
  };

  const save = async () => {
    if (state.phase !== "ready") return;
    setNotice(null);
    setState((prev) => (prev.phase === "ready" ? { ...prev, saving: true } : prev));
    try {
      const updated = await client.saveDraft(courseId, state.draft.draftRevision, { modules: state.working });
      setState({ phase: "ready", draft: updated, working: structuredClone(updated.modules), dirty: false, saving: false });
      setNotice("已保存");
    } catch (error) {
      setState((prev) => (prev.phase === "ready" ? { ...prev, saving: false } : prev));
      if (error instanceof ApiError && error.code === "DRAFT_STALE") {
        setNotice("他人已修改此草稿，需要刷新后重新编辑。");
      } else {
        setNotice(error instanceof Error ? error.message : "保存失败");
      }
    }
  };

  return (
    <section>
      <h1>课程地图 · {state.draft.title}</h1>
      <p className="page-meta">ID：{state.draft.id} · draftRevision {state.draft.draftRevision}</p>

      {notice && (
        <p className="notice" role="status">
          {notice}
          <button type="button" className="button link" onClick={() => setNotice(null)}>关闭</button>
        </p>
      )}

      <button type="button" className="button secondary" onClick={addModule}>添加模块</button>

      <ul className="map-module-list">
        {state.working.map((module, mi) => (
          <li key={module.id} className="map-module">
            <label>
              模块标题
              <input type="text" value={module.title} onChange={(event) => updateModuleTitle(mi, event.target.value)} aria-label={`模块 ${mi + 1} 标题`} />
            </label>
            <button type="button" className="button secondary" onClick={() => addLesson(mi)}>添加章节</button>
            <button type="button" className="button link-danger" onClick={() => removeModule(mi)}>删除模块</button>
            <ul className="map-lesson-list">
              {module.lessons.map((lesson, li) => (
                <li key={lesson.id}>
                  <label>
                    章节标题
                    <input type="text" value={lesson.title} onChange={(event) => updateLessonTitle(mi, li, event.target.value)} aria-label={`模块 ${mi + 1} 章节 ${li + 1} 标题`} />
                  </label>
                  <button type="button" className="button link-danger" onClick={() => removeLesson(mi, li)}>删除</button>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>

      <p className="editor-actions">
        <button type="button" className="button" disabled={state.saving || !state.dirty} onClick={() => void save()}>
          {state.saving ? "保存中…" : "保存"}
        </button>
        <Link to="/author/courses">返回课程库</Link>
      </p>
    </section>
  );
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `cd apps/learning-studio && pnpm exec vitest run tests/web/course-map-editor.test.tsx`
Expected: PASS (1 test).

- [ ] **Step 5: Run typecheck + full suite + build**

Run: `cd apps/learning-studio && pnpm typecheck && pnpm test && pnpm build`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
cd /d/proj/learning_stack
git add apps/learning-studio/src/web/pages/CourseMapEditorPage.tsx apps/learning-studio/tests/web/course-map-editor.test.tsx
git commit -m "feat(web): course map editor with module/lesson tree and save"
```

- [ ] **Step 7: STOP — UI review pause point #2**

Run `pnpm dev` and hand the map editor to the user for visual/UX review (including save and stale-save behavior). Do not proceed until the user approves.

---

> ⏸ **PAUSED（2026-09-03，架构纠偏）** — 本 Task 及其后续 Task 20–23 暂停；按 [2026-09-03-learning-studio-ai-first-version-runtime-design.md](../specs/2026-09-03-learning-studio-ai-first-version-runtime-design.md) 执行前不得实现。

## Task 19: Map editor — mount/unmount content + sandbox preview + validate

**Files:**
- Modify: `src/web/pages/CourseMapEditorPage.tsx`
- Test: `tests/web/course-map-editor-mount.test.tsx`

- [ ] **Step 1: Write the failing test**

```tsx
// tests/web/course-map-editor-mount.test.tsx
// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CourseMapEditorPage } from "../../src/web/pages/CourseMapEditorPage.js";
import type { CourseDraft } from "../../src/shared/authoring-contracts.js";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

const DRAFT: CourseDraft = {
  id: "my-course",
  title: "我的课程",
  description: "",
  language: "zh-CN",
  layoutPreset: "workbook-two-column",
  modules: [{ id: "m1", title: "模块一", lessons: [{ id: "m1--l1", title: "第一课", goal: "", content: null }] }],
  draftRevision: 3,
  createdByIdempotency: { key: "k", requestHash: "h" },
  baseContentRevisionId: null,
  expectedPublishedRevisionId: null,
  updatedAt: "2026-09-02T00:00:00.000Z"
};

const MOUNTED: CourseDraft = {
  ...DRAFT,
  draftRevision: 4,
  modules: [{ id: "m1", title: "模块一", lessons: [{ id: "m1--l1", title: "第一课", goal: "", content: { type: "legacy-html", assetId: "legacy-1", file: "lessons/m1--l1.html" } }] }]
};

describe("course map editor mount/unmount", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("mounts a catalog asset, shows the sandbox preview, validates, then unmounts", async () => {
    let draft = DRAFT;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "/api/authoring/courses/my-course/draft" && !init?.method) {
        return json({ draft: { ...draft, expectedPublishedRevisionId: null } });
      }
      if (url === "/api/authoring/courses/my-course/draft/mount" && init?.method === "POST") {
        draft = MOUNTED;
        return json(draft);
      }
      if (url === "/api/authoring/courses/my-course/draft/lessons/m1--l1/content" && init?.method === "DELETE") {
        draft = DRAFT;
        return json(draft);
      }
      if (url === "/api/authoring/courses/my-course/draft/assets/m1--l1") {
        return new Response("<!doctype html><title>旧内容</title>", { status: 200, headers: { "Content-Type": "text/html" } });
      }
      if (url === "/api/authoring/courses/my-course/validate" && init?.method === "POST") {
        return json({ valid: draft.modules[0].lessons[0].content !== null, errors: [] });
      }
      if (url === "/api/courses") {
        return json({ courses: [{ id: "src-course", title: "旧课程", source: "legacy", status: "not-started", currentVersion: null, versions: [], legacyAssets: [{ id: "legacy-1", kind: "lesson", label: "旧学习页" }], warningCount: 0 }] });
      }
      return json({ code: "NOT_FOUND" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={["/author/courses/my-course/map"]}>
        <Routes>
          <Route path="/author/courses/:courseId/map" element={<CourseMapEditorPage />} />
        </Routes>
      </MemoryRouter>
    );

    expect(await screen.findByText("模块一")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /挂载内容/ })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /挂载内容/ }));
    await user.selectOptions(screen.getByRole("combobox", { name: /选择要挂载的旧内容/ }), "legacy-1");

    const frame = await screen.findByTitle("内容预览");
    expect(frame.tagName).toBe("IFRAME");
    await waitFor(() => {
      expect(screen.getByText(/已挂载/)).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: /校验/ }));
    await waitFor(() => {
      expect(screen.getByText(/校验通过/)).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: /卸载/ }));
    await waitFor(() => {
      expect(screen.queryByText(/已挂载/)).not.toBeInTheDocument();
    });
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `cd apps/learning-studio && pnpm exec vitest run tests/web/course-map-editor-mount.test.tsx`
Expected: FAIL — no mount controls.

- [ ] **Step 3: Write the implementation**

Extend `CourseMapEditorPage.tsx` with mount/preview/validate state and handlers, plus the asset picker. Add to the component body:

```tsx
  const [assets, setAssets] = useState<Array<{ id: string; label: string }>>([]);
  const [mountingFor, setMountingFor] = useState<string | null>(null);
  const [previewLesson, setPreviewLesson] = useState<string | null>(null);
  const [validation, setValidation] = useState<{ valid: boolean; errors: Array<{ code: string; message: string }> } | null>(null);

  // Discover mountable legacy lesson assets across all legacy courses.
  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const response = await fetch("/api/courses");
        if (!response.ok) return;
        const body = (await response.json()) as { courses: Array<{ source: string; title: string; legacyAssets: Array<{ id: string; kind: string; label: string }> }> };
        const rows = body.courses.filter((course) => course.source === "legacy").flatMap((course) =>
          (course.legacyAssets ?? []).filter((asset) => asset.kind === "lesson").map((asset) => ({ id: asset.id, label: `${course.title} · ${asset.label}` }))
        );
        if (alive) setAssets(rows);
      } catch {
        if (alive) setAssets([]);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const mountWith = async (lessonId: string, assetId: string) => {
    if (state.phase !== "ready") return;
    try {
      const updated = await client.mount(courseId, lessonId, assetId, state.draft.draftRevision);
      setState({ phase: "ready", draft: updated, working: structuredClone(updated.modules), dirty: false, saving: false });
      setMountingFor(null);
      setPreviewLesson(lessonId);
      setNotice("已挂载内容");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "挂载失败");
    }
  };

  const unmount = async (lessonId: string) => {
    if (state.phase !== "ready") return;
    try {
      const updated = await client.unmount(courseId, lessonId, state.draft.draftRevision);
      setState({ phase: "ready", draft: updated, working: structuredClone(updated.modules), dirty: false, saving: false });
      if (previewLesson === lessonId) setPreviewLesson(null);
      setNotice("已卸载内容");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "卸载失败");
    }
  };

  const validate = async () => {
    const result = await client.validate(courseId);
    setValidation(result);
  };
```

Render inside each lesson row (replacing the bare title input block) and the validate control:

```tsx
                <div className="lesson-content-actions">
                  {lesson.content === null ? (
                    <>
                      <button type="button" className="button secondary" onClick={() => setMountingFor(lesson.id)}>挂载内容</button>
                      {mountingFor === lesson.id && (
                        <div className="asset-picker">
                          <select aria-label="选择要挂载的旧内容" defaultValue="" onChange={(event) => { if (event.target.value) void mountWith(lesson.id, event.target.value); }}>
                            <option value="" disabled>选择资产…</option>
                            {assets.map((asset) => <option key={asset.id} value={asset.id}>{asset.label}</option>)}
                          </select>
                        </div>
                      )}
                    </>
                  ) : (
                    <>
                      <button type="button" className="button secondary" onClick={() => setPreviewLesson(lesson.id)}>预览</button>
                      <button type="button" className="button link-danger" onClick={() => void unmount(lesson.id)}>卸载</button>
                    </>
                  )}
                </div>
                {previewLesson === lesson.id && lesson.content !== null && (
                  <div className="sandbox-preview">
                    <iframe
                      title="内容预览"
                      sandbox=""
                      src={`/api/authoring/courses/${encodeURIComponent(courseId)}/draft/assets/${encodeURIComponent(lesson.id)}`}
                    />
                    <button type="button" className="button secondary" onClick={() => setPreviewLesson(null)}>关闭预览</button>
                  </div>
                )}
```

Add the validate button next to 保存 and render the result:

```tsx
        <button type="button" className="button secondary" onClick={() => void validate()}>校验</button>
        {validation && (
          <div className={validation.valid ? "validation-ok" : "validation-fail"} role="status">
            {validation.valid ? "校验通过" : `校验未通过：${validation.errors.map((error) => error.message).join("；")}`}
          </div>
        )}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `cd apps/learning-studio && pnpm exec vitest run tests/web/course-map-editor-mount.test.tsx`
Expected: PASS (1 test).

- [ ] **Step 5: Run typecheck + full suite**

Run: `cd apps/learning-studio && pnpm typecheck && pnpm test`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
cd /d/proj/learning_stack
git add apps/learning-studio/src/web/pages/CourseMapEditorPage.tsx apps/learning-studio/tests/web/course-map-editor-mount.test.tsx
git commit -m "feat(web): mount, preview, and validate content in map editor"
```

---

## Task 20: Publish + revisions + rollback page

**Files:**
- Modify: `src/web/pages/AuthorRevisionsPage.tsx`
- Test: `tests/web/author-revisions.test.tsx`

- [ ] **Step 1: Write the failing test**

```tsx
// tests/web/author-revisions.test.tsx
// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthorRevisionsPage } from "../../src/web/pages/AuthorRevisionsPage.js";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

describe("author revisions page", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("publishes the current draft and rolls back to the previous revision", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "/api/authoring/courses" && !init?.method) {
        return json({
          courses: [
            { id: "my-course", title: "我的课程", kind: "authored", draft: { draftRevision: 4, updatedAt: "2026-09-02T00:00:00.000Z" }, published: { revisionId: "rev-1", publishedAt: "2026-09-02T00:00:00.000Z" }, hasUnpublishedChanges: true }
          ]
        });
      }
      if (url === "/api/authoring/courses/my-course/publish" && init?.method === "POST") {
        return json({ revisionId: "rev-2", publishedAt: "2026-09-02T01:00:00.000Z" });
      }
      if (url === "/api/authoring/courses/my-course/rollback" && init?.method === "POST") {
        return json({ revisionId: "rev-1" });
      }
      return json({ code: "NOT_FOUND" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={["/author/revisions"]}>
        <Routes>
          <Route path="/author/revisions" element={<AuthorRevisionsPage />} />
        </Routes>
      </MemoryRouter>
    );

    expect(await screen.findByText("我的课程")).toBeInTheDocument();
    expect(screen.getByText(/当前 rev-1/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /发布/ }));
    await waitFor(() => {
      expect(screen.getByText(/已发布 rev-2/)).toBeInTheDocument();
    });

    await user.click(screen.getByRole("button", { name: /回滚到上一修订/ }));
    await waitFor(() => {
      expect(screen.getByText(/已回滚到 rev-1/)).toBeInTheDocument();
    });
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `cd apps/learning-studio && pnpm exec vitest run tests/web/author-revisions.test.tsx`
Expected: FAIL — placeholder page.

- [ ] **Step 3: Write the implementation**

```tsx
// src/web/pages/AuthorRevisionsPage.tsx
import { useCallback, useEffect, useState } from "react";
import { createAuthoringClient, type AuthoringClient, ApiError } from "../api/authoring-client.js";
import type { AuthoringCourseSummary } from "../../shared/api-contracts.js";

type State =
  | { phase: "loading" }
  | { phase: "error"; message: string }
  | { phase: "ready"; courses: AuthoringCourseSummary[]; notice: string | null };

export function AuthorRevisionsPage({ client: clientProp }: { client?: AuthoringClient }) {
  const [client] = useState<AuthoringClient>(() => clientProp ?? createAuthoringClient());
  const [state, setState] = useState<State>({ phase: "loading" });

  const load = useCallback(async () => {
    setState({ phase: "loading" });
    try {
      const courses = (await client.listCourses()).filter((course) => course.kind === "authored");
      setState({ phase: "ready", courses, notice: null });
    } catch (error) {
      setState({ phase: "error", message: error instanceof Error ? error.message : "未知错误" });
    }
  }, [client]);

  useEffect(() => {
    void load();
  }, [load]);

  const setNotice = (message: string) =>
    setState((prev) => (prev.phase === "ready" ? { ...prev, notice: message } : prev));

  const publish = async (course: AuthoringCourseSummary) => {
    if (!course.draft) return;
    try {
      const result = await client.publish(course.id, { draftRevision: course.draft.draftRevision, expectedPublishedRevisionId: course.published?.revisionId ?? null }, crypto.randomUUID());
      await load();
      setNotice(`已发布 ${result.revisionId}`);
    } catch (error) {
      if (error instanceof ApiError && error.code === "BASELINE_CHANGED") {
        setNotice("草稿基于已回滚的修订：需要「以当前版本为新基线」或放弃草稿。");
      } else {
        setNotice(error instanceof Error ? error.message : "发布失败");
      }
    }
  };

  const rebase = async (course: AuthoringCourseSummary) => {
    if (!course.draft) return;
    try {
      await client.rebase(course.id, course.draft.draftRevision);
      await load();
      setNotice("已以当前版本为新基线");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "重设基线失败");
    }
  };

  const rollback = async (course: AuthoringCourseSummary) => {
    if (!course.published) return;
    try {
      const result = await client.rollback(course.id, course.published.revisionId, crypto.randomUUID());
      await load();
      setNotice(`已回滚到 ${result.revisionId}`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "回滚失败");
    }
  };

  if (state.phase === "loading") return <p role="status">正在加载发布记录…</p>;
  if (state.phase === "error") {
    return (
      <section>
        <h1>发布记录</h1>
        <div className="error-panel" role="alert">
          <span>{state.message}</span>
          <button type="button" className="button secondary" onClick={() => void load()}>重试</button>
        </div>
      </section>
    );
  }

  return (
    <section>
      <h1>发布记录</h1>
      {state.notice && (
        <p className="notice" role="status">
          {state.notice}
          <button type="button" className="button link" onClick={() => setNotice("")}>关闭</button>
        </p>
      )}
      {state.courses.length === 0 && <p className="muted">还没有可发布的课程。</p>}
      <ul className="revision-list">
        {state.courses.map((course) => (
          <li key={course.id} className="revision-row">
            <div className="revision-main">
              <span className="course-title">{course.title}</span>
              <span className="muted">{course.id}</span>
            </div>
            <div className="revision-current">
              {course.published ? `当前 ${course.published.revisionId}` : "未发布"}
              {course.draft && ` · 草稿 draftRevision ${course.draft.draftRevision}`}
              {course.draft && course.published && course.hasUnpublishedChanges && " · 有未发布变更"}
            </div>
            <div className="revision-actions">
              {course.draft && (
                <button type="button" className="button" onClick={() => void publish(course)}>发布</button>
              )}
              {course.published && (
                <button type="button" className="button secondary" onClick={() => void rollback(course)}>回滚到上一修订</button>
              )}
            </div>
            {course.draft && course.published && course.hasUnpublishedChanges && (
              <p>
                <button type="button" className="button link" onClick={() => void rebase(course)}>以当前版本为新基线</button>
              </p>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
```

> The rollback button is always rendered for published courses; the service itself rejects a rollback when no earlier revision exists (`REVISION_NOT_FOUND`, surfaced as a notice). This keeps the UI simple and the invariant server-side.

- [ ] **Step 4: Run the test to verify it passes**

Run: `cd apps/learning-studio && pnpm exec vitest run tests/web/author-revisions.test.tsx`
Expected: PASS (1 test).

- [ ] **Step 5: Run typecheck + full suite + build**

Run: `cd apps/learning-studio && pnpm typecheck && pnpm test && pnpm build`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
cd /d/proj/learning_stack
git add apps/learning-studio/src/web/pages/AuthorRevisionsPage.tsx apps/learning-studio/tests/web/author-revisions.test.tsx
git commit -m "feat(web): publish, rollback, and baseline-conflict handling"
```

---

## Task 21: Learning pages for published courses

**Files:**
- Create: `src/web/pages/PublishedLessonPage.tsx`
- Modify: `src/web/pages/CourseCatalogPage.tsx` (published cards)
- Modify: `src/web/pages/CourseDetailPage.tsx` (published branch)
- Modify: `src/web/api/catalog-client.ts` (widen DTOs)
- Modify: `src/web/app/App.tsx` (lesson route)
- Test: `tests/web/published-course.test.tsx`

- [ ] **Step 1: Write the failing test**

```tsx
// tests/web/published-course.test.tsx
// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CourseDetailPage } from "../../src/web/pages/CourseDetailPage.js";
import { PublishedLessonPage } from "../../src/web/pages/PublishedLessonPage.js";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

const PUBLISHED = {
  source: "published",
  id: "pub-course",
  title: "已发布课程",
  status: "not-started",
  publishedRevisionId: "rev-1",
  publishedAt: "2026-09-02T00:00:00.000Z",
  language: "zh-CN",
  layoutPreset: "workbook-two-column",
  modules: [{ id: "m1", title: "模块一", lessons: [{ id: "m1--l1", title: "第一课" }] }]
};

describe("published course detail", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("renders the published map and opens the sandboxed lesson", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "/api/courses/pub-course") return json({ course: PUBLISHED, warnings: [] });
      if (url === "/api/courses/pub-course/revisions/rev-1/lessons/m1--l1") {
        return json({ id: "m1--l1", title: "第一课", goal: "目标", renderer: "legacy-html", contentRef: { assetId: "m1--l1" } });
      }
      if (url === "/api/content/courses/pub-course/revisions/rev-1/assets/m1--l1") {
        return new Response("<!doctype html><title>内容</title>", { status: 200, headers: { "Content-Type": "text/html" } });
      }
      return json({ code: "NOT_FOUND" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={["/learn/courses/pub-course"]}>
        <Routes>
          <Route path="/learn/courses/:courseId" element={<CourseDetailPage />} />
          <Route path="/learn/courses/:courseId/revisions/:revisionId/lessons/:lessonId" element={<PublishedLessonPage />} />
        </Routes>
      </MemoryRouter>
    );

    expect(await screen.findByRole("heading", { name: "已发布课程" })).toBeInTheDocument();
    expect(screen.getByText("模块一")).toBeInTheDocument();
    const link = await screen.findByRole("link", { name: "打开课程内容：第一课" });
    expect(link).toHaveAttribute("href", "/learn/courses/pub-course/revisions/rev-1/lessons/m1--l1");

    await user.click(link);
    const frame = await screen.findByTitle("第一课 · pub-course");
    expect(frame.tagName).toBe("IFRAME");
    expect(frame).toHaveAttribute("sandbox", "");
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `cd apps/learning-studio && pnpm exec vitest run tests/web/published-course.test.tsx`
Expected: FAIL — CourseDetailPage does not handle published courses; lesson route missing.

- [ ] **Step 3: Write the implementation**

Widen `src/web/api/catalog-client.ts`:

```ts
import type { CourseSummary, ImportWarning, LearningCourseSummary } from "../../shared/api-contracts.js";

export interface CatalogClient {
  listCourses(): Promise<{ courses: LearningCourseSummary[]; scannedAt: string }>;
  getCourse(courseId: string): Promise<{ course: LearningCourseSummary; warnings: ImportWarning[] }>;
  scanImports(): Promise<{ dryRun: true; courses: CourseSummary[]; warnings: ImportWarning[] }>;
}
```

Create `src/web/pages/PublishedLessonPage.tsx`:

```tsx
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";

export function PublishedLessonPage() {
  const { courseId = "", revisionId = "", lessonId = "" } = useParams();
  const [meta, setMeta] = useState<{ title: string; goal?: string } | null>(null);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const response = await fetch(`/api/courses/${encodeURIComponent(courseId)}/revisions/${encodeURIComponent(revisionId)}/lessons/${encodeURIComponent(lessonId)}`);
        if (alive && response.ok) setMeta((await response.json()) as { title: string; goal?: string });
      } catch {
        // keep meta null; the iframe src still resolves server-side
      }
    })();
    return () => {
      alive = false;
    };
  }, [courseId, revisionId, lessonId]);

  const title = meta ? `${meta.title} · ${courseId}` : "课程内容";
  return (
    <section>
      <p><Link to={`/learn/courses/${encodeURIComponent(courseId)}`}>返回课程</Link></p>
      <h1>{title}</h1>
      {meta?.goal && <p className="page-meta">{meta.goal}</p>}
      <iframe
        title={title}
        sandbox=""
        src={`/api/content/courses/${encodeURIComponent(courseId)}/revisions/${encodeURIComponent(revisionId)}/assets/${encodeURIComponent(lessonId)}`}
        className="sandbox-frame"
      />
      <p className="footnote">内容在沙箱中只读展示；学习进度与统计由后续切片提供。</p>
    </section>
  );
}
```

Modify `src/web/pages/CourseCatalogPage.tsx` so the card meta branches on source:

```tsx
import type { CourseSummary, LearningCourseSummary } from "../../shared/api-contracts.js";
// ...
type CatalogState =
  | { phase: "loading" }
  | { phase: "error"; message: string }
  | { phase: "ready"; courses: LearningCourseSummary[]; scannedAt: string };
// inside the card:
<span className="course-meta">
  {course.source === "published"
    ? `已发布 ${course.publishedRevisionId} · 共 ${course.modules.length} 个模块`
    : `当前版本 ${course.currentVersion ?? "—"} · 共 ${course.versions.length} 个版本`}
</span>
```

Modify `src/web/pages/CourseDetailPage.tsx`: widen the ready state and branch on source. Keep the existing legacy render unchanged below the early return.

```tsx
import type { ImportWarning, LearningCourseSummary } from "../../shared/api-contracts.js";
// ...
type DetailState =
  | { phase: "loading" }
  | { phase: "error"; message: string }
  | { phase: "ready"; course: LearningCourseSummary; warnings: ImportWarning[] };

export function CourseDetailPage({ client: clientProp }: { client?: CatalogClient }) {
  // ... load logic unchanged (client.getCourse) ...

  if (state.phase === "ready" && state.course.source === "published") {
    const course = state.course;
    return (
      <section>
        <Link to="/learn/courses" className="back-link">← 返回课程列表</Link>
        <h1>{course.title}</h1>
        <p className="detail-status-line">
          <span className="status-badge" data-status={course.status}>{statusLabel(course.status)}</span>
          <span className="detail-meta-inline">已发布 {course.publishedRevisionId} · {new Date(course.publishedAt).toLocaleString("zh-CN")}</span>
        </p>
        <p className="muted">语言 {course.language} · 布局 {course.layoutPreset}</p>
        {course.modules.map((module) => (
          <section key={module.id} className="published-module">
            <h2>{module.title}</h2>
            <ul>
              {module.lessons.map((lesson) => (
                <li key={lesson.id}>
                  <Link to={`/learn/courses/${encodeURIComponent(course.id)}/revisions/${encodeURIComponent(course.publishedRevisionId)}/lessons/${encodeURIComponent(lesson.id)}`}>
                    打开课程内容：{lesson.title}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
        <p className="footnote">旧版内容以只读沙箱 iframe 打开；Slice 1 不记录学习进度。</p>
      </section>
    );
  }
  // ... legacy render unchanged below (course narrowed to LegacyLearningCourseSummary) ...
```

> The legacy render references `state.course.versions` / `state.course.legacyAssets`; TypeScript narrows `course` to `LegacyLearningCourseSummary` after the `source === "published"` early return. `CourseSummary` remains the type returned by `scanImports` only. In `CourseDetailPage` the ready state now holds `LearningCourseSummary`; keep `statusLabel` and the legacy JSX as they are.

Add the lesson route to `src/web/app/App.tsx`:

```tsx
<Route path="/learn/courses/:courseId/revisions/:revisionId/lessons/:lessonId" element={<PublishedLessonPage />} />
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `cd apps/learning-studio && pnpm exec vitest run tests/web/published-course.test.tsx`
Expected: PASS (1 test).

- [ ] **Step 5: Run typecheck + full suite + build**

Run: `cd apps/learning-studio && pnpm typecheck && pnpm test && pnpm build`
Expected: PASS (legacy fakes in `App.test.tsx` are structurally `CourseSummary`; the `source` field is optional at runtime because the fetch mock bypasses the client's types, and the legacy branch checks only `source === "published"`).

- [ ] **Step 6: Commit**

```bash
cd /d/proj/learning_stack
git add apps/learning-studio/src/web/pages/PublishedLessonPage.tsx apps/learning-studio/src/web/pages/CourseCatalogPage.tsx apps/learning-studio/src/web/pages/CourseDetailPage.tsx apps/learning-studio/src/web/api/catalog-client.ts apps/learning-studio/src/web/app/App.tsx apps/learning-studio/tests/web/published-course.test.tsx
git commit -m "feat(web): learning view for published courses with sandboxed lessons"
```

---

## Task 22: Full-chain acceptance test

**Files:**
- Create: `tests/acceptance/slice-4.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// tests/acceptance/slice-4.test.ts
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { buildServer } from "../../src/server/app.js";
import { FileCourseCatalog } from "../../src/modules/catalog/file-course-catalog.js";
import { checkPublishedIntegrity } from "../../src/modules/authoring/integrity.js";

const tempRoots: string[] = [];
afterAll(async () => {
  await Promise.all(tempRoots.map((root) => rm(root, { recursive: true, force: true })));
});

describe("Slice 4 end-to-end acceptance", () => {
  it("creates, mounts, validates, publishes, reads, rolls back, and stays consistent without touching data/", async () => {
    const runtimeRoot = await mkdtemp(join(tmpdir(), "slice4-runtime-"));
    tempRoots.push(runtimeRoot);

    // A real (temp) data tree with one legacy course that has a mountable lesson.
    const dataRoot = await mkdtemp(join(tmpdir(), "slice4-data-"));
    tempRoots.push(dataRoot);
    const docs = join(dataRoot, "languages", "japanese", "jlpt-n5", "docs");
    await mkdir(docs, { recursive: true });
    await writeFile(join(docs, "course-state.json"), JSON.stringify({
      course: "JLPT N5",
      state: "current",
      currentVersion: "v1",
      versions: [{ id: "v1", title: "导学", status: "reviewing", learnHtml: "docs/v1_learn.html" }]
    }), "utf8");
    await writeFile(join(docs, "v1_learn.html"), "<!doctype html><title>旧学习页</title>", "utf8");

    const dataBefore = (await readdir(dataRoot, { recursive: true })).sort();

    const app = await buildServer({ catalog: new FileCourseCatalog(dataRoot), runtimeRoot });

    // 1. Create a new course (draftRevision 1).
    const create = await app.inject({
      method: "POST",
      url: "/api/authoring/courses",
      headers: { "idempotency-key": "create-1" },
      payload: { id: "my-course", title: "我的课程", description: "", language: "zh-CN", layoutPreset: "workbook-two-column", modules: [{ id: "m1", title: "模块一", lessons: [{ id: "m1--l1", title: "第一课", goal: "" }] }] }
    });
    expect(create.statusCode).toBe(201);

    // 2. Mount the legacy lesson asset (found through the legacy catalog) → draftRevision 2.
    const courses = await app.inject({ method: "GET", url: "/api/courses" });
    const legacyCourse = courses.json().courses.find((course: { id: string }) => course.id === "languages--japanese--jlpt-n5");
    const lessonAsset = legacyCourse.versions[0].legacyAssets.find((asset: { kind: string }) => asset.kind === "lesson");
    const mount = await app.inject({ method: "POST", url: "/api/authoring/courses/my-course/draft/mount", payload: { lessonId: "m1--l1", assetId: lessonAsset.id, draftRevision: 1 } });
    expect(mount.statusCode).toBe(200);

    // 3. Validate.
    const validate = await app.inject({ method: "POST", url: "/api/authoring/courses/my-course/validate" });
    expect(validate.json().valid).toBe(true);

    // 4. Publish → rev-1.
    const publish = await app.inject({ method: "POST", url: "/api/authoring/courses/my-course/publish", headers: { "idempotency-key": "pub-1" }, payload: { draftRevision: 2, expectedPublishedRevisionId: null } });
    expect(publish.json().revisionId).toBe("rev-1");

    // 5. The published course is learnable and sandboxed.
    const afterPublish = await app.inject({ method: "GET", url: "/api/courses" });
    const pubRow = afterPublish.json().courses.find((course: { id: string }) => course.id === "my-course");
    expect(pubRow.source).toBe("published");
    expect(pubRow.publishedRevisionId).toBe("rev-1");
    const content = await app.inject({ method: "GET", url: "/api/content/courses/my-course/revisions/rev-1/assets/m1--l1" });
    expect(content.statusCode).toBe(200);
    expect(content.headers["content-security-policy"]).toContain("sandbox");

    // 6. Spec §9.1: publishing the SAME draft with a NEW key returns the existing
    //    revision and does NOT create rev-2.
    const noop = await app.inject({ method: "POST", url: "/api/authoring/courses/my-course/publish", headers: { "idempotency-key": "pub-1b" }, payload: { draftRevision: 2, expectedPublishedRevisionId: "rev-1" } });
    expect(noop.json().revisionId).toBe("rev-1");
    const revisionsAfterNoop = (await app.inject({ method: "GET", url: "/api/authoring/courses/my-course/revisions" })).json();
    expect(revisionsAfterNoop.revisions).toHaveLength(1);

    // 7. Change the draft (title bump via PUT) → draftRevision 3, then publish rev-2.
    const bump = await app.inject({ method: "PUT", url: "/api/authoring/courses/my-course/draft", payload: { draftRevision: 2, title: "我的课程", description: "描述更新" } });
    expect(bump.json().draftRevision).toBe(3);
    const publish2 = await app.inject({ method: "POST", url: "/api/authoring/courses/my-course/publish", headers: { "idempotency-key": "pub-2" }, payload: { draftRevision: 3, expectedPublishedRevisionId: "rev-1" } });
    expect(publish2.json().revisionId).toBe("rev-2");

    // 8. Roll back to rev-1; the learning API reflects the rollback.
    const rollback = await app.inject({ method: "POST", url: "/api/authoring/courses/my-course/rollback", headers: { "idempotency-key": "rb-1" }, payload: { fromRevisionId: "rev-2" } });
    expect(rollback.json().revisionId).toBe("rev-1");
    const afterRollback = await app.inject({ method: "GET", url: "/api/courses" });
    const rolledBackRow = afterRollback.json().courses.find((course: { id: string }) => course.id === "my-course");
    expect(rolledBackRow.publishedRevisionId).toBe("rev-1");

    // 9. Publishing with a FRESH token but a STALE baseline (draft forked from
    //    rev-2, now rolled back to rev-1) → 409 BASELINE_CHANGED.
    const stalePublish = await app.inject({ method: "POST", url: "/api/authoring/courses/my-course/publish", headers: { "idempotency-key": "pub-3" }, payload: { draftRevision: 3, expectedPublishedRevisionId: "rev-1" } });
    expect(stalePublish.statusCode).toBe(409);
    expect(stalePublish.json().code).toBe("BASELINE_CHANGED");

    // 10. Integrity passes on the runtime tree (both revisions are valid packages).
    const integrity = await checkPublishedIntegrity(join(runtimeRoot, "published"));
    expect(integrity.courses).toHaveLength(1);
    expect(integrity.courses[0].ok).toBe(true);

    // 11. data/ is untouched.
    const dataAfter = (await readdir(dataRoot, { recursive: true })).sort();
    expect(dataAfter).toEqual(dataBefore);

    await app.close();
  });
});
```

- [ ] **Step 2: Run the test — first-run PASS expected**

Run: `cd apps/learning-studio && pnpm exec vitest run tests/acceptance/slice-4.test.ts`
Expected: PASS on the **first** run. Every route, store method, and behavioral guarantee this suite exercises was written and turned green in Tasks 2–21, so the suite must pass exactly as written — this is the final verification that the pieces compose, not a red→green step.

If any assertion is RED, STOP implementing: this is a real gap in an earlier task, not a defect in the test. Diagnose which task owns the failing route or behavior (route shape, idempotency, revision bookkeeping, baseline semantics), fix that underlying implementation, and re-run. Do **NOT** weaken or delete the assertion to force a green, and do not paper over the gap in this file.

- [ ] **Step 3: Run typecheck + full suite + build**

Run: `cd apps/learning-studio && pnpm typecheck && pnpm test && pnpm build`
Expected: PASS (all tests).

- [ ] **Step 4: Commit**

```bash
cd /d/proj/learning_stack
git add apps/learning-studio/tests/acceptance/slice-4.test.ts
git commit -m "test(acceptance): slice 4 full authoring-publish-rollback chain"
```

---

## Task 23: README ops documentation

**Files:**
- Modify: `apps/learning-studio/README.md`

- [ ] **Step 1: Write the documentation**

Add a Slice 4 section to `apps/learning-studio/README.md` covering:

- Workspaces: 学习（published courses + legacy sandbox）· 制作（课程库 / 新建课程 / 发布记录 / AI 任务占位）。
- Authoring loop: 新建课程（三步向导）→ 课程地图编辑 → 挂载旧内容 → 校验 → 发布 → 回滚。
- Runtime layout: `.learning-studio/drafts/`, `.learning-studio/published/<courseId>/current.json + rev-N/`, `.learning-studio/authoring/events.jsonl`, `.learning-studio/quarantine/`, `.learning-studio/exports/`.
- `data/` stays read-only; published content lives under `.learning-studio/published/`.
- Idempotency: create/publish/rollback require an `Idempotency-Key` header; keys persist across restarts.
- Concurrency token: the draft GET returns `expectedPublishedRevisionId` computed from `current.json`; the client echoes it when publishing. `BASELINE_CHANGED` requires an explicit rebase ("以当前版本为新基线").
- Publishing an unchanged draft returns the current revision (no new revision is created).
- Backup / restore: `POST /api/authoring/export` or stop the app and copy `.learning-studio/`; after restore run `POST /api/authoring/integrity`.
- Local run + test commands (unchanged from Slice 1).

- [ ] **Step 2: Verify `.gitignore` covers runtime dirs**

Run: `git -C /d/proj/learning_stack check-ignore .learning-studio` and `git -C /d/proj/learning_stack check-ignore .superpowers`
Expected: both print the path (ignored). If not, append to `.gitignore` and commit together.

- [ ] **Step 3: Run typecheck + full suite + build**

Run: `cd apps/learning-studio && pnpm typecheck && pnpm test && pnpm build`
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
cd /d/proj/learning_stack
git add apps/learning-studio/README.md
# only add .gitignore if it changed in step 2
git commit -m "docs(learning-studio): slice 4 authoring and publish operations"
```

---

## Self-Review

**Spec coverage:**
- §3.1 draft fields → Tasks 2, 8, 9 · §3.2 LessonContent union → Tasks 2, 10 · §3.3 slug rules/conflicts (`^[a-z0-9][a-z0-9-]*$`, no underscore) → Tasks 2, 8, 17 · §3.4 manifest/pointer → Tasks 5, 6 · §4.1 learning DTOs/routes → Tasks 13, 21 · §4.2 authoring routes → Tasks 14–20 · §4.3 error codes → Tasks 2, 14 · §5 validation → Tasks 10, 19 · §6.1 write classification → Tasks 8, 11, 12 · §6.2 three-state events (started/terminal share one id), runtime-I/O closure (abort when nothing committed, reconcile immediately when outcome unknown, never leave duplicate started events), auto-created log dir → Tasks 3, 8, 11, 12 · §6.3 publish steps + dual baseline + crash-point repair of draft metadata → Task 11 · §6.4 rollback (pointer switch, old revisions kept, draft untouched) → Task 11 · §6.5 startup recovery + baseline repair + orphan quarantine + `.publishing-*` cleanup → Task 12 · §6.6 concurrency semantics → Tasks 8, 11, 12 · §6.7 state transitions + rebase + no-silent-refresh + `hasUnpublishedChanges` derived → Tasks 9, 11, 12, 20 · §7 web UI → Tasks 16–21 · §8 backup/restore/integrity → Tasks 7, 12, 23 · §9.1 unit matrix including "same draft already published → return existing revision" + durable no-op key record → Task 11 tests #4–5 · §9.2 concurrency incl. the five fault-injection crash points + runtime-I/O closure tests → Task 12 crashpoints + runtime-faults files · §9.3 integration → Task 22 (first-run PASS) · §9.4 API/Web/acceptance → Tasks 14, 22.
- **Approved convention:** `expectedPublishedRevisionId` is computed on GET draft (Task 14 route) and never written back; saves only persist the informational mirror (Task 9 `commitDraft`).
- **Create DTO separation (fix #1):** `CreateCourseInput.modules` is typed `CreateModuleInput[]` whose lessons carry NO `content`; `LessonDraft.content` stays required (`LessonContent | null`) on stored drafts. The service parses `createCourseInputSchema` and materializes `content: null` when building the skeleton draft, so the wizard/tests can never typecheck or validate a draft with a missing content key (Tasks 2, 8; schema tests in Task 2; web client sends no content in Tasks 16–17).
- **No-op publish is durable (spec §9.1, fix #2):** publish returns the existing revision when the current `manifest.draftRevision` already equals the draft's `draftRevision`, AND emits a shared-id started→completed event under the request key (Task 11 implementation + test #4 = unchanged-draft behavior, test #5 = restart replay + same-key-different-body → 409 + acceptance step 6). The key therefore survives a restart and can never be silently reused.
- **No-op ordering (revision-4 fix 2):** publish runs the §6.3 step-3 dual baseline check (token → `PUBLISHED_CHANGED`, baseline → `BASELINE_CHANGED`) BEFORE the §9.1 unchanged-draft short circuit, so a stale token or forked baseline is always rejected even when the draft is unchanged. Task 11 adds a regression test for exactly that (unchanged draft + stale token → `PUBLISHED_CHANGED`; Step 4 counts 10 tests) — a no-op can no longer mask a concurrency violation.
- **Create parse order (revision-4 fix 4):** `createCourse` validates the WHOLE create DTO with `createCourseInputSchema` first (invalid/missing id → `400 INVALID_DRAFT`), then derives the id via `parseCourseId(parsedInput.data.id)` — the schema enforces `COURSE_ID_RE`, so parseCourseId is total and can never throw a raw error past the HTTP layer. `tests/authoring/authoring-routes.test.ts` gains an API-level invalid/missing-id test asserting 400 + `INVALID_DRAFT`, not 500 (Step 4 counts 5 tests).
- **Event id sharing & log dir:** terminal events explicitly carry the started event's id; the `authoring/` parent is auto-created (Task 3). The aborted branch is asserted via `latestTerminal` (Task 3, Task 12).
- **Complete runtime-I/O closure (spec §6.2, fix #3 + revision-4 fix 1):** create (Task 8), publish, and rollback (Task 11) each wrap their durable-mutation sequence in try/catch and, on a mid-flight error, call `await this.reconcileOne(started).catch(() => {})`, then read `latestTerminal(key)`. When the reconcile closed the event as `completed`, the method RETURNS the durable result (create returns its committed draft, publish its `PublishResult`, rollback its `{ revisionId }`) — a committed write never surfaces as a false 5xx — and only an `aborted` or still-open terminal rethrows the original error. `reconcileOne`'s publish-committed branch REPAIRS the draft baseline BEFORE appending completed — a failed repair leaves the started event OPEN so a later startupRecovery pass retries it instead of closing a broken record; its publish-aborted branch (revision-4 fix 3) quarantines matching orphans BEFORE appending `aborted`, propagating quarantine/listing errors so a failed move leaves the event open for a same-key retry or `startupRecovery` (a fresh `listRevisions` each pass makes re-moves impossible). The same key may retry after aborted. `startupRecovery`'s step-3 orphan sweep reuses `quarantineRevision` (Task 12).
- **UI pause points:** Task 17 (create wizard) and Task 18 (map editor) each end with an explicit STOP for user review.
- **Dependency order:** Slice 4 → Slice 2 → Slice 5. No structured content is produced in Slice 4 (validation rejects it, Task 10).
- **Type consistency:** `readPointer`/`listPublishedRevisions` are added in Task 12 and consumed by routes in Task 14; `revisionNumber` is defined in Task 5 and used in Tasks 11–12; `AuthoringClient` methods match the service methods and the route paths exactly; `LearningCourseSummary` is defined in Task 2 and consumed in Tasks 13/21; the crash-point tests reuse `writePointerForTest` from Task 9 and `writePublishedRevision` from Task 6; the runtime-fault tests spy on the exact store methods used by the service (`DraftStore.create`/`save`, `PublishedStore.writePointer`, `EventLog.appendTerminal`), so the `vi.spyOn(storeInstance, method)` names match the real `AuthoringService` deps.
- **Runtime-fault proof (fix #4 + revision-4 fix 1):** Task 12's `authoring-service-runtime-faults.test.ts` injects one-shot and persistent I/O failures into REAL create/publish/rollback calls (not hand-built states), proving each started event is closed immediately by the runtime catch closure and that a committed outcome is RETURNED, not rethrown — create draft-write fail → aborted+retry (rejects); create completed-log fail → the call returns the durable draft; publish pointer-write fail → aborted + orphan already in quarantine (rejects); publish completed-log fail → the call returns rev-1, nothing quarantined; one-off baseline-save fail → repaired and the call returns rev-1; persistent repair fail → nothing committed, so the call rethrows and the event stays OPEN until `startupRecovery` completes it; rollback pointer-write fail → aborted, pointer untouched (rejects); rollback completed-log fail → the call returns rev-1.
- **Task 22 first-run green (fix #4):** the acceptance suite is expected to PASS on its FIRST run. A red assertion means STOP and diagnose the owning task — the plan forbids weakening an assertion to force green.

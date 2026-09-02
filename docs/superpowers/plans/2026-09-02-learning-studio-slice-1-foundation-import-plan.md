# Learning Studio Slice 1: Foundation and Read-Only Import Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a locally runnable Learning Studio shell that discovers existing courses, normalizes their legacy state, exposes a read-only HTTP API, and opens existing course HTML in a sandboxed viewer without modifying source courses.

**Architecture:** Create one standalone pnpm application under `apps/learning-studio/`. Fastify owns filesystem access and exposes typed JSON/legacy HTML endpoints; React/Vite consumes only HTTP APIs. Catalog parsing, file discovery, legacy asset resolution, and UI are separate modules so later slices can add SQLite learning state and authoring without changing the read-only import contract.

**Tech Stack:** Node.js 24.9, pnpm 11.7, TypeScript, Fastify, Zod, React, Vite, Vitest, Testing Library.

**Spec:** `docs/superpowers/specs/2026-09-02-learning-studio-design.md`

## Global Constraints

- Application code lives under `apps/learning-studio/`.
- Published and legacy course files remain under `data/`; Slice 1 must not modify them.
- Runtime files belong under `.learning-studio/`; Slice 1 does not create a learning database yet.
- Frontend code never reads the filesystem directly; all course access crosses HTTP APIs.
- Existing status values are normalized with warnings rather than silently discarded.
- Legacy HTML is read-only and sandboxed; it cannot write structured question or Activity progress.
- Use stable IDs derived from course-relative paths, never display titles or array indexes.
- Keep the application a modular monolith; do not create separate deployable services or a multi-package workspace.
- Use test-driven development and commit after every task.
- Do not modify or stage unrelated dirty-worktree files.

---

## File Structure

```text
apps/learning-studio/
├── package.json                         # scripts and dependencies
├── pnpm-lock.yaml                       # reproducible dependency graph
├── tsconfig.json                        # shared TypeScript options
├── tsconfig.server.json                 # server build options
├── vite.config.ts                       # React dev/build and API proxy
├── vitest.config.ts                     # node and jsdom test projects
├── index.html                           # Vite entry document
├── README.md                            # local run and Slice 1 behavior
├── src/
│   ├── shared/
│   │   └── api-contracts.ts             # DTOs shared by server and web
│   ├── server/
│   │   ├── app.ts                       # Fastify composition root
│   │   ├── config.ts                    # validated local configuration
│   │   └── main.ts                      # process startup and static hosting
│   ├── modules/
│   │   ├── catalog/
│   │   │   ├── model.ts                 # normalized catalog domain types
│   │   │   ├── normalize-course-state.ts# legacy state adapter
│   │   │   ├── file-course-catalog.ts   # data tree discovery
│   │   │   └── catalog-routes.ts        # read-only/import-report API
│   │   └── legacy/
│   │       ├── legacy-asset-service.ts  # safe asset lookup
│   │       └── legacy-routes.ts         # sandboxed HTML response
│   └── web/
│       ├── main.tsx                     # React entry
│       ├── app/App.tsx                  # workspace shell and route state
│       ├── api/catalog-client.ts        # typed fetch client
│       ├── pages/CourseCatalogPage.tsx  # discovered courses
│       ├── pages/CourseDetailPage.tsx   # versions and import warnings
│       ├── pages/LegacyLessonPage.tsx   # sandboxed iframe surface
│       └── styles.css                    # responsive shell styles
└── tests/
    ├── server/health.test.ts
    ├── catalog/normalize-course-state.test.ts
    ├── catalog/file-course-catalog.test.ts
    ├── catalog/catalog-routes.test.ts
    ├── legacy/legacy-routes.test.ts
    ├── web/App.test.tsx
    └── acceptance/slice-1.test.ts
```

## Shared Interfaces

All later tasks use these names exactly:

```ts
export type LearningStatus =
  | "not-started"
  | "in-progress"
  | "reviewing"
  | "needs-review"
  | "mastered";

export interface LegacyAssetSummary {
  id: string;
  kind: "progress" | "lesson" | "summary";
  label: string;
  versionId?: string;
}

export interface CourseVersionSummary {
  id: string;
  title: string;
  status: LearningStatus;
  legacyAssets: LegacyAssetSummary[];
}

export interface CourseSummary {
  id: string;
  title: string;
  sourcePath: string;
  status: LearningStatus;
  currentVersion: string | null;
  legacyAssets: LegacyAssetSummary[];
  versions: CourseVersionSummary[];
  warningCount: number;
}

export interface ImportWarning {
  code: "UNKNOWN_STATUS" | "INVALID_STATE_FILE" | "MISSING_LEGACY_FILE";
  courseId: string;
  path: string;
  message: string;
}

export interface CatalogSnapshot {
  courses: CourseSummary[];
  warnings: ImportWarning[];
  scannedAt: string;
}

export interface CourseCatalog {
  scan(): Promise<CatalogSnapshot>;
  getCourse(courseId: string): Promise<CourseSummary | null>;
  getLegacyAsset(courseId: string, assetId: string): Promise<ResolvedLegacyAsset | null>;
}

export interface ResolvedLegacyAsset {
  id: string;
  courseId: string;
  absolutePath: string;
  contentType: "text/html; charset=utf-8";
}
```

---

### Task 1: Bootstrap the Local App and Health Endpoint

**Files:**
- Create: `apps/learning-studio/package.json`
- Create: `apps/learning-studio/tsconfig.json`
- Create: `apps/learning-studio/tsconfig.server.json`
- Create: `apps/learning-studio/vite.config.ts`
- Create: `apps/learning-studio/vitest.config.ts`
- Create: `apps/learning-studio/src/server/app.ts`
- Create: `apps/learning-studio/src/server/main.ts`
- Create: `apps/learning-studio/tests/server/health.test.ts`

**Interfaces:**
- Consumes: none.
- Produces: `buildServer(options?: BuildServerOptions): FastifyInstance`; `GET /api/health -> { status: "ok" }`.

- [ ] **Step 1: Create the standalone package and install dependencies**

Create `package.json` with these scripts:

```json
{
  "name": "learning-studio",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "engines": { "node": ">=24.9 <25" },
  "scripts": {
    "dev": "concurrently -k \"pnpm dev:server\" \"pnpm dev:web\"",
    "dev:server": "tsx watch src/server/main.ts",
    "dev:web": "vite",
    "build": "pnpm build:web && pnpm build:server",
    "build:web": "vite build",
    "build:server": "tsc -p tsconfig.server.json",
    "start": "node dist/server/server/main.js",
    "test": "vitest run",
    "test:watch": "vitest",
    "typecheck": "tsc --noEmit && tsc -p tsconfig.server.json --noEmit"
  }
}
```

Run:

```powershell
cd apps/learning-studio
pnpm add fastify @fastify/static zod react react-dom react-router-dom
pnpm add -D typescript tsx vite @vitejs/plugin-react vitest jsdom concurrently @types/node @types/react @types/react-dom @testing-library/react @testing-library/jest-dom @testing-library/user-event
```

Expected: dependencies install and `pnpm-lock.yaml` is created inside `apps/learning-studio/`.

- [ ] **Step 2: Write the failing health test**

```ts
import { describe, expect, it } from "vitest";
import { buildServer } from "../../src/server/app.js";

describe("GET /api/health", () => {
  it("reports that the local service is ready", async () => {
    const app = buildServer();
    const response = await app.inject({ method: "GET", url: "/api/health" });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: "ok" });
    await app.close();
  });
});
```

- [ ] **Step 3: Run the test and confirm the red state**

Run: `pnpm test -- tests/server/health.test.ts`

Expected: FAIL because `src/server/app.ts` does not exist.

- [ ] **Step 4: Add the minimal Fastify composition root**

```ts
import Fastify, { type FastifyInstance } from "fastify";

export interface BuildServerOptions {
  logger?: boolean;
}

export function buildServer(options: BuildServerOptions = {}): FastifyInstance {
  const app = Fastify({ logger: options.logger ?? false });
  app.get("/api/health", async () => ({ status: "ok" as const }));
  return app;
}
```

`main.ts` must call `buildServer({ logger: true })`, listen on `127.0.0.1`, and default to port `4310`.

- [ ] **Step 5: Add TypeScript, Vite, and Vitest configuration**

Create `tsconfig.json`:

```json
{
  "compilerOptions": {
    "target": "ES2023",
    "lib": ["ES2023", "DOM", "DOM.Iterable"],
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "jsx": "react-jsx",
    "strict": true,
    "noEmit": true,
    "skipLibCheck": true,
    "types": ["vitest/globals"]
  },
  "include": ["src/web", "src/shared", "tests/web", "vite.config.ts", "vitest.config.ts"]
}
```

Create `tsconfig.server.json`:

```json
{
  "compilerOptions": {
    "target": "ES2023",
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "strict": true,
    "skipLibCheck": true,
    "rootDir": "src",
    "outDir": "dist/server",
    "types": ["node"]
  },
  "include": ["src/server/**/*.ts", "src/modules/**/*.ts", "src/shared/**/*.ts"]
}
```

Create `vite.config.ts`:

```ts
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  build: { outDir: "dist/web", emptyOutDir: true },
  server: { port: 4311, proxy: { "/api": "http://127.0.0.1:4310" } }
});
```

Create `vitest.config.ts`:

```ts
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: { environment: "node", restoreMocks: true, clearMocks: true }
});
```

Put `// @vitest-environment jsdom` on the first line of every file under `tests/web/`.

- [ ] **Step 6: Run verification**

Run:

```powershell
pnpm typecheck
pnpm test -- tests/server/health.test.ts
```

Expected: both commands exit 0; health test reports 1 passing test.

- [ ] **Step 7: Commit**

```powershell
git add apps/learning-studio
git commit -m "feat: bootstrap learning studio service"
```

---

### Task 2: Normalize Legacy Course State

**Files:**
- Create: `apps/learning-studio/src/shared/api-contracts.ts`
- Create: `apps/learning-studio/src/modules/catalog/model.ts`
- Create: `apps/learning-studio/src/modules/catalog/normalize-course-state.ts`
- Create: `apps/learning-studio/tests/catalog/normalize-course-state.test.ts`

**Interfaces:**
- Consumes: `LearningStatus`, `CourseSummary`, `ImportWarning` from Shared Interfaces.
- Produces: `normalizeCourseState(input: unknown, sourcePath: string, courseId: string): NormalizedCourseStateResult`.

- [ ] **Step 1: Define the shared DTOs and catalog domain types**

Move the Shared Interfaces verbatim into `api-contracts.ts`. In `model.ts`, add:

```ts
export interface NormalizedVersion {
  id: string;
  title: string;
  status: LearningStatus;
  learnHtml?: string;
  summaryHtml?: string;
}

export interface NormalizedCourseState {
  title: string;
  status: LearningStatus;
  currentVersion: string | null;
  versions: NormalizedVersion[];
}

export interface NormalizedCourseStateResult {
  state: NormalizedCourseState | null;
  warnings: ImportWarning[];
}
```

- [ ] **Step 2: Write failing normalization tests**

Cover these exact mappings:

```ts
const expected: Record<string, LearningStatus> = {
  planned: "not-started",
  current: "in-progress",
  teaching: "in-progress",
  "waiting-confirmation": "in-progress",
  completed: "reviewing",
  "version-completed": "reviewing",
  reviewing: "reviewing",
  "needs-review": "needs-review",
  mastered: "mastered"
};
```

Also test:

- unknown status maps to `not-started` and emits `UNKNOWN_STATUS`;
- malformed JSON-shaped input returns `state: null` and `INVALID_STATE_FILE`;
- missing title falls back to `courseId`, not an empty string.

- [ ] **Step 3: Run the tests and confirm the red state**

Run: `pnpm test -- tests/catalog/normalize-course-state.test.ts`

Expected: FAIL because `normalizeCourseState` is not implemented.

- [ ] **Step 4: Implement the Zod adapter and status mapping**

Use a permissive Zod schema with `.passthrough()` so unknown legacy fields survive parsing without affecting the normalized DTO. Implement one `normalizeStatus(raw, context)` helper that returns both normalized value and warning; do not duplicate mappings for course and version states.

- [ ] **Step 5: Run focused and full tests**

Run:

```powershell
pnpm test -- tests/catalog/normalize-course-state.test.ts
pnpm test
pnpm typecheck
```

Expected: all commands exit 0.

- [ ] **Step 6: Commit**

```powershell
git add apps/learning-studio/src/shared apps/learning-studio/src/modules/catalog apps/learning-studio/tests/catalog/normalize-course-state.test.ts
git commit -m "feat: normalize legacy course state"
```

---

### Task 3: Discover Existing Courses and Legacy Assets

**Files:**
- Create: `apps/learning-studio/src/modules/catalog/file-course-catalog.ts`
- Create: `apps/learning-studio/tests/catalog/file-course-catalog.test.ts`

**Interfaces:**
- Consumes: `normalizeCourseState`; `CourseCatalog`, `CatalogSnapshot`, `ResolvedLegacyAsset`.
- Produces: `FileCourseCatalog implements CourseCatalog`; `createCourseId(relativeCoursePath: string): string`; `createLegacyAssetId(courseId: string, relativePath: string): string`.

- [ ] **Step 1: Write failing discovery tests using a temporary data tree**

The test must create this structure with `mkdtemp` and `writeFile`:

```text
data/
└── languages/japanese/jlpt-n5/docs/
    ├── course-state.json
    ├── progress.html
    ├── v1_learn.html
    └── v1_summary.html
```

Assert:

```ts
expect(snapshot.courses[0]).toMatchObject({
  id: "languages--japanese--jlpt-n5",
  sourcePath: "languages/japanese/jlpt-n5",
  currentVersion: "v1"
});
expect(snapshot.courses[0].versions[0].legacyAssets.map(a => a.kind))
  .toEqual(["lesson", "summary"]);
expect(snapshot.courses[0].legacyAssets.map(a => a.kind))
  .toEqual(["progress"]);
```

Add cases for a missing referenced HTML file (`MISSING_LEGACY_FILE`) and an invalid state file that does not stop other courses from loading.

- [ ] **Step 2: Run the tests and confirm the red state**

Run: `pnpm test -- tests/catalog/file-course-catalog.test.ts`

Expected: FAIL because `FileCourseCatalog` does not exist.

- [ ] **Step 3: Implement recursive state-file discovery**

Implementation rules:

- start only from the configured `dataRoot`;
- recurse with `fs.readdir({ withFileTypes: true })`;
- accept only files named `course-state.json` whose parent directory is `docs`;
- derive the course root from the parent of `docs`;
- derive stable course ID by converting the course-relative path separators to `--`;
- sort courses by ID and versions by their order in the state file;
- compute `warningCount` from warnings belonging to that course.

- [ ] **Step 4: Implement stable legacy asset IDs and safe resolution**

Use SHA-256:

```ts
export function createLegacyAssetId(courseId: string, relativePath: string): string {
  return createHash("sha256")
    .update(`${courseId}\0${relativePath.replaceAll("\\", "/")}`)
    .digest("base64url")
    .slice(0, 22);
}
```

`getLegacyAsset` must resolve only assets that were discovered from that course's state/progress files. Never decode or accept a filesystem path from the URL.

- [ ] **Step 5: Run verification**

Run:

```powershell
pnpm test -- tests/catalog/file-course-catalog.test.ts
pnpm test
pnpm typecheck
```

Expected: all commands exit 0.

- [ ] **Step 6: Commit**

```powershell
git add apps/learning-studio/src/modules/catalog/file-course-catalog.ts apps/learning-studio/tests/catalog/file-course-catalog.test.ts
git commit -m "feat: discover existing learning courses"
```

---

### Task 4: Expose the Read-Only Catalog and Import Report API

**Files:**
- Create: `apps/learning-studio/src/modules/catalog/catalog-routes.ts`
- Modify: `apps/learning-studio/src/server/app.ts`
- Modify: `apps/learning-studio/tests/server/health.test.ts`
- Create: `apps/learning-studio/tests/catalog/catalog-routes.test.ts`

**Interfaces:**
- Consumes: `CourseCatalog` from Task 3.
- Produces: `GET /api/courses`; `GET /api/courses/:courseId`; `POST /api/authoring/imports`.

- [ ] **Step 1: Write failing route tests with an in-memory fake catalog**

Test these responses:

```ts
GET /api/courses
200 { courses: CourseSummary[], scannedAt: string }

GET /api/courses/:courseId
200 { course: CourseSummary, warnings: ImportWarning[] }
404 { code: "COURSE_NOT_FOUND" }

POST /api/authoring/imports
200 { dryRun: true, courses: CourseSummary[], warnings: ImportWarning[] }
```

The POST endpoint is explicitly a read-only scan in Slice 1; assert that the fake catalog receives `scan()` once and no write method exists.

- [ ] **Step 2: Run the tests and confirm the red state**

Run: `pnpm test -- tests/catalog/catalog-routes.test.ts`

Expected: FAIL because catalog routes are absent.

- [ ] **Step 3: Implement the route plugin**

```ts
export interface CatalogRouteOptions {
  catalog: CourseCatalog;
}

export async function registerCatalogRoutes(
  app: FastifyInstance,
  options: CatalogRouteOptions
): Promise<void>;
```

Cache one `CatalogSnapshot` in memory after each scan. `GET /api/courses/:courseId` filters warnings from that snapshot by `courseId`. `POST /api/authoring/imports` refreshes the snapshot and always returns `dryRun: true` in Slice 1.

- [ ] **Step 4: Inject the catalog dependency at the composition root**

Change `BuildServerOptions` to:

```ts
export interface BuildServerOptions {
  catalog: CourseCatalog;
  logger?: boolean;
}
```

Tests pass a fake catalog, including an update to `tests/server/health.test.ts`. `main.ts` constructs `new FileCourseCatalog(config.dataRoot)` and passes `logger: true`.

- [ ] **Step 5: Run verification**

Run:

```powershell
pnpm test -- tests/catalog/catalog-routes.test.ts
pnpm test
pnpm typecheck
```

Expected: all commands exit 0.

- [ ] **Step 6: Commit**

```powershell
git add apps/learning-studio/src/server/app.ts apps/learning-studio/src/modules/catalog/catalog-routes.ts apps/learning-studio/tests/catalog/catalog-routes.test.ts
git commit -m "feat: expose course catalog api"
```

---

### Task 5: Serve Legacy HTML Through a Sandboxed Read-Only Route

**Files:**
- Create: `apps/learning-studio/src/modules/legacy/legacy-asset-service.ts`
- Create: `apps/learning-studio/src/modules/legacy/legacy-routes.ts`
- Modify: `apps/learning-studio/src/server/app.ts`
- Create: `apps/learning-studio/tests/legacy/legacy-routes.test.ts`

**Interfaces:**
- Consumes: `CourseCatalog.getLegacyAsset(courseId, assetId)`.
- Produces: `GET /api/courses/:courseId/legacy/:assetId` returning sandboxed HTML.

- [ ] **Step 1: Write failing security and rendering tests**

The test HTML must contain an inline `<script>` so the response policy can be checked. Assert:

- a known asset returns 200 and `text/html; charset=utf-8`;
- response contains the original chapter title;
- `Content-Security-Policy` contains `sandbox` and `default-src 'none'`;
- `X-Content-Type-Options` is `nosniff`;
- an unknown asset returns 404 `LEGACY_ASSET_NOT_FOUND`;
- values such as `../../course-state.json` never reach `fs.readFile` and return 404.

- [ ] **Step 2: Run the tests and confirm the red state**

Run: `pnpm test -- tests/legacy/legacy-routes.test.ts`

Expected: FAIL because the legacy route is absent.

- [ ] **Step 3: Implement the legacy asset service**

```ts
export class LegacyAssetService {
  constructor(private readonly catalog: CourseCatalog) {}

  async readHtml(courseId: string, assetId: string): Promise<string | null> {
    const asset = await this.catalog.getLegacyAsset(courseId, assetId);
    if (!asset) return null;
    return readFile(asset.absolutePath, "utf8");
  }
}
```

No public method accepts an absolute or relative filesystem path.

- [ ] **Step 4: Implement defensive response headers**

Set exactly:

```text
Content-Security-Policy: sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:
X-Content-Type-Options: nosniff
Referrer-Policy: no-referrer
Cache-Control: no-store
```

Do not add `allow-scripts`, `allow-forms`, `allow-same-origin`, or top-navigation permissions in Slice 1.

- [ ] **Step 5: Run verification**

Run:

```powershell
pnpm test -- tests/legacy/legacy-routes.test.ts
pnpm test
pnpm typecheck
```

Expected: all commands exit 0.

- [ ] **Step 6: Commit**

```powershell
git add apps/learning-studio/src/modules/legacy apps/learning-studio/src/server/app.ts apps/learning-studio/tests/legacy
git commit -m "feat: add sandboxed legacy course viewer"
```

---

### Task 6: Build the Learning/Authoring Shell and Course Browser

**Files:**
- Create: `apps/learning-studio/index.html`
- Create: `apps/learning-studio/src/web/main.tsx`
- Create: `apps/learning-studio/src/web/app/App.tsx`
- Create: `apps/learning-studio/src/web/api/catalog-client.ts`
- Create: `apps/learning-studio/src/web/pages/CourseCatalogPage.tsx`
- Create: `apps/learning-studio/src/web/pages/CourseDetailPage.tsx`
- Create: `apps/learning-studio/src/web/pages/LegacyLessonPage.tsx`
- Create: `apps/learning-studio/src/web/styles.css`
- Create: `apps/learning-studio/tests/web/App.test.tsx`

**Interfaces:**
- Consumes: catalog HTTP DTOs and legacy HTML route from Tasks 4–5.
- Produces: responsive Learning/Authoring workspace shell, course list/detail, import report, sandboxed legacy viewer.

- [ ] **Step 1: Write failing UI tests**

Mock `fetch` and assert:

1. default workspace is “学习” and shows discovered course cards;
2. selecting a course shows normalized versions and warning count;
3. selecting a legacy lesson renders:

```tsx
<iframe
  title="JLPT N5 V1 学习记录"
  sandbox=""
  src="/api/courses/languages--japanese--jlpt-n5/legacy/asset-1"
/>
```

4. switching to “制作” shows the dry-run import action and warnings, not learning progress controls;
5. API failure shows a retry action and does not render an empty-success state.

- [ ] **Step 2: Run the tests and confirm the red state**

Run: `pnpm test -- tests/web/App.test.tsx`

Expected: FAIL because the React app does not exist.

- [ ] **Step 3: Implement the typed catalog client**

```ts
export interface CatalogClient {
  listCourses(): Promise<{ courses: CourseSummary[]; scannedAt: string }>;
  getCourse(courseId: string): Promise<{ course: CourseSummary; warnings: ImportWarning[] }>;
  scanImports(): Promise<{ dryRun: true; courses: CourseSummary[]; warnings: ImportWarning[] }>;
}
```

Non-2xx responses throw `ApiError` with `status` and response `code`.

- [ ] **Step 4: Implement the workspace shell and pages**

Use React Router with routes:

```text
/learn/courses
/learn/courses/:courseId
/learn/courses/:courseId/legacy/:assetId
/author/courses
```

`/` redirects to `/learn/courses`. Keep navigation explicit; do not add dashboard statistics or fake learning progress in Slice 1.

- [ ] **Step 5: Add responsive CSS for the Slice 1 shell**

Rules:

- desktop navigation may use a left rail;
- below 768px, workspace switch stays at the top and course cards become one column;
- legacy iframe uses full available width and at least `70dvh` height;
- no fixed-width element may exceed the viewport;
- status uses text plus color, never color alone;
- interactive targets have a minimum 44px height on H5.

- [ ] **Step 6: Run UI and full verification**

Run:

```powershell
pnpm test -- tests/web/App.test.tsx
pnpm test
pnpm typecheck
pnpm build:web
```

Expected: all commands exit 0 and Vite creates `dist/web`.

- [ ] **Step 7: Commit**

```powershell
git add apps/learning-studio/index.html apps/learning-studio/src/web apps/learning-studio/tests/web apps/learning-studio/vite.config.ts
git commit -m "feat: add course browsing workspace"
```

---

### Task 7: Add Configuration, Production Serving, and Slice 1 Acceptance Test

**Files:**
- Create: `apps/learning-studio/src/server/config.ts`
- Modify: `apps/learning-studio/src/server/app.ts`
- Modify: `apps/learning-studio/src/server/main.ts`
- Modify: `apps/learning-studio/package.json`
- Create: `apps/learning-studio/tests/acceptance/slice-1.test.ts`
- Create: `apps/learning-studio/README.md`
- Modify: `.gitignore`

**Interfaces:**
- Consumes: server, catalog, legacy routes, and built React app from Tasks 1–6.
- Produces: `loadConfig(env, cwd): AppConfig`; production static serving; verified local start workflow.

- [ ] **Step 1: Write failing configuration tests inside the acceptance test file**

Test these defaults from repository root `D:/proj/learning_stack`:

```ts
expect(config).toEqual({
  host: "127.0.0.1",
  port: 4310,
  repositoryRoot,
  dataRoot: join(repositoryRoot, "data"),
  runtimeRoot: join(repositoryRoot, ".learning-studio"),
  webRoot: join(repositoryRoot, "apps/learning-studio/dist/web")
});
```

Also assert that an invalid port, a missing data directory, or a data path outside `repositoryRoot` throws a named `ConfigError`.

- [ ] **Step 2: Run the configuration test and confirm the red state**

Run: `pnpm test -- tests/acceptance/slice-1.test.ts`

Expected: FAIL because `loadConfig` is absent.

- [ ] **Step 3: Implement validated local configuration**

Support only these environment variables:

```text
LEARNING_STUDIO_HOST
LEARNING_STUDIO_PORT
LEARNING_STUDIO_DATA_DIR
LEARNING_STUDIO_RUNTIME_DIR
```

Resolve all paths, verify `dataRoot` stays within `repositoryRoot` by default, and never reuse `HOME` or `CODEX_HOME` for application configuration.

- [ ] **Step 4: Write the end-to-end acceptance test**

With a temporary data root containing one JLPT fixture:

1. construct `FileCourseCatalog`;
2. build the Fastify app;
3. call `GET /api/health` and expect 200;
4. call `GET /api/courses` and expect one normalized course;
5. call `POST /api/authoring/imports` and expect `dryRun: true`;
6. call the discovered legacy asset URL and expect sandbox headers plus HTML title;
7. verify all source fixture file contents are byte-for-byte unchanged.

- [ ] **Step 5: Serve the production web build from Fastify**

When `webRoot/index.html` exists, register `@fastify/static` and return `index.html` only for non-API application routes. API 404 responses must remain JSON and must not fall through to React.

- [ ] **Step 6: Document local operation**

`README.md` must include:

```powershell
cd apps/learning-studio
pnpm install
pnpm dev
pnpm test
pnpm typecheck
pnpm build
pnpm start
```

Document default URL `http://127.0.0.1:4310`, read-only import behavior, sandbox limitations, supported environment variables, and that Slice 1 does not save learning progress.

- [ ] **Step 7: Ignore runtime/design scratch directories**

Append exact root entries:

```gitignore
.learning-studio/
.superpowers/
```

Do not remove or reorder existing ignore rules.

- [ ] **Step 8: Run complete Slice 1 verification**

Run:

```powershell
cd apps/learning-studio
pnpm test
pnpm typecheck
pnpm build
```

Expected:

- all Vitest suites pass;
- TypeScript reports no errors;
- `dist/web/index.html` exists;
- `dist/server/server/main.js` exists;
- no file under `data/` changes.

Then run from repository root:

```powershell
git diff --check
git status --short
```

Expected: no whitespace errors; only intended Slice 1 files and pre-existing user changes appear.

- [ ] **Step 9: Commit**

```powershell
git add .gitignore apps/learning-studio
git commit -m "feat: complete learning studio read-only import slice"
```

---

## Slice 1 Acceptance Checklist

- [ ] `pnpm dev` starts the API and web UI locally.
- [ ] All seven existing course roots are discoverable or produce explicit import warnings.
- [ ] Existing course status variants normalize without stopping the scan.
- [ ] The Learning workspace lists courses and versions.
- [ ] The Authoring workspace can run a read-only import scan and display warnings.
- [ ] Existing progress/lesson/summary HTML opens only in a sandboxed iframe.
- [ ] Path traversal and unknown asset IDs return 404.
- [ ] No source file under `data/` is modified.
- [ ] Slice 1 clearly states that fine-grained learning progress is not saved yet.
- [ ] Tests, typecheck, and production build pass.

## Follow-On Plans

Create separate plans after Slice 1 is verified:

1. Slice 2 — structured JLPT N5 V1 content, Activity/QuestionBinding, attempts, and resume.
2. Slice 3 — responsive chapter experience, review queue, recall, mastery, and history.
3. Slice 4 — authoring workspace with course creation as the primary flow: 课程库 → 新建课程 → 分步向导 → 保存草稿 → 课程地图编辑 → 校验与预览 → 发布 (library → new course → step wizard → save draft → course-map editing → validation and preview → publish); plus drafts, validation, immutable revision publish, and rollback. Do not ship a "new course" entry point without the follow-on capabilities behind it.
4. Slice 5 — AI Gateway, explanation, evaluation, extra practice, and second course preset.
5. Slice 6 — seven-course hardening, backup/recovery, accessibility, and release readiness.

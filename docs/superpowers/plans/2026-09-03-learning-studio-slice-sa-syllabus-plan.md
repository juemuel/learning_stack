# Learning Studio S-A: 大纲闭环（NL 大纲生成 → 审阅 → 微调 → 激活 → 课程大纲页）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the S-A vertical of the AI-first Version Runtime — the NL 大纲页 as the only normal new-course entry (natural-language brief → whole-syllabus draft → blueprint-route review → NL micro-tune → optimistic activation of a `SyllabusRevision` with a crash closure), ending in a course outline page that shows the `VersionBlueprint` route. No Version content is generated in S-A.

**Architecture:** A new `modules/syllabus/` layer (sibling to the frozen `modules/authoring/`) owns `.learning-studio/syllabus/<courseId>/` — a `course.json` container record, a `draft.json` working copy, a `current.json` pointer, and immutable `rev-N` packages (manifest + content.json). It reuses the existing Slice-4 primitives: `CourseLock` (shared instance, so syllabus activate and the future S-B generation commit serialize on the same course lock), `EventLog` (widened to a `syllabus-activate` action so activation is an evented durable mutation with the §5.7 three-way reconcile), `atomicWriteJson`/`sha256Hex`, and the temp-dir→rename package pattern. Outline generation runs through an `OutlineGenerator` seam; the working default is a deterministic `FakeOutlineGenerator` so the app stays runnable and tests stay green with no network (a real provider is deferred, consistent with S-B introducing `AIGateway` + fake). The wizard and map-editor leave the normal nav (internal diagnostic only, §12#7-8).

**Tech Stack:** Node.js 24.9, pnpm 11.7, TypeScript (NodeNext), Fastify 5, Zod 4, React 19, React Router 7, Vite, Vitest, Testing Library.

**Spec:** `docs/superpowers/specs/2026-09-03-learning-studio-ai-first-version-runtime-design.md`（批准基线 52fefc19；本计划只实现 §16 S-A 范围）

> **前置门（2026-09-03）**：AI-first spec 设计审批通过（基线 52fefc19，状态标记 2385a55f）。本计划据此分阶段实施 S-A。旧计划 Task 19–23 **维持暂停**，不得恢复旧制作/发布主线；旧计划 Task 1–18 保留/冻结/复用判定以 spec §12 为准，本计划不修改其中冻结组件的行为语义。

## S-A 范围（spec §16 S-A 一行）

> S-A 大纲闭环：NL 大纲生成 → 草案审阅 → NL 微调 → 激活 SyllabusRevision（乐观令牌 + 快照锁定语义，**激活在课程级锁内原子完成** + activate 崩溃闭环 §5.6/§5.7）→ 课程大纲页（VersionBlueprint 路线）。**NL 大纲页是普通用户唯一的新建课程入口**；向导/地图编辑器退出主导航，仅保留内部诊断访问（§12#7-8）。

S-A **不做**（明确不实现，留给后续切片）：S-B Version 生成（Job/attempt/快照）、S-C 学习播放、S-D 复习、S-E legacy adapter 内容改造、S-F 学科布局验收、学习端目录列出 kind:"new" 课程（Registry 新课程行，S-C 接入）。

## Global Constraints

- Application code lives under `apps/learning-studio/`; run pnpm commands from that directory.
- `data/` is read-only: **never** stage with `git add --all`, **never** modify anything under `data/`.
- Approved spec (`2026-09-03-learning-studio-ai-first-version-runtime-design.md`) and this plan are read-only references; do not edit them during implementation.
- Runtime artifacts live under `.learning-studio/`（`syllabus/`、`authoring/`、`quarantine/`…）。
- One commit per task, strictly after the task's tests pass. Commit only the files the task touched. No `git add --all`.
- Frontend never reads the filesystem; all course access crosses HTTP APIs.
- Keep the modular-monolith shape; no separate packages.
- `pnpm typecheck` covers `src/web` + `src/shared` + `tests/web`（tsconfig.json）and `src/server` + `src/modules` + `src/shared`（tsconfig.server.json）。Tests under `tests/syllabus`、`tests/acceptance` are **not** typechecked by that script — Vitest's own run is their type gate (same convention as `tests/authoring`).
- 冻结语义：不修改 `CourseDraft/ModuleDraft/LessonDraft`、三步向导、地图编辑器、旧发布/挂载流程的行为。`modules/authoring` 内只允许改 `event-log.ts`、`authoring-service.ts`（仅新增对非 authoring 事件的跳过守卫，spec §12#2）、`errors.ts` 不需改。
- 本计划对 spec 已留白处的展开（数据字段/目录名/端点形状/无持久化草案/确定性生成器）见下「架构决定」，实施时不得再发明超出下列约定的新决策。

## 架构决定（spec 留白处的展开，供计划评审确认）

1. **大纲草稿（draft）按 course 持久化，激活即弃。** `generate`（无 courseId）创建 course 容器（course.json）并写出第一版 draft（draftRevision 0），返回 courseId+draft；此后一切操作 course 绑定。`draft.json` 存在 = 有未激活的微调；`activate` 成功后删除 draft（工作副本 = 当前激活修订）。这与 §12#3「DraftStore 原子目录 + draftRevision 乐观锁复用」、§14.2「syllabus/<courseId>/{current.json, rev-N/}」布局一致（`course.json` 与 `draft.json` 是本计划对 §14.2 布局的最小展开）。
2. **Course 记录 = `course.json`**（courseId/title/kind:"new"/currentSyllabusRevisionId/createdAt）。`activeVersionBlueprintIds` 只读派生自当前 rev 包内容，不落盘。S-A 阶段新课程只出现在制作端课程库（新「AI 课程」小节）；学习端目录列出留 S-C。
3. **激活的乐观令牌** = `expectedCurrentSyllabusRevisionId`（服务端从 `current.json` 计算；品牌新课程 = null）。不一致 → `409 SYLLABUS_CHANGED`（spec §5.6）。快照锁定：激活时锁内检查 `versions/<courseId>` 是否已存在任意内容 → `409 SYLLABUS_LOCKED`（S-A 无生成，该检查用注入/手工创建的 versions 目录测试）。draft 编辑用 `expectedDraftRevision` → `409 DRAFT_STALE`（沿用旧 draftRevision 乐观锁语义）。
4. **rev-N 包 = manifest.json + content.json**。`syllabusRevisionId` = `syl-` + 小写 hex（不透明、稳定、路径安全，§4.5 同款属性）；`rev-N` 是包目录名。`content.json` 保存 SyllabusRevisionContent（description/userBrief/teachingNorms/versionBlueprints，spec §4.4 无 title → title 属 course.json）。`manifest.json` 与 `current.json` **都记录同一组 activation identity**（eventId/key/requestHash/targetSyllabusRevisionId，spec §5.7），manifest 另有 content.json 的 sha256 与 schemaVersion/revisionNumber/baseSyllabusRevisionId/activatedAt。
5. **激活 = 事件化 durable mutation，共享同一 EventLog**（`authoring/events.jsonl`，spec §14.2「syllabus activate、generation 共用」）。事件类型扩展：`RuntimeAction = AuthoringAction | "syllabus-activate"`；`IdempotencyEvent` 增可选 `targetSyllabusRevisionId`。事件倒序写入事件日志；`authoring-service.reconcileOne` 顶部对非 authoring action 直接返回（跳过），`SyllabusService` 只对账 `syllabus-activate`。**每条激活/写入操作客户端用全新 Idempotency-Key（uuid）**，与旧 authoring 同一约定。
6. **激活崩溃闭环判定（spec §5.7）**，启动对账 `reconcileActivate(event)`：
   - `current.json` 指向 target 且 activation identity（eventId/key/requestHash/target）与 started 事件全同、rev-N 包完整（manifest 身份匹配 + content sha256 通过）→ 补写 `completed` 并返回原激活结果（幂等，不报 5xx）；
   - `current.json` 指向别处（旧修订仍有效）且存在孤儿 rev 包 → 该包移入 `quarantine/`、事件写 `aborted`（durable mutation 未完成，原大纲保持有效）；
   - 身份不匹配/完整性失败 → 保持 `started`（不补 completed、不重复激活），交运维按事件日志裁决（spec §15 反例测试）。
7. **OutlineGenerator seam + 确定性 FakeOutlineGenerator 为运行默认**。接口 `generate(input): Promise<OutlineDraft>`；Fake 依据 userBrief 合成稳定、Schema 合法的整份草案（首次 = 模板草案；微调 = 保留 v1/v2… 稳定 id + 把反馈并入 description）。真正 LLM provider（AIGateway）由 S-B 引入 fake AIGateway 时统一接线；S-A 不要求网络、acceptance 离线绿。
8. **端点形状**（对齐 §14.3 骨架，差异注明）：
   - `POST /api/authoring/syllabus/generate`（无 courseId，必带 Idempotency-Key）→ 建 course + draft，返回 `{ courseId, draft }`。courseId 由 key 确定性派生（`c`+sha256 hex），重放同 key 返回既有 course+draft，不产生重复课程；
   - `PUT /api/authoring/courses/:courseId/syllabus`（微调，spec §14.3）→ 整份再生并写回 draft（draftRevision+1）；「结合完整大纲上下文」= 服务端以 draft.json（无 draft 则以当前激活修订）为 base 输入生成器；
   - `POST /api/authoring/courses/:courseId/syllabus/activate`（必带 Idempotency-Key）→ 事件化激活，返回 overview；
   - `GET /api/authoring/courses/:courseId/syllabus` → `SyllabusCourseOverviewDTO`（draft / current / token / hasSnapshots 一体化，制作端审阅与恢复用）；§14.3 学习端 `GET /api/courses/:courseId/syllabus/current` 属学习读取，S-A 经本 overview 端点供制作端使用，学习端接线留 S-C；
   - `GET /api/authoring/syllabus/courses` → 制作库「AI 课程」行（新）。
9. **TeachingNorms 最小展开字段**（spec §5.4 说「course 级教学/学科规范」未给 TS；本计划定为下方契约类型，S-B 生成上下文直接消费；可扩展，不做闭合）。
10. **生成/审阅/微调全程不产生内容**：只有 VersionBlueprint 路线；`开始 V1` 等在 S-A 课程大纲页为禁用态（说明「版本生成将在后续切片接入」），不接 S-B。

## File Structure

```text
apps/learning-studio/
├── src/
│   ├── shared/
│   │   ├── authoring-contracts.ts        # MODIFY（infra）：RuntimeAction + IdempotencyEvent.action 加宽 + 可选 targetSyllabusRevisionId
│   │   ├── api-contracts.ts              # MODIFY：AuthoringErrorCode += COURSE_NOT_FOUND / SYLLABUS_CHANGED / SYLLABUS_LOCKED
│   │   └── syllabus-contracts.ts         # NEW：canonical 大纲领域契约（§4/§5）
│   ├── modules/
│   │   ├── authoring/
│   │   │   ├── event-log.ts              # MODIFY：StartedEventInput.action: RuntimeAction；透传 targetSyllabusRevisionId
│   │   │   └── authoring-service.ts      # MODIFY：reconcileOne 顶部对非 authoring action 直接返回（新增跳过守卫，行为不变）
│   │   └── syllabus/                     # NEW：S-A 大纲闭环
│   │       ├── ids.ts                    # NEW：courseId / syllabusRevisionId 生成
│   │       ├── syllabus-schema.ts        # NEW：zod（VersionBlueprint/TeachingNorms/draft/revision/manifest/指针/请求体）
│   │       ├── outline-generator.ts      # NEW：OutlineGenerator 接口 + FakeOutlineGenerator
│   │       ├── syllabus-store.ts         # NEW：course.json/draft.json/current.json/rev-N 包/临时目录/快照探针/扫描/完整性
│   │       ├── syllabus-service.ts       # NEW：generate/fineTune/activate(事件化)/overview/list/startupRecovery/reconcileActivate
│   │       └── syllabus-routes.ts        # NEW：Fastify routes（复用 guard/idempotencyKey 模式）
│   └── web/
│       ├── api/syllabus-client.ts        # NEW：typed fetch client
│       ├── app/App.tsx                   # MODIFY：路由 + 侧栏（NL 大纲页为主入口；向导/地图退出主导航）
│       └── pages/
│           ├── NlSyllabusCreatePage.tsx  # NEW：NL 描述 → 生成 → 进入审阅
│           ├── SyllabusCoursePage.tsx    # NEW：审阅/微调/激活（draft 态）+ 已激活路线页（大纲页）
│           └── AuthoringCoursesPage.tsx  # MODIFY：新增「AI 课程」小节 + 主「用 AI 创建大纲」按钮（NL 页为常规入口）；向导/发布记录退出主导航、并入侧栏「内部诊断」组，旧行保留「编辑地图」「发布记录」直达（内部诊断访问，§12#8）
└── tests/
    ├── syllabus/                         # NEW unit tests per module（schema/store/generator/service/routes）
    ├── authoring/                        # MODIFY：regression（authoring-service 跳过守卫）
    ├── server/                           # 保持绿
    ├── web/                              # MODIFY：App nav + 新页面 + 新 client 测试
    └── acceptance/slice-sa.test.ts       # NEW 全链验收
```

## Shared Contracts

All later tasks use these names exactly.

```ts
// ---- src/shared/syllabus-contracts.ts (NEW, 全文) ----
export type CourseKind = "new" | "legacy-adapter";

export interface Boundaries {
  professional: string[];
  safety: string[];
  copyright: string[];
}

/** VersionBlueprint 最小字段（spec §5.2）。大纲确认停止于此；不得携带任何内容/题目。 */
export interface VersionBlueprint {
  id: string;                 // 例 "v1"；稳定，slug 字符集
  title: string;
  introduction: string;
  learningGoal: string;
  scope: string;
  estimatedStudyTime: string;
  boundaries: Boundaries;
}

/** course 级教学/学科规范（spec §5.4；S-B 生成上下文消费；字段可扩展不做闭合）。 */
export interface TeachingNorms {
  languageStyle: string;
  perInteractionLoad: { maxNewVocabulary: number; maxGrammarPoints: number };
  interactionRules: string[];
  requiredContentSections: string[];
}

/** AI 生成的整份大纲内容（course 级 + 路线）。未激活 = draft；激活后入 rev-N content.json。 */
export interface OutlineDraft {
  title: string;
  description: string;
  teachingNorms: TeachingNorms;
  versionBlueprints: VersionBlueprint[];
}

/** 持久化的大纲草稿（工作副本，courseId 作用域）。 */
export interface SyllabusDraft extends OutlineDraft {
  courseId: string;
  userBrief: string;
  draftRevision: number;
  updatedAt: string;
}

/** 激活后的 SyllabusRevision 持久化内容（rev-N content.json）。title 属 course，不入 revision。 */
export interface SyllabusRevisionContent {
  description: string;
  userBrief: string;
  teachingNorms: TeachingNorms;
  versionBlueprints: VersionBlueprint[];
}

/** 激活身份：rev-N manifest 与 current.json 都记录这组（spec §5.7）。 */
export interface ActivationIdentity {
  eventId: string;
  key: string;
  requestHash: string;
  targetSyllabusRevisionId: string;
}

/** 课程大纲指针（乐观令牌来源，spec §5.6/§14.2）。 */
export interface SyllabusCurrentPointer {
  syllabusRevisionId: string | null;
  revisionNumber: number | null;
  activation: ActivationIdentity | null;
}

export interface SyllabusManifest {
  schemaVersion: 1;
  revisionId: string;            // "rev-N"
  syllabusRevisionId: string;    // "syl-..." 不透明稳定 id
  revisionNumber: number;
  courseId: string;
  activation: ActivationIdentity;
  baseSyllabusRevisionId: string | null;
  activatedAt: string;
  contentSha256: string;
}

/** Course 容器记录（kind:"new"），courseId 目录下 course.json。 */
export interface SyllabusCourseRecord {
  courseId: string;
  title: string;
  kind: "new";
  currentSyllabusRevisionId: string | null;
  createdAt: string;
}

// ---- 客户端/HTTP DTO ----
export interface SyllabusDraftDTO extends OutlineDraft {
  draftRevision: number;
  userBrief?: string;
}

export interface ActivatedSyllabusDTO {
  syllabusRevisionId: string;
  revisionNumber: number;
  activatedAt: string;
  baseSyllabusRevisionId: string | null;
  content: SyllabusRevisionContent;
}

export interface SyllabusCourseOverviewDTO {
  courseId: string;
  title: string;
  kind: "new";
  hasSnapshots: boolean;       // true → 大纲已锁定
  locked: boolean;             // 与 hasSnapshots 同义，供 UI 直用
  expectedCurrentSyllabusRevisionId: string | null;
  draft: SyllabusDraftDTO | null;      // 存在未激活微调时返回
  current: ActivatedSyllabusDTO | null;
}

export interface AiCourseSummaryRow {
  courseId: string;
  title: string;
  state: "draft" | "activated";
  currentSyllabusRevisionId: string | null;
  draftRevision: number | null;
  updatedAt: string | null;
}

export interface GenerateOutlineResult {
  courseId: string;
  draft: SyllabusDraftDTO;
}

export interface ActivateSyllabusResult {
  courseId: string;
  overview: SyllabusCourseOverviewDTO;
}
```

```ts
// ---- src/shared/authoring-contracts.ts — 只改两处（infra，非旧领域协议） ----
// 1) 在 `export type AuthoringAction = "create" | "publish" | "rollback";` 之后新增：
export type RuntimeAction = AuthoringAction | "syllabus-activate";

// 2) IdempotencyEvent：action 类型加宽 + 可选 targetSyllabusRevisionId
export interface IdempotencyEvent {
  id: string;
  ts: string;
  key: string;
  courseId: string;
  action: RuntimeAction;
  requestHash: string;
  phase: EventPhase;
  result?: unknown;
  /** syllabus activate 的目标修订（activation identity 之一，spec §5.7）。authoring 事件无此字段。 */
  targetSyllabusRevisionId?: string;
}
```

```ts
// ---- src/shared/api-contracts.ts — AuthoringErrorCode union 追加三个成员 ----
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
  | "INVALID_DRAFT"
  | "COURSE_NOT_FOUND"      // 新（syllabus 域）
  | "SYLLABUS_CHANGED"      // 新：激活乐观令牌不一致（spec §14.3）
  | "SYLLABUS_LOCKED";      // 新：已有快照后换大纲被拒（spec §14.3）
```

## Task S-1: 大纲领域契约 + 事件日志加宽 + zod schema + id 助手

纯类型/校验/identity 层，S-A 后续任务都依赖这些精确名称。全部为新增/窄改，不触碰旧领域协议与冻结文件（`authoring-service.ts` 无需改动——`reconcileOne` 用 `if (action === …)` 链，遇到 `syllabus-activate` 自动落空为 no-op，正是我们需要的行为）。

**Files:**
- Create: `apps/learning-studio/src/shared/syllabus-contracts.ts`
- Modify: `apps/learning-studio/src/shared/authoring-contracts.ts`（仅 infra：`RuntimeAction` + `IdempotencyEvent` 加宽）
- Modify: `apps/learning-studio/src/shared/api-contracts.ts`（`AuthoringErrorCode` 加三个成员）
- Modify: `apps/learning-studio/src/modules/authoring/event-log.ts`（import + `StartedEventInput.action` 类型 + 可选字段）
- Create: `apps/learning-studio/src/modules/syllabus/ids.ts`
- Create: `apps/learning-studio/src/modules/syllabus/syllabus-schema.ts`
- Test: `apps/learning-studio/tests/syllabus/syllabus-schema.test.ts`

- [ ] **Step 1: 写失败测试**

新建 `tests/syllabus/syllabus-schema.test.ts`（目录不存在则随文件创建）：

```ts
import { describe, expect, it } from "vitest";
import { courseIdFromKey, newCourseId, newSyllabusRevisionId } from "../../src/modules/syllabus/ids.js";
import {
  activateBodySchema,
  boundariesSchema,
  fineTuneBodySchema,
  generateOutlineBodySchema,
  syllabusCurrentPointerSchema,
  syllabusDraftSchema,
  syllabusManifestSchema,
  syllabusRevisionContentSchema,
  versionBlueprintListSchema
} from "../../src/modules/syllabus/syllabus-schema.js";

const blueprints = [
  {
    id: "v1",
    title: "平假名基础",
    introduction: "认识平假名的由来与发音。",
    learningGoal: "能读能写 46 个平假名。",
    scope: "平假名清音与基本拗音。",
    estimatedStudyTime: "约 3–4 课时",
    boundaries: { professional: [], safety: [], copyright: [] }
  },
  {
    id: "v2",
    title: "自我介绍",
    introduction: "用所学假名做口头自我介绍。",
    learningGoal: "能完成两句自我介绍。",
    scope: "问候语与简单句。",
    estimatedStudyTime: "约 2 课时",
    boundaries: { professional: [], safety: [], copyright: [] }
  }
];

describe("ids", () => {
  it("courseIdFromKey 确定性且符合 slug 字符集", () => {
    const a = courseIdFromKey("k-1");
    const b = courseIdFromKey("k-1");
    expect(a).toBe(b);
    expect(a).toMatch(/^c[a-z0-9]+$/);
    expect(courseIdFromKey("k-1")).not.toBe(courseIdFromKey("k-2"));
  });
  it("newCourseId / newSyllabusRevisionId 符合各自格式", () => {
    expect(newCourseId()).toMatch(/^c[a-z0-9]{16}$/);
    expect(newSyllabusRevisionId()).toMatch(/^syl-[a-z0-9]{16}$/);
    expect(newCourseId()).not.toBe(newCourseId());
    expect(newSyllabusRevisionId()).not.toBe(newSyllabusRevisionId());
  });
});

describe("syllabus schemas", () => {
  it("versionBlueprintListSchema 接受合法蓝图列表", () => {
    expect(versionBlueprintListSchema.safeParse(blueprints).success).toBe(true);
  });
  it("版本 id 重复被拒", () => {
    const dup = [blueprints[0], { ...blueprints[1], id: "v1" }];
    const result = versionBlueprintListSchema.safeParse(dup);
    expect(result.success).toBe(false);
  });
  it("版本 id 字符集违规被拒（冒号/大写不通过）", () => {
    const bad = [{ ...blueprints[0], id: "V1" }];
    expect(versionBlueprintListSchema.safeParse(bad).success).toBe(false);
    const bad2 = [{ ...blueprints[0], id: "v:1" }];
    expect(versionBlueprintListSchema.safeParse(bad2).success).toBe(false);
  });
  it("boundaries 必须是三数组", () => {
    const ok = boundariesSchema.safeParse({ professional: ["a"], safety: [], copyright: [] });
    expect(ok.success).toBe(true);
    const no = boundariesSchema.safeParse({ professional: "a", safety: [], copyright: [] });
    expect(no.success).toBe(false);
  });

  const content = {
    description: "从零学会日语五十音与简单交流。",
    userBrief: "我想学日语五十音和自我介绍",
    teachingNorms: {
      languageStyle: "简体中文讲解，保留假名原文",
      perInteractionLoad: { maxNewVocabulary: 10, maxGrammarPoints: 2 },
      interactionRules: ["先给正文再给练习最后解析"],
      requiredContentSections: ["讲解正文", "示例", "小练习"]
    },
    versionBlueprints: blueprints
  };

  it("syllabusDraftSchema 接受合法草稿并约束 draftRevision", () => {
    const draft = { courseId: "cabc", title: "日语入门", ...content, draftRevision: 0, updatedAt: "2026-09-03T00:00:00.000Z" };
    const ok = syllabusDraftSchema.safeParse(draft);
    expect(ok.success).toBe(true);
    const bad = syllabusDraftSchema.safeParse({ ...draft, draftRevision: -1 });
    expect(bad.success).toBe(false);
    const noCourse = syllabusDraftSchema.safeParse({ ...draft, courseId: "bad:id" });
    expect(noCourse.success).toBe(false);
  });

  it("syllabusRevisionContentSchema 与 activation/pointer/manifest schema 约束", () => {
    expect(syllabusRevisionContentSchema.safeParse(content).success).toBe(true);

    const activation = {
      eventId: "evt-1",
      key: "key-1",
      requestHash: "0".repeat(64),
      targetSyllabusRevisionId: "syl-0123456789abcdef"
    };
    expect(syllabusManifestSchema.safeParse({
      schemaVersion: 1,
      revisionId: "rev-1",
      syllabusRevisionId: activation.targetSyllabusRevisionId,
      revisionNumber: 1,
      courseId: "cabc",
      activation,
      baseSyllabusRevisionId: null,
      activatedAt: "2026-09-03T00:00:00.000Z",
      contentSha256: "0".repeat(64)
    }).success).toBe(true);

    expect(syllabusCurrentPointerSchema.safeParse({ syllabusRevisionId: null, revisionNumber: null, activation: null }).success).toBe(true);
    expect(syllabusCurrentPointerSchema.safeParse({ syllabusRevisionId: activation.targetSyllabusRevisionId, revisionNumber: 1, activation }).success).toBe(true);

    expect(syllabusManifestSchema.safeParse({ schemaVersion: 2 }).success).toBe(false);
    expect(syllabusManifestSchema.safeParse({
      schemaVersion: 1,
      revisionId: "rev-1",
      syllabusRevisionId: "not-a-syl-id",
      revisionNumber: 1,
      courseId: "cabc",
      activation,
      baseSyllabusRevisionId: null,
      activatedAt: "2026-09-03T00:00:00.000Z",
      contentSha256: "zz".repeat(32)
    }).success).toBe(false);
  });

  it("请求体 schema 约束", () => {
    expect(generateOutlineBodySchema.safeParse({ userBrief: "我想学日语" }).success).toBe(true);
    expect(generateOutlineBodySchema.safeParse({ userBrief: "   " }).success).toBe(false);
    expect(fineTuneBodySchema.safeParse({ feedback: "再多一点口语", expectedDraftRevision: 2 }).success).toBe(true);
    expect(fineTuneBodySchema.safeParse({ feedback: "", expectedDraftRevision: 2 }).success).toBe(false);
    expect(activateBodySchema.safeParse({ expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 0 }).success).toBe(true);
    expect(activateBodySchema.safeParse({ expectedCurrentSyllabusRevisionId: "syl-0123456789abcdef", expectedDraftRevision: 0 }).success).toBe(true);
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm exec vitest run tests/syllabus/syllabus-schema.test.ts`
Expected: FAIL（模块不存在 / import 解析失败）。若 `pnpm exec vitest` 报目录不存在，先确认 `tests/syllabus/` 随文件一起被创建。

- [ ] **Step 3: 最小实现**

`src/shared/syllabus-contracts.ts` 全文（见上方「Shared Contracts」第一段，逐字照抄）。

`src/shared/authoring-contracts.ts` 两处修改：
1. 在第 37 行 `export type AuthoringAction = "create" | "publish" | "rollback";` 之后新增一行：
```ts
export type RuntimeAction = AuthoringAction | "syllabus-activate";
```
2. 将 `IdempotencyEvent` 中 `action: AuthoringAction;` 改为 `action: RuntimeAction;`，并在 `result?: unknown;` 之后加：
```ts
  /** syllabus activate 的目标修订（activation identity 之一，spec §5.7）。authoring 事件无此字段。 */
  targetSyllabusRevisionId?: string;
```

`src/shared/api-contracts.ts`：把 `AuthoringErrorCode` union 的最后一个成员 `| "INVALID_DRAFT";` 改为
```ts
  | "INVALID_DRAFT"
  | "COURSE_NOT_FOUND"
  | "SYLLABUS_CHANGED"
  | "SYLLABUS_LOCKED";
```

`src/modules/authoring/event-log.ts`：
- 把第 4 行 `import type { AuthoringAction, IdempotencyEvent } from "../../shared/authoring-contracts.js";` 改为 `import type { IdempotencyEvent, RuntimeAction } from "../../shared/authoring-contracts.js";`
- 把 `StartedEventInput` 里的 `action: AuthoringAction;` 改为 `action: RuntimeAction;` 并加一个可选字段：
```ts
export interface StartedEventInput {
  key: string;
  courseId: string;
  action: RuntimeAction;
  requestHash: string;
  /** syllabus activate 的目标修订（spec §5.7）。authoring 事件不填。 */
  targetSyllabusRevisionId?: string;
}
```
`appendStarted` 里 `...input` 展开会把该可选字段带进事件，`IdempotencyEvent` 已允许它。其余方法不变。

`src/modules/syllabus/ids.ts` 全文：
```ts
import { createHash, randomUUID } from "node:crypto";

/** 由 Idempotency-Key 确定性派生 courseId（同 key 重放返回同一课程；sluug 字符集）。 */
export function courseIdFromKey(key: string): string {
  return `c${createHash("sha256").update(`syllabus-course:${key}`).digest("hex").slice(0, 16)}`;
}

/** 无 key 时的随机 courseId（`c` + 16 位 hex，slug 字符集，路径安全）。 */
export function newCourseId(): string {
  return `c${randomUUID().replaceAll("-", "").slice(0, 16)}`;
}

/** 不透明 syllabusRevisionId：`syl-` + 16 位 hex（spec §4.5 属性：不透明/不可变/路径安全）。 */
export function newSyllabusRevisionId(): string {
  return `syl-${randomUUID().replaceAll("-", "").slice(0, 16)}`;
}
```

`src/modules/syllabus/syllabus-schema.ts` 全文：
```ts
import { z } from "zod";

/** 与 authoring 的 slug 字符集一致（courseId/versionBlueprint id 共用）。 */
export const COURSE_ID_RE = /^[a-z0-9][a-z0-9-]*$/;
export const SYLLABUS_REVISION_ID_RE = /^syl-[a-z0-9]{1,40}$/;

export const courseIdSchema = z.string().min(1).max(64).regex(COURSE_ID_RE);
export const syllabusRevisionIdSchema = z.string().regex(SYLLABUS_REVISION_ID_RE);

export const boundariesSchema = z.object({
  professional: z.array(z.string().min(1).max(200)),
  safety: z.array(z.string().min(1).max(200)),
  copyright: z.array(z.string().min(1).max(200))
});

export const versionBlueprintSchema = z.object({
  id: courseIdSchema,
  title: z.string().min(1).max(200),
  introduction: z.string().min(1).max(1000),
  learningGoal: z.string().min(1).max(1000),
  scope: z.string().min(1).max(1000),
  estimatedStudyTime: z.string().min(1).max(100),
  boundaries: boundariesSchema
});

export const versionBlueprintListSchema = z
  .array(versionBlueprintSchema)
  .min(1)
  .superRefine((blueprints, ctx) => {
    const seen = new Set<string>();
    blueprints.forEach((blueprint, index) => {
      if (seen.has(blueprint.id)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: [index, "id"], message: `duplicate blueprint id: ${blueprint.id}` });
      }
      seen.add(blueprint.id);
    });
  });

export const teachingNormsSchema = z.object({
  languageStyle: z.string().min(1).max(200),
  perInteractionLoad: z.object({
    maxNewVocabulary: z.number().int().min(0).max(100),
    maxGrammarPoints: z.number().int().min(0).max(50)
  }),
  interactionRules: z.array(z.string().min(1).max(500)),
  requiredContentSections: z.array(z.string().min(1).max(200))
});

export const outlineDraftSchema = z.object({
  title: z.string().min(1).max(200),
  description: z.string().min(1).max(4000),
  teachingNorms: teachingNormsSchema,
  versionBlueprints: versionBlueprintListSchema
});

export const syllabusDraftSchema = outlineDraftSchema.extend({
  courseId: courseIdSchema,
  userBrief: z.string().min(1).max(4000),
  draftRevision: z.number().int().min(0),
  updatedAt: z.string().datetime()
});

export const syllabusRevisionContentSchema = z.object({
  description: z.string().min(1).max(4000),
  userBrief: z.string().min(1).max(4000),
  teachingNorms: teachingNormsSchema,
  versionBlueprints: versionBlueprintListSchema
});

export const activationIdentitySchema = z.object({
  eventId: z.string().min(1).max(64),
  key: z.string().min(1).max(255),
  requestHash: z.string().min(1).max(128),
  targetSyllabusRevisionId: syllabusRevisionIdSchema
});

export const syllabusManifestSchema = z.object({
  schemaVersion: z.literal(1),
  revisionId: z.string().regex(/^rev-\d+$/),
  syllabusRevisionId: syllabusRevisionIdSchema,
  revisionNumber: z.number().int().min(1),
  courseId: courseIdSchema,
  activation: activationIdentitySchema,
  baseSyllabusRevisionId: syllabusRevisionIdSchema.nullable(),
  activatedAt: z.string().datetime(),
  contentSha256: z.string().regex(/^[0-9a-f]{64}$/)
});

export const syllabusCurrentPointerSchema = z.object({
  syllabusRevisionId: syllabusRevisionIdSchema.nullable(),
  revisionNumber: z.number().int().min(1).nullable(),
  activation: activationIdentitySchema.nullable()
});

export const generateOutlineBodySchema = z.object({
  userBrief: z.string().trim().min(1).max(4000)
});

export const fineTuneBodySchema = z.object({
  feedback: z.string().trim().min(1).max(4000),
  expectedDraftRevision: z.number().int().min(0)
});

export const activateBodySchema = z.object({
  expectedCurrentSyllabusRevisionId: syllabusRevisionIdSchema.nullable(),
  expectedDraftRevision: z.number().int().min(0)
});
```

- [ ] **Step 4: 运行测试确认通过**

Run: `pnpm exec vitest run tests/syllabus/syllabus-schema.test.ts`
Expected: PASS（5 个 describe 全绿）。

- [ ] **Step 5: typecheck + 全量回归（确认加宽不破坏既有编译/测试）**

Run: `pnpm typecheck`
Expected: PASS。

Run: `pnpm exec vitest run tests/authoring tests/server`
Expected: PASS（authoring/server 既有测试不受事件类型加宽影响；`reconcileOne` 对未知 action 落空为 no-op）。

- [ ] **Step 6: 提交**

```bash
git add apps/learning-studio/src/shared/syllabus-contracts.ts \
        apps/learning-studio/src/shared/authoring-contracts.ts \
        apps/learning-studio/src/shared/api-contracts.ts \
        apps/learning-studio/src/modules/authoring/event-log.ts \
        apps/learning-studio/src/modules/syllabus/ids.ts \
        apps/learning-studio/src/modules/syllabus/syllabus-schema.ts \
        apps/learning-studio/tests/syllabus/syllabus-schema.test.ts
git commit -m "feat(syllabus): add S-A domain contracts, widened event log, zod schemas"
```

Co-Authored-By: Claude <noreply@anthropic.com>

**Self-review checklist（提交前）**：`RuntimeAction` 只在 infra 层；未触碰 CourseDraft 等旧领域协议名称；`reconcileOne` 未改且对 `syllabus-activate` 天然 no-op；schema 与「Shared Contracts」逐字段一致。

## Task S-2: SyllabusStore（course.json / draft.json / current.json / rev-N 包 / 快照探针 / 扫描 / 清理 / 完整性）

复用 `published-store` 的指针 + 临时目录 rename 模式与 `fs-utils` 原子写；S-A 全部大纲持久化只经此 store。**不动** `modules/authoring` 的 PublishedStore（旧内容发布语义冻结）。

**Files:**
- Create: `apps/learning-studio/src/modules/syllabus/syllabus-store.ts`
- Test: `apps/learning-studio/tests/syllabus/syllabus-store.test.ts`

- [ ] **Step 1: 写失败测试**

新建 `tests/syllabus/syllabus-store.test.ts`：

```ts
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SyllabusStore } from "../../src/modules/syllabus/syllabus-store.js";

const blueprints = [
  {
    id: "v1",
    title: "平假名基础",
    introduction: "认识平假名。",
    learningGoal: "能读 46 个假名。",
    scope: "清音。",
    estimatedStudyTime: "约 1 课时",
    boundaries: { professional: [], safety: [], copyright: [] }
  }
];

const draft = {
  courseId: "cabc",
  title: "日语入门",
  description: "从零学会五十音与自我介绍。",
  userBrief: "我想学日语五十音和自我介绍",
  teachingNorms: {
    languageStyle: "简体中文讲解",
    perInteractionLoad: { maxNewVocabulary: 10, maxGrammarPoints: 2 },
    interactionRules: ["先给正文再给练习"],
    requiredContentSections: ["讲解正文", "示例"]
  },
  versionBlueprints: blueprints,
  draftRevision: 0,
  updatedAt: "2026-09-03T00:00:00.000Z"
};

const content = {
  description: draft.description,
  userBrief: draft.userBrief,
  teachingNorms: draft.teachingNorms,
  versionBlueprints: blueprints
};

const identity = {
  eventId: "evt-1",
  key: "k-1",
  requestHash: "h".repeat(64),
  targetSyllabusRevisionId: "syl-0123456789abcdef"
};

describe("SyllabusStore", () => {
  let root: string;
  let store: SyllabusStore;

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), "syllabus-store-"));
    store = new SyllabusStore(join(root, "syllabus"), join(root, "versions"));
  });
  afterAll(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it("createCourse 原子创建，重复创建返回 false", async () => {
    const record = { courseId: "cabc", title: "日语入门", kind: "new" as const, currentSyllabusRevisionId: null, createdAt: "2026-09-03T00:00:00.000Z" };
    expect(await store.createCourse(record)).toBe(true);
    expect(await store.createCourse(record)).toBe(false);
    expect((await store.readCourse("cabc"))?.title).toBe("日语入门");
    expect(await store.readCourse("nope")).toBeNull();
  });

  it("draft 写读删", async () => {
    expect(await store.readDraft("cabc")).toBeNull();
    await store.writeDraft("cabc", draft);
    expect((await store.readDraft("cabc"))?.draftRevision).toBe(0);
    expect((await store.readDraft("cabc"))?.versionBlueprints[0].id).toBe("v1");
    await store.deleteDraft("cabc");
    expect(await store.readDraft("cabc")).toBeNull();
  });

  it("current 指针默认 null，写入可读回", async () => {
    expect(await store.readCurrentPointer("cabc")).toEqual({ syllabusRevisionId: null, revisionNumber: null, activation: null });
    await store.writeCurrentPointer("cabc", { syllabusRevisionId: identity.targetSyllabusRevisionId, revisionNumber: 1, activation: identity });
    expect((await store.readCurrentPointer("cabc"))?.activation?.targetSyllabusRevisionId).toBe(identity.targetSyllabusRevisionId);
  });

  it("rev-N 包不可变写入 + 读取 + 序号推进", async () => {
    expect(await store.nextRevisionNumber("cabc")).toBe(1);
    await store.writeRevisionPackage("cabc", "rev-1", content, identity, null);
    expect(await store.revisionExists("cabc", "rev-1")).toBe(true);
    const rev1 = await store.readRevision("cabc", "rev-1");
    expect(rev1?.manifest.activation.eventId).toBe("evt-1");
    expect(rev1?.content.versionBlueprints[0].id).toBe("v1");
    expect(await store.nextRevisionNumber("cabc")).toBe(2);
    await expect(store.writeRevisionPackage("cabc", "rev-1", content, identity, null)).rejects.toThrow("already exists");
    expect(await store.listRevisions("cabc")).toEqual(["rev-1"]);
    expect(await store.readRevision("cabc", "rev-not-a-rev")).toBeNull();
    expect((await store.readManifest("cabc", "rev-1"))?.activation.eventId).toBe("evt-1");
    expect(await store.readManifest("cabc", "rev-zzz")).toBeNull();
  });

  it("hasAnySnapshot 探测 versions/<courseId> 是否已有内容", async () => {
    expect(await store.hasAnySnapshot("cabc")).toBe(false);
    await mkdir(join(root, "versions", "cabc", "syl-0123456789abcdef", "v1"), { recursive: true });
    expect(await store.hasAnySnapshot("cabc")).toBe(true);
  });

  it("cleanupTempDirs 移除 .activating-* 临时目录", async () => {
    await mkdir(join(root, "syllabus", "cabc", ".activating-cabc-x1"), { recursive: true });
    await mkdir(join(root, "syllabus", "cabc", ".activating-cabc-x2"), { recursive: true });
    expect(await store.cleanupTempDirs("cabc")).toBe(2);
    expect(await store.cleanupTempDirs("cabc")).toBe(0);
  });

  it("listCourseIds 只列 slug 目录", async () => {
    await mkdir(join(root, "syllabus", "cdef"), { recursive: true });
    await mkdir(join(root, "syllabus", "Bad_One"), { recursive: true });
    const ids = await store.listCourseIds();
    expect(ids).toContain("cabc");
    expect(ids).toContain("cdef");
    expect(ids.some((id) => id === "Bad_One")).toBe(false);
  });

  it("完整性：正常课程 ok；指针悬空/内容被改报错", async () => {
    expect((await store.checkCourseIntegrity("cabc")).ok).toBe(true);
    const empty = await store.checkCourseIntegrity("cdef");
    expect(empty.ok).toBe(true);

    // 指针已被上一用例写为 rev-1 → 当前 ok
    const before = await store.checkCourseIntegrity("cabc");
    expect(before.ok).toBe(true);

    // 篡改 content.json → sha256 不符
    await writeFile(join(root, "syllabus", "cabc", "rev-1", "content.json"), JSON.stringify({ ...content, description: "篡改" }), "utf8");
    const tampered = await store.checkCourseIntegrity("cabc");
    expect(tampered.ok).toBe(false);
    expect(tampered.errors.some((e) => e.includes("sha256"))).toBe(true);
  });
});
```

注意：上面 `hasAnySnapshot` 用例会为 `cabc` 在 `versions/` 下建目录（快照探针注入法）。它只影响后续用例的 `hasAnySnapshot` 断言，不影响其它用例；`cabc` 的完整性检查不读 versions 目录。

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm exec vitest run tests/syllabus/syllabus-store.test.ts`
Expected: FAIL（`syllabus-store.js` 不存在）。

- [ ] **Step 3: 最小实现**

`src/modules/syllabus/syllabus-store.ts` 全文：

```ts
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { IntegrityCourseResult } from "../../shared/api-contracts.js";
import type {
  ActivationIdentity,
  SyllabusCourseRecord,
  SyllabusCurrentPointer,
  SyllabusDraft,
  SyllabusManifest,
  SyllabusRevisionContent
} from "../../shared/syllabus-contracts.js";
import { atomicWriteJson, readJson, sha256Hex } from "../authoring/fs-utils.js";
import {
  syllabusCurrentPointerSchema,
  syllabusDraftSchema,
  syllabusManifestSchema,
  syllabusRevisionContentSchema
} from "./syllabus-schema.js";

const REV_DIR_RE = /^rev-\d+$/;
const TEMP_DIR_PREFIX = ".activating-";
const COURSE_DIR_RE = /^[a-z0-9][a-z0-9-]*$/;

/**
 * S-A 大纲存储（spec §14.2 `.learning-studio/syllabus/<courseId>/`）：
 * course.json（Course 容器记录）、draft.json（未激活工作副本）、
 * current.json（激活大纲指针 + 乐观令牌 + activation identity）、
 * rev-N/{manifest.json,content.json}（不可变修订包）。
 * 复用 authoring 的 atomicWriteJson/临时目录 rename/readJson 原语与
 * PublishedStore 的指针 + rev-N 模式（§12#4），不改动 authoring 原实现。
 */
export class SyllabusStore {
  constructor(readonly syllabusRoot: string, readonly versionsRoot: string) {}

  private courseDir(courseId: string): string {
    return join(this.syllabusRoot, courseId);
  }

  private courseFile(courseId: string, name: string): string {
    return join(this.courseDir(courseId), name);
  }

  // ---- course 容器记录 ----

  async createCourse(record: SyllabusCourseRecord): Promise<boolean> {
    const dir = this.courseDir(record.courseId);
    try {
      await mkdir(dir, { recursive: false });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "EEXIST") return false;
      throw error;
    }
    await atomicWriteJson(this.courseFile(record.courseId, "course.json"), record);
    return true;
  }

  async readCourse(courseId: string): Promise<SyllabusCourseRecord | null> {
    return readJson<SyllabusCourseRecord>(this.courseFile(courseId, "course.json"));
  }

  async saveCourse(record: SyllabusCourseRecord): Promise<void> {
    await mkdir(this.courseDir(record.courseId), { recursive: true });
    await atomicWriteJson(this.courseFile(record.courseId, "course.json"), record);
  }

  // ---- draft（未激活工作副本）----

  async readDraft(courseId: string): Promise<SyllabusDraft | null> {
    const draft = await readJson<SyllabusDraft>(this.courseFile(courseId, "draft.json"));
    if (draft === null) return null;
    const parsed = syllabusDraftSchema.safeParse(draft);
    return parsed.success ? parsed.data : null;
  }

  async writeDraft(courseId: string, draft: SyllabusDraft): Promise<void> {
    await mkdir(this.courseDir(courseId), { recursive: true });
    await atomicWriteJson(this.courseFile(courseId, "draft.json"), draft);
  }

  async deleteDraft(courseId: string): Promise<void> {
    await rm(this.courseFile(courseId, "draft.json"), { force: true });
  }

  // ---- current.json 指针 ----

  async readCurrentPointer(courseId: string): Promise<SyllabusCurrentPointer> {
    const pointer = await readJson<SyllabusCurrentPointer>(this.courseFile(courseId, "current.json"));
    if (pointer === null) return { syllabusRevisionId: null, revisionNumber: null, activation: null };
    const parsed = syllabusCurrentPointerSchema.safeParse(pointer);
    return parsed.success ? parsed.data : { syllabusRevisionId: null, revisionNumber: null, activation: null };
  }

  async writeCurrentPointer(courseId: string, pointer: SyllabusCurrentPointer): Promise<void> {
    await mkdir(this.courseDir(courseId), { recursive: true });
    await atomicWriteJson(this.courseFile(courseId, "current.json"), pointer);
  }

  // ---- rev-N 不可变修订包 ----

  async listRevisions(courseId: string): Promise<string[]> {
    try {
      const entries = await readdir(this.courseDir(courseId), { withFileTypes: true });
      return entries
        .filter((entry) => entry.isDirectory() && REV_DIR_RE.test(entry.name))
        .map((entry) => entry.name)
        .sort((a, b) => Number(a.replace("rev-", "")) - Number(b.replace("rev-", "")));
    } catch {
      return [];
    }
  }

  async nextRevisionNumber(courseId: string): Promise<number> {
    const revisions = await this.listRevisions(courseId);
    const max = revisions.length === 0 ? 0 : Number(revisions[revisions.length - 1].replace("rev-", ""));
    return max + 1;
  }

  async revisionExists(courseId: string, revisionId: string): Promise<boolean> {
    if (!REV_DIR_RE.test(revisionId)) return false;
    return (await readJson<SyllabusManifest>(join(this.courseDir(courseId), revisionId, "manifest.json"))) !== null;
  }

  /** 原子写 rev-N 包：直接在目标目录写入 content.json + manifest.json（S-A 无 AI 负载，故无临时目录 rename 需求）；已存在则抛错（不可变）。 */
  async writeRevisionPackage(
    courseId: string,
    revisionId: string,
    content: SyllabusRevisionContent,
    activation: ActivationIdentity,
    baseSyllabusRevisionId: string | null
  ): Promise<void> {
    if (!REV_DIR_RE.test(revisionId)) throw new Error(`invalid revision id: ${revisionId}`);
    const target = join(this.courseDir(courseId), revisionId);
    try {
      await mkdir(target, { recursive: false });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "EEXIST") throw new Error(`revision already exists: ${revisionId}`);
      throw error;
    }
    const contentSha256 = sha256Hex(Buffer.from(JSON.stringify(content), "utf8"));
    const manifest: SyllabusManifest = {
      schemaVersion: 1,
      revisionId,
      syllabusRevisionId: activation.targetSyllabusRevisionId,
      revisionNumber: Number(revisionId.replace("rev-", "")),
      courseId,
      activation,
      baseSyllabusRevisionId,
      activatedAt: new Date().toISOString(),
      contentSha256
    };
    await writeFile(join(target, "content.json"), JSON.stringify(content, null, 2), "utf8");
    await writeFile(join(target, "manifest.json"), JSON.stringify(manifest, null, 2), "utf8");
  }

  async readRevision(
    courseId: string,
    revisionId: string
  ): Promise<{ manifest: SyllabusManifest; content: SyllabusRevisionContent } | null> {
    if (!REV_DIR_RE.test(revisionId)) return null;
    const dir = join(this.courseDir(courseId), revisionId);
    const rawManifest = await readJson<SyllabusManifest>(join(dir, "manifest.json"));
    if (rawManifest === null) return null;
    const manifest = syllabusManifestSchema.safeParse(rawManifest);
    if (!manifest.success) return null;
    const rawContent = await readJson<SyllabusRevisionContent>(join(dir, "content.json"));
    if (rawContent === null) return null;
    const content = syllabusRevisionContentSchema.safeParse(rawContent);
    if (!content.success) return null;
    return { manifest: manifest.data, content: content.data };
  }

  /** 仅读并解析 rev-N 包的 manifest（不读 content.json）。孤儿包隔离 / 启动扫描 / 完整性诊断用。 */
  async readManifest(courseId: string, revisionId: string): Promise<SyllabusManifest | null> {
    if (!REV_DIR_RE.test(revisionId)) return null;
    const raw = await readJson<SyllabusManifest>(join(this.courseDir(courseId), revisionId, "manifest.json"));
    if (raw === null) return null;
    const parsed = syllabusManifestSchema.safeParse(raw);
    return parsed.success ? parsed.data : null;
  }

  // ---- 快照探针（S-A 恒 false；供 SYLLABUS_LOCKED 与交错顺序测试注入 true）----

  async hasAnySnapshot(courseId: string): Promise<boolean> {
    try {
      const entries = await readdir(join(this.versionsRoot, courseId));
      return entries.length > 0;
    } catch {
      return false;
    }
  }

  // ---- 扫描 / 清理 / 完整性 ----

  async listCourseIds(): Promise<string[]> {
    try {
      const entries = await readdir(this.syllabusRoot, { withFileTypes: true });
      return entries
        .filter((entry) => entry.isDirectory() && COURSE_DIR_RE.test(entry.name))
        .map((entry) => entry.name)
        .sort();
    } catch {
      return [];
    }
  }

  /** 清理残留的 .activating-* 临时目录（崩溃残留），返回清理数量。 */
  async cleanupTempDirs(courseId: string): Promise<number> {
    let removed = 0;
    try {
      const entries = await readdir(this.courseDir(courseId), { withFileTypes: true });
      for (const entry of entries) {
        if (entry.isDirectory() && entry.name.startsWith(TEMP_DIR_PREFIX)) {
          await rm(join(this.courseDir(courseId), entry.name), { recursive: true, force: true });
          removed += 1;
        }
      }
    } catch {
      // 课程目录不存在 → 无残留可清
    }
    return removed;
  }

  /** S-A 完整性（spec §14.4 大纲指针 + rev 包）的最小版本：指针 ∈ rev 列表；每个包可读且 sha256 匹配。 */
  async checkCourseIntegrity(courseId: string): Promise<IntegrityCourseResult> {
    const errors: string[] = [];
    const warnings: string[] = [];
    const pointer = await this.readCurrentPointer(courseId);
    const revisions = await this.listRevisions(courseId);

    if (pointer.syllabusRevisionId === null) {
      if (revisions.length > 0) errors.push("current.json is null but revision packages exist");
    } else if (pointer.revisionNumber === null || !revisions.includes(`rev-${pointer.revisionNumber}`)) {
      errors.push("current.json points to a missing revision package");
    }

    for (const revisionId of revisions) {
      const parsed = await this.readRevision(courseId, revisionId);
      if (parsed === null) {
        errors.push(`${revisionId} package is unreadable or schema-invalid`);
        continue;
      }
      const actual = sha256Hex(Buffer.from(JSON.stringify(parsed.content), "utf8"));
      if (actual !== parsed.manifest.contentSha256) {
        errors.push(`${revisionId} content.json does not match manifest sha256`);
      }
    }
    return { courseId, ok: errors.length === 0, warnings, errors };
  }
}
```

说明（与 Spec 的关系）：
- spec §9.2/§5.7 的「临时目录 → 原子改名」是**生成快照**（S-B）与 activation durable mutation 的落盘底座；S-A 的大纲包体量小、无 AI 负载，直接按目录先建后写即满足「指针绝不指向不存在包」（指针写入在包写完之后的同一锁内，见 Task S-5）。`cleanupTempDirs` 仍保留以兼容未来激活先写 temp 的扩展，也满足启动清理用例。
- `checkCourseIntegrity` 不校验 `hasAnySnapshot`；孤儿 rev 历史（rev-1、rev-2…）是正常历史，只有「指针悬空 / current 为 null 却有包」算错误。

- [ ] **Step 4: 运行测试确认通过**

Run: `pnpm exec vitest run tests/syllabus/syllabus-store.test.ts`
Expected: PASS。

- [ ] **Step 5: typecheck**

Run: `pnpm typecheck`
Expected: PASS。

- [ ] **Step 6: 提交**

```bash
git add apps/learning-studio/src/modules/syllabus/syllabus-store.ts \
        apps/learning-studio/tests/syllabus/syllabus-store.test.ts
git commit -m "feat(syllabus): add SyllabusStore (course/draft/pointer/rev-N/snapshot probe)"
```

Co-Authored-By: Claude <noreply@anthropic.com>

**Self-review checklist**：`writeRevisionPackage` 在激活时由服务在课程级锁内调用；同 rev 重复写抛错由锁 + 事件幂等前置拦截；`checkCourseIntegrity` 的 sha 校验与 manifest 生成使用同一 `JSON.stringify(content)` 规范（key 顺序稳定，读回经 zod parse 后键序不变，故可复算比对）。

## Task S-3: OutlineGenerator seam + 确定性 FakeOutlineGenerator

生成大纲的抽象 + S-A 运行默认（无网络、离线绿）。**真正 LLM/AIGateway 由 S-B 接线，本任务不引入网络依赖**（架构决定 #7）。

**Files:**
- Create: `apps/learning-studio/src/modules/syllabus/outline-generator.ts`
- Test: `apps/learning-studio/tests/syllabus/outline-generator.test.ts`

- [ ] **Step 1: 写失败测试**

新建 `tests/syllabus/outline-generator.test.ts`：

```ts
import { describe, expect, it } from "vitest";
import { FakeOutlineGenerator } from "../../src/modules/syllabus/outline-generator.js";
import { outlineDraftSchema } from "../../src/modules/syllabus/syllabus-schema.js";

describe("FakeOutlineGenerator", () => {
  const generator = new FakeOutlineGenerator();

  it("首次生成产出 Schema 合法、固定 v1..v3 的整份大纲", async () => {
    const draft = await generator.generate({ userBrief: "我想学日语五十音和自我介绍", base: null });
    expect(outlineDraftSchema.safeParse(draft).success).toBe(true);
    expect(draft.versionBlueprints.map((b) => b.id)).toEqual(["v1", "v2", "v3"]);
    expect(draft.title).toContain("日语");
    expect(draft.description).toContain("我想学日语五十音和自我介绍");
    expect(draft.versionBlueprints[0].introduction).toContain("我想学日语五十音和自我介绍");
  });

  it("相同 brief 确定性（两次 deep equal）；不同 brief 大纲不同", async () => {
    const brief = "我想系统学习 CFA 一级";
    const a = await generator.generate({ userBrief: brief, base: null });
    const b = await generator.generate({ userBrief: brief, base: null });
    expect(a).toEqual(b);
    const other = await generator.generate({ userBrief: "我想学日语五十音", base: null });
    expect(other.title).not.toBe(a.title);
    expect(other.description).not.toBe(a.description);
  });

  it("超长 brief 的标题被截断且仍合法", async () => {
    const brief = "我想从零开始系统学习五十音、浊音拗音、日常问候与自我介绍，并且能看懂简单的日语句子。".repeat(2);
    const draft = await generator.generate({ userBrief: brief, base: null });
    expect(outlineDraftSchema.safeParse(draft).success).toBe(true);
    expect(draft.title.length).toBeLessThanOrEqual(40);
    expect(draft.title.endsWith("…")).toBe(true);
  });

  it("微调保留 v1..v3 稳定 id 与 teachingNorms，反馈并入 description", async () => {
    const first = await generator.generate({ userBrief: "我想学日语五十音", base: null });
    const tuned = await generator.generate({ userBrief: "我想学日语五十音", base: first, feedback: "请多安排一些练习题" });
    expect(tuned.versionBlueprints.map((b) => b.id)).toEqual(["v1", "v2", "v3"]);
    expect(tuned.title).toBe(first.title);
    expect(tuned.teachingNorms).toEqual(first.teachingNorms);
    expect(tuned.description).toContain("请多安排一些练习题");
    expect(outlineDraftSchema.safeParse(tuned).success).toBe(true);
  });

  it("空反馈微调退化为原大纲（不改变）", async () => {
    const first = await generator.generate({ userBrief: "我想学日语五十音", base: null });
    const tuned = await generator.generate({ userBrief: "我想学日语五十音", base: first, feedback: "" });
    expect(tuned).toEqual(first);
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm exec vitest run tests/syllabus/outline-generator.test.ts`
Expected: FAIL（`outline-generator.js` 不存在）。

- [ ] **Step 3: 最小实现**

`src/modules/syllabus/outline-generator.ts` 全文：

```ts
import type { OutlineDraft, TeachingNorms } from "../../shared/syllabus-contracts.js";

/**
 * 大纲生成 seam（架构决定 #7）。首次生成 base=null；NL 微调携带完整现行大纲
 * base（draft 或当前激活修订的无 title 版 -> service 补 title），生成器整份再生
 * 并保留用户已认可路线的稳定 blueprint id（spec §5.5）。S-A 运行默认 = Fake；
 * 真正的 LLM provider 由 S-B 引入 AIGateway 时统一接线。
 */
export interface OutlineGenerateInput {
  userBrief: string;
  /** 微调时 = 现行整份大纲（OutlineDraft）；首次生成 = null。 */
  base: OutlineDraft | null;
  /** NL 微调反馈（可选）。 */
  feedback?: string;
}

export interface OutlineGenerator {
  generate(input: OutlineGenerateInput): Promise<OutlineDraft>;
}

const MAX_TITLE_LENGTH = 40;

function titleFromBrief(userBrief: string): string {
  const singleLine = userBrief.replace(/\s+/g, " ").trim();
  if (singleLine.length <= MAX_TITLE_LENGTH) return singleLine;
  return `${singleLine.slice(0, MAX_TITLE_LENGTH - 1)}…`;
}

const DEFAULT_NORMS: TeachingNorms = {
  languageStyle: "简体中文讲解；术语首次出现给出简短解释",
  perInteractionLoad: { maxNewVocabulary: 10, maxGrammarPoints: 2 },
  interactionRules: ["先讲清概念，再给示例", "每个示例附逐步解析", "每段只引入少量新内容，控制单次负载"],
  requiredContentSections: ["概念讲解", "示例", "小结"]
};

/**
 * 确定性占位生成器：固定 3 条路线（v1/v2/v3），仅 course 级 title/description 与
 * v1 导言嵌入 userBrief。Schema 恒合法；相同 brief 输出恒等。真实语义合成在 S-B
 * 换用 AIGateway 后提供，S-A 依赖其确定性做回放/审阅测试。
 */
export class FakeOutlineGenerator implements OutlineGenerator {
  async generate(input: OutlineGenerateInput): Promise<OutlineDraft> {
    if (input.base === null) return buildFirstOutline(input.userBrief);
    return applyFeedback(input.base, input.feedback?.trim() ?? "");
  }
}

function buildFirstOutline(userBrief: string): OutlineDraft {
  const brief = userBrief.trim();
  const description =
    `围绕「${brief}」的入门学习计划。` +
    `本课程先建立最核心的概念与术语，再用刻意练习打磨关键技能，` +
    `最后在综合场景中检验并巩固掌握程度，形成一条完整的进阶路线。`;
  return {
    title: titleFromBrief(brief),
    description,
    teachingNorms: DEFAULT_NORMS,
    versionBlueprints: [
      {
        id: "v1",
        title: "基础概念与术语",
        introduction: `为「${brief}」的学习建立地基：先用平实的语言讲清最核心的概念、术语与它们之间的关系，让你知道整个课程在说什么。`,
        learningGoal: "能用自己的话复述本课程核心概念与术语，并说明它们之间的主要关系。",
        scope: "课程范围内的基础概念、关键术语及其关系梳理。",
        estimatedStudyTime: "约 1–2 课时",
        boundaries: { professional: [], safety: [], copyright: [] }
      },
      {
        id: "v2",
        title: "核心技能实践",
        introduction: "把 v1 的概念落成可操作的核心技能：通过示范与刻意练习，完成第一轮能看见成果的实践。",
        learningGoal: "能独立完成一轮与课程目标直接相关的核心练习，并在关键处说明每一步的理由。",
        scope: "直接支撑课程目标的 2–3 个核心技能及其组合运用。",
        estimatedStudyTime: "约 2–3 课时",
        boundaries: { professional: [], safety: [], copyright: [] }
      },
      {
        id: "v3",
        title: "综合应用与回顾",
        introduction: "在综合场景中检验掌握程度：把已学概念与技能连成一条完整链路，并做一次回顾式复习。",
        learningGoal: "能综合运用前两段所学完成一个完整的综合任务，并用回顾清单确认已掌握内容。",
        scope: "跨 v1/v2 知识的综合任务与总结回顾。",
        estimatedStudyTime: "约 1–2 课时",
        boundaries: { professional: [], safety: [], copyright: [] }
      }
    ]
  };
}

/** 微调（Fake 语义）：保留整份大纲与稳定 id，把反馈并入 description（架构决定 #7）。 */
function applyFeedback(base: OutlineDraft, feedback: string): OutlineDraft {
  if (feedback === "") return base;
  return {
    ...base,
    description: `${base.description}\n\n依据反馈微调：${feedback}`
  };
}
```

- [ ] **Step 4: 运行测试确认通过**

Run: `pnpm exec vitest run tests/syllabus/outline-generator.test.ts`
Expected: PASS。

- [ ] **Step 5: typecheck**

Run: `pnpm typecheck`
Expected: PASS。

- [ ] **Step 6: 提交**

```bash
git add apps/learning-studio/src/modules/syllabus/outline-generator.ts \
        apps/learning-studio/tests/syllabus/outline-generator.test.ts
git commit -m "feat(syllabus): add OutlineGenerator seam + deterministic FakeOutlineGenerator"
```

Co-Authored-By: Claude <noreply@anthropic.com>

**Self-review checklist**：Fake 输出用 `outlineDraftSchema` 在测试内锁死（与 S-1 schema 同步演进）；id 稳定性 = `applyFeedback` 只改 description，天然保留 v1..v3；base 非空但 feedback 为空 → 返回原对象（服务层以 expectedDraftRevision 乐观锁拦截重复调用，见 Task S-4）。

## Task S-4: SyllabusService 非激活层（generateOutline / fineTune / getOverview / listAiCourses）

课程级锁内完成「生成 → 持久化 draft → 微调（整份再生，含无 draft 时从激活修订派生工作副本）→ overview DTO / 库列表」。**activate 事件化闭环在 Task S-5 追加同一文件**；本任务只交付非激活方法与它们共用的私有 helper（requireCourse / readActivated / buildOverview / toDraftDTO / toActivatedDTO），S-5 直接复用。错误码语义：`404 COURSE_NOT_FOUND`、`404 DRAFT_NOT_FOUND`（无 draft 且无激活修订可微调）、`409 DRAFT_STALE`、`409 IDEMPOTENCY_KEY_REUSED`。generate 不发事件（重放 = key 派生 courseId + draft 存在性），事件仅 activation 写（Task S-5）。

**Files:**
- Create: `apps/learning-studio/src/modules/syllabus/syllabus-service.ts`
- Test: `apps/learning-studio/tests/syllabus/syllabus-service.test.ts`

- [ ] **Step 1: 写失败测试**

新建 `tests/syllabus/syllabus-service.test.ts`：

```ts
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { CourseLock } from "../../src/modules/authoring/course-lock.js";
import { EventLog } from "../../src/modules/authoring/event-log.js";
import { FakeOutlineGenerator } from "../../src/modules/syllabus/outline-generator.js";
import { SyllabusService } from "../../src/modules/syllabus/syllabus-service.js";
import { SyllabusStore } from "../../src/modules/syllabus/syllabus-store.js";

const tempRoots: string[] = [];
afterAll(async () => {
  await Promise.all(tempRoots.map((root) => rm(root, { recursive: true, force: true })));
});

async function makeService(): Promise<{ service: SyllabusService; store: SyllabusStore }> {
  const root = await mkdtemp(join(tmpdir(), "syllabus-svc-"));
  tempRoots.push(root);
  const store = new SyllabusStore(join(root, "syllabus"), join(root, "versions"));
  const service = new SyllabusService({
    store,
    generator: new FakeOutlineGenerator(),
    events: new EventLog(join(root, "authoring", "events.jsonl")),
    lock: new CourseLock(),
    quarantineRoot: join(root, "quarantine")
  });
  return { service, store };
}

/** 写一个「已激活」状态（不经 activate，供非激活层测试 fork 语义）。 */
async function writeActivated(store: SyllabusStore, courseId: string, source: { description: string; userBrief: string; teachingNorms: unknown; versionBlueprints: unknown }, targetSyllabusRevisionId: string, key: string) {
  await store.writeRevisionPackage(courseId, "rev-1", {
    description: source.description,
    userBrief: source.userBrief,
    teachingNorms: source.teachingNorms,
    versionBlueprints: source.versionBlueprints
  } as never, { eventId: "evt-" + key, key, requestHash: "h".repeat(64), targetSyllabusRevisionId }, null);
  await store.writeCurrentPointer(courseId, {
    syllabusRevisionId: targetSyllabusRevisionId,
    revisionNumber: 1,
    activation: { eventId: "evt-" + key, key, requestHash: "h".repeat(64), targetSyllabusRevisionId }
  });
}

describe("SyllabusService.generateOutline", () => {
  it("首次生成：课程壳 + draftRevision 0 草稿；同 key 同 brief 重放幂等", async () => {
    const { service } = await makeService();
    const brief = "我想学日语五十音和自我介绍";
    const first = await service.generateOutline({ userBrief: brief }, "gen-key-1");
    expect(first.courseId).toMatch(/^c[0-9a-f]{16}$/);
    expect(first.draft.draftRevision).toBe(0);
    expect(first.draft.title).toContain("日语");
    expect(first.draft.userBrief).toBe(brief);
    expect(first.draft.versionBlueprints.map((b) => b.id)).toEqual(["v1", "v2", "v3"]);

    const replay = await service.generateOutline({ userBrief: brief }, "gen-key-1");
    expect(replay.courseId).toBe(first.courseId);
    expect(replay.draft).toEqual(first.draft);

    const rows = await service.listAiCourses();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      courseId: first.courseId,
      state: "draft",
      currentSyllabusRevisionId: null,
      draftRevision: 0
    });
    expect(rows[0].updatedAt).not.toBeNull();
  });

  it("同 key 不同 brief → IDEMPOTENCY_KEY_REUSED；新 key 建新课程", async () => {
    const { service } = await makeService();
    const first = await service.generateOutline({ userBrief: "我想学日语" }, "gen-key-2");
    await expect(service.generateOutline({ userBrief: "想学英语了" }, "gen-key-2")).rejects.toMatchObject({
      status: 409,
      code: "IDEMPOTENCY_KEY_REUSED"
    });
    const second = await service.generateOutline({ userBrief: "我想学英语" }, "gen-key-3");
    expect(second.courseId).not.toBe(first.courseId);
    expect(await service.listAiCourses()).toHaveLength(2);
  });
});

describe("SyllabusService.getOverview", () => {
  it("未知课程 → COURSE_NOT_FOUND；草稿态字段齐全", async () => {
    const { service } = await makeService();
    await expect(service.getOverview("cnope")).rejects.toMatchObject({ status: 404, code: "COURSE_NOT_FOUND" });
    const generated = await service.generateOutline({ userBrief: "我想学日语五十音" }, "gen-key-4");
    const overview = await service.getOverview(generated.courseId);
    expect(overview).toMatchObject({
      courseId: generated.courseId,
      kind: "new",
      hasSnapshots: false,
      locked: false,
      expectedCurrentSyllabusRevisionId: null,
      current: null
    });
    expect(overview.draft?.draftRevision).toBe(0);
  });

  it("versions/<courseId> 存在内容 → locked/hasSnapshots 为 true（快照锁定注入法）", async () => {
    const { service, store } = await makeService();
    const generated = await service.generateOutline({ userBrief: "我想学日语" }, "gen-key-7");
    await mkdir(join(store.versionsRoot, generated.courseId, "snap-1"), { recursive: true });
    const overview = await service.getOverview(generated.courseId);
    expect(overview.locked).toBe(true);
    expect(overview.hasSnapshots).toBe(true);
  });
});

describe("SyllabusService.fineTune", () => {
  it("在既有草稿上微调 → draftRevision+1、反馈并入 description、v1..v3 id 稳定；过期乐观锁 → DRAFT_STALE", async () => {
    const { service } = await makeService();
    const generated = await service.generateOutline({ userBrief: "我想学日语五十音和自我介绍" }, "gen-key-5");
    const tuned = await service.fineTune(generated.courseId, { feedback: "请多安排口语练习", expectedDraftRevision: 0 });
    expect(tuned.draft?.draftRevision).toBe(1);
    expect(tuned.draft?.description).toContain("请多安排口语练习");
    expect(tuned.draft?.title).toBe(generated.draft.title);
    expect(tuned.draft?.versionBlueprints.map((b) => b.id)).toEqual(["v1", "v2", "v3"]);
    await expect(service.fineTune(generated.courseId, { feedback: "x", expectedDraftRevision: 0 })).rejects.toMatchObject({
      status: 409,
      code: "DRAFT_STALE"
    });
  });

  it("无 draft 但有激活修订（无快照阶段，spec §5.6）→ 从 current 派生工作副本再微调", async () => {
    const { service, store } = await makeService();
    const generated = await service.generateOutline({ userBrief: "我想学日语五十音" }, "gen-key-6");
    await writeActivated(
      store,
      generated.courseId,
      {
        description: generated.draft.description,
        userBrief: generated.draft.userBrief ?? "",
        teachingNorms: generated.draft.teachingNorms,
        versionBlueprints: generated.draft.versionBlueprints
      },
      "syl-abcdef0123456789",
      "act-key-6"
    );
    await store.deleteDraft(generated.courseId);

    const overview = await service.getOverview(generated.courseId);
    expect(overview.draft).toBeNull();
    expect(overview.current?.syllabusRevisionId).toBe("syl-abcdef0123456789");
    expect(overview.expectedCurrentSyllabusRevisionId).toBe("syl-abcdef0123456789");

    const tuned = await service.fineTune(generated.courseId, { feedback: "请加些复习环节", expectedDraftRevision: 0 });
    expect(tuned.draft?.draftRevision).toBe(1);
    expect(tuned.draft?.description).toContain("请加些复习环节");
    expect(tuned.current?.syllabusRevisionId).toBe("syl-abcdef0123456789"); // 激活修订仍保留（锁定前可重激活）
  });

  it("未知课程 → COURSE_NOT_FOUND；空课程（无 draft 无 current）→ DRAFT_NOT_FOUND", async () => {
    const { service, store } = await makeService();
    await expect(service.fineTune("cnope", { feedback: "x", expectedDraftRevision: 0 })).rejects.toMatchObject({
      status: 404,
      code: "COURSE_NOT_FOUND"
    });
    const generated = await service.generateOutline({ userBrief: "我想学日语" }, "gen-key-8");
    await store.deleteDraft(generated.courseId);
    // 无 draft 且 current 指针仍为 null → 没有可微调的基础
    await expect(service.fineTune(generated.courseId, { feedback: "x", expectedDraftRevision: 0 })).rejects.toMatchObject({
      status: 404,
      code: "DRAFT_NOT_FOUND"
    });
  });
});

describe("SyllabusService.listAiCourses", () => {
  it("draft 与 activated 混合行；draft 行带 draftRevision、activated 行带 current 修订 id", async () => {
    const { service, store } = await makeService();
    const a = await service.generateOutline({ userBrief: "我想学日语" }, "list-key-a");
    const b = await service.generateOutline({ userBrief: "我想学英语" }, "list-key-b");
    await writeActivated(
      store,
      b.courseId,
      {
        description: b.draft.description,
        userBrief: b.draft.userBrief ?? "",
        teachingNorms: b.draft.teachingNorms,
        versionBlueprints: b.draft.versionBlueprints
      },
      "syl-9876543210abcdef",
      "list-key-b-act"
    );
    await store.deleteDraft(b.courseId);

    const rows = await service.listAiCourses();
    const byId = new Map(rows.map((row) => [row.courseId, row]));
    expect(byId.get(a.courseId)).toMatchObject({ state: "draft", draftRevision: 0, currentSyllabusRevisionId: null });
    expect(byId.get(b.courseId)).toMatchObject({ state: "activated", currentSyllabusRevisionId: "syl-9876543210abcdef", draftRevision: null });
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm exec vitest run tests/syllabus/syllabus-service.test.ts`
Expected: FAIL（`syllabus-service.js` 不存在）。

- [ ] **Step 3: 最小实现**

`src/modules/syllabus/syllabus-service.ts` 全文（激活/对账/启动恢复在 Task S-5 追加到本类）：

```ts
import type {
  ActivatedSyllabusDTO,
  AiCourseSummaryRow,
  GenerateOutlineResult,
  SyllabusCourseOverviewDTO,
  SyllabusCourseRecord,
  SyllabusDraft,
  SyllabusDraftDTO,
  SyllabusManifest,
  SyllabusRevisionContent
} from "../../shared/syllabus-contracts.js";
import type { CourseLock } from "../authoring/course-lock.js";
import { AuthoringError } from "../authoring/errors.js";
import type { EventLog } from "../authoring/event-log.js";
import { courseIdFromKey } from "./ids.js";
import type { OutlineGenerator } from "./outline-generator.js";
import type { SyllabusStore } from "./syllabus-store.js";

/** S-A 依赖：EventLog/CourseLock 由 app.ts 注入，与 AuthoringService 共享同一实例（架构决定 #5）。 */
export interface SyllabusServiceDeps {
  store: SyllabusStore;
  generator: OutlineGenerator;
  events: EventLog;
  lock: CourseLock;
  /** reconcileActivate 隔离孤儿 rev-N 包的目标目录（Task S-5 使用）。 */
  quarantineRoot: string;
}

function toDraftDTO(draft: SyllabusDraft): SyllabusDraftDTO {
  return {
    title: draft.title,
    description: draft.description,
    teachingNorms: draft.teachingNorms,
    versionBlueprints: draft.versionBlueprints,
    draftRevision: draft.draftRevision,
    userBrief: draft.userBrief
  };
}

function toActivatedDTO(content: SyllabusRevisionContent, manifest: SyllabusManifest): ActivatedSyllabusDTO {
  return {
    syllabusRevisionId: manifest.syllabusRevisionId,
    revisionNumber: manifest.revisionNumber,
    activatedAt: manifest.activatedAt,
    baseSyllabusRevisionId: manifest.baseSyllabusRevisionId,
    content
  };
}

export class SyllabusService {
  constructor(readonly deps: SyllabusServiceDeps) {}

  private async requireCourse(courseId: string): Promise<SyllabusCourseRecord> {
    const record = await this.deps.store.readCourse(courseId);
    if (record === null) throw new AuthoringError(404, "COURSE_NOT_FOUND");
    return record;
  }

  /** 读当前激活修订包；指针为空 / 包缺失或不可读 → null。 */
  private async readActivated(courseId: string): Promise<{ manifest: SyllabusManifest; content: SyllabusRevisionContent } | null> {
    const pointer = await this.deps.store.readCurrentPointer(courseId);
    if (pointer.syllabusRevisionId === null || pointer.revisionNumber === null) return null;
    return this.deps.store.readRevision(courseId, `rev-${pointer.revisionNumber}`);
  }

  /**
   * 生成大纲（架构决定 #8）：无 courseId，courseId 由 Idempotency-Key 确定性派生，
   * 重放同 key = 既有 course + draft 直接返回（不发事件）。全程课程级锁内。
   */
  async generateOutline(input: { userBrief: string }, idempotencyKey: string): Promise<GenerateOutlineResult> {
    const brief = input.userBrief.trim();
    if (brief === "") throw new AuthoringError(400, "INVALID_DRAFT", "userBrief 不能为空");
    const courseId = courseIdFromKey(idempotencyKey);
    return this.deps.lock.withLock(courseId, async () => {
      const existing = await this.deps.store.readCourse(courseId);
      if (existing !== null) {
        const draft = await this.deps.store.readDraft(courseId);
        if (draft !== null) {
          if (draft.userBrief !== brief) {
            throw new AuthoringError(409, "IDEMPOTENCY_KEY_REUSED", "该 key 已生成过不同 brief 的大纲");
          }
          return { courseId, draft: toDraftDTO(draft) };
        }
        // course 壳在但 draft 从未写入（生成中途崩溃残留）→ 下方重放补齐
        if (existing.currentSyllabusRevisionId !== null) {
          throw new AuthoringError(409, "IDEMPOTENCY_KEY_REUSED", "该 key 已激活过课程");
        }
      }

      const outline = await this.deps.generator.generate({ userBrief: brief, base: null });
      const now = new Date().toISOString();
      if (existing === null) {
        const created = await this.deps.store.createCourse({
          courseId,
          title: outline.title,
          kind: "new",
          currentSyllabusRevisionId: null,
          createdAt: now
        });
        // 目录在但 course.json 缺（更早崩溃残留）→ 补写 course.json
        if (!created) {
          await this.deps.store.saveCourse({
            courseId,
            title: outline.title,
            kind: "new",
            currentSyllabusRevisionId: null,
            createdAt: now
          });
        }
      } else {
        // 崩溃残留壳：draft 缺失且从未激活 → 重写 course.json 使 title 与再生成一致
        await this.deps.store.saveCourse({ ...existing, title: outline.title });
      }

      const draft: SyllabusDraft = {
        courseId,
        title: outline.title,
        description: outline.description,
        teachingNorms: outline.teachingNorms,
        versionBlueprints: outline.versionBlueprints,
        userBrief: brief,
        draftRevision: 0,
        updatedAt: now
      };
      await this.deps.store.writeDraft(courseId, draft);
      return { courseId, draft: toDraftDTO(draft) };
    });
  }

  /**
   * NL 微调（架构决定 #8 / spec §5.5「结合完整大纲上下文重新生成整份大纲」）：
   * base = 现行 draft；无 draft 但有激活修订（且无任何快照阶段）→ 先派生工作副本
   * （draftRevision 0，title 取 course.json）再整份再生。DRAFT_STALE 是重复提交守卫，
   * 本端点不需要 Idempotency-Key。返回最新 overview（写回 draft 后）。
   */
  async fineTune(courseId: string, input: { feedback: string; expectedDraftRevision: number }): Promise<SyllabusCourseOverviewDTO> {
    return this.deps.lock.withLock(courseId, async () => {
      const record = await this.requireCourse(courseId);
      let draft = await this.deps.store.readDraft(courseId);
      if (draft === null) {
        const activated = await this.readActivated(courseId);
        if (activated === null) {
          throw new AuthoringError(404, "DRAFT_NOT_FOUND", "没有可微调的 draft 或激活修订");
        }
        // fork：从当前激活修订派生工作副本（spec §5.6 无快照阶段允许微调并重新激活）
        draft = {
          courseId,
          title: record.title,
          description: activated.content.description,
          userBrief: activated.content.userBrief,
          teachingNorms: activated.content.teachingNorms,
          versionBlueprints: activated.content.versionBlueprints,
          draftRevision: 0,
          updatedAt: new Date().toISOString()
        };
      }
      if (draft.draftRevision !== input.expectedDraftRevision) {
        throw new AuthoringError(409, "DRAFT_STALE");
      }
      const tuned = await this.deps.generator.generate({
        userBrief: draft.userBrief,
        base: {
          title: draft.title,
          description: draft.description,
          teachingNorms: draft.teachingNorms,
          versionBlueprints: draft.versionBlueprints
        },
        feedback: input.feedback
      });
      const next: SyllabusDraft = {
        courseId,
        title: tuned.title,
        description: tuned.description,
        teachingNorms: tuned.teachingNorms,
        versionBlueprints: tuned.versionBlueprints,
        userBrief: draft.userBrief,
        draftRevision: draft.draftRevision + 1,
        updatedAt: new Date().toISOString()
      };
      await this.deps.store.writeDraft(courseId, next);
      return this.buildOverview(courseId);
    });
  }

  /** 制作端审阅/恢复一体化 DTO（draft/current/token/hasSnapshots）。 */
  async getOverview(courseId: string): Promise<SyllabusCourseOverviewDTO> {
    return this.buildOverview(courseId);
  }

  private async buildOverview(courseId: string): Promise<SyllabusCourseOverviewDTO> {
    const record = await this.requireCourse(courseId);
    const pointer = await this.deps.store.readCurrentPointer(courseId);
    const draft = await this.deps.store.readDraft(courseId);
    let current: ActivatedSyllabusDTO | null = null;
    if (pointer.syllabusRevisionId !== null && pointer.revisionNumber !== null) {
      const parsed = await this.deps.store.readRevision(courseId, `rev-${pointer.revisionNumber}`);
      if (parsed !== null) current = toActivatedDTO(parsed.content, parsed.manifest);
    }
    const hasSnapshots = await this.deps.store.hasAnySnapshot(courseId);
    return {
      courseId,
      title: record.title,
      kind: "new",
      hasSnapshots,
      locked: hasSnapshots,
      expectedCurrentSyllabusRevisionId: pointer.syllabusRevisionId,
      draft: draft === null ? null : toDraftDTO(draft),
      current
    };
  }

  /** 制作库「AI 课程」行：按 courseId 升序（store.listCourseIds 已排序）。 */
  async listAiCourses(): Promise<AiCourseSummaryRow[]> {
    const rows: AiCourseSummaryRow[] = [];
    for (const courseId of await this.deps.store.listCourseIds()) {
      const record = await this.deps.store.readCourse(courseId);
      if (record === null) continue;
      const draft = await this.deps.store.readDraft(courseId);
      if (draft !== null) {
        rows.push({
          courseId,
          title: record.title,
          state: "draft",
          currentSyllabusRevisionId: record.currentSyllabusRevisionId,
          draftRevision: draft.draftRevision,
          updatedAt: draft.updatedAt
        });
        continue;
      }
      const pointer = await this.deps.store.readCurrentPointer(courseId);
      if (pointer.syllabusRevisionId === null || pointer.revisionNumber === null) continue; // 崩溃残留空壳不列
      const parsed = await this.deps.store.readRevision(courseId, `rev-${pointer.revisionNumber}`);
      rows.push({
        courseId,
        title: record.title,
        state: "activated",
        currentSyllabusRevisionId: pointer.syllabusRevisionId,
        draftRevision: null,
        updatedAt: parsed === null ? null : parsed.manifest.activatedAt
      });
    }
    return rows;
  }
}
```

- [ ] **Step 4: 运行测试确认通过**

Run: `pnpm exec vitest run tests/syllabus/syllabus-service.test.ts`
Expected: PASS。

- [ ] **Step 5: typecheck**

Run: `pnpm typecheck`
Expected: PASS。

- [ ] **Step 6: 提交**

```bash
git add apps/learning-studio/src/modules/syllabus/syllabus-service.ts \
        apps/learning-studio/tests/syllabus/syllabus-service.test.ts
git commit -m "feat(syllabus): add SyllabusService generate/fineTune/overview/list"
```

Co-Authored-By: Claude <noreply@anthropic.com>

**Self-review checklist（提交前）**：`saveCourse` 接收**整条 record**（store 签名），generate 崩溃补写与 fineTune 未直接 saveCourse 均已按此对齐；draft 与 rev-N content 共享同一组 teachingNorms/versionBlueprints 值（同源），Fake 微调整份再生且 id 稳定由 S-3 测试锁定；无 draft 的 fork 只有「无任何快照阶段」路径可达（hasSnapshots 检查留在 activate，S-5 在 SYLLABUS_LOCKED 分支先于 draft 读取——fork 发生于后续 unlock 课程，语义一致）；generateOutline 不发事件，故无需 IdempotencyEvent 导入（S-5 追加 activate 时才导入）。

## Task S-5: 激活事件化闭环（activate / reconcileActivate / startupRecovery / runSyllabusIntegrity）

在 Task S-4 的 `SyllabusService` 类上追加：`activate`（课程级锁内 appendStarted → durable mutation → completed）、`reconcileActivate`（§5.7 三支对账 + §15 反例）、`startupRecovery`（临时目录清理 → 对账 → 孤儿包隔离 → 非阻塞完整性）、`runSyllabusIntegrity`，以及两个私有 helper（`activationPackageCommitted` / `quarantineOrphansOf` / `quarantineRevision` 一并给出）。事件写的是与 AuthoringService **共享**的同一 EventLog（app.ts 注入，架构决定 #5）；本任务在 service 层测试里用同一 `EventLog` 实例验证 skip-guard。两个测试文件覆盖：`syllabus-activate.test.ts`（运行期激活语义：happy path / 乐观令牌 / 锁 / 幂等重放 / fork 二次激活）；`syllabus-recovery.test.ts`（崩溃窗口 A/B + §15 反例 + sha 完整性失败 + skip-guard + 孤儿 sweep + runSyllabusIntegrity）。错误码：`404 COURSE_NOT_FOUND`、`409 SYLLABUS_CHANGED`、`409 SYLLABUS_LOCKED`、`404 DRAFT_NOT_FOUND`、`409 DRAFT_STALE`、`409 IDEMPOTENCY_KEY_REUSED`。

**Files:**
- Modify: `apps/learning-studio/src/modules/syllabus/syllabus-service.ts`（导入区 + 类尾追加方法）
- Test: `apps/learning-studio/tests/syllabus/syllabus-activate.test.ts`（NEW）
- Test: `apps/learning-studio/tests/syllabus/syllabus-recovery.test.ts`（NEW）

- [ ] **Step 1: 写失败测试（激活语义）**

新建 `tests/syllabus/syllabus-activate.test.ts`：

```ts
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { CourseLock } from "../../src/modules/authoring/course-lock.js";
import { EventLog } from "../../src/modules/authoring/event-log.js";
import { FakeOutlineGenerator } from "../../src/modules/syllabus/outline-generator.js";
import { SyllabusService } from "../../src/modules/syllabus/syllabus-service.js";
import { SyllabusStore } from "../../src/modules/syllabus/syllabus-store.js";

const tempRoots: string[] = [];
afterAll(async () => {
  await Promise.all(tempRoots.map((root) => rm(root, { recursive: true, force: true })));
});

async function makeService() {
  const root = await mkdtemp(join(tmpdir(), "syllabus-act-"));
  tempRoots.push(root);
  const store = new SyllabusStore(join(root, "syllabus"), join(root, "versions"));
  const events = new EventLog(join(root, "authoring", "events.jsonl"));
  const service = new SyllabusService({
    store,
    generator: new FakeOutlineGenerator(),
    events,
    lock: new CourseLock(),
    quarantineRoot: join(root, "quarantine")
  });
  return { service, store, events };
}

describe("SyllabusService.activate（事件化激活）", () => {
  it("全新课程：completed 事件 + 指针指向 target + draft 删除 + overview.current 生效 + 库行转 activated", async () => {
    const { service, store, events } = await makeService();
    const gen = await service.generateOutline({ userBrief: "我想学日语五十音和自我介绍" }, "act-gen-1");
    const result = await service.activate(gen.courseId, { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 0 }, "act-key-1");
    const current = result.overview.current!;
    expect(current.syllabusRevisionId).toMatch(/^syl-[0-9a-f]{16}$/);
    expect(current.revisionNumber).toBe(1);
    expect(current.baseSyllabusRevisionId).toBeNull();
    expect(result.overview.draft).toBeNull();
    expect(result.overview.expectedCurrentSyllabusRevisionId).toBe(current.syllabusRevisionId);
    expect(result.overview.locked).toBe(false);
    expect(current.content.userBrief).toBe(gen.draft.userBrief);
    expect(current.content.versionBlueprints).toHaveLength(3);

    expect((await events.latestTerminal("act-key-1"))?.phase).toBe("completed");
    expect(await store.readDraft(gen.courseId)).toBeNull();
    expect((await store.readCourse(gen.courseId))?.currentSyllabusRevisionId).toBe(current.syllabusRevisionId);
    expect(await store.listRevisions(gen.courseId)).toEqual(["rev-1"]);
    expect((await service.listAiCourses())[0]).toMatchObject({ state: "activated", currentSyllabusRevisionId: current.syllabusRevisionId });
  });

  it("过期令牌（expectedCurrent 与指针不一致）→ SYLLABUS_CHANGED", async () => {
    const { service } = await makeService();
    const gen = await service.generateOutline({ userBrief: "我想学日语" }, "act-gen-2");
    await service.activate(gen.courseId, { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 0 }, "act-key-2");
    await expect(
      service.activate(gen.courseId, { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 0 }, "act-key-2b")
    ).rejects.toMatchObject({ status: 409, code: "SYLLABUS_CHANGED" });
  });

  it("同 key 同 body 重放 → 幂等返回（不新增修订，即使令牌已过期也不 409）", async () => {
    const { service, store } = await makeService();
    const gen = await service.generateOutline({ userBrief: "我想学日语" }, "act-gen-3");
    const first = await service.activate(gen.courseId, { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 0 }, "act-key-3");
    expect(first.overview.current?.revisionNumber).toBe(1);
    const replay = await service.activate(gen.courseId, { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 0 }, "act-key-3");
    expect(replay.overview.current?.syllabusRevisionId).toBe(first.overview.current!.syllabusRevisionId);
    expect(await store.listRevisions(gen.courseId)).toEqual(["rev-1"]);
  });

  it("同 key 复用为不同请求体 → IDEMPOTENCY_KEY_REUSED", async () => {
    const { service } = await makeService();
    const gen = await service.generateOutline({ userBrief: "我想学日语" }, "act-gen-4");
    await service.activate(gen.courseId, { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 0 }, "act-key-4");
    await expect(
      service.activate(gen.courseId, { expectedCurrentSyllabusRevisionId: "syl-0000000000000000", expectedDraftRevision: 0 }, "act-key-4")
    ).rejects.toMatchObject({ status: 409, code: "IDEMPOTENCY_KEY_REUSED" });
  });

  it("versions/<courseId> 已有任何内容 → SYLLABUS_LOCKED（draft 保留、无事件副作用）", async () => {
    const { service, store, events } = await makeService();
    const gen = await service.generateOutline({ userBrief: "我想学日语" }, "act-gen-5");
    await mkdir(join(store.versionsRoot, gen.courseId, "snap-1"), { recursive: true });
    await expect(
      service.activate(gen.courseId, { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 0 }, "act-key-5")
    ).rejects.toMatchObject({ status: 409, code: "SYLLABUS_LOCKED" });
    expect(await store.readDraft(gen.courseId)).not.toBeNull();
    expect(await events.startedEvents()).toHaveLength(0);
  });

  it("fork 微调（无快照阶段允许重激活）→ rev-2，baseSyllabusRevisionId=rev-1，历史 rev-1 保留", async () => {
    const { service, store } = await makeService();
    const gen = await service.generateOutline({ userBrief: "我想学日语五十音和自我介绍" }, "act-gen-6");
    const first = await service.activate(gen.courseId, { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 0 }, "act-key-6");
    const syl1 = first.overview.current!.syllabusRevisionId;
    const tuned = await service.fineTune(gen.courseId, { feedback: "请增加复习环节", expectedDraftRevision: 0 });
    expect(tuned.draft?.draftRevision).toBe(1);
    const second = await service.activate(gen.courseId, { expectedCurrentSyllabusRevisionId: syl1, expectedDraftRevision: 1 }, "act-key-6b");
    expect(second.overview.current?.revisionNumber).toBe(2);
    expect(second.overview.current?.baseSyllabusRevisionId).toBe(syl1);
    expect(second.overview.current?.content.description).toContain("请增加复习环节");
    expect(await store.listRevisions(gen.courseId)).toEqual(["rev-1", "rev-2"]);
  });

  it("未知课程 → COURSE_NOT_FOUND", async () => {
    const { service } = await makeService();
    await expect(
      service.activate("cnope", { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 0 }, "act-key-7")
    ).rejects.toMatchObject({ status: 404, code: "COURSE_NOT_FOUND" });
  });
});
```

- [ ] **Step 2: 运行确认失败**

Run: `pnpm exec vitest run tests/syllabus/syllabus-activate.test.ts`
Expected: FAIL（`activate is not a function` — S-4 的类尚无 activate / startupRecovery）。

- [ ] **Step 3: 写失败测试（崩溃闭环 / 恢复）**

新建 `tests/syllabus/syllabus-recovery.test.ts`：

```ts
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import type { EventLog } from "../../src/modules/authoring/event-log.js";
import { CourseLock } from "../../src/modules/authoring/course-lock.js";
import { FakeOutlineGenerator } from "../../src/modules/syllabus/outline-generator.js";
import { SyllabusService } from "../../src/modules/syllabus/syllabus-service.js";
import { SyllabusStore } from "../../src/modules/syllabus/syllabus-store.js";

const tempRoots: string[] = [];
afterAll(async () => {
  await Promise.all(tempRoots.map((root) => rm(root, { recursive: true, force: true })));
});

async function makeService() {
  const root = await mkdtemp(join(tmpdir(), "syllabus-rec-"));
  tempRoots.push(root);
  const store = new SyllabusStore(join(root, "syllabus"), join(root, "versions"));
  const events = new EventLog(join(root, "authoring", "events.jsonl"));
  const service = new SyllabusService({
    store,
    generator: new FakeOutlineGenerator(),
    events,
    lock: new CourseLock(),
    quarantineRoot: join(root, "quarantine")
  });
  return { service, store, events, quarantineRoot: join(root, "quarantine") };
}

/** 生成一门真实课程并返回其 content（供手写崩溃残局用）。 */
async function generateContent(service: SyllabusService, brief: string, key: string) {
  const gen = await service.generateOutline({ userBrief: brief }, key);
  const overview = await service.getOverview(gen.courseId);
  return {
    courseId: gen.courseId,
    content: {
      description: overview.draft!.description,
      userBrief: overview.draft!.userBrief ?? "",
      teachingNorms: overview.draft!.teachingNorms,
      versionBlueprints: overview.draft!.versionBlueprints
    }
  };
}

/** 在共享 EventLog 上追加一条 syllabus-activate started，返回其事件。 */
async function craftStarted(events: EventLog, courseId: string, key: string, target: string, requestHash = "a".repeat(64)) {
  return events.appendStarted({
    key,
    courseId,
    action: "syllabus-activate",
    requestHash,
    targetSyllabusRevisionId: target
  });
}

describe("SyllabusService 崩溃闭环（§5.7 / §15）", () => {
  it("窗口 A：指针+包已提交、completed 缺失（draft 未删/course 未更）→ startupRecovery 补 completed 并收尾", async () => {
    const { service, store, events } = await makeService();
    const { courseId, content } = await generateContent(service, "我想学日语五十音", "rec-a-gen");
    const target = "syl-aaaabbbbccccdddd";
    const requestHash = "a".repeat(64);
    const started = await craftStarted(events, courseId, "rec-a-key", target, requestHash);
    const identity = { eventId: started.id, key: "rec-a-key", requestHash, targetSyllabusRevisionId: target };
    await store.writeRevisionPackage(courseId, "rev-1", content, identity, null);
    await store.writeCurrentPointer(courseId, { syllabusRevisionId: target, revisionNumber: 1, activation: identity });
    // draft 保留、course.current 未写 = 崩溃窗口残局

    const { reconciled, quarantined } = await service.startupRecovery();
    expect(reconciled).toBeGreaterThanOrEqual(1);
    expect(quarantined).toEqual([]);
    expect((await events.latestTerminal("rec-a-key"))?.phase).toBe("completed");
    expect(await store.readDraft(courseId)).toBeNull();
    expect((await store.readCourse(courseId))?.currentSyllabusRevisionId).toBe(target);
    expect(await store.listRevisions(courseId)).toEqual(["rev-1"]);
    expect((await service.getOverview(courseId)).current?.syllabusRevisionId).toBe(target);
  });

  it("窗口 B：只写了孤儿 rev-1、指针未动 → 隔离孤儿包 + 写 aborted，draft 保留", async () => {
    const { service, store, events, quarantineRoot } = await makeService();
    const { courseId, content } = await generateContent(service, "我想学日语五十音", "rec-b-gen");
    const target = "syl-1111222233334444";
    const started = await craftStarted(events, courseId, "rec-b-key", target);
    const identity = { eventId: started.id, key: "rec-b-key", requestHash: "a".repeat(64), targetSyllabusRevisionId: target };
    await store.writeRevisionPackage(courseId, "rev-1", content, identity, null);
    // 不写 current.json（durable mutation 未完成）

    await service.startupRecovery();
    expect((await events.latestTerminal("rec-b-key"))?.phase).toBe("aborted");
    expect(await store.listRevisions(courseId)).toEqual([]);
    expect(await store.readDraft(courseId)).not.toBeNull();
    expect((await store.readCurrentPointer(courseId)).syllabusRevisionId).toBeNull();
    expect(await readdir(quarantineRoot)).toContain(`${courseId}-rev-1`);
  });

  it("§15 反例：current 指向 target 但 activation 身份不同 → 保持 started（不补 completed、不隔离）", async () => {
    const { service, store, events } = await makeService();
    const { courseId, content } = await generateContent(service, "我想学日语", "rec-c-gen");
    const target = "syl-aaaa0000bbbb1111";
    await craftStarted(events, courseId, "rec-c-key", target);
    const otherIdentity = { eventId: "evt-other-1", key: "rec-c-other", requestHash: "b".repeat(64), targetSyllabusRevisionId: target };
    await store.writeRevisionPackage(courseId, "rev-1", content, otherIdentity, null);
    await store.writeCurrentPointer(courseId, { syllabusRevisionId: target, revisionNumber: 1, activation: otherIdentity });

    await service.startupRecovery();
    expect(await events.latestTerminal("rec-c-key")).toBeNull();
    expect((await events.startedEvents()).some((e) => e.key === "rec-c-key")).toBe(true);
    expect(await store.listRevisions(courseId)).toEqual(["rev-1"]); // 未隔离
  });

  it("完整性失败（content sha 与 manifest 不符）→ 保持 started（不补 completed、不删 draft）", async () => {
    const { service, store, events } = await makeService();
    const { courseId, content } = await generateContent(service, "我想学日语", "rec-d-gen");
    const target = "syl-cccceeee00002222";
    const started = await craftStarted(events, courseId, "rec-d-key", target);
    const identity = { eventId: started.id, key: "rec-d-key", requestHash: "a".repeat(64), targetSyllabusRevisionId: target };
    await store.writeRevisionPackage(courseId, "rev-1", content, identity, null);
    await store.writeCurrentPointer(courseId, { syllabusRevisionId: target, revisionNumber: 1, activation: identity });
    await writeFile(join(store.syllabusRoot, courseId, "rev-1", "content.json"), JSON.stringify({ ...content, description: "篡改" }), "utf8");

    await service.startupRecovery();
    expect(await events.latestTerminal("rec-d-key")).toBeNull();
    expect(await store.readDraft(courseId)).not.toBeNull();
  });

  it("skip-guard：startupRecovery 忽略 authoring 事件（create/publish），不写 terminal", async () => {
    const { service, events } = await makeService();
    await events.appendStarted({ key: "auth-create-1", courseId: "cwhatever", action: "create", requestHash: "c".repeat(64) });
    await events.appendStarted({ key: "auth-publish-1", courseId: "cwhatever", action: "publish", requestHash: "c".repeat(64) });

    await service.startupRecovery();
    expect(await events.latestTerminal("auth-create-1")).toBeNull();
    expect(await events.latestTerminal("auth-publish-1")).toBeNull();
    const started = await events.startedEvents();
    expect(started.filter((e) => e.key === "auth-create-1" || e.key === "auth-publish-1")).toHaveLength(2);
  });

  it("孤儿 sweep：无 started 事件且 activation 无 completed 的遗留 rev 包也被隔离", async () => {
    const { service, store, quarantineRoot } = await makeService();
    const { courseId, content } = await generateContent(service, "我想学日语", "rec-f-gen");
    const ghost = { eventId: "evt-ghost-1", key: "ghost-1", requestHash: "d".repeat(64), targetSyllabusRevisionId: "syl-0000abcdeeeeffff" };
    await store.writeRevisionPackage(courseId, "rev-1", content, ghost, null);
    // 事件日志中完全没有这条 key

    await service.startupRecovery();
    expect(await store.listRevisions(courseId)).toEqual([]);
    expect(await readdir(quarantineRoot)).toContain(`${courseId}-rev-1`);
  });

  it("runSyllabusIntegrity：正常激活 ok；篡改 content 报 sha256 错误", async () => {
    const { service, store } = await makeService();
    const a = await service.generateOutline({ userBrief: "我想学日语" }, "rec-g-gen-a");
    await service.activate(a.courseId, { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 0 }, "rec-g-act-a");
    const b = await generateContent(service, "我想学英语", "rec-g-gen-b");
    const identity = { eventId: "evt-g-1", key: "rec-g-ghost", requestHash: "e".repeat(64), targetSyllabusRevisionId: "syl-2222333344445555" };
    await store.writeRevisionPackage(b.courseId, "rev-1", b.content, identity, null);
    await store.writeCurrentPointer(b.courseId, { syllabusRevisionId: identity.targetSyllabusRevisionId, revisionNumber: 1, activation: identity });
    await writeFile(join(store.syllabusRoot, b.courseId, "rev-1", "content.json"), JSON.stringify({ ...b.content, description: "篡改" }), "utf8");

    const result = await service.runSyllabusIntegrity();
    const aRow = result.courses.find((c) => c.courseId === a.courseId)!;
    const bRow = result.courses.find((c) => c.courseId === b.courseId)!;
    expect(aRow.ok).toBe(true);
    expect(bRow.ok).toBe(false);
    expect(bRow.errors.some((e) => e.includes("sha256"))).toBe(true);
  });
});
```

- [ ] **Step 4: 运行确认失败**

Run: `pnpm exec vitest run tests/syllabus/syllabus-recovery.test.ts`
Expected: FAIL（`startupRecovery is not a function` / `runSyllabusIntegrity is not a function`）。

- [ ] **Step 5: 实现（对 syllabus-service.ts 做两个精确编辑）**

**Edit 1 — 替换文件顶部导入区**（把 Task S-4 写下的导入块整体换成下方内容，并在其下新增模块级 `hashRequest`）：

```ts
import { createHash } from "node:crypto";
import { mkdir, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import type { IntegrityCourseResult, IntegrityResult } from "../../shared/api-contracts.js";
import type { IdempotencyEvent } from "../../shared/authoring-contracts.js";
import type {
  ActivatedSyllabusDTO,
  ActivationIdentity,
  AiCourseSummaryRow,
  GenerateOutlineResult,
  SyllabusCourseOverviewDTO,
  SyllabusCourseRecord,
  SyllabusCurrentPointer,
  SyllabusDraft,
  SyllabusDraftDTO,
  SyllabusManifest,
  SyllabusRevisionContent
} from "../../shared/syllabus-contracts.js";
import type { CourseLock } from "../authoring/course-lock.js";
import { AuthoringError } from "../authoring/errors.js";
import type { EventLog } from "../authoring/event-log.js";
import { sha256Hex } from "../authoring/fs-utils.js";
import { courseIdFromKey, newSyllabusRevisionId } from "./ids.js";
import type { OutlineGenerator } from "./outline-generator.js";
import type { SyllabusStore } from "./syllabus-store.js";

/** 局部 requestHash：与 authoring-service 的 3 行实现一致（架构决定：不跨模块导出再造共享依赖）。 */
function hashRequest(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}
```

**Edit 2 — 把下列方法追加进 `SyllabusService` 类体**（锚点 = Task S-4 中 `listAiCourses` 方法的收尾 `return rows; }` 与类结束 `}` 之间插入）：

```ts
  /**
   * 事件化激活（spec §5.6/§5.7）：课程级锁内完成 appendStarted → durable mutation → completed。
   * 幂等闸：同 key 已完成 → 直接返回既有结果；同 key 已 started（上次崩溃）→ 先 reconcileActivate 再决定。
   */
  async activate(
    courseId: string,
    input: { expectedCurrentSyllabusRevisionId: string | null; expectedDraftRevision: number },
    idempotencyKey: string
  ): Promise<ActivateSyllabusResult> {
    const requestHash = hashRequest({ courseId, body: input });
    return this.deps.lock.withLock(courseId, async () => {
      await this.requireCourse(courseId);

      const completed = await this.deps.events.completedEvent(idempotencyKey);
      if (completed !== null && completed.action === "syllabus-activate") {
        if (completed.courseId !== courseId || completed.requestHash !== requestHash) {
          throw new AuthoringError(409, "IDEMPOTENCY_KEY_REUSED");
        }
        return { courseId, overview: await this.buildOverview(courseId) };
      }
      const priorStarted = (await this.deps.events.startedEvents()).find(
        (e) => e.key === idempotencyKey && e.action === "syllabus-activate"
      );
      if (priorStarted !== undefined) {
        // 从不跳过 started：先对账（§5.7），能闭合则补 completed 并幂等返回
        await this.reconcileActivate(priorStarted);
        const after = await this.deps.events.latestTerminal(idempotencyKey);
        if (after !== null && after.phase === "completed") {
          if (after.courseId !== courseId || after.requestHash !== requestHash) {
            throw new AuthoringError(409, "IDEMPOTENCY_KEY_REUSED");
          }
          return { courseId, overview: await this.buildOverview(courseId) };
        }
      }

      const pointer = await this.deps.store.readCurrentPointer(courseId);
      if (pointer.syllabusRevisionId !== input.expectedCurrentSyllabusRevisionId) {
        throw new AuthoringError(409, "SYLLABUS_CHANGED");
      }
      if (await this.deps.store.hasAnySnapshot(courseId)) {
        throw new AuthoringError(409, "SYLLABUS_LOCKED", "该大纲已生成过版本快照并进入锁定；后续修改走版本生成流程（S-B）");
      }
      const draft = await this.deps.store.readDraft(courseId);
      if (draft === null) throw new AuthoringError(404, "DRAFT_NOT_FOUND");
      if (draft.draftRevision !== input.expectedDraftRevision) {
        throw new AuthoringError(409, "DRAFT_STALE");
      }

      const revisionNumber = await this.deps.store.nextRevisionNumber(courseId);
      const revisionId = `rev-${revisionNumber}`;
      const targetSyllabusRevisionId = newSyllabusRevisionId();
      const content: SyllabusRevisionContent = {
        description: draft.description,
        userBrief: draft.userBrief,
        teachingNorms: draft.teachingNorms,
        versionBlueprints: draft.versionBlueprints
      };

      const startedEvent = await this.deps.events.appendStarted({
        key: idempotencyKey,
        courseId,
        action: "syllabus-activate",
        requestHash,
        targetSyllabusRevisionId
      });
      const activation: ActivationIdentity = {
        eventId: startedEvent.id,
        key: idempotencyKey,
        requestHash,
        targetSyllabusRevisionId
      };

      try {
        await this.deps.store.writeRevisionPackage(courseId, revisionId, content, activation, pointer.syllabusRevisionId);
        const newPointer: SyllabusCurrentPointer = {
          syllabusRevisionId: targetSyllabusRevisionId,
          revisionNumber,
          activation
        };
        await this.deps.store.writeCurrentPointer(courseId, newPointer);
        await this.deps.store.deleteDraft(courseId);
        const record = await this.requireCourse(courseId);
        await this.deps.store.saveCourse({ ...record, title: draft.title, currentSyllabusRevisionId: targetSyllabusRevisionId });
        await this.deps.events.appendTerminal(startedEvent, "completed", {
          syllabusRevisionId: targetSyllabusRevisionId,
          revisionNumber
        });
        return { courseId, overview: await this.buildOverview(courseId) };
      } catch (error) {
        // durable mutation 中途异常：原地对账决定最终状态（已提交 → 补 completed 幂等返回成功；否则写 aborted 后仍抛原始错误）
        await this.reconcileActivate(startedEvent).catch(() => {});
        const after = await this.deps.events.latestTerminal(idempotencyKey);
        if (after !== null && after.phase === "completed") {
          return { courseId, overview: await this.buildOverview(courseId) };
        }
        throw error;
      }
    });
  }

  /**
   * 激活崩溃闭环（spec §5.7 / §15）：只处理 syllabus-activate 的 started 事件（authoring 事件跳过，skip-guard）。
   * 三支判定：
   * ① current.json 指向 target 且身份（eventId/key/requestHash/target）与 started 全同且包完整
   *    → 修补崩溃可能落在的收尾缺口（draft 未删 / course.current 未写）后补 completed；
   * ② current.json 指向 target 但身份不同（§15 反例）→ 保持 started，不补 completed、不隔离，交运维按日志裁决；
   * ③ current.json 指向别处/空 → 隔离与本次事件同 key+requestHash 的孤儿 rev 包，写 aborted（原大纲保持有效）。
   */
  async reconcileActivate(event: IdempotencyEvent): Promise<void> {
    if (event.action !== "syllabus-activate" || event.phase !== "started") return;
    if (event.targetSyllabusRevisionId === undefined) return;
    const { courseId, key, requestHash, targetSyllabusRevisionId } = event;
    const pointer = await this.deps.store.readCurrentPointer(courseId);
    const identity = pointer.activation;
    const pointerIsOurs =
      pointer.syllabusRevisionId === targetSyllabusRevisionId &&
      pointer.revisionNumber !== null &&
      identity !== null &&
      identity.eventId === event.id &&
      identity.key === key &&
      identity.requestHash === requestHash;

    if (pointer.syllabusRevisionId === targetSyllabusRevisionId) {
      if (pointerIsOurs) {
        if (!(await this.activationPackageCommitted(courseId, `rev-${pointer.revisionNumber}`, event))) return; // 包缺/sha 不符 → 保持 started
        await this.deps.store.deleteDraft(courseId).catch(() => {});
        const record = await this.deps.store.readCourse(courseId);
        if (record !== null && record.currentSyllabusRevisionId !== targetSyllabusRevisionId) {
          await this.deps.store.saveCourse({ ...record, currentSyllabusRevisionId: targetSyllabusRevisionId });
        }
        await this.deps.events.appendTerminal(event, "completed", {
          syllabusRevisionId: pointer.syllabusRevisionId,
          revisionNumber: pointer.revisionNumber
        });
      }
      // 身份不同 → 保持 started
      return;
    }
    // durable mutation 未完成：隔离孤儿包并写 aborted
    await this.quarantineOrphansOf(courseId, key, requestHash);
    await this.deps.events.appendTerminal(event, "aborted");
  }

  /** rev-N 包对本次事件是否已提交：可读、manifest 身份 eventId 匹配、content sha256 与 manifest 一致。 */
  private async activationPackageCommitted(courseId: string, revisionId: string, event: IdempotencyEvent): Promise<boolean> {
    const parsed = await this.deps.store.readRevision(courseId, revisionId);
    if (parsed === null) return false;
    if (parsed.manifest.activation.eventId !== event.id) return false;
    const actual = sha256Hex(Buffer.from(JSON.stringify(parsed.content), "utf8"));
    return actual === parsed.manifest.contentSha256;
  }

  /** 隔离与 (key, requestHash) 匹配且非当前指针的孤儿 rev 包（当前指针所在包永不隔离）。 */
  private async quarantineOrphansOf(courseId: string, key: string, requestHash: string): Promise<void> {
    const pointer = await this.deps.store.readCurrentPointer(courseId);
    for (const revisionId of await this.deps.store.listRevisions(courseId)) {
      if (pointer.revisionNumber !== null && revisionId === `rev-${pointer.revisionNumber}`) continue;
      const manifest = await this.deps.store.readManifest(courseId, revisionId);
      if (manifest === null) continue;
      if (manifest.activation.key !== key || manifest.activation.requestHash !== requestHash) continue;
      await this.quarantineRevision(courseId, revisionId);
    }
  }

  /** 把 rev-N 包目录移入 quarantine/<courseId>-<revisionId>（孤儿隔离）。 */
  private async quarantineRevision(courseId: string, revisionId: string): Promise<void> {
    const source = join(this.deps.store.syllabusRoot, courseId, revisionId);
    await mkdir(this.deps.quarantineRoot, { recursive: true });
    const dest = join(this.deps.quarantineRoot, `${courseId}-${revisionId}`);
    await rm(dest, { recursive: true, force: true });
    await rename(source, dest);
  }

  /** 启动恢复：清临时目录 → 对账 syllabus-activate started → 隔离 activation 无 committed completed 的孤儿包 → 非阻塞完整性。 */
  async startupRecovery(): Promise<{ reconciled: number; quarantined: string[] }> {
    const quarantined: string[] = [];
    for (const courseId of await this.deps.store.listCourseIds()) {
      await this.deps.store.cleanupTempDirs(courseId).catch(() => {});
    }
    let reconciled = 0;
    for (const event of await this.deps.events.startedEvents()) {
      if (event.action !== "syllabus-activate") continue; // authoring 事件由 AuthoringService 对账（skip-guard）
      try {
        await this.reconcileActivate(event);
        reconciled += 1;
      } catch {
        // 单个事件对账失败不阻塞启动；保留 started，下次启动再试
      }
    }
    for (const courseId of await this.deps.store.listCourseIds()) {
      const pointer = await this.deps.store.readCurrentPointer(courseId);
      for (const revisionId of await this.deps.store.listRevisions(courseId)) {
        if (pointer.revisionNumber !== null && revisionId === `rev-${pointer.revisionNumber}`) continue;
        const manifest = await this.deps.store.readManifest(courseId, revisionId);
        if (manifest === null) continue;
        const completed = await this.deps.events.completedEvent(manifest.activation.key);
        const committed =
          completed !== null &&
          completed.courseId === courseId &&
          completed.requestHash === manifest.activation.requestHash &&
          completed.targetSyllabusRevisionId === manifest.activation.targetSyllabusRevisionId;
        if (!committed) {
          try {
            await this.quarantineRevision(courseId, revisionId);
            quarantined.push(`${courseId}-${revisionId}`);
          } catch {
            // 移不动留到下次启动再清
          }
        }
      }
    }
    return { reconciled, quarantined };
  }

  /** S-A 完整性（spec §14.4）：每门课目录的指针 + rev-N 包最小校验（store.checkCourseIntegrity，不经 EventLog）。 */
  async runSyllabusIntegrity(): Promise<IntegrityResult> {
    const courses: IntegrityCourseResult[] = [];
    for (const courseId of await this.deps.store.listCourseIds()) {
      courses.push(await this.deps.store.checkCourseIntegrity(courseId));
    }
    return { courses };
  }
```

（保存后类尾应仍是单个 `}` 收束 `export class SyllabusService`。）

- [ ] **Step 6: 运行测试确认通过**

Run: `pnpm exec vitest run tests/syllabus/syllabus-activate.test.ts tests/syllabus/syllabus-recovery.test.ts`
Expected: PASS（激活 7 例 + 恢复 7 例全绿）。

- [ ] **Step 7: typecheck**

Run: `pnpm typecheck`
Expected: PASS。

- [ ] **Step 8: 提交**

```bash
git add apps/learning-studio/src/modules/syllabus/syllabus-service.ts \
        apps/learning-studio/tests/syllabus/syllabus-activate.test.ts \
        apps/learning-studio/tests/syllabus/syllabus-recovery.test.ts
git commit -m "feat(syllabus): evented activate with reconcile crash-closure and startup recovery"
```

Co-Authored-By: Claude <noreply@anthropic.com>

**Self-review checklist（提交前）**：对账只在 `reconcileActivate`/`startupRecovery` 内发生，且 `reconcileActivate` 从不在非 started / 非 activate 事件上写任何东西（skip-guard 由恢复测试锁定）；孤儿隔离复用 S-2 的 `readManifest`（S-2 已含该方法）；三个文件互相引用一致——`activate` 的幂等闸先查 completed 再查 started 并在 started 时先对账（§15「绝不跳过 started 事件」）；baseSyllabusRevisionId 取**写入前的** pointer.syllabusRevisionId（rev-1 时为 null），测试 6 锁定 rev-2 的 base=rev-1；`hashRequest` 对 `{ courseId, body }` 求哈希，body 相同才幂等——重放测试用同 body、不同 body 的 key 复用测试用不同 body。

## Task S-6: Fastify 路由（syllabus-routes.ts）+ app.ts 共享锁/事件接线

S-A 的五个端点（架构决定 #8）：`POST /api/authoring/syllabus/generate`（必带 Idempotency-Key，201）、`PUT /api/authoring/courses/:courseId/syllabus`（微调，DRAFT_STALE 即重复提交守卫，无需 key）、`POST /api/authoring/courses/:courseId/syllabus/activate`（必带 key，200 返回 overview）、`GET /api/authoring/courses/:courseId/syllabus`（overview）、`GET /api/authoring/syllabus/courses`（库行）。路由层只做三类事：courseId slug 字符集守卫、Idempotency-Key 提取、zod 请求体解析（400 INVALID_DRAFT，永不当 500）——全部复用 authoring-routes 的 guard 模式（本地复制同款私有 helper，与 authoring/published-learning 两个既有模块的重复隔离风格一致）。**app.ts 把单个 EventLog + CourseLock 提升为共享实例**，AuthoringService 与 SyllabusService 各持一份引用（架构决定 #5），确保未来 S-B 的生成/激活在同一把锁上串行化；启动时依次跑 authoring → syllabus 两个 startupRecovery（各对账自己的 action）。

**Files:**
- Create: `apps/learning-studio/src/modules/syllabus/syllabus-routes.ts`
- Modify: `apps/learning-studio/src/server/app.ts`
- Test: `apps/learning-studio/tests/syllabus/syllabus-routes.test.ts`

- [ ] **Step 1: 写失败测试**

新建 `tests/syllabus/syllabus-routes.test.ts`：

```ts
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { buildServer } from "../../src/server/app.js";
import { createFakeCatalog } from "../authoring/fake-catalog.js";

const tempRoots: string[] = [];
afterAll(async () => {
  await Promise.all(tempRoots.map((root) => rm(root, { recursive: true, force: true })));
});

async function makeApp() {
  const runtimeRoot = await mkdtemp(join(tmpdir(), "syllabus-routes-"));
  tempRoots.push(runtimeRoot);
  const app = await buildServer({ catalog: createFakeCatalog(), runtimeRoot });
  return { app };
}

async function generate(app: Awaited<ReturnType<typeof makeApp>>["app"], key: string, userBrief = "我想学日语五十音和自我介绍") {
  return app.inject({ method: "POST", url: "/api/authoring/syllabus/generate", headers: { "idempotency-key": key }, payload: { userBrief } });
}

describe("syllabus routes", () => {
  it("generate 201 + 同 key 幂等重放 + 库行 1 条；缺 key 400", async () => {
    const { app } = await makeApp();
    const res = await generate(app, "g1");
    expect(res.statusCode).toBe(201);
    const body = res.json();
    expect(body.courseId).toMatch(/^c[0-9a-f]{16}$/);
    expect(body.draft.draftRevision).toBe(0);

    const replay = await generate(app, "g1");
    expect(replay.statusCode).toBe(201);
    expect(replay.json()).toEqual(body);

    const lib = await app.inject({ method: "GET", url: "/api/authoring/syllabus/courses" });
    expect(lib.statusCode).toBe(200);
    expect(lib.json().courses).toHaveLength(1);
    expect(lib.json().courses[0]).toMatchObject({ courseId: body.courseId, state: "draft" });

    const noKey = await app.inject({ method: "POST", url: "/api/authoring/syllabus/generate", payload: { userBrief: "x" } });
    expect(noKey.statusCode).toBe(400);
    expect(noKey.json().code).toBe("IDEMPOTENCY_KEY_REUSED");
    await app.close();
  });

  it("请求体非法 → 400 INVALID_DRAFT（非 500）；非法 courseId 字符集 → 404 COURSE_NOT_FOUND", async () => {
    const { app } = await makeApp();
    const bad = await app.inject({ method: "POST", url: "/api/authoring/syllabus/generate", headers: { "idempotency-key": "g2" }, payload: {} });
    expect(bad.statusCode).toBe(400);
    expect(bad.json().code).toBe("INVALID_DRAFT");

    const badPath = await app.inject({ method: "GET", url: "/api/authoring/courses/Not_Good/syllabus" });
    expect(badPath.statusCode).toBe(404);
    expect(badPath.json().code).toBe("COURSE_NOT_FOUND");
    await app.close();
  });

  it("overview GET + fineTune happy（draftRevision 1、反馈并入）+ 过期乐观锁 409 DRAFT_STALE", async () => {
    const { app } = await makeApp();
    const gen = await generate(app, "g3");
    const courseId = gen.json().courseId;

    const overview = await app.inject({ method: "GET", url: `/api/authoring/courses/${courseId}/syllabus` });
    expect(overview.statusCode).toBe(200);
    expect(overview.json().draft.draftRevision).toBe(0);

    const stale = await app.inject({ method: "PUT", url: `/api/authoring/courses/${courseId}/syllabus`, payload: { feedback: "x", expectedDraftRevision: 5 } });
    expect(stale.statusCode).toBe(409);
    expect(stale.json().code).toBe("DRAFT_STALE");

    const tuned = await app.inject({ method: "PUT", url: `/api/authoring/courses/${courseId}/syllabus`, payload: { feedback: "请多安排口语练习", expectedDraftRevision: 0 } });
    expect(tuned.statusCode).toBe(200);
    expect(tuned.json().draft.draftRevision).toBe(1);
    expect(tuned.json().draft.description).toContain("请多安排口语练习");

    const after = await app.inject({ method: "GET", url: `/api/authoring/courses/${courseId}/syllabus` });
    expect(after.json().draft.draftRevision).toBe(1);
    await app.close();
  });

  it("activate 完成闭环（draft 删除 / current 生效）；过期令牌再激活 → 409 SYLLABUS_CHANGED", async () => {
    const { app } = await makeApp();
    const gen = await generate(app, "g4");
    const courseId = gen.json().courseId;

    const act = await app.inject({ method: "POST", url: `/api/authoring/courses/${courseId}/syllabus/activate`, headers: { "idempotency-key": "a1" }, payload: { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 0 } });
    expect(act.statusCode).toBe(200);
    const current = act.json().overview.current;
    expect(current.revisionNumber).toBe(1);
    expect(act.json().overview.draft).toBeNull();

    const genB = await generate(app, "g5", "我想学英语");
    const courseIdB = genB.json().courseId;
    await app.inject({ method: "POST", url: `/api/authoring/courses/${courseIdB}/syllabus/activate`, headers: { "idempotency-key": "a2" }, payload: { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 0 } });
    const changed = await app.inject({ method: "POST", url: `/api/authoring/courses/${courseIdB}/syllabus/activate`, headers: { "idempotency-key": "a3" }, payload: { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 0 } });
    expect(changed.statusCode).toBe(409);
    expect(changed.json().code).toBe("SYLLABUS_CHANGED");

    const lib = await app.inject({ method: "GET", url: "/api/authoring/syllabus/courses" });
    expect(lib.json().courses).toHaveLength(2);
    expect(lib.json().courses.map((row: { state: string }) => row.state)).toEqual(["activated", "activated"]);
    await app.close();
  });

  it("无快照阶段 fork 重激活（HTTP 全链）：rev-1 → 微调 → rev-2（base=rev-1）", async () => {
    const { app } = await makeApp();
    const gen = await generate(app, "g6");
    const courseId = gen.json().courseId;

    const act1 = await app.inject({ method: "POST", url: `/api/authoring/courses/${courseId}/syllabus/activate`, headers: { "idempotency-key": "a6a" }, payload: { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 0 } });
    const syl1 = act1.json().overview.current.syllabusRevisionId;

    const tuned = await app.inject({ method: "PUT", url: `/api/authoring/courses/${courseId}/syllabus`, payload: { feedback: "请增加复习环节", expectedDraftRevision: 0 } });
    expect(tuned.json().draft.draftRevision).toBe(1);

    const act2 = await app.inject({ method: "POST", url: `/api/authoring/courses/${courseId}/syllabus/activate`, headers: { "idempotency-key": "a6b" }, payload: { expectedCurrentSyllabusRevisionId: syl1, expectedDraftRevision: 1 } });
    expect(act2.statusCode).toBe(200);
    expect(act2.json().overview.current.revisionNumber).toBe(2);
    expect(act2.json().overview.current.baseSyllabusRevisionId).toBe(syl1);
    await app.close();
  });
});
```

- [ ] **Step 2: 运行确认失败**

Run: `pnpm exec vitest run tests/syllabus/syllabus-routes.test.ts`
Expected: FAIL（404 NOT_FOUND — `/api/authoring/syllabus/...` 尚无处理器）。

- [ ] **Step 3: 最小实现**

**3a. 新建 `src/modules/syllabus/syllabus-routes.ts` 全文：**

```ts
import type { FastifyInstance } from "fastify";
import { AuthoringError } from "../authoring/errors.js";
import {
  activateBodySchema,
  fineTuneBodySchema,
  generateOutlineBodySchema
} from "./syllabus-schema.js";
import type { SyllabusService } from "./syllabus-service.js";

/**
 * courseId 必须符合 slug 字符集（^[a-z0-9][a-z0-9-]*$）。在触碰任何
 * join/read 前拦截（与 authoring-routes / published-learning-routes 同款，
 * 防止路径穿越直达文件系统）。
 */
const ID_CHARSET = /^[a-z0-9][a-z0-9-]*$/;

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

/** slug 字符集外 → 客户端 404（COURSE_NOT_FOUND），与服务端未知课程同一 code。 */
function courseParam(request: { params: unknown }): string {
  const { courseId } = request.params as { courseId: string };
  if (!ID_CHARSET.test(courseId)) throw new AuthoringError(404, "COURSE_NOT_FOUND");
  return courseId;
}

export async function registerSyllabusRoutes(app: FastifyInstance, service: SyllabusService): Promise<void> {
  app.post("/api/authoring/syllabus/generate", async (request, reply) => {
    return guard(reply, async () => {
      const parsed = generateOutlineBodySchema.safeParse(request.body);
      if (!parsed.success) throw new AuthoringError(400, "INVALID_DRAFT", "请求体需含 userBrief（1–4000 字）");
      const result = await service.generateOutline({ userBrief: parsed.data.userBrief }, idempotencyKey(request.headers));
      return reply.code(201).send(result);
    });
  });

  app.get("/api/authoring/syllabus/courses", async () => ({ courses: await service.listAiCourses() }));

  app.get("/api/authoring/courses/:courseId/syllabus", async (request, reply) => {
    return guard(reply, async () => service.getOverview(courseParam(request)));
  });

  app.put("/api/authoring/courses/:courseId/syllabus", async (request, reply) => {
    return guard(reply, async () => {
      const parsed = fineTuneBodySchema.safeParse(request.body);
      if (!parsed.success) throw new AuthoringError(400, "INVALID_DRAFT", "请求体需含 feedback 与 expectedDraftRevision");
      const { feedback, expectedDraftRevision } = parsed.data;
      return service.fineTune(courseParam(request), { feedback, expectedDraftRevision });
    });
  });

  app.post("/api/authoring/courses/:courseId/syllabus/activate", async (request, reply) => {
    return guard(reply, async () => {
      const parsed = activateBodySchema.safeParse(request.body);
      if (!parsed.success) throw new AuthoringError(400, "INVALID_DRAFT", "请求体需含 expectedCurrentSyllabusRevisionId 与 expectedDraftRevision");
      const { expectedCurrentSyllabusRevisionId, expectedDraftRevision } = parsed.data;
      return service.activate(
        courseParam(request),
        { expectedCurrentSyllabusRevisionId, expectedDraftRevision },
        idempotencyKey(request.headers)
      );
    });
  });
}
```

**3b. 修改 `src/server/app.ts`：** 把第 9–14 行的 authoring 导入块替换为（追加 syllabus 导入）：

```ts
import { AuthoringService } from "../modules/authoring/authoring-service.js";
import { registerAuthoringRoutes } from "../modules/authoring/authoring-routes.js";
import { CourseLock } from "../modules/authoring/course-lock.js";
import { DraftStore } from "../modules/authoring/draft-store.js";
import { EventLog } from "../modules/authoring/event-log.js";
import { PublishedStore } from "../modules/authoring/published-store.js";
import { FakeOutlineGenerator } from "../modules/syllabus/outline-generator.js";
import { registerSyllabusRoutes } from "../modules/syllabus/syllabus-routes.js";
import { SyllabusService } from "../modules/syllabus/syllabus-service.js";
import { SyllabusStore } from "../modules/syllabus/syllabus-store.js";
```

并把 `runtimeRoot` 分支整块（现第 33–46 行）替换为：

```ts
  if (options.runtimeRoot) {
    const published = new PublishedStore(join(options.runtimeRoot, "published"));
    // S-A：AuthoringService 与 SyllabusService 共享同一 EventLog / CourseLock（架构决定 #5），
    // 使未来 S-B 的版本生成与大纲激活在同一把锁上串行化。启动依次跑各自 recovery（各对账自己的 action）。
    const events = new EventLog(join(options.runtimeRoot, "authoring", "events.jsonl"));
    const lock = new CourseLock();
    const authoring = new AuthoringService({
      catalog: options.catalog,
      drafts: new DraftStore(join(options.runtimeRoot, "drafts")),
      published,
      events,
      lock,
      runtimeRoot: options.runtimeRoot
    });
    const syllabus = new SyllabusService({
      store: new SyllabusStore(join(options.runtimeRoot, "syllabus"), join(options.runtimeRoot, "versions")),
      generator: new FakeOutlineGenerator(),
      events,
      lock,
      quarantineRoot: join(options.runtimeRoot, "quarantine")
    });
    await authoring.startupRecovery();
    await syllabus.startupRecovery();
    await registerAuthoringRoutes(app, authoring);
    await registerSyllabusRoutes(app, syllabus);
    await registerPublishedLearningRoutes(app, { published });
  }
```

- [ ] **Step 4: 运行测试确认通过**

Run: `pnpm exec vitest run tests/syllabus/syllabus-routes.test.ts`
Expected: PASS（5 例全绿）。

- [ ] **Step 5: authoring/server 回归（确认共享接线不破坏旧主线的路由与启动恢复）**

Run: `pnpm exec vitest run tests/authoring tests/server`
Expected: PASS（authoring 与 registry/server 既有测试不受影响；boot 时两个 startupRecovery 在空运行时上都是 no-op）。

- [ ] **Step 6: typecheck**

Run: `pnpm typecheck`
Expected: PASS。

- [ ] **Step 7: 提交**

```bash
git add apps/learning-studio/src/modules/syllabus/syllabus-routes.ts \
        apps/learning-studio/src/server/app.ts \
        apps/learning-studio/tests/syllabus/syllabus-routes.test.ts
git commit -m "feat(syllabus): expose syllabus routes with shared lock/events in app stack"
```

Co-Authored-By: Claude <noreply@anthropic.com>

**Self-review checklist（提交前）**：路由不复制服务语义——只有 slug 守卫 + key 提取 + zod 解析，逻辑全部走 service（错误码/状态由 `AuthoringError` 承载，`guard` 统一映射）；zod schema 是 S-1 单一事实源（不在路由里另写规则）；app.ts 共享实例后 authoring 旧测试照常通过（Step 5 回归锁定）；generate 返回 201、其余 200，库端点包一层 `{ courses }`（与 `/api/authoring/courses` 信封一致，S-7 client 解析同名）。

## Task S-7: web syllabus client（typed fetch）

制作端新页面的 HTTP 客户端，镜像 authoring-client 的模式（同一个 `ApiError` 类、本地私有 `request` / `idempotencyHeaders`）。服务端错误经 `ApiError.status/code` 暴露给 UI 分派（S-8 对 `409 SYLLABUS_CHANGED`/`DRAFT_STALE` 显示引导文案，其余按 code 渲染）。

**Files:**
- Create: `apps/learning-studio/src/web/api/syllabus-client.ts`
- Test: `apps/learning-studio/tests/web/syllabus-client.test.ts`

- [ ] **Step 1: 写失败测试**

新建 `tests/web/syllabus-client.test.ts`：

```ts
import { describe, expect, it, vi } from "vitest";
import { ApiError } from "../../src/web/api/authoring-client.js";
import { createSyllabusClient } from "../../src/web/api/syllabus-client.js";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

const overview = {
  courseId: "cabc",
  title: "日语入门",
  kind: "new",
  hasSnapshots: false,
  locked: false,
  expectedCurrentSyllabusRevisionId: null,
  draft: { title: "日语入门", description: "d", teachingNorms: { languageStyle: "简体中文", perInteractionLoad: { maxNewVocabulary: 10, maxGrammarPoints: 2 }, interactionRules: [], requiredContentSections: [] }, versionBlueprints: [], draftRevision: 0, userBrief: "我想学日语" },
  current: null
};

describe("syllabus client", () => {
  it("generate 携带 Idempotency-Key 头并返回生成结果", async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ courseId: "cabc", draft: { draftRevision: 0 } }));
    vi.stubGlobal("fetch", fetchMock);
    const client = createSyllabusClient();
    const result = await client.generate("我想学日语五十音", "gen-key-1");
    expect(result.courseId).toBe("cabc");
    expect(fetchMock).toHaveBeenCalledWith("/api/authoring/syllabus/generate", expect.objectContaining({ method: "POST", headers: expect.objectContaining({ "Idempotency-Key": "gen-key-1" }) }));
    vi.unstubAllGlobals();
  });

  it("fineTune 以 PUT 发送 feedback/expectedDraftRevision", async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ ...overview, draft: { ...overview.draft, draftRevision: 1 } }));
    vi.stubGlobal("fetch", fetchMock);
    const client = createSyllabusClient();
    const result = await client.fineTune("cabc", "请多安排口语练习", 0);
    expect(result.draft?.draftRevision).toBe(1);
    expect(fetchMock).toHaveBeenCalledWith("/api/authoring/courses/cabc/syllabus", expect.objectContaining({ method: "PUT", body: expect.stringContaining("请多安排口语练习") }));
    vi.unstubAllGlobals();
  });

  it("activate 返回 { courseId, overview }；409 SYLLABUS_CHANGED 映射为 ApiError", async () => {
    const okFetch = vi.fn(async () => jsonResponse({ courseId: "cabc", overview }));
    vi.stubGlobal("fetch", okFetch);
    const client = createSyllabusClient();
    const result = await client.activate("cabc", { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 0 }, "act-key-1");
    expect(result.overview.courseId).toBe("cabc");
    expect(okFetch).toHaveBeenCalledWith("/api/authoring/courses/cabc/syllabus/activate", expect.objectContaining({ headers: expect.objectContaining({ "Idempotency-Key": "act-key-1" }) }));
    vi.unstubAllGlobals();

    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ code: "SYLLABUS_CHANGED" }, 409)));
    await expect(client.activate("cabc", { expectedCurrentSyllabusRevisionId: "syl-x", expectedDraftRevision: 0 }, "act-key-2")).rejects.toMatchObject({ status: 409, code: "SYLLABUS_CHANGED" });
    expect(ApiError).toBeTruthy(); // 共享同一个 ApiError 类（instanceof 一致性由页面错误分派依赖）
    vi.unstubAllGlobals();
  });

  it("listAiCourses 解包 { courses } 信封", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ courses: [{ courseId: "cabc", state: "draft" }] })));
    const client = createSyllabusClient();
    const rows = await client.listAiCourses();
    expect(rows).toHaveLength(1);
    expect(rows[0].courseId).toBe("cabc");
    vi.unstubAllGlobals();
  });
});
```

- [ ] **Step 2: 运行确认失败**

Run: `pnpm exec vitest run tests/web/syllabus-client.test.ts`
Expected: FAIL（`syllabus-client.js` 不存在）。

- [ ] **Step 3: 最小实现**

`src/web/api/syllabus-client.ts` 全文：

```ts
import type {
  ActivateSyllabusResult,
  AiCourseSummaryRow,
  GenerateOutlineResult,
  SyllabusCourseOverviewDTO
} from "../../shared/syllabus-contracts.js";
import { ApiError } from "./authoring-client.js";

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

export interface SyllabusClient {
  generate(userBrief: string, idempotencyKey: string): Promise<GenerateOutlineResult>;
  getOverview(courseId: string): Promise<SyllabusCourseOverviewDTO>;
  fineTune(courseId: string, feedback: string, expectedDraftRevision: number): Promise<SyllabusCourseOverviewDTO>;
  activate(courseId: string, body: { expectedCurrentSyllabusRevisionId: string | null; expectedDraftRevision: number }, idempotencyKey: string): Promise<ActivateSyllabusResult>;
  listAiCourses(): Promise<AiCourseSummaryRow[]>;
}

export function createSyllabusClient(): SyllabusClient {
  const esc = encodeURIComponent;
  return {
    generate: (userBrief, key) =>
      request(`/api/authoring/syllabus/generate`, { method: "POST", headers: idempotencyHeaders(key), body: JSON.stringify({ userBrief }) }),
    getOverview: (courseId) => request(`/api/authoring/courses/${esc(courseId)}/syllabus`),
    fineTune: (courseId, feedback, expectedDraftRevision) =>
      request(`/api/authoring/courses/${esc(courseId)}/syllabus`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ feedback, expectedDraftRevision }) }),
    activate: (courseId, body, key) =>
      request(`/api/authoring/courses/${esc(courseId)}/syllabus/activate`, { method: "POST", headers: idempotencyHeaders(key), body: JSON.stringify(body) }),
    listAiCourses: async () => (await request<{ courses: AiCourseSummaryRow[] }>(`/api/authoring/syllabus/courses`)).courses
  };
}
```

- [ ] **Step 4: 运行测试确认通过**

Run: `pnpm exec vitest run tests/web/syllabus-client.test.ts`
Expected: PASS。

- [ ] **Step 5: typecheck**

Run: `pnpm typecheck`
Expected: PASS。

- [ ] **Step 6: 提交**

```bash
git add apps/learning-studio/src/web/api/syllabus-client.ts \
        apps/learning-studio/tests/web/syllabus-client.test.ts
git commit -m "feat(syllabus): add typed web syllabus client"
```

Co-Authored-By: Claude <noreply@anthropic.com>

**Self-review checklist（提交前）**：与 authoring-client 共享 `ApiError`（页面 `instanceof ApiError` 判断跨两个 client 保持一致，无需页面区分来源）；`request` 的 fetch 失败 → `status 0`（网络层）与 HTTP 错误 → `code` 两级语义对齐既有 client；generate/activate 都走 `idempotencyHeaders`（含 Content-Type）；`listAiCourses` 解包信封——与 S-6 路由的 `{ courses }` 形状一致。

## Task S-8: NlSyllabusCreatePage（NL 描述 → 生成）+ 路由 `/author/syllabus/new` → 【UI 暂停点 #A】

NL 大纲生成入口（spec §3.1 第 1 步、§16「NL 大纲页 = 唯一的常规 create 入口」）。页面：一个 textarea（学习目标描述）+「生成大纲」；成功后在**页内**显示完成摘要（课程名称 / 课程 ID / draftRevision 0）并提示审阅在下一步提供——**不**导航到尚未存在的 `/author/syllabus/:courseId`（避免 Pause #A 期间死链接 404）。幂等 key 绑定「最近一次提交的描述」：描述未变重试复用同 key（重放语义），用户改了描述则自动换新 key；服务端 `IDEMPOTENCY_KEY_REUSED` 时给出可读文案并强制下次换新。任务在提交后进入 **UI 暂停点 #A**（旧向导/地图发布主线仍保持暂停；审阅通过前不进入 S-9）。

**Files:**
- Create: `apps/learning-studio/src/web/pages/NlSyllabusCreatePage.tsx`
- Modify: `apps/learning-studio/src/web/app/App.tsx`（导入 + 一条路由）
- Test: `apps/learning-studio/tests/web/nl-syllabus-create.test.tsx`

- [ ] **Step 1: 写失败测试**

新建 `tests/web/nl-syllabus-create.test.tsx`：

```tsx
// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NlSyllabusCreatePage } from "../../src/web/pages/NlSyllabusCreatePage.js";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

const GENERATED = { courseId: "c-a1b2c3", draft: { title: "日语五十音入门", description: "围绕…", draftRevision: 0 } };

function renderPage() {
  return render(
    <MemoryRouter initialEntries={["/author/syllabus/new"]}>
      <Routes>
        <Route path="/author/syllabus/new" element={<NlSyllabusCreatePage />} />
      </Routes>
    </MemoryRouter>
  );
}

function generateCall(fetchMock: ReturnType<typeof vi.fn>) {
  const call = fetchMock.mock.calls.find(([url]) => url === "/api/authoring/syllabus/generate");
  expect(call).toBeTruthy();
  return {
    headers: (call![1] as RequestInit)?.headers as Record<string, string>,
    body: JSON.parse((call![1] as RequestInit)?.body as string)
  };
}

describe("NL 大纲创建页", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("生成成功：显示完成摘要，请求携带 Idempotency-Key 与 userBrief", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "/api/authoring/syllabus/generate" && init?.method === "POST") return json(GENERATED, 201);
      return json({ code: "NOT_FOUND" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    renderPage();

    expect(screen.getByRole("heading", { name: "用 AI 创建大纲" })).toBeInTheDocument();
    await user.type(screen.getByLabelText(/你的学习目标/), "我想学日语五十音和自我介绍");
    await user.click(screen.getByRole("button", { name: "生成大纲" }));

    expect(await screen.findByRole("heading", { name: "生成完成" })).toBeInTheDocument();
    expect(screen.getByText("日语五十音入门")).toBeInTheDocument();
    expect(screen.getByText("c-a1b2c3")).toBeInTheDocument();

    const { headers, body } = generateCall(fetchMock);
    expect(headers["Idempotency-Key"]).toBeTruthy();
    expect(body.userBrief).toContain("日语五十音");
  });

  it("网络失败可重试且复用同一 Idempotency-Key（描述未变）", async () => {
    let first = true;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "/api/authoring/syllabus/generate" && init?.method === "POST") {
        if (first) {
          first = false;
          return json({ code: "INTERNAL" }, 500);
        }
        return json(GENERATED, 201);
      }
      return json({ code: "NOT_FOUND" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    renderPage();
    await user.type(screen.getByLabelText(/你的学习目标/), "我想学日语五十音");
    await user.click(screen.getByRole("button", { name: "生成大纲" }));

    expect(await screen.findByText(/请求失败/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "重试" }));
    expect(await screen.findByRole("heading", { name: "生成完成" })).toBeInTheDocument();

    const { headers: firstHeaders } = generateCall(fetchMock);
    expect(fetchMock.mock.calls.filter(([url]) => url === "/api/authoring/syllabus/generate")).toHaveLength(2);
    const lastHeaders = (fetchMock.mock.calls[1][1] as RequestInit)?.headers as Record<string, string>;
    expect(lastHeaders["Idempotency-Key"]).toBe(firstHeaders["Idempotency-Key"]);
  });

  it("IDEMPOTENCY_KEY_REUSED 显示可读文案，修改描述后使用新 key 成功", async () => {
    let calls = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "/api/authoring/syllabus/generate" && init?.method === "POST") {
        calls += 1;
        if (calls === 1) return json({ code: "IDEMPOTENCY_KEY_REUSED" }, 409);
        return json({ ...GENERATED, courseId: "c-xyz" }, 201);
      }
      return json({ code: "NOT_FOUND" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    renderPage();
    await user.type(screen.getByLabelText(/你的学习目标/), "我想学日语五十音");
    await user.click(screen.getByRole("button", { name: "生成大纲" }));

    expect(await screen.findByText(/已经提交过/)).toBeInTheDocument();
    await user.type(screen.getByLabelText(/你的学习目标/), "，还想学自我介绍");
    await user.click(screen.getByRole("button", { name: "生成大纲" }));
    expect(await screen.findByRole("heading", { name: "生成完成" })).toBeInTheDocument();

    const key1 = (fetchMock.mock.calls[0][1] as RequestInit)?.headers as Record<string, string>;
    const key2 = (fetchMock.mock.calls[1][1] as RequestInit)?.headers as Record<string, string>;
    expect(key2["Idempotency-Key"]).not.toBe(key1["Idempotency-Key"]);
  });
});
```

- [ ] **Step 2: 运行确认失败**

Run: `pnpm exec vitest run tests/web/nl-syllabus-create.test.tsx`
Expected: FAIL（`NlSyllabusCreatePage` 不存在）。

- [ ] **Step 3: 最小实现**

**3a. 新建 `src/web/pages/NlSyllabusCreatePage.tsx` 全文：**

```tsx
import { useState } from "react";
import { Link } from "react-router-dom";
import { ApiError } from "../api/authoring-client.js";
import { createSyllabusClient, type SyllabusClient } from "../api/syllabus-client.js";

type ViewState =
  | { phase: "form" }
  | { phase: "generating" }
  | { phase: "error"; message: string }
  | { phase: "done"; courseId: string; title: string };

function friendlyError(error: unknown): string {
  if (error instanceof ApiError && error.code === "IDEMPOTENCY_KEY_REUSED") {
    return "这个请求之前已经提交过，请调整描述后重试";
  }
  return error instanceof Error ? error.message : "生成失败";
}

/**
 * NL 大纲入口（spec §3.1 第 1 步）：一句话描述 → 生成大纲。幂等 key 绑定
 * 「最近一次提交的描述」：描述未变时重试复用同 key（重放语义），描述变了则
 * 自动换新 key；IDEMPOTENCY_KEY_REUSED 时清空绑定强制下次换新。
 */
export function NlSyllabusCreatePage({ client: clientProp }: { client?: SyllabusClient }) {
  const [client] = useState<SyllabusClient>(() => clientProp ?? createSyllabusClient());
  const [brief, setBrief] = useState("");
  const [view, setView] = useState<ViewState>({ phase: "form" });
  const [attempt, setAttempt] = useState<{ key: string; brief: string } | null>(null);

  const run = async () => {
    const trimmed = brief.trim();
    if (trimmed === "") return;
    const reuse = attempt !== null && attempt.brief === trimmed;
    const key = reuse ? attempt.key : crypto.randomUUID();
    if (!reuse) setAttempt({ key, brief: trimmed });
    setView({ phase: "generating" });
    try {
      const result = await client.generate(trimmed, key);
      setView({ phase: "done", courseId: result.courseId, title: result.draft.title });
    } catch (error) {
      if (error instanceof ApiError && error.code === "IDEMPOTENCY_KEY_REUSED") {
        setAttempt(null); // 服务器已记录该 key → 下次必须换新
      }
      setView({ phase: "error", message: friendlyError(error) });
    }
  };

  const reset = () => {
    setBrief("");
    setAttempt(null);
    setView({ phase: "form" });
  };

  const busy = view.phase === "generating";
  const canSubmit = brief.trim() !== "" && !busy;

  return (
    <section>
      <h1>用 AI 创建大纲</h1>
      <p className="page-meta">描述你想学的主题，AI 先生成课程大纲与学习路线；审阅、微调与激活在下一步提供。</p>

      {view.phase === "error" && (
        <div className="error-panel" role="alert">
          <span>{view.message}</span>
          <button type="button" className="button secondary" disabled={busy} onClick={() => void run()}>
            重试
          </button>
        </div>
      )}

      {view.phase === "done" ? (
        <section aria-live="polite">
          <h2>生成完成</h2>
          <dl className="summary-list">
            <dt>课程名称</dt>
            <dd>{view.title}</dd>
            <dt>课程 ID</dt>
            <dd>{view.courseId}</dd>
          </dl>
          <p className="muted">大纲草稿已保存（draftRevision 0）。审阅、微调与激活将在「课程大纲页」接入后提供。</p>
          <p>
            <Link className="button" to="/author/courses">返回课程库</Link>
            <button type="button" className="button secondary" onClick={reset}>再创建一门</button>
          </p>
        </section>
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void run();
          }}
        >
          <label>
            你的学习目标
            <textarea
              value={brief}
              onChange={(event) => setBrief(event.target.value)}
              rows={5}
              placeholder="例如：我想从零开始学日语五十音，并学会做自我介绍。"
              aria-describedby="brief-hint"
            />
          </label>
          <p id="brief-hint" className="muted">描述越具体，生成的大纲越贴合你的目标。</p>
          <p>
            <button type="submit" className="button" disabled={!canSubmit}>
              {busy ? "生成中…" : "生成大纲"}
            </button>
          </p>
        </form>
      )}
    </section>
  );
}
```

**3b. 修改 `src/web/app/App.tsx` 两处：**

导入（在 `LegacyLessonPage` 导入行后新增一行）：

```tsx
import { NlSyllabusCreatePage } from "../pages/NlSyllabusCreatePage.js";
```

路由（在 create wizard 路由行后新增一行）：

```tsx
              <Route path="/author/syllabus/new" element={<NlSyllabusCreatePage />} />
```

- [ ] **Step 4: 运行测试确认通过**

Run: `pnpm exec vitest run tests/web/nl-syllabus-create.test.tsx tests/web`
Expected: PASS（新增 3 例 + 既有 web 测试全绿，App.tsx 只增不改无回归）。

- [ ] **Step 5: typecheck**

Run: `pnpm typecheck`
Expected: PASS。

- [ ] **Step 6: 提交**

```bash
git add apps/learning-studio/src/web/pages/NlSyllabusCreatePage.tsx \
        apps/learning-studio/src/web/app/App.tsx \
        apps/learning-studio/tests/web/nl-syllabus-create.test.tsx
git commit -m "feat(syllabus): add NL outline create page (draft generate entry)"
```

Co-Authored-By: Claude <noreply@anthropic.com>

- [ ] **【UI 暂停点 #A】** 提交后**暂停执行**。向用户报告：改动文件路径、commit SHA、自查结果。**等待界面审阅批准后再进入 Task S-9**；Task 19–23 保持暂停；不开始旧向导/发布主线的恢复。

**Self-review checklist（提交前）**：成功态只做页内摘要、不链接不存在的 `/author/syllabus/:courseId`（S-9 会把成功处理改为导航到该页，届时同步更新本页）；幂等 key 由描述绑定 + 409 复位（测试 3 锁定）；错误文案全中文；文本不依赖 wizard 向导；`crypto.randomUUID()` 在事件回调里调用（非 render），jsdom/Node 24 可用。

## Task S-9: SyllabusCoursePage（草稿审阅 ⇄ 已激活课程大纲页）+ NL 成功跳转 → 【UI 暂停点 #B】

一条路由 `/author/syllabus/:courseId`、两种视图状态，接通完整 S-A 主流程（spec §3.1 第 1–3 步）：**NL 页生成 → 跳转本页审阅草稿 → 保存微调 / 激活 → 同 URL 变成已激活的「课程大纲页」**（VersionBlueprint 路线展示 + 禁用的「开始 v1」起点，版本生成由 S-B 接入）。本任务还改写 S-8 的 NlSyllabaseCreatePage：生成成功后从页内摘要改为 `navigate(/author/syllabus/:courseId)` 直连审阅页（S-8 页内摘要仅是 Pause #A 过渡形态）。

视图状态判定（来自 `SyllabusCourseOverviewDTO`）：
- **草稿审阅态**（`!locked && draft !== null`）：大纲内容 + 课程规范 + 学习路线蓝图（不显示「开始 v1」——尚未激活），含微调表单（`expectedDraftRevision = draft.draftRevision`）与「激活大纲」按钮。
- **已激活态**（`current !== null`）：课程大纲（已激活）内容 + 路线 + 禁用的「开始 {id}」起点按钮；`!locked`（无任何快照）时提供「微调当前大纲」fork 入口，fork 微调 `expectedDraftRevision = 0`（spec §5.6 无快照阶段允许微调并重新激活）。
- **锁定态**（`locked`）：锁定提示，隐藏一切修改入口（S-A 无生成不可达，DTO 兜底渲染）。

错误分派（`ApiError.code` → 文案 + 是否自动重载）：`SYLLABUS_CHANGED`/`DRAFT_STALE`/`DRAFT_NOT_FOUND`/`SYLLABUS_LOCKED`/`IDEMPOTENCY_KEY_REUSED` 均「文案 + reload()」刷新到最新状态；其余按 message 展示。激活幂等 key 绑定「激活意图签名」`expectedCurrent | draftRevision`（与 S-8 描述绑定同构：令牌或草稿修订变化自动换新 key）。获取 URL：`GET/PUT /api/authoring/courses/:courseId/syllabus`、`POST …/activate`；GET 无 method（镜像 map-editor 测试判定）。

**Files:**
- Create: `apps/learning-studio/src/web/pages/SyllabusCoursePage.tsx`
- Create: `apps/learning-studio/tests/web/syllabus-course-page.test.tsx`
- Modify: `apps/learning-studio/src/web/pages/NlSyllabusCreatePage.tsx`（整体替换：成功 → 跳转）
- Modify: `apps/learning-studio/tests/web/nl-syllabus-create.test.tsx`（整体替换：成功 → 断言跳转到占位审阅页）
- Modify: `apps/learning-studio/src/web/app/App.tsx`（导入 + 路由）

- [ ] **Step 1: 写失败测试**

**1a. 新建 `tests/web/syllabus-course-page.test.tsx`（全文；fetch-stub 风格镜像 course-map-editor.test.tsx）：**

```tsx
// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SyllabusCoursePage } from "../../src/web/pages/SyllabusCoursePage.js";
import type { SyllabusCourseOverviewDTO, TeachingNorms, VersionBlueprint } from "../../src/shared/syllabus-contracts.js";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

const OVERVIEW_URL = "/api/authoring/courses/cabc/syllabus";
const ACTIVATE_URL = "/api/authoring/courses/cabc/syllabus/activate";

const NORMS: TeachingNorms = {
  languageStyle: "简体中文、口语化、重互动",
  perInteractionLoad: { maxNewVocabulary: 10, maxGrammarPoints: 2 },
  interactionRules: ["每课一次对话练习", "及时纠错"],
  requiredContentSections: ["例句", "练习", "小结"]
};

const BLUEPRINTS: VersionBlueprint[] = [
  {
    id: "v1",
    title: "入门篇",
    introduction: "五十音、基础问候与自我介绍。",
    learningGoal: "能完成自我介绍并书写五十音。",
    scope: "五十音、问候语、自我介绍句型",
    estimatedStudyTime: "约 2 周",
    boundaries: { professional: [], safety: [], copyright: [] }
  },
  {
    id: "v2",
    title: "旅行会话篇",
    introduction: "点餐、问路与购物的场景会话。",
    learningGoal: "能应付常见旅行场景的简单对话。",
    scope: "餐厅、交通、购物常用表达",
    estimatedStudyTime: "约 3 周",
    boundaries: { professional: [], safety: [], copyright: ["不使用第三方版权教材例句"] }
  }
];

const DRAFT_ONLY: SyllabusCourseOverviewDTO = {
  courseId: "cabc",
  title: "日语五十音入门",
  kind: "new",
  hasSnapshots: false,
  locked: false,
  expectedCurrentSyllabusRevisionId: null,
  draft: {
    title: "日语五十音入门",
    description: "面向零基础学员的日语入门大纲。",
    teachingNorms: NORMS,
    versionBlueprints: BLUEPRINTS,
    draftRevision: 2,
    userBrief: "零基础学五十音与自我介绍"
  },
  current: null
};

const ACTIVATED: SyllabusCourseOverviewDTO = {
  courseId: "cabc",
  title: "日语五十音入门",
  kind: "new",
  hasSnapshots: false,
  locked: false,
  expectedCurrentSyllabusRevisionId: "syl-abc123",
  draft: null,
  current: {
    syllabusRevisionId: "syl-abc123",
    revisionNumber: 1,
    activatedAt: "2026-09-02T03:00:00.000Z",
    baseSyllabusRevisionId: null,
    content: {
      description: "面向零基础学员的日语入门大纲（已激活）。",
      userBrief: "零基础学五十音与自我介绍",
      teachingNorms: NORMS,
      versionBlueprints: BLUEPRINTS
    }
  }
};

function renderPage() {
  return render(
    <MemoryRouter initialEntries={["/author/syllabus/cabc"]}>
      <Routes>
        <Route path="/author/syllabus/:courseId" element={<SyllabusCoursePage />} />
      </Routes>
    </MemoryRouter>
  );
}

describe("课程大纲页（审阅 / 已激活）", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("草稿态：展示审阅内容并保存微调（expectedDraftRevision 取当前草稿修订）", async () => {
    let current = DRAFT_ONLY;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === OVERVIEW_URL && !init?.method) return json(current);
      if (url === OVERVIEW_URL && init?.method === "PUT") {
        const body = JSON.parse(String(init.body)) as { feedback: string; expectedDraftRevision: number };
        if (body.expectedDraftRevision !== current.draft?.draftRevision) return json({ code: "DRAFT_STALE" }, 409);
        current = {
          ...current,
          draft: { ...current.draft!, description: "微调后的草稿描述", draftRevision: current.draft!.draftRevision + 1 }
        };
        return json(current);
      }
      return json({ code: "NOT_FOUND" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    renderPage();

    expect(await screen.findByRole("heading", { name: "日语五十音入门" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /大纲草稿/ })).toBeInTheDocument();
    expect(screen.getByText(/状态：待审阅草稿/)).toBeInTheDocument();
    expect(screen.getByText("面向零基础学员的日语入门大纲。")).toBeInTheDocument();
    expect(screen.getByText(/能完成自我介绍/)).toBeInTheDocument();
    expect(screen.getByText(/新词汇 ≤ 10 个/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /激活大纲/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /开始 v1/ })).not.toBeInTheDocument();

    await user.type(screen.getByLabelText(/微调反馈/), "请多安排口语练习");
    await user.click(screen.getByRole("button", { name: /保存微调/ }));

    expect(await screen.findByText("微调后的草稿描述")).toBeInTheDocument();
    const put = fetchMock.mock.calls.find(([url, init]) => url === OVERVIEW_URL && init?.method === "PUT");
    const sent = JSON.parse(String(put?.[1]?.body)) as { feedback: string; expectedDraftRevision: number };
    expect(sent).toMatchObject({ expectedDraftRevision: 2 });
    expect(sent.feedback).toContain("口语练习");
  });

  it("激活：携带乐观令牌与草稿修订；成功后转为已激活课程大纲页", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === OVERVIEW_URL && !init?.method) return json(DRAFT_ONLY);
      if (url === ACTIVATE_URL && init?.method === "POST") return json({ courseId: "cabc", overview: ACTIVATED });
      return json({ code: "NOT_FOUND" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    renderPage();

    expect(await screen.findByRole("button", { name: /激活大纲/ })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /激活大纲/ }));

    expect(await screen.findByRole("heading", { name: /课程大纲（已激活）/ })).toBeInTheDocument();
    expect(screen.getByText(/修订 #1/)).toBeInTheDocument();
    expect(screen.getByText(/状态：已激活/)).toBeInTheDocument();
    const start = screen.getByRole("button", { name: /开始 v1/ });
    expect(start).toBeDisabled();
    expect(screen.queryByRole("button", { name: /激活大纲/ })).not.toBeInTheDocument();

    const post = fetchMock.mock.calls.find(([url, init]) => url === ACTIVATE_URL && init?.method === "POST");
    expect(post).toBeTruthy();
    const headers = (post?.[1] as RequestInit)?.headers as Record<string, string>;
    expect(headers["Idempotency-Key"]).toBeTruthy();
    const sent = JSON.parse(String(post?.[1]?.body)) as { expectedCurrentSyllabusRevisionId: string | null; expectedDraftRevision: number };
    expect(sent).toEqual({ expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 2 });
  });

  it("SYLLABUS_CHANGED：显示引导文案并自动刷新到最新", async () => {
    let current = DRAFT_ONLY;
    const CHANGED: SyllabusCourseOverviewDTO = {
      ...DRAFT_ONLY,
      draft: { ...DRAFT_ONLY.draft!, description: "另一窗口已更新的草稿", draftRevision: 3 }
    };
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === OVERVIEW_URL && !init?.method) return json(current);
      if (url === ACTIVATE_URL && init?.method === "POST") {
        current = CHANGED; // 模拟另一窗口先更新了大纲
        return json({ code: "SYLLABUS_CHANGED" }, 409);
      }
      return json({ code: "NOT_FOUND" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    renderPage();

    expect(await screen.findByRole("button", { name: /激活大纲/ })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /激活大纲/ }));

    expect(await screen.findByText(/大纲已在其他窗口变更/)).toBeInTheDocument();
    expect(await screen.findByText("另一窗口已更新的草稿")).toBeInTheDocument();
  });

  it("已激活（无快照）：「微调当前大纲」fork（expected 0）成功后回到审阅态", async () => {
    let current = ACTIVATED;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === OVERVIEW_URL && !init?.method) return json(current);
      if (url === OVERVIEW_URL && init?.method === "PUT") {
        const body = JSON.parse(String(init.body)) as { expectedDraftRevision: number };
        if (body.expectedDraftRevision !== 0) return json({ code: "DRAFT_STALE" }, 409);
        current = {
          ...ACTIVATED,
          draft: {
            title: ACTIVATED.title,
            description: "微调后的新草稿",
            teachingNorms: ACTIVATED.current!.content.teachingNorms,
            versionBlueprints: ACTIVATED.current!.content.versionBlueprints,
            draftRevision: 1,
            userBrief: ACTIVATED.current!.content.userBrief
          }
        };
        return json(current);
      }
      return json({ code: "NOT_FOUND" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    renderPage();

    expect(await screen.findByRole("heading", { name: /课程大纲（已激活）/ })).toBeInTheDocument();
    expect(screen.getByText(/修订 #1/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /开始 v1/ })).toBeDisabled();
    expect(screen.getByText(/尚未生成任何版本快照/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /微调当前大纲/ }));
    await user.type(screen.getByLabelText(/微调反馈/), "请增加旅行场景");
    await user.click(screen.getByRole("button", { name: /保存微调/ }));

    expect(await screen.findByRole("heading", { name: /大纲草稿/ })).toBeInTheDocument();
    expect(screen.getByText("微调后的新草稿")).toBeInTheDocument();
    const put = fetchMock.mock.calls.find(([url, init]) => url === OVERVIEW_URL && init?.method === "PUT");
    const sent = JSON.parse(String(put?.[1]?.body)) as { expectedDraftRevision: number };
    expect(sent.expectedDraftRevision).toBe(0);
  });

  it("已锁定：提示锁定且不提供任何修改入口", async () => {
    const LOCKED: SyllabusCourseOverviewDTO = { ...ACTIVATED, hasSnapshots: true, locked: true };
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === OVERVIEW_URL) return json(LOCKED);
      return json({ code: "NOT_FOUND" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    renderPage();

    expect(await screen.findByText(/状态：已锁定/)).toBeInTheDocument();
    expect(screen.getByText(/大纲已锁定/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /开始 v1/ })).toBeDisabled();
    expect(screen.queryByRole("button", { name: /微调当前大纲/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /激活大纲/ })).not.toBeInTheDocument();
  });
});
```

**1b. 整体替换 `tests/web/nl-syllabus-create.test.tsx`（成功断言从「页内完成摘要」改为「跳转到审阅占位页」）：**

```tsx
// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useParams } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NlSyllabusCreatePage } from "../../src/web/pages/NlSyllabusCreatePage.js";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

const GENERATED = { courseId: "c-a1b2c3", draft: { title: "日语五十音入门", description: "…", draftRevision: 0 } };

/** 占位课程大纲页：验证生成成功后跳转的目标路径（S-9 起成功 = 导航到审阅页）。 */
function SyllabusProbe() {
  const { courseId } = useParams();
  return <p>大纲审阅页：{courseId}</p>;
}

function renderPage() {
  return render(
    <MemoryRouter initialEntries={["/author/syllabus/new"]}>
      <Routes>
        <Route path="/author/syllabus/new" element={<NlSyllabusCreatePage />} />
        <Route path="/author/syllabus/:courseId" element={<SyllabusProbe />} />
      </Routes>
    </MemoryRouter>
  );
}

describe("NL 大纲创建页（成功跳转审阅页）", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("生成成功：跳转到 /author/syllabus/:courseId", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "/api/authoring/syllabus/generate" && init?.method === "POST") return json(GENERATED, 201);
      return json({ code: "NOT_FOUND" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    renderPage();

    await user.type(screen.getByLabelText(/你的学习目标/), "我想学日语五十音和自我介绍");
    await user.click(screen.getByRole("button", { name: "生成大纲" }));

    expect(await screen.findByText("大纲审阅页：c-a1b2c3")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "用 AI 创建大纲" })).not.toBeInTheDocument();
    const call = fetchMock.mock.calls.find(([url]) => url === "/api/authoring/syllabus/generate");
    const headers = (call?.[1] as RequestInit)?.headers as Record<string, string>;
    expect(headers["Idempotency-Key"]).toBeTruthy();
  });

  it("网络失败可重试且复用同一 Idempotency-Key（描述未变）", async () => {
    let first = true;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "/api/authoring/syllabus/generate" && init?.method === "POST") {
        if (first) {
          first = false;
          return json({ code: "INTERNAL" }, 500);
        }
        return json(GENERATED, 201);
      }
      return json({ code: "NOT_FOUND" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    renderPage();

    await user.type(screen.getByLabelText(/你的学习目标/), "我想学日语五十音");
    await user.click(screen.getByRole("button", { name: "生成大纲" }));

    expect(await screen.findByText(/请求失败/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "重试" }));
    expect(await screen.findByText("大纲审阅页：c-a1b2c3")).toBeInTheDocument();

    const generateCalls = fetchMock.mock.calls.filter(([url, init]) => url === "/api/authoring/syllabus/generate" && init?.method === "POST");
    expect(generateCalls).toHaveLength(2);
    const key1 = (generateCalls[0][1] as RequestInit)?.headers as Record<string, string>;
    const key2 = (generateCalls[1][1] as RequestInit)?.headers as Record<string, string>;
    expect(key2["Idempotency-Key"]).toBe(key1["Idempotency-Key"]);
  });

  it("IDEMPOTENCY_KEY_REUSED 显示可读文案，修改描述后换新 key 成功", async () => {
    let calls = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "/api/authoring/syllabus/generate" && init?.method === "POST") {
        calls += 1;
        if (calls === 1) return json({ code: "IDEMPOTENCY_KEY_REUSED" }, 409);
        return json({ ...GENERATED, courseId: "c-xyz" }, 201);
      }
      return json({ code: "NOT_FOUND" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    renderPage();

    await user.type(screen.getByLabelText(/你的学习目标/), "我想学日语五十音");
    await user.click(screen.getByRole("button", { name: "生成大纲" }));

    expect(await screen.findByText(/已经提交过/)).toBeInTheDocument();
    await user.type(screen.getByLabelText(/你的学习目标/), "，还想学自我介绍");
    await user.click(screen.getByRole("button", { name: "生成大纲" }));
    expect(await screen.findByText("大纲审阅页：c-xyz")).toBeInTheDocument();

    const generateCalls = fetchMock.mock.calls.filter(([url, init]) => url === "/api/authoring/syllabus/generate" && init?.method === "POST");
    const key1 = (generateCalls[0][1] as RequestInit)?.headers as Record<string, string>;
    const key2 = (generateCalls[1][1] as RequestInit)?.headers as Record<string, string>;
    expect(key2["Idempotency-Key"]).not.toBe(key1["Idempotency-Key"]);
  });
});
```

- [ ] **Step 2: 运行确认失败**

Run: `pnpm exec vitest run tests/web/syllabus-course-page.test.tsx tests/web/nl-syllabus-create.test.tsx`
Expected: FAIL（`SyllabusCoursePage` 不存在；NL 页仍未跳转——`大纲审阅页：…` 找不到）。

- [ ] **Step 3: 最小实现**

**3a. 新建 `src/web/pages/SyllabusCoursePage.tsx` 全文：**

```tsx
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ApiError } from "../api/authoring-client.js";
import { createSyllabusClient } from "../api/syllabus-client.js";
import type { SyllabusCourseOverviewDTO, TeachingNorms, VersionBlueprint } from "../../shared/syllabus-contracts.js";

function formatTime(iso: string): string {
  return new Date(iso).toLocaleString("zh-CN");
}

/** 操作错误 → 「文案 + 是否需重载」；并发/过期类一律自动刷新到最新状态（spec §14.3）。 */
function actionMessage(error: unknown): { message: string; reload: boolean } {
  if (error instanceof ApiError) {
    switch (error.code) {
      case "SYLLABUS_CHANGED":
        return { message: "大纲已在其他窗口变更，已刷新为最新状态", reload: true };
      case "DRAFT_STALE":
        return { message: "草稿已在其他窗口更新，已刷新为最新状态", reload: true };
      case "DRAFT_NOT_FOUND":
        return { message: "没有待处理的草稿（可能已被激活），已刷新为最新状态", reload: true };
      case "SYLLABUS_LOCKED":
        return { message: "该大纲已生成版本快照并进入锁定，无法再修改", reload: true };
      case "IDEMPOTENCY_KEY_REUSED":
        return { message: "该操作已提交过，已刷新为最新状态", reload: true };
      case "COURSE_NOT_FOUND":
        return { message: "课程不存在或已被删除", reload: false };
      default:
        return { message: error.message, reload: false };
    }
  }
  return { message: error instanceof Error ? error.message : "操作失败", reload: false };
}

/** 学习路线蓝图卡：大纲确认后停止于此（spec §5.2），showStart 时展示禁用的「开始 v1」起点。 */
function BlueprintList({ blueprints, showStart }: { blueprints: VersionBlueprint[]; showStart: boolean }) {
  if (blueprints.length === 0) return <p className="muted">学习路线尚未生成。</p>;
  return (
    <ol>
      {blueprints.map((bp) => (
        <li key={bp.id}>
          <h3>
            {bp.title} <span className="muted">{bp.id}</span>
          </h3>
          <p>{bp.introduction}</p>
          <dl>
            <dt>学习目标</dt>
            <dd>{bp.learningGoal}</dd>
            <dt>内容范围</dt>
            <dd>{bp.scope}</dd>
            <dt>预计学习时间</dt>
            <dd>{bp.estimatedStudyTime}</dd>
            <dt>专业边界</dt>
            <dd>{bp.boundaries.professional.join("；") || "—"}</dd>
            <dt>安全边界</dt>
            <dd>{bp.boundaries.safety.join("；") || "—"}</dd>
            <dt>版权边界</dt>
            <dd>{bp.boundaries.copyright.join("；") || "—"}</dd>
          </dl>
          {showStart && (
            <p>
              <button type="button" className="button" disabled title="版本生成将在后续切片接入">
                开始 {bp.id}
              </button>
            </p>
          )}
        </li>
      ))}
    </ol>
  );
}

function NormsList({ norms }: { norms: TeachingNorms }) {
  return (
    <dl>
      <dt>语言风格</dt>
      <dd>{norms.languageStyle}</dd>
      <dt>单次交互承载</dt>
      <dd>
        新词汇 ≤ {norms.perInteractionLoad.maxNewVocabulary} 个 / 语法点 ≤ {norms.perInteractionLoad.maxGrammarPoints} 个
      </dd>
      <dt>互动规则</dt>
      <dd>{norms.interactionRules.join("；") || "—"}</dd>
      <dt>必备内容板块</dt>
      <dd>{norms.requiredContentSections.join("；") || "—"}</dd>
    </dl>
  );
}

/** 制作端「课程大纲页」（spec §16）：草稿审阅与已激活两种视图共用一条路由。 */
export function SyllabusCoursePage() {
  const { courseId = "" } = useParams();
  const [client] = useState(() => createSyllabusClient());
  const [overview, setOverview] = useState<SyllabusCourseOverviewDTO | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"tune" | "activate" | null>(null);
  const [feedback, setFeedback] = useState("");
  const [forkOpen, setForkOpen] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  // 激活幂等 key 绑定「激活意图签名」：期望令牌 / 草稿修订变化时自动换 key（与 S-8 描述绑定同构）
  const [attempt, setAttempt] = useState<{ sig: string; key: string } | null>(null);

  useEffect(() => {
    let stale = false;
    setLoadError(null);
    client
      .getOverview(courseId)
      .then((data) => {
        if (!stale) setOverview(data);
      })
      .catch((error) => {
        if (!stale) setLoadError(actionMessage(error).message);
      });
    return () => {
      stale = true;
    };
  }, [courseId, reloadKey]);

  const reload = () => setReloadKey((value) => value + 1);

  const submitTune = async (expectedDraftRevision: number) => {
    const trimmed = feedback.trim();
    if (trimmed === "" || busy !== null) return;
    setBusy("tune");
    setActionError(null);
    try {
      setOverview(await client.fineTune(courseId, trimmed, expectedDraftRevision));
      setFeedback("");
    } catch (error) {
      const { message, reload: shouldReload } = actionMessage(error);
      setActionError(message);
      if (shouldReload) reload();
    } finally {
      setBusy(null);
    }
  };

  const submitActivate = async () => {
    if (overview === null || overview.draft === null || busy !== null) return;
    const sig = `${overview.expectedCurrentSyllabusRevisionId ?? ""}|${overview.draft.draftRevision}`;
    let key = attempt?.sig === sig ? attempt.key : crypto.randomUUID();
    if (attempt?.sig !== sig) setAttempt({ sig, key });
    setBusy("activate");
    setActionError(null);
    try {
      const result = await client.activate(
        courseId,
        { expectedCurrentSyllabusRevisionId: overview.expectedCurrentSyllabusRevisionId, expectedDraftRevision: overview.draft.draftRevision },
        key
      );
      setOverview(result.overview);
      setFeedback("");
    } catch (error) {
      const { message, reload: shouldReload } = actionMessage(error);
      setActionError(message);
      if (shouldReload) reload();
    } finally {
      setBusy(null);
    }
  };

  if (overview === null && loadError === null) {
    return (
      <section>
        <p className="muted">加载中…</p>
      </section>
    );
  }
  if (loadError !== null) {
    return (
      <section>
        <div className="error-panel" role="alert">
          <span>{loadError}</span>
          <button type="button" className="button secondary" onClick={reload}>
            重试
          </button>
        </div>
      </section>
    );
  }
  if (overview === null) return null;

  const { draft, current, locked } = overview;
  const status = locked ? "已锁定" : draft !== null ? "待审阅草稿" : current !== null ? "已激活" : "无大纲";
  const nextRevision = current !== null ? current.revisionNumber + 1 : 1;

  return (
    <section>
      <h1>{overview.title}</h1>
      <p className="page-meta">
        课程 ID：{overview.courseId} · 状态：{status}
      </p>

      {actionError !== null && (
        <div className="error-panel" role="alert">
          <span>{actionError}</span>
          <button type="button" className="button secondary" onClick={() => setActionError(null)}>
            关闭
          </button>
        </div>
      )}

      {locked && (
        <p role="status" className="muted">
          该课程已生成版本快照，大纲已锁定；后续内容走版本生成流程（S-B）。
        </p>
      )}

      {!locked && draft !== null ? (
        <div>
          <h2>大纲草稿 · 审阅</h2>
          {current !== null && <p className="muted">基于已激活大纲的工作副本；激活后发布为修订 #{nextRevision}。</p>}
          {draft.userBrief !== undefined && draft.userBrief !== "" && <p className="muted">你的目标：{draft.userBrief}</p>}
          <p>{draft.description}</p>

          <h3>课程规范</h3>
          <NormsList norms={draft.teachingNorms} />

          <h3>学习路线（大纲确认后进入版本生成）</h3>
          <BlueprintList blueprints={draft.versionBlueprints} showStart={false} />

          <form
            onSubmit={(event) => {
              event.preventDefault();
              void submitTune(draft.draftRevision);
            }}
          >
            <label>
              微调反馈（告诉 AI 这一版要改什么）
              <textarea value={feedback} onChange={(event) => setFeedback(event.target.value)} rows={3} />
            </label>
            <p>
              <button type="submit" className="button secondary" disabled={busy !== null || feedback.trim() === ""}>
                {busy === "tune" ? "微调中…" : "保存微调"}
              </button>
            </p>
          </form>

          <p>
            <button type="button" className="button" disabled={busy !== null} onClick={() => void submitActivate()}>
              {busy === "activate" ? "激活中…" : "激活大纲"}
            </button>
          </p>
          <p className="muted">激活后成为课程的修订 #{nextRevision}，并向学习端发布这份大纲与学习路线。</p>
        </div>
      ) : current !== null ? (
        <div>
          <h2>课程大纲（已激活）</h2>
          <p className="page-meta">
            修订 #{current.revisionNumber} · 激活于 {formatTime(current.activatedAt)}
          </p>
          {current.baseSyllabusRevisionId !== null && <p className="muted">由 {current.baseSyllabusRevisionId} 微调而来</p>}
          <p>{current.content.description}</p>

          <h3>课程规范</h3>
          <NormsList norms={current.content.teachingNorms} />

          <h3>学习路线</h3>
          <BlueprintList blueprints={current.content.versionBlueprints} showStart />

          {!locked && (
            <div>
              <p className="muted">尚未生成任何版本快照——仍可对这份已激活大纲微调并重新激活，升级为新修订。</p>
              {!forkOpen ? (
                <p>
                  <button type="button" className="button secondary" onClick={() => setForkOpen(true)}>
                    微调当前大纲
                  </button>
                </p>
              ) : (
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    void submitTune(0);
                  }}
                >
                  <label>
                    微调反馈（从当前激活大纲派生新的工作副本）
                    <textarea value={feedback} onChange={(event) => setFeedback(event.target.value)} rows={3} />
                  </label>
                  <p>
                    <button type="submit" className="button secondary" disabled={busy !== null || feedback.trim() === ""}>
                      {busy === "tune" ? "微调中…" : "保存微调"}
                    </button>
                    <button type="button" className="button secondary" disabled={busy !== null} onClick={() => setForkOpen(false)}>
                      取消
                    </button>
                  </p>
                </form>
              )}
            </div>
          )}
        </div>
      ) : (
        <div>
          <p className="muted">没有可审阅或已激活的大纲。</p>
          <p>
            <Link className="button" to="/author/syllabus/new">
              用 AI 创建大纲
            </Link>
          </p>
        </div>
      )}
    </section>
  );
}
```

**3b. 整体替换 `src/web/pages/NlSyllabusCreatePage.tsx`（成功 → `navigate`，删除页内完成摘要与「再创建一门」）：**

```tsx
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { ApiError } from "../api/authoring-client.js";
import { createSyllabusClient, type SyllabusClient } from "../api/syllabus-client.js";

type ViewState = { phase: "form" } | { phase: "generating" } | { phase: "error"; message: string };

function friendlyError(error: unknown): string {
  if (error instanceof ApiError && error.code === "IDEMPOTENCY_KEY_REUSED") {
    return "这个请求之前已经提交过，请调整描述后重试";
  }
  return error instanceof Error ? error.message : "生成失败";
}

/**
 * NL 大纲入口（spec §3.1 第 1 步 / §16）：一句话描述 → 生成 → 跳转到课程大纲页审阅。
 * 幂等 key 绑定「最近一次提交的描述」：描述未变时重试复用同 key（重放语义），描述变了
 * 自动换新 key；IDEMPOTENCY_KEY_REUSED 时清空绑定强制下次换新。
 */
export function NlSyllabusCreatePage({ client: clientProp }: { client?: SyllabusClient }) {
  const [client] = useState<SyllabusClient>(() => clientProp ?? createSyllabusClient());
  const navigate = useNavigate();
  const [brief, setBrief] = useState("");
  const [view, setView] = useState<ViewState>({ phase: "form" });
  const [attempt, setAttempt] = useState<{ key: string; brief: string } | null>(null);

  const run = async () => {
    const trimmed = brief.trim();
    if (trimmed === "") return;
    const reuse = attempt !== null && attempt.brief === trimmed;
    const key = reuse ? attempt.key : crypto.randomUUID();
    if (!reuse) setAttempt({ key, brief: trimmed });
    setView({ phase: "generating" });
    try {
      const result = await client.generate(trimmed, key);
      navigate(`/author/syllabus/${result.courseId}`);
    } catch (error) {
      if (error instanceof ApiError && error.code === "IDEMPOTENCY_KEY_REUSED") {
        setAttempt(null); // 服务器已记录该 key → 下次必须换新
      }
      setView({ phase: "error", message: friendlyError(error) });
    }
  };

  const busy = view.phase === "generating";

  return (
    <section>
      <h1>用 AI 创建大纲</h1>
      <p className="page-meta">描述你想学的主题，AI 生成课程大纲与学习路线，随后进入审阅与激活。</p>

      {view.phase === "error" && (
        <div className="error-panel" role="alert">
          <span>{view.message}</span>
          <button type="button" className="button secondary" disabled={busy} onClick={() => void run()}>
            重试
          </button>
        </div>
      )}

      <form
        onSubmit={(event) => {
          event.preventDefault();
          void run();
        }}
      >
        <label>
          你的学习目标
          <textarea
            value={brief}
            onChange={(event) => setBrief(event.target.value)}
            rows={5}
            placeholder="例如：我想从零开始学日语五十音，并学会做自我介绍。"
            aria-describedby="brief-hint"
          />
        </label>
        <p id="brief-hint" className="muted">描述越具体，生成的大纲越贴合你的目标。</p>
        <p>
          <button type="submit" className="button" disabled={busy || brief.trim() === ""}>
            {busy ? "生成中…" : "生成大纲"}
          </button>
        </p>
      </form>
    </section>
  );
}
```

**3c. 修改 `src/web/app/App.tsx` 两处**（在 S-8 已添加的 NL 页导入与路由行后追加）：

导入（在 `NlSyllabusCreatePage` 导入行后新增）：

```tsx
import { SyllabusCoursePage } from "../pages/SyllabusCoursePage.js";
```

路由（在 S-8 的 `/author/syllabus/new` 路由行后新增）：

```tsx
              <Route path="/author/syllabus/:courseId" element={<SyllabusCoursePage />} />
```

- [ ] **Step 4: 运行测试确认通过**

Run: `pnpm exec vitest run tests/web`
Expected: PASS（新增 syllabus-course-page 5 例 + nl-syllabus-create 改 3 例 + 既有 web 测试全绿；App.tsx 只增路由无回归）。

- [ ] **Step 5: typecheck**

Run: `pnpm typecheck`
Expected: PASS。

- [ ] **Step 6: 提交**

```bash
git add apps/learning-studio/src/web/pages/SyllabusCoursePage.tsx \
        apps/learning-studio/src/web/pages/NlSyllabusCreatePage.tsx \
        apps/learning-studio/src/web/app/App.tsx \
        apps/learning-studio/tests/web/syllabus-course-page.test.tsx \
        apps/learning-studio/tests/web/nl-syllabus-create.test.tsx
git commit -m "feat(syllabus): add course outline review/activated page, link NL create"
```

Co-Authored-By: Claude <noreply@anthropic.com>

- [ ] **【UI 暂停点 #B】** 提交后**暂停执行**。向用户报告：改动文件路径、commit SHA、自查结果。**等待界面审阅批准后再进入 Task S-10**；Task 19–23 保持暂停；不开始旧向导/发布主线的恢复。至此常规主流程（NL 生成 → 审阅 → 激活 → 课程大纲页）在 UI 层已闭环，但**尚未在导航/课程库露出入口**（S-10 做）。

**Self-review checklist（提交前）**：fork 微调 expectedDraftRevision=0、草稿态微调用 `draft.draftRevision`、激活带 `expectedCurrentSyllabusRevisionId`（首激活 null）——与 S-4/S-5 服务端语义逐条对齐（测试锁定）；错误分派覆盖 SYLLABUS_CHANGED/DRAFT_STALE/DRAFT_NOT_FOUND/SYLLABUS_LOCKED/IDEMPOTENCY_KEY_REUSED 且全部 reload；锁定态隐藏微调与激活入口；`api-contracts` 三新 code 已含于 S-1 加宽的 `AuthoringErrorCode`；成功跳转后 URL 即审阅页（无 S-8 过渡摘要残留）；幂等 key 由「意图签名」绑定 + 变化换新（与 S-8 描述绑定同构）。

## Task S-10: 制作库「AI 课程」区 + 主导航改版（NL 页 = 常规入口，向导/发布记录降为内部诊断）→ 【UI 暂停点 #C】

落实 spec §12#7-8/12 与 §16 S-A 的信息架构：**NL 大纲页 = 普通用户唯一新建课程入口**；三步向导 / 课程地图编辑器冻结、退出主导航；发布记录降为内部诊断。实现：
- App.tsx 侧栏「制作」组：课程库、**用 AI 创建大纲**（`/author/syllabus/new`）两个常规入口 + 「内部诊断」组（新建课程向导 `/author/courses/new`、发布记录 `/author/revisions`）。移除占位 `<span>AI 任务（Slice 5）</span>`。地图编辑器不进主导航——由库内旧 authored 行的「编辑地图」链接（内部诊断）与直接 URL 访问。
- AuthoringCoursesPage 顶部主 CTA 改为「用 AI 创建大纲」→ `/author/syllabus/new`；新增「AI 课程」区（`SyllabusClient.listAiCourses()` 行 + 状态文本 + 「打开大纲」→ `/author/syllabus/:courseId`，空态与错误态独立、互不阻塞）；旧合并列表（legacy 只读 + authored 草稿/发布行）保留为「其他课程」区。原「新建课程」按钮删除。
- 既有文件**不删除不重构**：`CreateCourseWizardPage` / `CourseMapEditorPage` 保持现状（§12#7-8「文件保留」）。

**Files:**
- Modify: `apps/learning-studio/src/web/pages/AuthoringCoursesPage.tsx`（整体替换）
- Modify: `apps/learning-studio/src/web/app/App.tsx`（侧栏导航）
- Modify: `apps/learning-studio/tests/web/App.test.tsx`（mock 补 syllabus 路由 + 工作区断言更新）
- Modify: `apps/learning-studio/tests/web/authoring-library.test.tsx`（整体替换：AI 行 / 空态 / 错误隔离）

- [ ] **Step 1: 更新失败测试**

**1a. `tests/web/App.test.tsx` 两处编辑。**

编辑一（`createFetchMock` 内、`/api/authoring/courses` 分支后追加）：

```ts
    if (url === "/api/authoring/syllabus/courses" && method === "GET") {
      return jsonResponse({ courses: [] });
    }
```

编辑二（"switches to the 制作 workspace…" 用例，替换原「新建课程」按钮断言）：

```tsx
    const aiLinks = screen.getAllByRole("link", { name: "用 AI 创建大纲" });
    expect(aiLinks.length).toBeGreaterThan(0); // 侧栏 + 库页主 CTA
    for (const link of aiLinks) {
      expect(link).toHaveAttribute("href", "/author/syllabus/new");
    }
    expect(screen.getByText(/还没有 AI 课程/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "新建课程向导" })).toHaveAttribute("href", "/author/courses/new");
```

**1b. 整体替换 `tests/web/authoring-library.test.tsx`：**

```tsx
// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../../src/web/app/App.js";
import type { AuthoringCourseSummary } from "../../src/shared/api-contracts.js";
import type { AiCourseSummaryRow } from "../../src/shared/syllabus-contracts.js";

const ROWS: AuthoringCourseSummary[] = [
  { id: "legacy-course", title: "旧课程", kind: "legacy", legacy: { importWarningCount: 2 }, hasUnpublishedChanges: false },
  { id: "my-course", title: "示例课程", kind: "authored", draft: { draftRevision: 8, updatedAt: "2026-09-02T00:00:00.000Z" }, published: { revisionId: "rev-3", publishedAt: "2026-09-02T00:00:00.000Z" }, hasUnpublishedChanges: true }
];

const AI_ROWS: AiCourseSummaryRow[] = [
  { courseId: "c-ai1", title: "日语五十音入门", state: "draft", currentSyllabusRevisionId: null, draftRevision: 2, updatedAt: "2026-09-02T00:00:00.000Z" },
  { courseId: "c-ai2", title: "区块链导论", state: "activated", currentSyllabusRevisionId: "syl-xyz", draftRevision: null, updatedAt: "2026-09-02T01:00:00.000Z" }
];

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

function fetchMockFor(options: { ai?: AiCourseSummaryRow[]; aiFail?: boolean } = {}): ReturnType<typeof vi.fn> {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url === "/api/authoring/courses") return json({ courses: ROWS });
    if (url === "/api/authoring/syllabus/courses") {
      if (options.aiFail) return json({ code: "INTERNAL" }, 500);
      return json({ courses: options.ai ?? [] });
    }
    return json({ code: "NOT_FOUND" }, 404);
  });
}

async function openAuthoring(fetchMock: ReturnType<typeof vi.fn>): Promise<void> {
  vi.stubGlobal("fetch", fetchMock);
  render(<App />);
  await userEvent.setup().click(await screen.findByRole("link", { name: "制作" }));
}

describe("authoring course library（AI 课程 + 其他课程）", () => {
  afterEach(() => {
    window.history.replaceState({}, "", "/");
    cleanup();
    vi.unstubAllGlobals();
  });

  it("AI 区空态 + 旧合并列表共存，主 CTA 指向 NL 页", async () => {
    await openAuthoring(fetchMockFor());

    await waitFor(() => {
      expect(screen.getByText("示例课程")).toBeInTheDocument();
    });
    expect(screen.getByText(/已发布 rev-3 · 存在未发布草稿 draftRevision 8/)).toBeInTheDocument();
    expect(screen.getByText(/旧课程 · 2 条导入提醒/)).toBeInTheDocument();
    expect(screen.getByText(/还没有 AI 课程/)).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: "用 AI 创建大纲" })[0]).toHaveAttribute("href", "/author/syllabus/new");
    // 旧向导不再作为常规入口按钮出现
    expect(screen.queryByRole("link", { name: "新建课程" })).not.toBeInTheDocument();
    // 无假进度/统计。
    expect(screen.queryByText(/连续|学习进度|统计/)).not.toBeInTheDocument();
  });

  it("AI 课程行：状态文本 + 打开大纲链接", async () => {
    await openAuthoring(fetchMockFor({ ai: AI_ROWS }));

    expect(await screen.findByText("日语五十音入门")).toBeInTheDocument();
    expect(screen.getByText(/草稿 · draftRevision 2/)).toBeInTheDocument();
    expect(screen.getByText("区块链导论")).toBeInTheDocument();
    expect(screen.getByText(/已激活/)).toBeInTheDocument();
    expect(screen.queryByText(/还没有 AI 课程/)).not.toBeInTheDocument();

    const openLinks = screen.getAllByRole("link", { name: "打开大纲" });
    const hrefs = openLinks.map((link) => link.getAttribute("href"));
    expect(hrefs).toContain("/author/syllabus/c-ai1");
    expect(hrefs).toContain("/author/syllabus/c-ai2");
  });

  it("AI 区加载失败不阻塞旧合并列表", async () => {
    await openAuthoring(fetchMockFor({ aiFail: true }));

    expect(await screen.findByText(/AI 课程加载失败/)).toBeInTheDocument();
    expect(screen.getByText("示例课程")).toBeInTheDocument();
    expect(screen.getByText(/旧课程 · 2 条导入提醒/)).toBeInTheDocument();
  });
});
```

- [ ] **Step 2: 运行确认失败**

Run: `pnpm exec vitest run tests/web/App.test.tsx tests/web/authoring-library.test.tsx`
Expected: FAIL（库页仍无 AI 区、「用 AI 创建大纲」链接缺失、`新建课程` 断言仍在）。

- [ ] **Step 3: 最小实现**

**3a. 整体替换 `src/web/pages/AuthoringCoursesPage.tsx`：**

```tsx
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { createAuthoringClient, type AuthoringClient } from "../api/authoring-client.js";
import { createSyllabusClient, type SyllabusClient } from "../api/syllabus-client.js";
import type { AuthoringCourseSummary } from "../../shared/api-contracts.js";
import type { AiCourseSummaryRow } from "../../shared/syllabus-contracts.js";

type LibraryState =
  | { phase: "loading" }
  | { phase: "error"; message: string }
  | { phase: "done"; courses: AuthoringCourseSummary[] };

type AiState =
  | { phase: "loading" }
  | { phase: "error"; message: string }
  | { phase: "done"; rows: AiCourseSummaryRow[] };

function formatTime(iso: string): string {
  return new Date(iso).toLocaleString("zh-CN");
}

function aiStatusText(row: AiCourseSummaryRow): string {
  if (row.state === "activated") {
    return `已激活 · ${row.updatedAt ? `激活于 ${formatTime(row.updatedAt)}` : "激活记录缺失"}`;
  }
  return `草稿 · draftRevision ${row.draftRevision ?? 0}`;
}

function statusText(course: AuthoringCourseSummary): string {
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
}

/** 制作库 = 大纲管理壳（spec §12#12）：AI 课程 + 旧课程/既有制作课程合并列表。 */
export function AuthoringCoursesPage({ client: clientProp, syllabusClient: syllabusProp }: { client?: AuthoringClient; syllabusClient?: SyllabusClient }) {
  const [client] = useState<AuthoringClient>(() => clientProp ?? createAuthoringClient());
  const [syllabus] = useState<SyllabusClient>(() => syllabusProp ?? createSyllabusClient());
  const [state, setState] = useState<LibraryState>({ phase: "loading" });
  const [aiState, setAiState] = useState<AiState>({ phase: "loading" });

  const load = useCallback(async () => {
    setState({ phase: "loading" });
    try {
      const courses = await client.listCourses();
      setState({ phase: "done", courses });
    } catch (error) {
      setState({ phase: "error", message: error instanceof Error ? error.message : "未知错误" });
    }
  }, [client]);

  const loadAi = useCallback(async () => {
    setAiState({ phase: "loading" });
    try {
      const rows = await syllabus.listAiCourses();
      setAiState({ phase: "done", rows });
    } catch (error) {
      setAiState({ phase: "error", message: error instanceof Error ? error.message : "未知错误" });
    }
  }, [syllabus]);

  useEffect(() => {
    void load();
    void loadAi();
  }, [load, loadAi]);

  return (
    <section>
      <h1>课程库</h1>
      <p className="page-meta">用自然语言让 AI 生成课程大纲；旧课程只读保留。普通用户新建入口：用 AI 创建大纲。</p>
      <p>
        <Link className="button" to="/author/syllabus/new">用 AI 创建大纲</Link>
      </p>

      <h2>AI 课程</h2>
      {aiState.phase === "error" && (
        <div className="error-panel" role="alert">
          <span>AI 课程加载失败：{aiState.message}</span>
          <button type="button" className="button secondary" onClick={() => void loadAi()}>重试</button>
        </div>
      )}
      {aiState.phase === "loading" && <p role="status">正在加载 AI 课程…</p>}
      {aiState.phase === "done" && aiState.rows.length === 0 && (
        <p className="muted">还没有 AI 课程。用一句话描述想学的内容，AI 帮你生成大纲并规划学习路线。</p>
      )}
      {aiState.phase === "done" && aiState.rows.length > 0 && (
        <ul className="author-course-list">
          {aiState.rows.map((row) => (
            <li key={row.courseId} className="author-course-row">
              <div className="author-course-main">
                <span className="course-title">{row.title}</span>
                <span className="course-id">{row.courseId}</span>
              </div>
              <p className="author-course-status">{aiStatusText(row)}</p>
              <p className="author-course-actions">
                <Link to={`/author/syllabus/${row.courseId}`}>打开大纲</Link>
              </p>
            </li>
          ))}
        </ul>
      )}

      <h2>其他课程（旧课程与既有制作课程）</h2>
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

**3b. 修改 `src/web/app/App.tsx` 侧栏「制作」组**（替换现有第 34–37 行：`制作` 组的两条 NavLink 与占位 `<span>`）：

```tsx
            <p className="side-nav-group">制作</p>
            <NavLink to="/author/courses">课程库</NavLink>
            <NavLink to="/author/syllabus/new">用 AI 创建大纲</NavLink>
            <p className="side-nav-group">内部诊断</p>
            <NavLink to="/author/courses/new">新建课程向导</NavLink>
            <NavLink to="/author/revisions">发布记录</NavLink>
```

- [ ] **Step 4: 运行测试确认通过**

Run: `pnpm exec vitest run tests/web`
Expected: PASS（App / authoring-library 更新用例 + AI 区三态 + 既有 web 全绿）。

- [ ] **Step 5: typecheck**

Run: `pnpm typecheck`
Expected: PASS。

- [ ] **Step 6: 提交**

```bash
git add apps/learning-studio/src/web/pages/AuthoringCoursesPage.tsx \
        apps/learning-studio/src/web/app/App.tsx \
        apps/learning-studio/tests/web/App.test.tsx \
        apps/learning-studio/tests/web/authoring-library.test.tsx
git commit -m "feat(syllabus): AI course section on library, re-nav wizard to diagnostics"
```

Co-Authored-By: Claude <noreply@anthropic.com>

- [ ] **【UI 暂停点 #C】** 提交后**暂停执行**。向用户报告：改动文件路径、commit SHA、自查结果。**等待界面审阅批准后再进入 Task S-11**（端到端 acceptance）；Task 19–23 保持暂停。

**Self-review checklist（提交前）**：侧栏两个常规入口（课程库 / 用 AI 创建大纲）+ 内部诊断组（新建课程向导 / 发布记录），占位 `<span>AI 任务（Slice 5）</span>` 已删；地图编辑器不进导航，靠库内 authored 行「编辑地图」与直接 URL（§12#8「仅内部诊断」）；AI 区与旧列表各自 loading/error/done 互不阻塞（空态不报错）；`listAiCourses` 解包 `{ courses }` 与 S-6 路由一致；主 CTA 与 NL 页 `/author/syllabus/new` 同 URL；wizard/map/revisions 页面文件未动（冻结保留）。

## Task S-11: 端到端验收（acceptance/slice-sa.test.ts）

**Files:**
- Create: `apps/learning-studio/tests/acceptance/slice-sa.test.ts`

本任务在 S-1..S-10 全部提交之后执行，是一个**纯验收门**：没有新实现代码，只有一条真实服务器接线（`buildServer({ catalog, runtimeRoot })` + `app.inject()`，与 `tests/acceptance/slice-1.test.ts` 同款）把 S-A 主链整链跑通，并断言磁盘布局、事件落盘与重启持久性。`tests/acceptance` 不在 `pnpm typecheck` 覆盖内（与 `tests/authoring` 同约定），Vitest 运行即其类型门。

断言只依赖**服务端不变式与结构**，不锁 Fake 的合成内容细节：feedback 并入 description（S-4 fineTune 服务语义）、userBrief 存根（S-4/S-5 存储语义）、courseId/syl-id 正则、幂等重放与乐观令牌冲突、磁盘文件与 completed 事件。这样未来换真实生成器（S-B AIGateway）不必改本验收。

- [ ] **Step 1: 写验收测试**

新建 `tests/acceptance/slice-sa.test.ts`（全文）：

```ts
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { buildServer } from "../../src/server/app.js";
import { FileCourseCatalog } from "../../src/modules/catalog/file-course-catalog.js";

const tempRoots: string[] = [];

afterAll(async () => {
  await Promise.all(tempRoots.map((root) => rm(root, { recursive: true, force: true })));
});

async function makeTempDir(prefix: string): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), prefix));
  tempRoots.push(root);
  return root;
}

/** 真实接线：空 data 目录的 FileCourseCatalog（acceptance 不碰旧课程）+ 独立 runtimeRoot。 */
async function makeApp() {
  const dataRoot = await makeTempDir("learning-studio-sa-data-");
  const runtimeRoot = await makeTempDir("learning-studio-sa-runtime-");
  const app = await buildServer({ catalog: new FileCourseCatalog(dataRoot), runtimeRoot });
  return { app, dataRoot, runtimeRoot };
}

async function generate(
  app: Awaited<ReturnType<typeof makeApp>>["app"],
  key: string,
  userBrief = "我想学日语五十音和自我介绍"
) {
  return app.inject({
    method: "POST",
    url: "/api/authoring/syllabus/generate",
    headers: { "idempotency-key": key },
    payload: { userBrief }
  });
}

describe("S-A end-to-end acceptance", () => {
  it("全主链：生成→审阅→微调→激活→磁盘布局 + completed 事件", async () => {
    const { app, runtimeRoot } = await makeApp();
    const BRIEF = "我想学日语五十音和自我介绍";

    // 1) generate：201；courseId 由 key 确定性派生（c + 16 hex，S-1 ids.ts）
    const gen = await generate(app, "g1", BRIEF);
    expect(gen.statusCode).toBe(201);
    const created = gen.json();
    expect(created.courseId).toMatch(/^c[0-9a-f]{16}$/);
    expect(created.draft.draftRevision).toBe(0);
    expect(created.draft.userBrief).toBe(BRIEF);
    const courseId = created.courseId as string;
    const courseDir = join(runtimeRoot, "syllabus", courseId);

    // 2) overview：draft 在、current 空、未锁定、乐观令牌 null（品牌新课程）
    const overview0 = await app.inject({ method: "GET", url: `/api/authoring/courses/${courseId}/syllabus` });
    expect(overview0.statusCode).toBe(200);
    expect(overview0.json()).toMatchObject({
      courseId,
      kind: "new",
      locked: false,
      hasSnapshots: false,
      expectedCurrentSyllabusRevisionId: null,
      current: null
    });
    expect(overview0.json().draft.draftRevision).toBe(0);

    // 3) 幂等：同 key 同 brief 重放返回既有结果；同 key 异 brief → 409 IDEMPOTENCY_KEY_REUSED
    const replay = await generate(app, "g1", BRIEF);
    expect(replay.statusCode).toBe(201);
    expect(replay.json()).toEqual(created);
    const mismatched = await generate(app, "g1", "我想学英语");
    expect(mismatched.statusCode).toBe(409);
    expect(mismatched.json().code).toBe("IDEMPOTENCY_KEY_REUSED");

    // 4) NL 微调：expectedDraftRevision 0 → draftRevision 1、反馈并入 description
    const tuned = await app.inject({
      method: "PUT",
      url: `/api/authoring/courses/${courseId}/syllabus`,
      payload: { feedback: "请多安排口语练习与复习环节", expectedDraftRevision: 0 }
    });
    expect(tuned.statusCode).toBe(200);
    expect(tuned.json().draft.draftRevision).toBe(1);
    expect(tuned.json().draft.description).toContain("请多安排口语练习与复习环节");

    // 过期 draft 令牌再微调 → 409 DRAFT_STALE
    const staleTune = await app.inject({
      method: "PUT",
      url: `/api/authoring/courses/${courseId}/syllabus`,
      payload: { feedback: "再来一轮", expectedDraftRevision: 0 }
    });
    expect(staleTune.statusCode).toBe(409);
    expect(staleTune.json().code).toBe("DRAFT_STALE");

    // 5) 激活：draft 删除、current 生效（rev 1）；返回 overview 的 current 带稳定 syl id
    const act = await app.inject({
      method: "POST",
      url: `/api/authoring/courses/${courseId}/syllabus/activate`,
      headers: { "idempotency-key": "a1" },
      payload: { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 1 }
    });
    expect(act.statusCode).toBe(200);
    const activated = act.json().overview;
    expect(activated.draft).toBeNull();
    expect(activated.current.revisionNumber).toBe(1);
    expect(activated.current.baseSyllabusRevisionId).toBeNull();
    expect(activated.current.syllabusRevisionId).toMatch(/^syl-[0-9a-f]{16}$/);
    const sylId = activated.current.syllabusRevisionId as string;
    expect(activated.expectedCurrentSyllabusRevisionId).toBe(sylId);

    // 6) 同 key 激活幂等重放 → 200、current 不变、不新增 rev 包
    const actReplay = await app.inject({
      method: "POST",
      url: `/api/authoring/courses/${courseId}/syllabus/activate`,
      headers: { "idempotency-key": "a1" },
      payload: { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 1 }
    });
    expect(actReplay.statusCode).toBe(200);
    expect(actReplay.json().overview.current.revisionNumber).toBe(1);

    // 7) 过期乐观令牌再激活（新 key、旧令牌 null）→ 409 SYLLABUS_CHANGED
    const staleAct = await app.inject({
      method: "POST",
      url: `/api/authoring/courses/${courseId}/syllabus/activate`,
      headers: { "idempotency-key": "a2" },
      payload: { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 1 }
    });
    expect(staleAct.statusCode).toBe(409);
    expect(staleAct.json().code).toBe("SYLLABUS_CHANGED");

    // 8) 磁盘布局（syllabus/<courseId>/，S-2 布局）：激活即弃 draft；course/current/rev-1 就位
    await expect(readFile(join(courseDir, "draft.json"))).rejects.toThrow();
    const courseJson = JSON.parse(await readFile(join(courseDir, "course.json"), "utf8")) as {
      courseId: string;
      kind: string;
      currentSyllabusRevisionId: string;
    };
    expect(courseJson).toMatchObject({ courseId, kind: "new", currentSyllabusRevisionId: sylId });
    const pointer = JSON.parse(await readFile(join(courseDir, "current.json"), "utf8")) as {
      syllabusRevisionId: string;
      revisionNumber: number;
      activation: { key: string };
    };
    expect(pointer).toMatchObject({ syllabusRevisionId: sylId, revisionNumber: 1 });
    expect(pointer.activation.key).toBe("a1");
    const revDirs = (await readdir(courseDir)).filter((name) => name.startsWith("rev-"));
    expect(revDirs).toEqual(["rev-1"]);
    const manifest = JSON.parse(await readFile(join(courseDir, "rev-1", "manifest.json"), "utf8")) as {
      revisionId: string;
      syllabusRevisionId: string;
      revisionNumber: number;
      courseId: string;
      baseSyllabusRevisionId: string | null;
      contentSha256: string;
    };
    expect(manifest).toMatchObject({
      schemaVersion: 1,
      revisionId: "rev-1",
      syllabusRevisionId: sylId,
      revisionNumber: 1,
      courseId,
      baseSyllabusRevisionId: null
    });
    expect(manifest.contentSha256).toMatch(/^[0-9a-f]{64}$/);
    const content = JSON.parse(await readFile(join(courseDir, "rev-1", "content.json"), "utf8")) as {
      userBrief: string;
      versionBlueprints: unknown[];
    };
    expect(content.userBrief).toBe(BRIEF);
    expect(content.versionBlueprints.length).toBeGreaterThan(0);

    // 9) 制作库行：draft → activated
    const lib = await app.inject({ method: "GET", url: "/api/authoring/syllabus/courses" });
    expect(lib.statusCode).toBe(200);
    expect(lib.json().courses).toHaveLength(1);
    expect(lib.json().courses[0]).toMatchObject({ courseId, state: "activated", draftRevision: null });

    // 10) 事件落盘：shared EventLog（authoring/events.jsonl）含 completed syllabus-activate
    const events = await readFile(join(runtimeRoot, "authoring", "events.jsonl"), "utf8");
    expect(events).toContain('"action":"syllabus-activate"');
    expect(events).toContain('"phase":"completed"');
    expect(events).toContain(courseId);

    await app.close();
  });

  it("重启持久性：同 runtimeRoot 冷启动后 current 仍在、无再生、无 rev-2", async () => {
    const { app, dataRoot, runtimeRoot } = await makeApp();
    const BRIEF = "我想学指数基金定投入门";
    const gen = await generate(app, "g1", BRIEF);
    const courseId = gen.json().courseId as string;
    const courseDir = join(runtimeRoot, "syllabus", courseId);

    const act = await app.inject({
      method: "POST",
      url: `/api/authoring/courses/${courseId}/syllabus/activate`,
      headers: { "idempotency-key": "a1" },
      payload: { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 0 }
    });
    expect(act.statusCode).toBe(200);
    expect((await readdir(courseDir)).filter((name) => name.startsWith("rev-"))).toEqual(["rev-1"]);
    await app.close();

    // 冷启动：同一 runtimeRoot 重建；两个 startupRecovery 对账 no-op，不得重放/再生
    const restarted = await buildServer({ catalog: new FileCourseCatalog(dataRoot), runtimeRoot });
    const overview = await restarted.inject({ method: "GET", url: `/api/authoring/courses/${courseId}/syllabus` });
    expect(overview.statusCode).toBe(200);
    expect(overview.json().draft).toBeNull();
    expect(overview.json().current.revisionNumber).toBe(1);
    expect((await readdir(courseDir)).filter((name) => name.startsWith("rev-"))).toEqual(["rev-1"]);
    const lib = await restarted.inject({ method: "GET", url: "/api/authoring/syllabus/courses" });
    expect(lib.json().courses).toHaveLength(1);
    expect(lib.json().courses[0]).toMatchObject({ courseId, state: "activated" });
    await restarted.close();
  });
});
```

- [ ] **Step 2: 运行验收确认**

Run: `pnpm exec vitest run tests/acceptance/slice-sa.test.ts`
Expected: PASS（S-1..S-10 已实现，本文件是纯验收门）。若 FAIL，是跨任务回归（不绕过，先修复对应任务）。

- [ ] **Step 3: 全量回归**

Run: `pnpm exec vitest run tests/acceptance tests/syllabus tests/web tests/authoring tests/server`
Expected: PASS（全绿，acceptance 两例也覆盖在 `tests/web` 之外新增的整条 HTTP 链）。

- [ ] **Step 4: typecheck**

Run: `pnpm typecheck`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add apps/learning-studio/tests/acceptance/slice-sa.test.ts
git commit -m "test(syllabus): end-to-end acceptance for S-A mainline"
```

Co-Authored-By: Claude <noreply@anthropic.com>

**Self-review checklist（提交前）**：HTTP header 用小写 `"idempotency-key"`（fastify 归一化后 S-6 已锁定）；端点/信封形状与 S-6 路由完全一致（generate 201 `{courseId, draft}`、PUT 返回 overview、activate `{courseId, overview}`、GET 返回 overview、库 `{courses}`）；断言不锁 Fake 合成内容，只锁服务不变式（feedback 并入、userBrief 存根）与结构正则；courseId 用 16 hex（与 S-1/S-4/S-6 修正后一致），syl-id 用 `syl-`+16 hex，manifest.contentSha256 用 64 hex；磁盘断言只查 `syllabus/<courseId>/` 且 rev 目录只准 rev-1（不碰 `versions/`——versionsRoot 只是快照探针，S-A 无内容时为空）。

**S-A 计划完成说明**：本任务是 S-A writing-plans 的最后一个任务。完成后 S-A 大纲闭环全部落地（NL 大纲页为唯一常规新建入口）；**不开始任何 S-B 内容生成**。向用户报告后等待下一步切片指令；Task 19–23 保持暂停。




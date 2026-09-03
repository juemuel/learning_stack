# Learning Studio S-A: 大纲闭环（NL 大纲生成 → 审阅 → 微调 → 激活 → 课程大纲页）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the S-A vertical of the AI-first Version Runtime — the NL 大纲页 as the only normal new-course entry (natural-language brief → **真实 AI** whole-syllabus draft → blueprint-route review → NL micro-tune → optimistic activation of a `SyllabusRevision` with a crash closure), ending in a course outline page that shows the `VersionBlueprint` route. No Version content is generated in S-A.

**Architecture:** A new `modules/syllabus/` layer (sibling to the frozen `modules/authoring/`) owns `.learning-studio/syllabus/<courseId>/` — a `course.json` container record, a `draft.json` working copy, a `current.json` pointer, and immutable `rev-N` packages written via the `.activating-<eventId>/` temp-dir → verify → **atomic rename** pattern. Outline generation goes through a **real, configurable AI adapter**: `modules/ai/AIGateway`（`HttpAIGateway`，OpenAI 兼容 chat completions，SSRF 守卫）+ `AiOutlineGenerator`（输出过 `outlineDraftSchema` 校验）；未配置 provider → `503 AI_UNAVAILABLE`，**绝不静默回落固定模板**；`FakeOutlineGenerator` 仅用于测试与显式开发模式（`OUTLINE_GENERATOR=fake`）。It reuses the existing Slice-4 primitives: `CourseLock`（shared instance，syllabus activate 与未来 S-B 生成提交同锁串行）、`EventLog`（加宽 `syllabus-activate`）、`atomicWriteJson`/`sha256Hex`。The wizard / map editor / revisions pages leave the normal nav **and** the normal library entirely（仅直接 URL 可达，§12#7-8）。

**Tech Stack:** Node.js 24.9, pnpm 11.7, TypeScript (NodeNext), Fastify 5, Zod 4, React 19, React Router 7, Vite, Vitest, Testing Library.

**Spec:** `docs/superpowers/specs/2026-09-03-learning-studio-ai-first-version-runtime-design.md`（批准基线 52fefc19；本计划只实现 §16 S-A 范围）

> **前置门（2026-09-03）**：AI-first spec 设计审批通过（基线 52fefc19，状态标记 2385a55f）。本计划据此分阶段实施 S-A。旧计划 Task 19–23 **维持暂停**，不得恢复旧制作/发布主线；旧计划 Task 1–18 保留/冻结/复用判定以 spec §12 为准，本计划不修改其中冻结组件的行为语义。
>
> **修订记录（2026-09-03 v2，回应 31d36de3 计划评审）**：① S-A 接入真实可配置的大纲 AI（Task S-3 AIGateway + S-4 AiOutlineGenerator；Fake 仅测试/显式开发模式；未配置 → `AI_UNAVAILABLE`，BLOCKER 1）。② 旧制作入口从普通侧栏与课程库**完全移除**，仅直接 URL 可达（Task S-13，BLOCKER 2）。③ rev-N 包改为 `.activating-<eventId>/` 写整包 → 校验 → 原子 rename；sha256 针对实际写入字节（Task S-2，BLOCKER 3）。④ activate 对账扩为全字段身份核对（key/requestHash/target/courseId/revisionId/revisionNumber），收尾（删 draft / 更新 course / completed）全部成功才闭合，失败保持 started（Task S-6/S-7，BLOCKER 4）。⑤ 修复 S-2 `createCourse` ENOENT 与 S-5 测试 `import type` 运行时缺失（BLOCKER 5）。⑥ 微调 PUT 恢复 Idempotency-Key：同键同体重放、同键异体 409（S-5/S-8/S-9/S-11）。⑦ 新增并发测试（S-6）与真实崩溃窗口冷启动恢复验收（S-14）。⑧ 全部任务补 Interfaces/Consumes/Produces；原 S-5 拆为 S-6（激活）/S-7（恢复），原 S-9 拆为 S-11（草稿审阅）/S-12（激活路线页）。⑨ `hasAnySnapshot` 只识别完整已提交的 snapshot manifest（S-2）。

## S-A 范围（spec §16 S-A 一行）

> S-A 大纲闭环：NL 大纲生成（**真实 AI，spec §5.1 NL → AIGateway → 大纲草案**）→ 草案审阅 → NL 微调 → 激活 SyllabusRevision（乐观令牌 + 快照锁定语义，**激活在课程级锁内原子完成** + activate 崩溃闭环 §5.6/§5.7）→ 课程大纲页（VersionBlueprint 路线）。**NL 大纲页是普通用户唯一的新建课程入口**；向导/地图编辑器/发布记录退出主导航与课程库操作，仅保留直接 URL 访问（§12#7-8）。

S-A **不做**（明确不实现，留给后续切片）：S-B Version 生成（Job/attempt/快照、AIGateway 的生成侧接线）、S-C 学习播放、S-D 复习、S-E legacy adapter 内容改造、S-F 学科布局验收、学习端目录列出 kind:"new" 课程（Registry 新课程行，S-C 接入）。

## Global Constraints

- Application code lives under `apps/learning-studio/`; run pnpm commands from that directory.
- `data/` is read-only: **never** stage with `git add --all`, **never** modify anything under `data/`.
- Approved spec (`2026-09-03-learning-studio-ai-first-version-runtime-design.md`) is a read-only reference; do not edit it during implementation.
- Runtime artifacts live under `.learning-studio/`（`syllabus/`、`authoring/`、`versions/`、`quarantine/`…）。
- One commit per task, strictly after the task's tests pass. Commit only the files the task touched. No `git add --all`.
- Frontend never reads the filesystem; all course access crosses HTTP APIs.
- Keep the modular-monolith shape; no separate packages.
- `pnpm typecheck` covers `src/web` + `src/shared` + `tests/web`（tsconfig.json）and `src/server` + `src/modules` + `src/shared`（tsconfig.server.json）。Tests under `tests/syllabus`、`tests/ai`、`tests/acceptance` are **not** typechecked by that script — Vitest's own run is their type gate (same convention as `tests/authoring`).
- **单测/验收不触网**：AIGateway 的网络行为用注入的 `fetchImpl`/`lookupHost` stub 与 `FakeOutlineGenerator` 测试；真实 provider 调用只发生在配置了 `AI_GATEWAY_*` 的运行态。
- **服务端外呼安全（Mimosa 约束）**：服务端发起的 URL 请求仅允许 http/https；发请求前校验 host，拒绝 localhost、环回、私有和保留地址（Task S-3 `assertPublicEndpoint`）。
- 冻结语义：不修改 `CourseDraft/ModuleDraft/LessonDraft`、三步向导、地图编辑器、旧发布/挂载流程的行为。`modules/authoring` 内只允许改 `event-log.ts`（`RuntimeAction` 加宽 + 透传 `targetSyllabusRevisionId`）；`authoring-service.ts` 的 `reconcileOne` 是 `if (action === …)` 链，对 `syllabus-activate` 天然落空为 no-op，**无需改动**；`errors.ts` 不需改。
- 本计划对 spec 已留白处的展开（数据字段/目录名/端点形状/AI 网关形态/确定性开发生成器）见下「架构决定」，实施时不得再发明超出下列约定的新决策。

## 架构决定（spec 留白处的展开，v2 修订后）

1. **大纲草稿（draft）按 course 持久化，激活即弃。** `generate`（无 courseId）创建 course 容器（course.json）并写出第一版 draft（draftRevision 0），返回 courseId+draft；此后一切操作 course 绑定。`draft.json` 存在 = 有未激活的微调；`activate` 成功后删除 draft（工作副本 = 当前激活修订）。这与 §12#3「DraftStore 原子目录 + draftRevision 乐观锁复用」、§14.2「syllabus/<courseId>/{current.json, rev-N/}」布局一致（`course.json` 与 `draft.json` 是本计划对 §14.2 布局的最小展开）。
2. **Course 记录 = `course.json`**（courseId/title/kind:"new"/currentSyllabusRevisionId/createdAt）。`activeVersionBlueprintIds` 只读派生自当前 rev 包内容，不落盘。S-A 阶段新课程只出现在制作端课程库（新「AI 课程」小节）；学习端目录列出留 S-C。
3. **激活的乐观令牌** = `expectedCurrentSyllabusRevisionId`（服务端从 `current.json` 计算；品牌新课程 = null）。不一致 → `409 SYLLABUS_CHANGED`（spec §5.6）。快照锁定：激活时锁内检查 `versions/<courseId>` 是否已有**已提交快照** → `409 SYLLABUS_LOCKED`（S-A 无生成，用注入/手工构造 snapshot manifest 测试）。draft 编辑用 `expectedDraftRevision` → `409 DRAFT_STALE`（沿用旧 draftRevision 乐观锁语义）。
4. **rev-N 包 = manifest.json + content.json，`.activating-<eventId>/` 临时目录 → 校验 → 原子 rename**（与 §12#4 PublishedStore 的 `.publishing-*` 模式同构，spec §5.7「指针绝不指向不存在包」）。`syllabusRevisionId` = `syl-` + 小写 hex（不透明、稳定、路径安全，§4.5 同款属性）；`rev-N` 是包目录名。`content.json` 保存 SyllabusRevisionContent（description/userBrief/teachingNorms/versionBlueprints，spec §4.4 无 title → title 属 course.json）。`manifest.json` 与 `current.json` **都记录同一组 activation identity**（eventId/key/requestHash/targetSyllabusRevisionId，spec §5.7），manifest 另有 content.json 的 **contentSha256（对实际写入字节计算）** 与 schemaVersion/revisionNumber/baseSyllabusRevisionId/activatedAt。
5. **激活 = 事件化 durable mutation，共享同一 EventLog**（`authoring/events.jsonl`，spec §14.2「syllabus activate、generation 共用」）。事件类型扩展：`RuntimeAction = AuthoringAction | "syllabus-activate"`；`IdempotencyEvent` 增可选 `targetSyllabusRevisionId`。事件倒序写入事件日志；`SyllabusService` 只对账 `syllabus-activate`。**每条激活/生成操作客户端用全新 Idempotency-Key（uuid）**，与旧 authoring 同一约定。
6. **激活崩溃闭环判定（spec §5.7 / §15）**，启动对账 `reconcileActivate(event)`：
   - `current.json` 指向 target 且 activation identity（eventId/key/requestHash/target）与 started 事件全同、rev-N 包完整（manifest 身份**全字段**匹配：eventId/key/requestHash/target/courseId/revisionId/revisionNumber，且 content.json **实际字节** sha256 与 manifest 一致）→ 依次执行收尾修复（删 draft → 更新 course.currentSyllabusRevisionId）并补写 `completed`；**收尾任一步失败即抛出、事件保持 started**（不吞错、不先写 completed），下次启动/重试继续；返回原激活结果（幂等，不报 5xx）；
   - `current.json` 指向别处（旧修订仍有效）且存在孤儿 rev 包 → 该包移入 `quarantine/`、事件写 `aborted`（durable mutation 未完成，原大纲保持有效）；
   - 身份不匹配/完整性失败 → 保持 `started`（不补 completed、不重复激活），交运维按事件日志裁决（spec §15 反例测试）。
7. **大纲 AI = 真实、可配置的 provider（v2 修订，spec §5.1）**。seam `OutlineGenerator.generate(input): Promise<OutlineDraft>`；运行装配 `createOutlineGeneratorFromEnv`：`AI_GATEWAY_BASE_URL` + `AI_GATEWAY_MODEL`（可选 `AI_GATEWAY_API_KEY`/`AI_GATEWAY_TIMEOUT_MS`）已配置 → `AiOutlineGenerator(HttpAIGateway)`（OpenAI 兼容 `POST {baseUrl}/chat/completions`，系统提示词锁定 OutlineDraft JSON 结构；微调 = **整份大纲再生**：完整现行大纲 + 反馈进 prompt，保留稳定 blueprint id）；`OUTLINE_GENERATOR=fake` → `FakeOutlineGenerator`（**显式开发模式**，确定性、离线）；两者皆无 → `null`：服务层对 generate/fineTune 返回 **`503 AI_UNAVAILABLE`**，绝不静默回落模板。`FakeOutlineGenerator` 仅测试与显式开发模式可用（buildServer 的 `outlineGenerator` 注入 = 测试/开发的显式开关）。网关请求前过 SSRF 守卫（Global Constraints）。S-B 的 Version 生成复用同一 `modules/ai/AIGateway`。
8. **端点形状**（对齐 §14.3 骨架，差异注明）：
   - `POST /api/authoring/syllabus/generate`（无 courseId，必带 Idempotency-Key）→ 建 course + draft，返回 `{ courseId, draft }`。courseId 由 key 确定性派生（`c`+sha256 hex），重放同 key 返回既有 course+draft，不产生重复课程；
   - `PUT /api/authoring/courses/:courseId/syllabus`（微调，spec §14.3 **必带 Idempotency-Key**）→ 整份再生并写回 draft（draftRevision+1）；重放凭据 = draft 内嵌 `lastRequest { key, requestHash }`：**同键同体重放返回现状、同键异体 409 IDEMPOTENCY_KEY_REUSED**（覆盖「写入成功但 HTTP 响应丢失」的重试）；「结合完整大纲上下文」= 服务端以 draft.json（无 draft 则以当前激活修订）为 base 输入生成器；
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
│   │   ├── api-contracts.ts              # MODIFY：AuthoringErrorCode += COURSE_NOT_FOUND / SYLLABUS_CHANGED / SYLLABUS_LOCKED / AI_UNAVAILABLE
│   │   └── syllabus-contracts.ts         # NEW：canonical 大纲领域契约（§4/§5）+ FineTuneRequestStamp
│   ├── modules/
│   │   ├── ai/                           # NEW：AI 网关模块（S-A 大纲 + S-B 生成复用）
│   │   │   └── ai-gateway.ts             # NEW：AIGateway seam + HttpAIGateway + SSRF 守卫 + env 配置解析
│   │   ├── authoring/
│   │   │   └── event-log.ts              # MODIFY：StartedEventInput.action: RuntimeAction；透传 targetSyllabusRevisionId
│   │   └── syllabus/                     # NEW：S-A 大纲闭环
│   │       ├── ids.ts                    # NEW：courseId / syllabusRevisionId 生成
│   │       ├── syllabus-schema.ts        # NEW：zod（VersionBlueprint/TeachingNorms/draft/revision/manifest/指针/请求体）
│   │       ├── outline-generator.ts      # NEW：OutlineGenerator seam + FakeOutlineGenerator（仅测试/显式开发模式）
│   │       ├── ai-outline-generator.ts   # NEW：真实 provider 适配（AIGateway → OutlineDraft，输出过 Schema 校验）
│   │       ├── outline-provider.ts       # NEW：env → OutlineGenerator | null 装配（未配置 = null，绝不回落 Fake）
│   │       ├── syllabus-store.ts         # NEW：course/draft/pointer/rev-N 原子包/临时目录/快照探针/扫描/完整性
│   │       ├── syllabus-service.ts       # NEW：generate/fineTune(幂等)/activate(事件化)/overview/list/reconcile/startupRecovery
│   │       └── syllabus-routes.ts        # NEW：Fastify routes（复用 guard/idempotencyKey 模式；PUT 也必带 key）
│   ├── server/
│   │   └── app.ts                        # MODIFY：共享锁/事件接线 + outlineGenerator 注入口 + 双 recovery
│   └── web/
│       ├── api/syllabus-client.ts        # NEW：typed fetch client（fineTune 也带 Idempotency-Key）
│       ├── app/App.tsx                   # MODIFY：路由 + 侧栏（NL 大纲页为唯一常规入口；旧制作入口完全退出导航）
│       └── pages/
│           ├── NlSyllabusCreatePage.tsx  # NEW：NL 描述 → 生成 →（S-12 起）跳转审阅
│           ├── SyllabusCoursePage.tsx    # NEW：草稿审阅/微调（S-11）+ 激活/已激活路线页（S-12）
│           └── AuthoringCoursesPage.tsx  # MODIFY：新增「AI 课程」小节 + 主「用 AI 创建大纲」按钮；移除全部旧制作操作链接
└── tests/
    ├── ai/                               # NEW：AIGateway 单测（stub fetch/lookup，不触网）
    ├── syllabus/                         # NEW unit tests per module（schema/store/generator/service/activate+并发/recovery/routes）
    ├── authoring/                        # 保持绿（event-log 加宽回归）
    ├── server/                           # 保持绿
    ├── web/                              # MODIFY：App nav + 新页面 + 新 client 测试
    └── acceptance/slice-sa.test.ts       # NEW 全链验收（主链 + 重启持久 + 崩溃窗口冷启动恢复）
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

/** 最近一次微调请求的幂等凭据（同键同体重放判定，spec §14.3 PUT 带 Idempotency-Key）。服务端内部字段，不进 DTO。 */
export interface FineTuneRequestStamp {
  key: string;
  requestHash: string;
}

/** 持久化的大纲草稿（工作副本，courseId 作用域）。 */
export interface SyllabusDraft extends OutlineDraft {
  courseId: string;
  userBrief: string;
  draftRevision: number;
  updatedAt: string;
  /** 上一次成功写入的微调请求（键 + 体哈希）；用于「写入成功但响应丢失」的同键同体重放。 */
  lastRequest?: FineTuneRequestStamp;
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
  contentSha256: string;         // content.json 实际字节的 sha256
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
// ---- src/shared/api-contracts.ts — AuthoringErrorCode union 追加四个成员 ----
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
  | "SYLLABUS_LOCKED"       // 新：已有快照后换大纲被拒（spec §14.3）
  | "AI_UNAVAILABLE";       // 新：大纲 AI 未配置/不可达/输出非法（v2 修订）
```

## Task S-1: 大纲领域契约 + 事件日志加宽 + zod schema + id 助手

纯类型/校验/identity 层，S-A 后续任务都依赖这些精确名称。全部为新增/窄改，不触碰旧领域协议与冻结文件（`authoring-service.ts` 无需改动——`reconcileOne` 用 `if (action === …)` 链，遇到 `syllabus-activate` 自动落空为 no-op，正是我们需要的行为）。

**Files:**
- Create: `apps/learning-studio/src/shared/syllabus-contracts.ts`
- Modify: `apps/learning-studio/src/shared/authoring-contracts.ts`（仅 infra：`RuntimeAction` + `IdempotencyEvent` 加宽）
- Modify: `apps/learning-studio/src/shared/api-contracts.ts`（`AuthoringErrorCode` 加四个成员）
- Modify: `apps/learning-studio/src/modules/authoring/event-log.ts`（import + `StartedEventInput.action` 类型 + 可选字段）
- Create: `apps/learning-studio/src/modules/syllabus/ids.ts`
- Create: `apps/learning-studio/src/modules/syllabus/syllabus-schema.ts`
- Test: `apps/learning-studio/tests/syllabus/syllabus-schema.test.ts`

**Interfaces:** `syllabus-contracts.ts` 全部类型（含 `FineTuneRequestStamp`）；`RuntimeAction`；`AuthoringErrorCode` 四个新成员；schema 导出 `COURSE_ID_RE`/`SYLLABUS_REVISION_ID_RE` 与全部 zod schema；`courseIdFromKey`/`newCourseId`/`newSyllabusRevisionId`。
**Consumes:** 既有 `authoring-contracts.ts`、`api-contracts.ts`、`event-log.ts`；无前置 S-A 任务。
**Produces:** 后续所有任务引用的单一事实源（类型、错误码、schema、id 助手）。

- [ ] **Step 1: 写失败测试**

新建 `tests/syllabus/syllabus-schema.test.ts`（目录不存在则随文件创建）：

```ts
import { describe, expect, it } from "vitest";
import { courseIdFromKey, newCourseId, newSyllabusRevisionId } from "../../src/modules/syllabus/ids.js";
import {
  activateBodySchema,
  boundariesSchema,
  fineTuneBodySchema,
  fineTuneRequestStampSchema,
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

  it("syllabusDraftSchema 接受合法草稿并约束 draftRevision；lastRequest 可选且有约束", () => {
    const draft = { courseId: "cabc", title: "日语入门", ...content, draftRevision: 0, updatedAt: "2026-09-03T00:00:00.000Z" };
    const ok = syllabusDraftSchema.safeParse(draft);
    expect(ok.success).toBe(true);
    const bad = syllabusDraftSchema.safeParse({ ...draft, draftRevision: -1 });
    expect(bad.success).toBe(false);
    const noCourse = syllabusDraftSchema.safeParse({ ...draft, courseId: "bad:id" });
    expect(noCourse.success).toBe(false);

    const stamped = { ...draft, lastRequest: { key: "tune-key-1", requestHash: "1".repeat(64) } };
    expect(syllabusDraftSchema.safeParse(stamped).success).toBe(true);
    expect(syllabusDraftSchema.safeParse({ ...stamped, lastRequest: { key: "", requestHash: "1".repeat(64) } }).success).toBe(false);
    expect(syllabusDraftSchema.safeParse({ ...stamped, lastRequest: { key: "k", requestHash: 42 } }).success).toBe(false);
    expect(fineTuneRequestStampSchema.safeParse({ key: "k", requestHash: "h".repeat(64) }).success).toBe(true);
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
1. 在 `export type AuthoringAction = "create" | "publish" | "rollback";` 之后新增一行：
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
  | "SYLLABUS_LOCKED"
  | "AI_UNAVAILABLE";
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

/** 由 Idempotency-Key 确定性派生 courseId（同 key 重放返回同一课程；slug 字符集）。 */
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

/** 微调幂等凭据（架构决定 #8）：同键同体重放判定，仅存 draft.json，不进 DTO。 */
export const fineTuneRequestStampSchema = z.object({
  key: z.string().min(1).max(255),
  requestHash: z.string().min(1).max(128)
});

export const syllabusDraftSchema = outlineDraftSchema.extend({
  courseId: courseIdSchema,
  userBrief: z.string().min(1).max(4000),
  draftRevision: z.number().int().min(0),
  updatedAt: z.string().datetime(),
  lastRequest: fineTuneRequestStampSchema.optional()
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

**Self-review checklist（提交前）**：`RuntimeAction` 只在 infra 层；未触碰 CourseDraft 等旧领域协议名称；`reconcileOne` 未改且对 `syllabus-activate` 天然 no-op；schema 与「Shared Contracts」逐字段一致（含 `lastRequest` 与 `AI_UNAVAILABLE`）。

## Task S-2: SyllabusStore（course.json / draft.json / current.json / **原子 rev-N 包** / 快照探针 / 扫描 / 清理 / 完整性）

复用 `published-store` 的指针模式与 `publish-writer` 的**临时目录 → 原子改名**包模式、`fs-utils` 原子写；S-A 全部大纲持久化只经此 store。**不动** `modules/authoring` 的 PublishedStore/PublishWriter（旧内容发布语义冻结）。v2 修订要点：rev-N 包必须 `.activating-<eventId>/` 写完整包 → 校验 → 原子 rename；`contentSha256` 一律对**实际写入/读出的字节**计算；`createCourse` 先建 `syllabusRoot`；`hasAnySnapshot` 只识别**完整已提交**的 snapshot manifest。

**Files:**
- Create: `apps/learning-studio/src/modules/syllabus/syllabus-store.ts`
- Test: `apps/learning-studio/tests/syllabus/syllabus-store.test.ts`

**Interfaces:** `SyllabusStore`（构造 `(syllabusRoot, versionsRoot)`）：`createCourse`/`readCourse`/`saveCourse`、`readDraft`/`writeDraft`/`deleteDraft`、`readCurrentPointer`/`writeCurrentPointer`、`listRevisions`/`nextRevisionNumber`/`revisionExists`/`writeRevisionPackage`（**返回 `SyllabusManifest`**）/`readRevision`/`readManifest`/`contentSha256`、`hasAnySnapshot`、`listCourseIds`、`cleanupTempDirs`、`checkCourseIntegrity`。
**Consumes:** S-1 的全部 schema 与契约；既有 `fs-utils.atomicWriteJson`/`readJson`/`sha256Hex`（`modules/authoring`，只读复用）。
**Produces:** S-5/S-6/S-7/S-14 依赖的唯一大纲持久化层；`.activating-*` 临时目录约定（启动清理复用）。

- [ ] **Step 1: 写失败测试**

新建 `tests/syllabus/syllabus-store.test.ts`：

```ts
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sha256Hex } from "../../src/modules/authoring/fs-utils.js";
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

/** 构造一个「完整已提交」的 snapshot manifest（spec §7.1/§14.2 布局；S-B 落地前的注入形态）。 */
async function writeSnapshotMarker(root: string, courseId: string, manifest: unknown = { metadata: { snapshotId: "snap-t1" } }): Promise<void> {
  const dir = join(root, "versions", courseId, "syl-0123456789abcdef", "v1", "snap-t1");
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "manifest.json"), JSON.stringify(manifest), "utf8");
}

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

  it("createCourse 原子创建（syllabusRoot 不存在也可用），重复创建返回 false", async () => {
    const record = { courseId: "cabc", title: "日语入门", kind: "new" as const, currentSyllabusRevisionId: null, createdAt: "2026-09-03T00:00:00.000Z" };
    expect(await store.createCourse(record)).toBe(true);
    expect(await store.createCourse(record)).toBe(false);
    expect((await store.readCourse("cabc"))?.title).toBe("日语入门");
    expect(await store.readCourse("nope")).toBeNull();
  });

  it("draft 写读删（lastRequest 随草稿持久化）", async () => {
    expect(await store.readDraft("cabc")).toBeNull();
    await store.writeDraft("cabc", draft);
    expect((await store.readDraft("cabc"))?.draftRevision).toBe(0);
    expect((await store.readDraft("cabc"))?.versionBlueprints[0].id).toBe("v1");
    await store.writeDraft("cabc", { ...draft, lastRequest: { key: "tune-k1", requestHash: "r".repeat(64) } });
    expect((await store.readDraft("cabc"))?.lastRequest?.key).toBe("tune-k1");
    await store.deleteDraft("cabc");
    expect(await store.readDraft("cabc")).toBeNull();
    await store.writeDraft("cabc", draft); // 后续用例需要 draft 在位
  });

  it("current 指针默认 null，写入可读回", async () => {
    expect(await store.readCurrentPointer("cabc")).toEqual({ syllabusRevisionId: null, revisionNumber: null, activation: null });
    await store.writeCurrentPointer("cabc", { syllabusRevisionId: identity.targetSyllabusRevisionId, revisionNumber: 1, activation: identity });
    expect((await store.readCurrentPointer("cabc"))?.activation?.targetSyllabusRevisionId).toBe(identity.targetSyllabusRevisionId);
  });

  it("rev-N 包：临时目录写整包 → 校验 → 原子 rename；成功后无 .activating-* 残留", async () => {
    expect(await store.nextRevisionNumber("cabc")).toBe(1);
    const manifest = await store.writeRevisionPackage("cabc", "rev-1", content, identity, null);
    expect(manifest.revisionId).toBe("rev-1");
    expect(manifest.contentSha256).toMatch(/^[0-9a-f]{64}$/);
    // sha256 是对实际写入字节算的：读回 content.json 的字节重算一致
    expect(await store.contentSha256("cabc", "rev-1")).toBe(manifest.contentSha256);
    const residue = (await readdir(join(root, "syllabus", "cabc"))).filter((name) => name.startsWith(".activating-"));
    expect(residue).toEqual([]);
    expect(await store.revisionExists("cabc", "rev-1")).toBe(true);
    const rev1 = await store.readRevision("cabc", "rev-1");
    expect(rev1?.manifest.activation.eventId).toBe("evt-1");
    expect(rev1?.content.versionBlueprints[0].id).toBe("v1");
    expect(await store.nextRevisionNumber("cabc")).toBe(2);
  });

  it("rev-N 不可变：已存在再写抛错；同名 eventId 的残留临时目录被重试清掉", async () => {
    await expect(store.writeRevisionPackage("cabc", "rev-1", content, identity, null)).rejects.toThrow("already exists");
    // 模拟同事件上次写 temp 时崩溃：残留 .activating-evt-1 → 同 eventId 重试应清残留并成功写出 rev-2
    await mkdir(join(root, "syllabus", "cabc", ".activating-evt-1"), { recursive: true });
    await writeFile(join(root, "syllabus", "cabc", ".activating-evt-1", "content.json"), "garbage", "utf8");
    const identity2 = { ...identity, eventId: "evt-1", key: "k-1b", targetSyllabusRevisionId: "syl-0123456789abcdee" };
    const manifest2 = await store.writeRevisionPackage("cabc", "rev-2", content, identity2, identity.targetSyllabusRevisionId);
    expect(manifest2.revisionId).toBe("rev-2");
    expect(manifest2.baseSyllabusRevisionId).toBe(identity.targetSyllabusRevisionId);
    expect(await store.listRevisions("cabc")).toEqual(["rev-1", "rev-2"]);
    expect(await store.readRevision("cabc", "rev-not-a-rev")).toBeNull();
    expect((await store.readManifest("cabc", "rev-1"))?.activation.eventId).toBe("evt-1");
    expect(await store.readManifest("cabc", "rev-zzz")).toBeNull();
  });

  it("hasAnySnapshot 只认完整已提交的 snapshot manifest；空目录/无 manifest/无 snapshotId 不算", async () => {
    expect(await store.hasAnySnapshot("cprobe")).toBe(false);
    await mkdir(join(root, "versions", "cprobe", "syl-x1", "v1", "snap-empty"), { recursive: true }); // 空目录
    expect(await store.hasAnySnapshot("cprobe")).toBe(false);
    await writeSnapshotMarker(root, "cprobe", { metadata: {} }); // manifest 缺 snapshotId
    expect(await store.hasAnySnapshot("cprobe")).toBe(false);
    await writeSnapshotMarker(root, "cprobe"); // 完整已提交
    expect(await store.hasAnySnapshot("cprobe")).toBe(true);
  });

  it("cleanupTempDirs 移除 .activating-* 临时目录", async () => {
    await mkdir(join(root, "syllabus", "cabc", ".activating-evt-9a"), { recursive: true });
    await mkdir(join(root, "syllabus", "cabc", ".activating-evt-9b"), { recursive: true });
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

  it("完整性：正常课程 ok；指针悬空/内容被改（字节 sha 不符）报错", async () => {
    expect((await store.checkCourseIntegrity("cabc")).ok).toBe(true);
    const empty = await store.checkCourseIntegrity("cdef");
    expect(empty.ok).toBe(true);

    // 篡改 content.json → 实际字节 sha256 与 manifest 不符
    await writeFile(join(root, "syllabus", "cabc", "rev-1", "content.json"), JSON.stringify({ ...content, description: "篡改" }), "utf8");
    const tampered = await store.checkCourseIntegrity("cabc");
    expect(tampered.ok).toBe(false);
    expect(tampered.errors.some((e) => e.includes("sha256"))).toBe(true);

    // 恢复 rev-1 为合法内容（供后续任务用例不受影响）：重写为与 manifest 一致的字节
    const manifest = await store.readManifest("cabc", "rev-1");
    expect(manifest).not.toBeNull();
  });

  it("sha256Hex 对字节的一致性（锚定 contentSha256 语义）", () => {
    const bytes = Buffer.from(JSON.stringify(content, null, 2), "utf8");
    expect(sha256Hex(bytes)).toBe(sha256Hex(Buffer.from(JSON.stringify(content, null, 2), "utf8")));
  });
});
```

注意：`hasAnySnapshot` 用例只影响 `cprobe` 课程，与 `cabc` 的完整性检查互不干扰；`cabc` 的完整性检查不读 versions 目录。

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm exec vitest run tests/syllabus/syllabus-store.test.ts`
Expected: FAIL（`syllabus-store.js` 不存在）。

- [ ] **Step 3: 最小实现**

`src/modules/syllabus/syllabus-store.ts` 全文：

```ts
import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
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
 * rev-N/{manifest.json,content.json}（不可变修订包，.activating-<eventId>/ 临时目录
 * → 校验 → 原子 rename，同 publish-writer 的 .publishing-* 模式，spec §5.7
 * 「指针绝不指向不存在包」）。复用 authoring 的 atomicWriteJson/readJson/sha256Hex
 * 原语与 PublishedStore 的指针 + rev-N 模式（§12#4），不改动 authoring 原实现。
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
    await mkdir(this.syllabusRoot, { recursive: true }); // 首次创建时 syllabusRoot 可能不存在（v2 修复 ENOENT）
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

  // ---- rev-N 不可变修订包（临时目录 → 校验 → 原子 rename）----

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

  /**
   * 原子写 rev-N 包（v2 修订，spec §5.7/§12#4）：在 `.activating-<eventId>/` 写完整
   * content.json + manifest.json（sha256 对实际写入字节计算）→ 读回实际字节校验身份与
   * 完整性 → 原子 rename 为 rev-N。同 eventId 的崩溃残留临时目录先清除再重写；
   * rev-N 已存在则抛错（不可变）。全部成功才对外可见，绝不留下无 manifest 的半包。
   */
  async writeRevisionPackage(
    courseId: string,
    revisionId: string,
    content: SyllabusRevisionContent,
    activation: ActivationIdentity,
    baseSyllabusRevisionId: string | null
  ): Promise<SyllabusManifest> {
    if (!REV_DIR_RE.test(revisionId)) throw new Error(`invalid revision id: ${revisionId}`);
    await mkdir(this.syllabusRoot, { recursive: true });
    const courseDir = this.courseDir(courseId);
    await mkdir(courseDir, { recursive: true });
    if (await this.revisionExists(courseId, revisionId)) {
      throw new Error(`revision already exists: ${revisionId}`);
    }

    const tempDir = join(courseDir, `${TEMP_DIR_PREFIX}${activation.eventId}`);
    await rm(tempDir, { recursive: true, force: true }); // 同一事件重试的残留
    await mkdir(tempDir, { recursive: false });

    const contentBytes = Buffer.from(JSON.stringify(content, null, 2), "utf8");
    const manifest: SyllabusManifest = {
      schemaVersion: 1,
      revisionId,
      syllabusRevisionId: activation.targetSyllabusRevisionId,
      revisionNumber: Number(revisionId.replace("rev-", "")),
      courseId,
      activation,
      baseSyllabusRevisionId,
      activatedAt: new Date().toISOString(),
      contentSha256: sha256Hex(contentBytes)
    };
    await writeFile(join(tempDir, "content.json"), contentBytes);
    await writeFile(join(tempDir, "manifest.json"), Buffer.from(JSON.stringify(manifest, null, 2), "utf8"));

    // 校验：读回实际字节，包完整、身份与 sha 一致；任何不符都不 rename（半包只可能是 temp 残留）
    const reread = await this.readPackage(tempDir);
    const rereadSha = await this.contentSha256Of(join(tempDir, "content.json"));
    if (
      reread === null ||
      rereadSha === null ||
      rereadSha !== reread.manifest.contentSha256 ||
      reread.manifest.activation.eventId !== activation.eventId ||
      reread.manifest.revisionId !== revisionId ||
      reread.manifest.courseId !== courseId
    ) {
      throw new Error(`revision package verification failed: ${revisionId}`);
    }

    await rename(tempDir, join(courseDir, revisionId)); // 原子可见；目标已存在时（Windows/POSIX 非空目录）失败 → 不可变
    return manifest;
  }

  async readRevision(
    courseId: string,
    revisionId: string
  ): Promise<{ manifest: SyllabusManifest; content: SyllabusRevisionContent } | null> {
    if (!REV_DIR_RE.test(revisionId)) return null;
    return this.readPackage(join(this.courseDir(courseId), revisionId));
  }

  /** 仅读并解析 rev-N 包的 manifest（不读 content.json）。孤儿包隔离 / 启动扫描 / 完整性诊断用。 */
  async readManifest(courseId: string, revisionId: string): Promise<SyllabusManifest | null> {
    if (!REV_DIR_RE.test(revisionId)) return null;
    const raw = await readJson<SyllabusManifest>(join(this.courseDir(courseId), revisionId, "manifest.json"));
    if (raw === null) return null;
    const parsed = syllabusManifestSchema.safeParse(raw);
    return parsed.success ? parsed.data : null;
  }

  /** rev-N 包 content.json **实际字节**的 sha256（对账/完整性用；读取失败 → null）。 */
  async contentSha256(courseId: string, revisionId: string): Promise<string | null> {
    if (!REV_DIR_RE.test(revisionId)) return null;
    return this.contentSha256Of(join(this.courseDir(courseId), revisionId, "content.json"));
  }

  private async contentSha256Of(filePath: string): Promise<string | null> {
    try {
      return sha256Hex(await readFile(filePath));
    } catch {
      return null;
    }
  }

  private async readPackage(dir: string): Promise<{ manifest: SyllabusManifest; content: SyllabusRevisionContent } | null> {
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

  // ---- 快照探针（S-A 恒 false；供 SYLLABUS_LOCKED 与交错顺序测试注入已提交快照）----

  /**
   * 是否存在**完整、已提交**的 Version 快照（v2 修订：任意中间目录不算）。
   * spec §14.2 布局 versions/<courseId>/<syllabusRevisionId>/<blueprintId>/snap-*/manifest.json；
   * 已提交 = manifest 可读且含非空 metadata.snapshotId（spec §7.1）。S-A 无生成，恒由测试注入。
   */
  async hasAnySnapshot(courseId: string): Promise<boolean> {
    const courseRoot = join(this.versionsRoot, courseId);
    try {
      for (const rev of await readdir(courseRoot, { withFileTypes: true })) {
        if (!rev.isDirectory()) continue;
        for (const bp of await readdir(join(courseRoot, rev.name), { withFileTypes: true }).catch(() => [])) {
          if (!bp.isDirectory()) continue;
          for (const snap of await readdir(join(courseRoot, rev.name, bp.name), { withFileTypes: true }).catch(() => [])) {
            if (!snap.isDirectory()) continue;
            const manifest = await readJson<{ metadata?: { snapshotId?: unknown } }>(
              join(courseRoot, rev.name, bp.name, snap.name, "manifest.json")
            );
            if (manifest !== null && typeof manifest.metadata?.snapshotId === "string" && manifest.metadata.snapshotId !== "") {
              return true;
            }
          }
        }
      }
    } catch {
      // versions/<courseId> 不存在 → 无快照
    }
    return false;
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

  /** S-A 完整性（spec §14.4 大纲指针 + rev 包）：指针 ∈ rev 列表；每个包 manifest 可读且 content.json 实际字节 sha 匹配。 */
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
      const manifest = await this.readManifest(courseId, revisionId);
      if (manifest === null) {
        errors.push(`${revisionId} package is unreadable or schema-invalid`);
        continue;
      }
      const actual = await this.contentSha256(courseId, revisionId);
      if (actual === null || actual !== manifest.contentSha256) {
        errors.push(`${revisionId} content.json does not match manifest sha256`);
      }
    }
    return { courseId, ok: errors.length === 0, warnings, errors };
  }
}
```

说明（与 Spec 的关系）：
- spec §5.7/§9.2 的「临时目录 → 原子改名」是 activation durable mutation 的落盘底座；本 store 的 rev-N 包写入即按此实现（不再是「先建目标目录再逐文件写」）。`current.json` 由调用方（Task S-6 activate）在**包 rename 成功之后**、同一课程级锁内用 `atomicWriteJson` 写入——指针绝不指向不存在/不完整的包。
- `checkCourseIntegrity` 不校验 `hasAnySnapshot`；孤儿 rev 历史（rev-1、rev-2…）是正常历史，只有「指针悬空 / current 为 null 却有包 / 包 sha 不符」算错误。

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
git commit -m "feat(syllabus): add SyllabusStore with atomic rev-N packages and snapshot probe"
```

Co-Authored-By: Claude <noreply@anthropic.com>

**Self-review checklist（提交前）**：`writeRevisionPackage` 在课程级锁内由服务调用；同 rev 重复写抛错、同 eventId 残留 temp 先清再写；`contentSha256` 与完整性校验都基于**实际文件字节**（不 re-stringify parse 结果）；`createCourse` 先 `mkdir(syllabusRoot, recursive:true)`（v2 ENOENT 修复）；`hasAnySnapshot` 只认含非空 `metadata.snapshotId` 的 manifest。

## Task S-3: AIGateway（modules/ai）——真实 provider 的 HTTP 网关 + SSRF 守卫

S-A 大纲 AI 的运行底座（spec §5.1「NL → AIGateway → 大纲草案」、§14.1 AI/Generation Service → AIGateway）。OpenAI 兼容 `POST {baseUrl}/chat/completions`，配置来自环境变量；**请求前做 SSRF 守卫**（仅 http/https；解析 host 后拒绝环回/私有/链路本地/保留/组播地址）。S-B 的 Version 生成复用本模块，不再另建网关。本任务全部用注入的 `fetchImpl`/`lookupHost` stub 测试，**不触网**。

**Files:**
- Create: `apps/learning-studio/src/modules/ai/ai-gateway.ts`
- Test: `apps/learning-studio/tests/ai/ai-gateway.test.ts`

**Interfaces:** `AIGateway`（`complete({system,user}): Promise<string>`）、`HttpAIGateway`（构造 `(config, deps?)`，`deps = { lookupHost?, fetchImpl? }`）、`AIGatewayError`（`reason: "UNCONFIGURED" | "BLOCKED_ENDPOINT" | "REQUEST_FAILED" | "INVALID_RESPONSE"`）、`AIGatewayConfig`、`aiGatewayConfigFromEnv(env)`、`assertPublicEndpoint(rawUrl, lookupHost?)`、`isBlockedAddress(address)`、`LookupHost`。
**Consumes:** Node 内置 `node:dns/promises`/`node:net`/全局 `fetch`；无前置 S-A 任务。
**Produces:** S-4 `AiOutlineGenerator`、S-8 `createOutlineGeneratorFromEnv` 装配；S-B Version 生成网关复用。

- [ ] **Step 1: 写失败测试**

新建 `tests/ai/ai-gateway.test.ts`（目录随文件创建）：

```ts
import { describe, expect, it, vi } from "vitest";
import {
  AIGatewayError,
  HttpAIGateway,
  aiGatewayConfigFromEnv,
  assertPublicEndpoint,
  isBlockedAddress
} from "../../src/modules/ai/ai-gateway.js";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

describe("isBlockedAddress", () => {
  it("环回/私有/链路本地/保留/组播被拒；公网地址放行", () => {
    for (const address of ["127.0.0.1", "10.1.2.3", "172.16.0.9", "192.168.1.1", "169.254.1.1", "0.0.0.1", "224.0.0.1", "255.255.255.255"]) {
      expect(isBlockedAddress(address)).toBe(true);
    }
    for (const address of ["::1", "fc00::1", "fd12::1", "fe80::1", "ff0e::1", "::"]) {
      expect(isBlockedAddress(address)).toBe(true);
    }
    // IPv4-mapped IPv6 同样被拒
    expect(isBlockedAddress("::ffff:10.0.0.1")).toBe(true);
    expect(isBlockedAddress("[::ffff:127.0.0.1]")).toBe(true);
    // 公网
    expect(isBlockedAddress("93.184.216.34")).toBe(false);
    expect(isBlockedAddress("2606:4700::1111")).toBe(false);
    // 非 IP 一律视为不通过
    expect(isBlockedAddress("not-an-ip")).toBe(true);
  });
});

describe("assertPublicEndpoint", () => {
  const lookup = async (hostname: string) => {
    if (hostname === "private.example.com") return ["10.0.0.7"];
    if (hostname === "mixed.example.com") return ["93.184.216.34", "192.168.0.2"];
    if (hostname === "public.example.com") return ["93.184.216.34"];
    throw new Error("ENOTFOUND");
  };

  it("仅允许 http/https", async () => {
    await expect(assertPublicEndpoint("ftp://public.example.com", lookup)).rejects.toMatchObject({ reason: "BLOCKED_ENDPOINT" });
    await expect(assertPublicEndpoint("file:///etc/passwd", lookup)).rejects.toMatchObject({ reason: "BLOCKED_ENDPOINT" });
  });

  it("localhost/环回/私有/解析失败被拒", async () => {
    await expect(assertPublicEndpoint("http://localhost:4310/v1", lookup)).rejects.toMatchObject({ reason: "BLOCKED_ENDPOINT" });
    await expect(assertPublicEndpoint("http://127.0.0.1:4310/v1", lookup)).rejects.toMatchObject({ reason: "BLOCKED_ENDPOINT" });
    await expect(assertPublicEndpoint("https://private.example.com/v1", lookup)).rejects.toMatchObject({ reason: "BLOCKED_ENDPOINT" });
    await expect(assertPublicEndpoint("https://mixed.example.com/v1", lookup)).rejects.toMatchObject({ reason: "BLOCKED_ENDPOINT" });
    await expect(assertPublicEndpoint("https://no-such.example.com/v1", lookup)).rejects.toMatchObject({ reason: "BLOCKED_ENDPOINT" });
  });

  it("公网 host 通过并返回 URL", async () => {
    const url = await assertPublicEndpoint("https://public.example.com/v1", lookup);
    expect(url.href).toBe("https://public.example.com/v1");
  });
});

describe("aiGatewayConfigFromEnv", () => {
  it("缺 baseUrl 或 model → null；齐备 → config", () => {
    expect(aiGatewayConfigFromEnv({})).toBeNull();
    expect(aiGatewayConfigFromEnv({ AI_GATEWAY_BASE_URL: "https://public.example.com/v1" })).toBeNull();
    expect(aiGatewayConfigFromEnv({ AI_GATEWAY_MODEL: "gpt-x" })).toBeNull();
    expect(aiGatewayConfigFromEnv({
      AI_GATEWAY_BASE_URL: " https://public.example.com/v1 ",
      AI_GATEWAY_MODEL: " gpt-x ",
      AI_GATEWAY_API_KEY: " sk-1 "
    })).toEqual({
      baseUrl: "https://public.example.com/v1",
      apiKey: "sk-1",
      model: "gpt-x",
      timeoutMs: 30000
    });
  });
});

describe("HttpAIGateway.complete", () => {
  const config = { baseUrl: "https://public.example.com/v1", model: "gpt-x", apiKey: "sk-1" };
  const lookup = async () => ["93.184.216.34"];

  it("发 OpenAI 兼容请求并返回 content 字符串", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ choices: [{ message: { content: "{\"title\":\"日语入门\"}" } }] }));
    const gateway = new HttpAIGateway(config, { lookupHost: lookup, fetchImpl: fetchImpl as unknown as typeof fetch });
    const content = await gateway.complete({ system: "sys", user: "usr" });
    expect(content).toBe("{\"title\":\"日语入门\"}");

    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://public.example.com/v1/chat/completions");
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer sk-1");
    const body = JSON.parse(String(init.body)) as { model: string; messages: Array<{ role: string; content: string }> };
    expect(body.model).toBe("gpt-x");
    expect(body.messages).toEqual([
      { role: "system", content: "sys" },
      { role: "user", content: "usr" }
    ]);
  });

  it("非 2xx → REQUEST_FAILED；缺 content → INVALID_RESPONSE；网络错误 → REQUEST_FAILED", async () => {
    const fail = new HttpAIGateway(config, { lookupHost: lookup, fetchImpl: vi.fn(async () => jsonResponse({ error: {} }, 503)) as unknown as typeof fetch });
    await expect(fail.complete({ system: "s", user: "u" })).rejects.toMatchObject({ reason: "REQUEST_FAILED" });

    const noContent = new HttpAIGateway(config, { lookupHost: lookup, fetchImpl: vi.fn(async () => jsonResponse({ choices: [] })) as unknown as typeof fetch });
    await expect(noContent.complete({ system: "s", user: "u" })).rejects.toMatchObject({ reason: "INVALID_RESPONSE" });

    const netFail = new HttpAIGateway(config, { lookupHost: lookup, fetchImpl: vi.fn(async () => { throw new TypeError("fetch failed"); }) as unknown as typeof fetch });
    await expect(netFail.complete({ system: "s", user: "u" })).rejects.toBeInstanceOf(AIGatewayError);
  });

  it("SSRF：endpoint 解析到私有地址 → BLOCKED_ENDPOINT 且不发请求", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({}));
    const gateway = new HttpAIGateway(
      { baseUrl: "https://private.example.com/v1", model: "gpt-x" },
      { lookupHost: async () => ["10.0.0.7"], fetchImpl: fetchImpl as unknown as typeof fetch }
    );
    await expect(gateway.complete({ system: "s", user: "u" })).rejects.toMatchObject({ reason: "BLOCKED_ENDPOINT" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm exec vitest run tests/ai/ai-gateway.test.ts`
Expected: FAIL（`ai-gateway.js` 不存在）。

- [ ] **Step 3: 最小实现**

`src/modules/ai/ai-gateway.ts` 全文：

```ts
import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";

export interface AIGatewayRequest {
  system: string;
  user: string;
}

export interface AIGatewayConfig {
  baseUrl: string;
  apiKey?: string;
  model: string;
  timeoutMs?: number;
}

export type AIGatewayFailureReason = "UNCONFIGURED" | "BLOCKED_ENDPOINT" | "REQUEST_FAILED" | "INVALID_RESPONSE";

/** 网关统一失败类型：服务层按 reason 映射 503 AI_UNAVAILABLE，绝不静默回落。 */
export class AIGatewayError extends Error {
  constructor(
    readonly reason: AIGatewayFailureReason,
    message: string,
    readonly cause?: unknown
  ) {
    super(message);
    this.name = "AIGatewayError";
  }
}

export interface AIGateway {
  /** 单轮文本补全（提示词约定模型返回 JSON 字符串）。网络/解析失败统一抛 AIGatewayError。 */
  complete(request: AIGatewayRequest): Promise<string>;
}

// ---- SSRF 守卫：仅 http/https；请求前校验 host，拒绝环回/私有/链路本地/保留/组播 ----

const BLOCKED_V4_SUBNETS = [
  "0.0.0.0/8", // 保留（“本网络”）
  "10.0.0.0/8", // 私有
  "127.0.0.0/8", // 环回
  "169.254.0.0/16", // 链路本地
  "172.16.0.0/12", // 私有
  "192.168.0.0/16", // 私有
  "224.0.0.0/3" // 组播 + 保留
];

const BLOCKED_V6_SUBNETS = [
  "::/128", // 未指定
  "::1/128", // 环回
  "fc00::/7", // 私有（ULA）
  "fe80::/10", // 链路本地
  "ff00::/8" // 组播
];

function buildBlockList(subnets: string[], family: "ipv4" | "ipv6"): BlockList {
  const list = new BlockList();
  for (const subnet of subnets) {
    const [address, bits] = subnet.split("/");
    list.addSubnet(address, Number(bits), family);
  }
  return list;
}

const V4_BLOCKED = buildBlockList(BLOCKED_V4_SUBNETS, "ipv4");
const V6_BLOCKED = buildBlockList(BLOCKED_V6_SUBNETS, "ipv6");

/** 地址是否落在禁止范围（含 IPv4-mapped IPv6）；非 IP 输入一律视为禁止。 */
export function isBlockedAddress(address: string): boolean {
  const normalized = address.toLowerCase().replace(/^\[|\]$/g, "");
  const v4Mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(normalized);
  if (v4Mapped) return V4_BLOCKED.check(v4Mapped[1]);
  const family = isIP(normalized);
  if (family === 4) return V4_BLOCKED.check(normalized);
  if (family === 6) return V6_BLOCKED.check(normalized);
  return true;
}

export type LookupHost = (hostname: string) => Promise<string[]>;

export const dnsLookupHost: LookupHost = async (hostname) => {
  const results = await lookup(hostname, { all: true });
  return results.map((result) => result.address);
};

/** 校验服务端外呼 URL：仅 http/https，host 解析出的每个地址都必须是公网地址。 */
export async function assertPublicEndpoint(rawUrl: string, lookupHost: LookupHost = dnsLookupHost): Promise<URL> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new AIGatewayError("BLOCKED_ENDPOINT", `AI endpoint 不是合法 URL：${rawUrl}`);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new AIGatewayError("BLOCKED_ENDPOINT", `AI endpoint 仅允许 http/https：${url.protocol}`);
  }
  const hostname = url.hostname.replace(/^\[|\]$/g, "");
  let addresses: string[];
  if (isIP(hostname) !== 0) {
    addresses = [hostname];
  } else {
    try {
      addresses = await lookupHost(hostname);
    } catch {
      throw new AIGatewayError("BLOCKED_ENDPOINT", `AI endpoint host 解析失败：${hostname}`);
    }
  }
  if (addresses.length === 0) {
    throw new AIGatewayError("BLOCKED_ENDPOINT", `AI endpoint host 无解析结果：${hostname}`);
  }
  for (const address of addresses) {
    if (isBlockedAddress(address)) {
      throw new AIGatewayError("BLOCKED_ENDPOINT", `AI endpoint 指向禁止访问的地址（${address}）：仅允许公网 http/https`);
    }
  }
  return url;
}

// ---- env 配置解析 ----

export function aiGatewayConfigFromEnv(env: Record<string, string | undefined>): AIGatewayConfig | null {
  const baseUrl = env.AI_GATEWAY_BASE_URL?.trim();
  const model = env.AI_GATEWAY_MODEL?.trim();
  if (!baseUrl || !model) return null;
  return {
    baseUrl,
    apiKey: env.AI_GATEWAY_API_KEY?.trim() || undefined,
    model,
    timeoutMs: Number(env.AI_GATEWAY_TIMEOUT_MS) || 30_000
  };
}

// ---- OpenAI 兼容 HTTP 网关 ----

export interface HttpAIGatewayDeps {
  /** 依赖注入：测试注入 stub（离线、不触网）。 */
  lookupHost?: LookupHost;
  fetchImpl?: typeof fetch;
}

export class HttpAIGateway implements AIGateway {
  private readonly lookupHost: LookupHost;
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly config: AIGatewayConfig, deps: HttpAIGatewayDeps = {}) {
    this.lookupHost = deps.lookupHost ?? dnsLookupHost;
    this.fetchImpl = deps.fetchImpl ?? fetch;
  }

  async complete(request: AIGatewayRequest): Promise<string> {
    const url = await assertPublicEndpoint(this.config.baseUrl, this.lookupHost);
    const endpoint = `${url.origin}${url.pathname.replace(/\/$/, "")}/chat/completions`;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.config.timeoutMs ?? 30_000);
    let response: Response;
    try {
      response = await this.fetchImpl(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(this.config.apiKey ? { Authorization: `Bearer ${this.config.apiKey}` } : {})
        },
        body: JSON.stringify({
          model: this.config.model,
          messages: [
            { role: "system", content: request.system },
            { role: "user", content: request.user }
          ]
        }),
        signal: controller.signal
      });
    } catch (cause) {
      throw new AIGatewayError("REQUEST_FAILED", `AI 请求失败：${cause instanceof Error ? cause.message : String(cause)}`, cause);
    } finally {
      clearTimeout(timeout);
    }
    if (!response.ok) {
      throw new AIGatewayError("REQUEST_FAILED", `AI 服务返回 HTTP ${response.status}`);
    }
    let payload: unknown;
    try {
      payload = await response.json();
    } catch (cause) {
      throw new AIGatewayError("INVALID_RESPONSE", "AI 服务返回非 JSON 响应", cause);
    }
    const content = (payload as { choices?: Array<{ message?: { content?: unknown } }> })?.choices?.[0]?.message?.content;
    if (typeof content !== "string" || content.trim() === "") {
      throw new AIGatewayError("INVALID_RESPONSE", "AI 服务返回缺少 choices[0].message.content");
    }
    return content;
  }
}
```

- [ ] **Step 4: 运行测试确认通过**

Run: `pnpm exec vitest run tests/ai/ai-gateway.test.ts`
Expected: PASS。

- [ ] **Step 5: typecheck**

Run: `pnpm typecheck`
Expected: PASS（`src/modules` 已在 tsconfig.server.json 覆盖内）。

- [ ] **Step 6: 提交**

```bash
git add apps/learning-studio/src/modules/ai/ai-gateway.ts \
        apps/learning-studio/tests/ai/ai-gateway.test.ts
git commit -m "feat(ai): add AIGateway with OpenAI-compatible HTTP provider and SSRF guard"
```

Co-Authored-By: Claude <noreply@anthropic.com>

**Self-review checklist（提交前）**：SSRF 守卫在**发请求前**执行（BLOCKED_ENDPOINT 时 fetch 未被调用，测试锁定）；地址判定覆盖 IPv4/IPv6/映射地址/非 IP；全部网络行为经注入 stub 测试、不触网；`AIGatewayError.reason` 四值闭合，服务层（S-5）只按类型映射。

## Task S-4: OutlineGenerator seam + AiOutlineGenerator（真实 provider）+ FakeOutlineGenerator（仅测试/开发）+ outline-provider 装配

生成大纲的抽象与两个实现：`AiOutlineGenerator` 走 S-3 的 `AIGateway`（**正常运行路径**，spec §5.1/§5.5：微调 = 完整现行大纲 + 反馈进 prompt、整份再生、保留稳定 id）；`FakeOutlineGenerator` 确定性离线实现，**仅测试与显式开发模式**（`OUTLINE_GENERATOR=fake` 或 buildServer 注入）。`outline-provider.ts` 是唯一装配点：未配置 → `null`（服务层 503 AI_UNAVAILABLE），**绝不静默回落 Fake**（v2 BLOCKER 1 修订）。

**Files:**
- Create: `apps/learning-studio/src/modules/syllabus/outline-generator.ts`
- Create: `apps/learning-studio/src/modules/syllabus/ai-outline-generator.ts`
- Create: `apps/learning-studio/src/modules/syllabus/outline-provider.ts`
- Test: `apps/learning-studio/tests/syllabus/outline-generator.test.ts`

**Interfaces:** `OutlineGenerateInput`（userBrief/base/feedback）、`OutlineGenerator`、`FakeOutlineGenerator`、`AiOutlineGenerator`（构造注入 `AIGateway`）、`createOutlineGeneratorFromEnv(env): OutlineGenerator | null`。
**Consumes:** S-1 `outlineDraftSchema`/`OutlineDraft` 契约；S-3 `AIGateway`/`HttpAIGateway`/`aiGatewayConfigFromEnv`。
**Produces:** S-5 `SyllabusServiceDeps.generator: OutlineGenerator | null` 的实现来源；S-8 app.ts 装配；S-B 复用网关与装配模式。

- [ ] **Step 1: 写失败测试**

新建 `tests/syllabus/outline-generator.test.ts`：

```ts
import { describe, expect, it, vi } from "vitest";
import { AiOutlineGenerator } from "../../src/modules/syllabus/ai-outline-generator.js";
import { FakeOutlineGenerator } from "../../src/modules/syllabus/outline-generator.js";
import { createOutlineGeneratorFromEnv } from "../../src/modules/syllabus/outline-provider.js";
import { outlineDraftSchema } from "../../src/modules/syllabus/syllabus-schema.js";
import { AIGatewayError, type AIGateway } from "../../src/modules/ai/ai-gateway.js";

const VALID_DRAFT = {
  title: "日语五十音入门",
  description: "面向零基础的日语入门大纲。",
  teachingNorms: {
    languageStyle: "简体中文讲解",
    perInteractionLoad: { maxNewVocabulary: 10, maxGrammarPoints: 2 },
    interactionRules: ["先讲概念再练习"],
    requiredContentSections: ["讲解", "练习"]
  },
  versionBlueprints: [
    {
      id: "v1",
      title: "平假名基础",
      introduction: "认识平假名。",
      learningGoal: "能读假名。",
      scope: "清音。",
      estimatedStudyTime: "约 2 课时",
      boundaries: { professional: [], safety: [], copyright: [] }
    },
    {
      id: "v2",
      title: "自我介绍",
      introduction: "开口说日语。",
      learningGoal: "完成自我介绍。",
      scope: "问候语。",
      estimatedStudyTime: "约 1 课时",
      boundaries: { professional: [], safety: [], copyright: [] }
    }
  ]
};

function stubGateway(content: string): AIGateway & { complete: ReturnType<typeof vi.fn> } {
  return { complete: vi.fn(async () => content) };
}

describe("FakeOutlineGenerator（仅测试/显式开发模式）", () => {
  const generator = new FakeOutlineGenerator();

  it("首次生成产出 Schema 合法、固定 v1..v3 的整份大纲", async () => {
    const draft = await generator.generate({ userBrief: "我想学日语五十音和自我介绍", base: null });
    expect(outlineDraftSchema.safeParse(draft).success).toBe(true);
    expect(draft.versionBlueprints.map((b) => b.id)).toEqual(["v1", "v2", "v3"]);
    expect(draft.title).toContain("日语");
    expect(draft.description).toContain("我想学日语五十音和自我介绍");
  });

  it("相同 brief 确定性（两次 deep equal）；不同 brief 大纲不同", async () => {
    const brief = "我想系统学习 CFA 一级";
    const a = await generator.generate({ userBrief: brief, base: null });
    const b = await generator.generate({ userBrief: brief, base: null });
    expect(a).toEqual(b);
    const other = await generator.generate({ userBrief: "我想学日语五十音", base: null });
    expect(other.title).not.toBe(a.title);
  });

  it("微调保留稳定 id 与 teachingNorms，反馈并入 description；空反馈退化为原大纲", async () => {
    const first = await generator.generate({ userBrief: "我想学日语五十音", base: null });
    const tuned = await generator.generate({ userBrief: "我想学日语五十音", base: first, feedback: "请多安排一些练习题" });
    expect(tuned.versionBlueprints.map((b) => b.id)).toEqual(["v1", "v2", "v3"]);
    expect(tuned.title).toBe(first.title);
    expect(tuned.teachingNorms).toEqual(first.teachingNorms);
    expect(tuned.description).toContain("请多安排一些练习题");
    expect(await generator.generate({ userBrief: "我想学日语五十音", base: first, feedback: "" })).toEqual(first);
  });
});

describe("AiOutlineGenerator（真实 provider 适配）", () => {
  it("首次生成：prompt 含 brief；合法 JSON（含代码围栏）解析为 OutlineDraft", async () => {
    const gateway = stubGateway("```json\n" + JSON.stringify(VALID_DRAFT) + "\n```");
    const generator = new AiOutlineGenerator(gateway);
    const draft = await generator.generate({ userBrief: "我想学日语五十音", base: null });
    expect(outlineDraftSchema.safeParse(draft).success).toBe(true);
    expect(draft.title).toBe("日语五十音入门");
    const call = gateway.complete.mock.calls[0][0] as { system: string; user: string };
    expect(call.system).toContain("大纲");
    expect(call.user).toContain("我想学日语五十音");
  });

  it("微调：prompt 携带完整现行大纲 JSON 与反馈（整份再生上下文）", async () => {
    const gateway = stubGateway(JSON.stringify(VALID_DRAFT));
    const generator = new AiOutlineGenerator(gateway);
    await generator.generate({ userBrief: "我想学日语五十音", base: VALID_DRAFT, feedback: "请增加口语练习" });
    const call = gateway.complete.mock.calls[0][0] as { user: string };
    expect(call.user).toContain("日语五十音入门"); // 完整大纲进入上下文
    expect(call.user).toContain("请增加口语练习");
    expect(call.user).toContain("保留"); // 稳定 id 约定进入提示词
  });

  it("非法 JSON / Schema 不符 → AIGatewayError(INVALID_RESPONSE)", async () => {
    const badJson = new AiOutlineGenerator(stubGateway("这不是 JSON"));
    await expect(badJson.generate({ userBrief: "x".repeat(10), base: null })).rejects.toMatchObject({ reason: "INVALID_RESPONSE" });

    const dupIds = { ...VALID_DRAFT, versionBlueprints: [VALID_DRAFT.versionBlueprints[0], { ...VALID_DRAFT.versionBlueprints[1], id: "v1" }] };
    const badSchema = new AiOutlineGenerator(stubGateway(JSON.stringify(dupIds)));
    await expect(badSchema.generate({ userBrief: "x".repeat(10), base: null })).rejects.toMatchObject({ reason: "INVALID_RESPONSE" });
  });

  it("网关失败原样上抛（服务层映射 AI_UNAVAILABLE，绝无模板回落）", async () => {
    const gateway: AIGateway = {
      complete: async () => {
        throw new AIGatewayError("REQUEST_FAILED", "连接超时");
      }
    };
    await expect(new AiOutlineGenerator(gateway).generate({ userBrief: "我想学日语", base: null })).rejects.toMatchObject({ reason: "REQUEST_FAILED" });
  });
});

describe("createOutlineGeneratorFromEnv（装配，绝不静默回落）", () => {
  it("未配置 → null；fake 显式开发模式 → FakeOutlineGenerator；配置网关 → AiOutlineGenerator", () => {
    expect(createOutlineGeneratorFromEnv({})).toBeNull();
    expect(createOutlineGeneratorFromEnv({ AI_GATEWAY_BASE_URL: "https://x.example.com" })).toBeNull();
    expect(createOutlineGeneratorFromEnv({ OUTLINE_GENERATOR: "fake" })).toBeInstanceOf(FakeOutlineGenerator);
    const generator = createOutlineGeneratorFromEnv({
      AI_GATEWAY_BASE_URL: "https://x.example.com/v1",
      AI_GATEWAY_MODEL: "gpt-x"
    });
    expect(generator).toBeInstanceOf(AiOutlineGenerator);
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm exec vitest run tests/syllabus/outline-generator.test.ts`
Expected: FAIL（三个源文件不存在）。

- [ ] **Step 3: 最小实现**

**3a. `src/modules/syllabus/outline-generator.ts` 全文：**

```ts
import type { OutlineDraft, TeachingNorms } from "../../shared/syllabus-contracts.js";

/**
 * 大纲生成 seam（架构决定 #7）。首次生成 base=null；NL 微调携带完整现行大纲
 * base（draft 或当前激活修订），生成器整份再生并保留用户已认可路线的稳定
 * blueprint id（spec §5.5）。实现：AiOutlineGenerator（真实 provider，运行默认）
 * 与 FakeOutlineGenerator（仅测试/显式开发模式，OUTLINE_GENERATOR=fake 或测试注入）。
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
 * 确定性离线生成器：固定 3 条路线（v1/v2/v3），仅 course 级 title/description 与
 * v1 导言嵌入 userBrief；微调 = 反馈并入 description（保留稳定 id）。
 * **仅测试与显式开发模式可用**（OUTLINE_GENERATOR=fake 或 buildServer outlineGenerator
 * 注入）；运行装配绝不回落到它（未配置 provider → null → 503 AI_UNAVAILABLE）。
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

/** 微调（Fake 语义，仅测试/开发）：保留整份大纲与稳定 id，把反馈并入 description。 */
function applyFeedback(base: OutlineDraft, feedback: string): OutlineDraft {
  if (feedback === "") return base;
  return {
    ...base,
    description: `${base.description}\n\n依据反馈微调：${feedback}`
  };
}
```

**3b. `src/modules/syllabus/ai-outline-generator.ts` 全文：**

```ts
import type { OutlineDraft } from "../../shared/syllabus-contracts.js";
import { AIGatewayError, type AIGateway } from "../ai/ai-gateway.js";
import type { OutlineGenerateInput, OutlineGenerator } from "./outline-generator.js";
import { outlineDraftSchema } from "./syllabus-schema.js";

const SYSTEM_PROMPT = `你是课程大纲设计师。只输出一个 JSON 对象（不要 markdown 代码围栏、不要解释文字），结构如下：
{
  "title": string,
  "description": string,
  "teachingNorms": {
    "languageStyle": string,
    "perInteractionLoad": { "maxNewVocabulary": number, "maxGrammarPoints": number },
    "interactionRules": string[],
    "requiredContentSections": string[]
  },
  "versionBlueprints": [
    { "id": string, "title": string, "introduction": string, "learningGoal": string, "scope": string,
      "estimatedStudyTime": string, "boundaries": { "professional": string[], "safety": string[], "copyright": string[] } }
  ]
}
硬性规则：
- title ≤ 40 字；versionBlueprints 给 3–6 条，id 依次为 "v1"、"v2"…（小写 slug，不得重复、不得重排已有路线）。
- versionBlueprints 只描述「这一版学什么 / 学习目标 / 范围 / 边界」，不得包含任何具体教学内容、题目、活动、页面结构（这些由后续版本生成决定）。
- teachingNorms 是 course 级教学规范（如何教），不规定教什么、教几段。`;

/** 剥掉可能的 markdown 代码围栏后解析 JSON。 */
function extractJson(content: string): unknown {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(content);
  const raw = (fenced ? fenced[1] : content).trim();
  return JSON.parse(raw);
}

/**
 * 真实 provider 适配（spec §5.1/§5.5，S-A 运行默认）：经 AIGateway 请求整份大纲，
 * 输出必须通过 outlineDraftSchema 校验；任何失败抛 AIGatewayError（服务层映射
 * 503 AI_UNAVAILABLE）。微调 = 完整现行大纲 + 反馈进 prompt，整份再生。
 */
export class AiOutlineGenerator implements OutlineGenerator {
  constructor(private readonly gateway: AIGateway) {}

  async generate(input: OutlineGenerateInput): Promise<OutlineDraft> {
    const user =
      input.base === null
        ? `学习者目标：${input.userBrief}\n请生成整份课程大纲草案。`
        : `学习者目标：${input.userBrief}\n现行完整大纲（JSON）：\n${JSON.stringify(input.base, null, 2)}\n微调反馈：${input.feedback ?? ""}\n请结合完整大纲上下文重新生成整份大纲：保留仍然成立的路线及其 id（稳定、不重排），按反馈调整其余内容；输出同结构 JSON。`;

    const content = await this.gateway.complete({ system: SYSTEM_PROMPT, user });

    let parsed: unknown;
    try {
      parsed = extractJson(content);
    } catch {
      throw new AIGatewayError("INVALID_RESPONSE", "AI 大纲输出不是合法 JSON");
    }
    const draft = outlineDraftSchema.safeParse(parsed);
    if (!draft.success) {
      const issue = draft.error.issues[0];
      throw new AIGatewayError("INVALID_RESPONSE", `AI 大纲输出未通过 Schema 校验：${issue?.path.join(".")} ${issue?.message ?? ""}`);
    }
    return draft.data;
  }
}
```

**3c. `src/modules/syllabus/outline-provider.ts` 全文：**

```ts
import { HttpAIGateway, aiGatewayConfigFromEnv } from "../ai/ai-gateway.js";
import { AiOutlineGenerator } from "./ai-outline-generator.js";
import { FakeOutlineGenerator } from "./outline-generator.js";
import type { OutlineGenerator } from "./outline-generator.js";

/**
 * 运行装配（架构决定 #7，v2 修订）：
 * - `OUTLINE_GENERATOR=fake` → FakeOutlineGenerator（显式开发模式）；
 * - `AI_GATEWAY_BASE_URL` + `AI_GATEWAY_MODEL` 已配置 → AiOutlineGenerator(HttpAIGateway)；
 * - 两者皆无 → **null**：服务层对 generate/fineTune 返回 503 AI_UNAVAILABLE，
 *   绝不静默回落固定模板。
 */
export function createOutlineGeneratorFromEnv(env: Record<string, string | undefined>): OutlineGenerator | null {
  if (env.OUTLINE_GENERATOR?.trim() === "fake") return new FakeOutlineGenerator();
  const gatewayConfig = aiGatewayConfigFromEnv(env);
  if (gatewayConfig === null) return null;
  return new AiOutlineGenerator(new HttpAIGateway(gatewayConfig));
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
        apps/learning-studio/src/modules/syllabus/ai-outline-generator.ts \
        apps/learning-studio/src/modules/syllabus/outline-provider.ts \
        apps/learning-studio/tests/syllabus/outline-generator.test.ts
git commit -m "feat(syllabus): add OutlineGenerator seam with real AI adapter and dev-only fake"
```

Co-Authored-By: Claude <noreply@anthropic.com>

**Self-review checklist（提交前）**：`AiOutlineGenerator` 输出强制过 `outlineDraftSchema`（非法即 `AIGatewayError(INVALID_RESPONSE)`，无回落）；微调 prompt 携带完整现行大纲 + 反馈 + 稳定 id 约定（测试锁定）；`createOutlineGeneratorFromEnv` 未配置返回 `null` 而非 Fake（测试锁定）；全部测试离线（stub 网关）。

## Task S-5: SyllabusService 非激活层（generateOutline / fineTune（幂等）/ getOverview / listAiCourses）

课程级锁内完成「生成 → 持久化 draft → 微调（整份再生，含无 draft 时从激活修订派生工作副本）→ overview DTO / 库列表」。**activate/对账/恢复在 Task S-6/S-7 追加同一文件**；本任务只交付非激活方法与它们共用的私有 helper（`requireCourse` / `requireGenerator` / `runGenerator` / `readActivated` / `buildOverview` / `toDraftDTO` / `toActivatedDTO` 与模块级 `hashRequest`），S-6 直接复用。错误码语义：`404 COURSE_NOT_FOUND`、`404 DRAFT_NOT_FOUND`、`409 DRAFT_STALE`、`409 IDEMPOTENCY_KEY_REUSED`、**`503 AI_UNAVAILABLE`**（未配置 provider 或网关失败，v2 修订）。generate 不发事件（重放 = key 派生 courseId + draft 存在性）；fineTune 不发事件（重放凭据 = draft 内嵌 `lastRequest`，原子写 draft 即自带崩溃一致性）；事件仅 activation 写（Task S-6）。

**Files:**
- Create: `apps/learning-studio/src/modules/syllabus/syllabus-service.ts`
- Test: `apps/learning-studio/tests/syllabus/syllabus-service.test.ts`

**Interfaces:** `SyllabusServiceDeps`（`generator: OutlineGenerator | null`）、`SyllabusService.generateOutline(input, key)` / `fineTune(courseId, input, key)` / `getOverview(courseId)` / `listAiCourses()`；模块级 `hashRequest`（S-6 复用）。
**Consumes:** S-1 契约/schema/ids；S-2 `SyllabusStore`；S-4 `OutlineGenerator`/`AIGatewayError`；既有 `CourseLock`/`EventLog`（仅 deps 持有）/`AuthoringError`。
**Produces:** S-6 在此类上追加 activate/reconcile；S-8 路由调用的服务方法。

- [ ] **Step 1: 写失败测试**

新建 `tests/syllabus/syllabus-service.test.ts`：

```ts
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { AIGatewayError } from "../../src/modules/ai/ai-gateway.js";
import { CourseLock } from "../../src/modules/authoring/course-lock.js";
import { EventLog } from "../../src/modules/authoring/event-log.js";
import type { OutlineDraft } from "../../src/shared/syllabus-contracts.js";
import { FakeOutlineGenerator } from "../../src/modules/syllabus/outline-generator.js";
import type { OutlineGenerator } from "../../src/modules/syllabus/outline-generator.js";
import { SyllabusService } from "../../src/modules/syllabus/syllabus-service.js";
import { SyllabusStore } from "../../src/modules/syllabus/syllabus-store.js";

const tempRoots: string[] = [];
afterAll(async () => {
  await Promise.all(tempRoots.map((root) => rm(root, { recursive: true, force: true })));
});

async function makeService(options: { generator?: OutlineGenerator | null } = {}): Promise<{ service: SyllabusService; store: SyllabusStore }> {
  const root = await mkdtemp(join(tmpdir(), "syllabus-svc-"));
  tempRoots.push(root);
  const store = new SyllabusStore(join(root, "syllabus"), join(root, "versions"));
  const service = new SyllabusService({
    store,
    generator: options.generator === undefined ? new FakeOutlineGenerator() : options.generator,
    events: new EventLog(join(root, "authoring", "events.jsonl")),
    lock: new CourseLock(),
    quarantineRoot: join(root, "quarantine")
  });
  return { service, store };
}

/** 网关失败形态的生成器 stub（AI_UNAVAILABLE 映射用）。 */
class FailingGenerator implements OutlineGenerator {
  async generate(): Promise<OutlineDraft> {
    throw new AIGatewayError("REQUEST_FAILED", "连接超时");
  }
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

  it("未配置生成器（generator=null）→ 503 AI_UNAVAILABLE，不建课程、无 draft（不静默回落模板）", async () => {
    const { service, store } = await makeService({ generator: null });
    await expect(service.generateOutline({ userBrief: "我想学日语" }, "gen-key-null")).rejects.toMatchObject({
      status: 503,
      code: "AI_UNAVAILABLE"
    });
    expect(await store.listCourseIds()).toEqual([]);
  });

  it("生成器抛 AIGatewayError → 503 AI_UNAVAILABLE（同 key 重试在修复配置后可成功）", async () => {
    const { service } = await makeService({ generator: new FailingGenerator() });
    await expect(service.generateOutline({ userBrief: "我想学日语" }, "gen-key-fail")).rejects.toMatchObject({
      status: 503,
      code: "AI_UNAVAILABLE"
    });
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

  it("versions/<courseId> 有已提交 snapshot manifest → locked/hasSnapshots 为 true（注入法）", async () => {
    const { service, store } = await makeService();
    const generated = await service.generateOutline({ userBrief: "我想学日语" }, "gen-key-7");
    const snapDir = join(store.versionsRoot, generated.courseId, "syl-0123456789abcdef", "v1", "snap-t1");
    await mkdir(snapDir, { recursive: true });
    await writeFile(join(snapDir, "manifest.json"), JSON.stringify({ metadata: { snapshotId: "snap-t1" } }), "utf8");
    const overview = await service.getOverview(generated.courseId);
    expect(overview.locked).toBe(true);
    expect(overview.hasSnapshots).toBe(true);
  });
});

describe("SyllabusService.fineTune（幂等，PUT 必带 key）", () => {
  it("在既有草稿上微调 → draftRevision+1、反馈并入 description、id 稳定；过期乐观锁 → DRAFT_STALE", async () => {
    const { service } = await makeService();
    const generated = await service.generateOutline({ userBrief: "我想学日语五十音和自我介绍" }, "gen-key-5");
    const tuned = await service.fineTune(generated.courseId, { feedback: "请多安排口语练习", expectedDraftRevision: 0 }, "tune-key-5");
    expect(tuned.draft?.draftRevision).toBe(1);
    expect(tuned.draft?.description).toContain("请多安排口语练习");
    expect(tuned.draft?.title).toBe(generated.draft.title);
    expect(tuned.draft?.versionBlueprints.map((b) => b.id)).toEqual(["v1", "v2", "v3"]);
    await expect(
      service.fineTune(generated.courseId, { feedback: "x", expectedDraftRevision: 0 }, "tune-key-5b")
    ).rejects.toMatchObject({ status: 409, code: "DRAFT_STALE" });
  });

  it("同 key 同 body 重放（写入成功但响应丢失）→ 返回现状、draftRevision 不变、反馈不重复并入；同 key 异 body → 409", async () => {
    const { service } = await makeService();
    const generated = await service.generateOutline({ userBrief: "我想学日语五十音" }, "gen-key-5r");
    const first = await service.fineTune(generated.courseId, { feedback: "请多口语", expectedDraftRevision: 0 }, "tune-key-r");
    expect(first.draft?.draftRevision).toBe(1);

    // 客户端没收到响应、原样重试（同 key、同 body、旧 expectedDraftRevision）
    const replay = await service.fineTune(generated.courseId, { feedback: "请多口语", expectedDraftRevision: 0 }, "tune-key-r");
    expect(replay.draft?.draftRevision).toBe(1); // 不再 +1
    const occurrences = replay.draft?.description.split("请多口语").length ?? 0;
    expect(occurrences - 1).toBe(1); // 反馈只并入一次

    await expect(
      service.fineTune(generated.courseId, { feedback: "别的反馈", expectedDraftRevision: 0 }, "tune-key-r")
    ).rejects.toMatchObject({ status: 409, code: "IDEMPOTENCY_KEY_REUSED" });
  });

  it("无 draft 但有激活修订（无快照阶段，spec §5.6）→ 从 current 派生工作副本再微调（fork 也吃幂等）", async () => {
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

    const tuned = await service.fineTune(generated.courseId, { feedback: "请加些复习环节", expectedDraftRevision: 0 }, "tune-key-6");
    expect(tuned.draft?.draftRevision).toBe(1);
    expect(tuned.draft?.description).toContain("请加些复习环节");
    expect(tuned.current?.syllabusRevisionId).toBe("syl-abcdef0123456789"); // 激活修订仍保留（锁定前可重激活）

    const replay = await service.fineTune(generated.courseId, { feedback: "请加些复习环节", expectedDraftRevision: 0 }, "tune-key-6");
    expect(replay.draft?.draftRevision).toBe(1);
  });

  it("未知课程 → COURSE_NOT_FOUND；空课程（无 draft 无 current）→ DRAFT_NOT_FOUND；未配置生成器 → AI_UNAVAILABLE", async () => {
    const { service, store } = await makeService();
    await expect(service.fineTune("cnope", { feedback: "x", expectedDraftRevision: 0 }, "tune-key-8")).rejects.toMatchObject({
      status: 404,
      code: "COURSE_NOT_FOUND"
    });
    const generated = await service.generateOutline({ userBrief: "我想学日语" }, "gen-key-8");
    await store.deleteDraft(generated.courseId);
    await expect(service.fineTune(generated.courseId, { feedback: "x", expectedDraftRevision: 0 }, "tune-key-8")).rejects.toMatchObject({
      status: 404,
      code: "DRAFT_NOT_FOUND"
    });

    const { service: noAi } = await makeService({ generator: null });
    const g = await noAi.generateOutline({ userBrief: "我想学日语" }, "gen-key-8b").catch(() => null);
    expect(g).toBeNull(); // 生成已因 AI_UNAVAILABLE 失败，无课程可微调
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

`src/modules/syllabus/syllabus-service.ts` 全文（激活/对账/恢复在 Task S-6/S-7 追加到本类）：

```ts
import { createHash } from "node:crypto";
import type {
  ActivatedSyllabusDTO,
  AiCourseSummaryRow,
  GenerateOutlineResult,
  OutlineDraft,
  SyllabusCourseOverviewDTO,
  SyllabusCourseRecord,
  SyllabusDraft,
  SyllabusDraftDTO,
  SyllabusManifest,
  SyllabusRevisionContent
} from "../../shared/syllabus-contracts.js";
import { AIGatewayError } from "../ai/ai-gateway.js";
import type { CourseLock } from "../authoring/course-lock.js";
import { AuthoringError } from "../authoring/errors.js";
import type { EventLog } from "../authoring/event-log.js";
import { courseIdFromKey } from "./ids.js";
import type { OutlineGenerateInput, OutlineGenerator } from "./outline-generator.js";
import type { SyllabusStore } from "./syllabus-store.js";

/** 局部 requestHash：与 authoring-service 的 3 行实现一致（架构决定：不跨模块导出再造共享依赖）。 */
function hashRequest(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

/** S-A 依赖：EventLog/CourseLock 由 app.ts 注入，与 AuthoringService 共享同一实例（架构决定 #5）。generator=null = 未配置 provider。 */
export interface SyllabusServiceDeps {
  store: SyllabusStore;
  generator: OutlineGenerator | null;
  events: EventLog;
  lock: CourseLock;
  /** reconcileActivate 隔离孤儿 rev-N 包的目标目录（Task S-6/S-7 使用）。 */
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

  /** 未配置 provider → 503 AI_UNAVAILABLE（绝不静默回落模板，v2 BLOCKER 1）。 */
  private requireGenerator(): OutlineGenerator {
    if (this.deps.generator === null) {
      throw new AuthoringError(
        503,
        "AI_UNAVAILABLE",
        "未配置 AI provider（需 AI_GATEWAY_BASE_URL 与 AI_GATEWAY_MODEL；开发离线模式可设 OUTLINE_GENERATOR=fake）"
      );
    }
    return this.deps.generator;
  }

  /** 生成统一入口：网关失败（AIGatewayError）映射 503 AI_UNAVAILABLE，其余原样上抛。 */
  private async runGenerator(input: OutlineGenerateInput): Promise<OutlineDraft> {
    const generator = this.requireGenerator();
    try {
      return await generator.generate(input);
    } catch (error) {
      if (error instanceof AIGatewayError) throw new AuthoringError(503, "AI_UNAVAILABLE", error.message);
      throw error;
    }
  }

  /** 读当前激活修订包；指针为空 / 包缺失或不可读 → null。 */
  private async readActivated(courseId: string): Promise<{ manifest: SyllabusManifest; content: SyllabusRevisionContent } | null> {
    const pointer = await this.deps.store.readCurrentPointer(courseId);
    if (pointer.syllabusRevisionId === null || pointer.revisionNumber === null) return null;
    return this.deps.store.readRevision(courseId, `rev-${pointer.revisionNumber}`);
  }

  /**
   * 生成大纲（架构决定 #8）：无 courseId，courseId 由 Idempotency-Key 确定性派生，
   * 重放同 key = 既有 course + draft 直接返回（不发事件、不调生成器）。全程课程级锁内。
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

      const outline = await this.runGenerator({ userBrief: brief, base: null });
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
   * NL 微调（spec §5.5「结合完整大纲上下文重新生成整份大纲」；架构决定 #8）：base = 现行
   * draft；无 draft 但有激活修订（且无任何快照阶段）→ 先派生工作副本（draftRevision 0，
   * title 取 course.json）再整份再生。幂等（PUT 必带 Idempotency-Key，spec §14.3）：
   * draft.lastRequest 记录最近一次成功写入的（key, requestHash）——同 key 同 body 重放返回
   * 现状（覆盖「写入成功但 HTTP 响应丢失」），同 key 异 body → 409 IDEMPOTENCY_KEY_REUSED。
   * draft.json 为单次原子写，天然无半写态：崩溃要么旧 draft（重试重放 applies 一次）、
   * 要么新 draft（lastRequest 已带凭据，重试直接返回现状）。
   */
  async fineTune(
    courseId: string,
    input: { feedback: string; expectedDraftRevision: number },
    idempotencyKey: string
  ): Promise<SyllabusCourseOverviewDTO> {
    const requestHash = hashRequest({ courseId, body: input });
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
      // 幂等重放：同 key 同 body → 上次写入已落盘，返回现状；同 key 异 body → 409
      if (draft.lastRequest !== undefined && draft.lastRequest.key === idempotencyKey) {
        if (draft.lastRequest.requestHash !== requestHash) {
          throw new AuthoringError(409, "IDEMPOTENCY_KEY_REUSED", "该 key 已用于不同的微调请求");
        }
        return this.buildOverview(courseId);
      }
      if (draft.draftRevision !== input.expectedDraftRevision) {
        throw new AuthoringError(409, "DRAFT_STALE");
      }
      const tuned = await this.runGenerator({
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
        updatedAt: new Date().toISOString(),
        lastRequest: { key: idempotencyKey, requestHash }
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
git commit -m "feat(syllabus): add SyllabusService generate/fineTune/overview/list with AI_UNAVAILABLE and keyed fine-tune"
```

Co-Authored-By: Claude <noreply@anthropic.com>

**Self-review checklist（提交前）**：`generator=null` → 503 AI_UNAVAILABLE 且不建课程（测试锁定，无模板回落）；fineTune 幂等凭据 `lastRequest` 只落 draft.json、不进 DTO；fork 路径同样吃幂等（先 fork 后查 lastRequest 的顺序保证重试时 draft 已在）；`hashRequest` 与 S-6 activate 共用同一实现（`{ courseId, body }`）；`saveCourse` 接收整条 record。

## Task S-6: 激活事件化闭环（activate / reconcileActivate / activationPackageCommitted / quarantine）+ 并发测试

在 Task S-5 的 `SyllabusService` 类上追加：`activate`（课程级锁内 appendStarted → durable mutation（原子 rev-N 包 → 指针 → 删 draft → 更新 course）→ completed）、`reconcileActivate`（§5.7 三支对账 + §15 反例，**全字段身份核对**，收尾全部成功才 completed）、`activationPackageCommitted`（manifest 身份全字段 + content.json 实际字节 sha）、`quarantineOrphansOf`/`quarantineRevision`。启动编排（startupRecovery/runSyllabusIntegrity）在 Task S-7。事件写与 AuthoringService **共享**的同一 EventLog（app.ts 注入，架构决定 #5）。错误码：`404 COURSE_NOT_FOUND`、`409 SYLLABUS_CHANGED`、`409 SYLLABUS_LOCKED`、`404 DRAFT_NOT_FOUND`、`409 DRAFT_STALE`、`409 IDEMPOTENCY_KEY_REUSED`。**并发测试（v2 修订）**：同课程不同 key 并发 activate、同 key 并发重放、最终恰好一个 current/revision。

**Files:**
- Modify: `apps/learning-studio/src/modules/syllabus/syllabus-service.ts`（导入区 + 类尾追加方法）
- Test: `apps/learning-studio/tests/syllabus/syllabus-activate.test.ts`（NEW）

**Interfaces:** `SyllabusService.activate(courseId, input, key): Promise<ActivateSyllabusResult>`、`reconcileActivate(event: IdempotencyEvent): Promise<void>`（S-7 startupRecovery 调用）；私有 `activationPackageCommitted`/`quarantineOrphansOf`/`quarantineRevision`（S-7 孤儿 sweep 复用 `quarantineRevision` 语义）。
**Consumes:** S-5 `SyllabusService`（requireCourse/buildOverview/hashRequest/readActivated）；S-2 `writeRevisionPackage`（原子包，返回 manifest）与 `contentSha256`；既有 `EventLog.appendStarted/appendTerminal/completedEvent/latestTerminal/startedEvents`。
**Produces:** S-7 恢复编排依赖的 `reconcileActivate`；S-14 崩溃窗口验收依赖的事件/包/指针语义。

- [ ] **Step 1: 写失败测试**

新建 `tests/syllabus/syllabus-activate.test.ts`：

```ts
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import type { ActivateSyllabusResult } from "../../src/shared/syllabus-contracts.js";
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
  it("全新课程：completed 事件 + 指针指向 target + draft 删除 + overview.current 生效 + 库行转 activated；无临时目录残留", async () => {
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

  it("过期令牌（expectedCurrent 与指针不一致）→ SYLLABUS_CHANGED（且无事件副作用）", async () => {
    const { service, events } = await makeService();
    const gen = await service.generateOutline({ userBrief: "我想学日语" }, "act-gen-2");
    await service.activate(gen.courseId, { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 0 }, "act-key-2");
    await expect(
      service.activate(gen.courseId, { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 0 }, "act-key-2b")
    ).rejects.toMatchObject({ status: 409, code: "SYLLABUS_CHANGED" });
    expect((await events.startedEvents()).filter((e) => e.key === "act-key-2b")).toHaveLength(0); // 令牌先于 appendStarted 拦下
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

  it("versions/<courseId> 已有已提交快照 → SYLLABUS_LOCKED（draft 保留、无事件副作用；空目录不算快照）", async () => {
    const { service, store, events } = await makeService();
    const gen = await service.generateOutline({ userBrief: "我想学日语" }, "act-gen-5");
    // 先只建空目录 → 不算快照，可正常激活路径继续（此处直接测锁定分支用完整 manifest）
    await mkdir(join(store.versionsRoot, gen.courseId, "syl-empty", "v1", "snap-empty"), { recursive: true });
    const emptyLocked = await service.getOverview(gen.courseId);
    expect(emptyLocked.locked).toBe(false);

    const snapDir = join(store.versionsRoot, gen.courseId, "syl-0123456789abcdef", "v1", "snap-t1");
    await mkdir(snapDir, { recursive: true });
    await writeFile(join(snapDir, "manifest.json"), JSON.stringify({ metadata: { snapshotId: "snap-t1" } }), "utf8");
    await expect(
      service.activate(gen.courseId, { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 0 }, "act-key-5")
    ).rejects.toMatchObject({ status: 409, code: "SYLLABUS_LOCKED" });
    expect(await store.readDraft(gen.courseId)).not.toBeNull();
    expect(await events.startedEvents()).toHaveLength(0);
  });

  it("fork 微调（无快照阶段允许重激活）→ rev-2，baseSyllabusRevisionId=rev-1 修订，历史 rev-1 保留", async () => {
    const { service, store } = await makeService();
    const gen = await service.generateOutline({ userBrief: "我想学日语五十音和自我介绍" }, "act-gen-6");
    const first = await service.activate(gen.courseId, { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 0 }, "act-key-6");
    const syl1 = first.overview.current!.syllabusRevisionId;
    const tuned = await service.fineTune(gen.courseId, { feedback: "请增加复习环节", expectedDraftRevision: 0 }, "tune-key-6");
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

describe("SyllabusService.activate 并发（课程级锁，v2 修订）", () => {
  it("同课程、不同 key、并发 activate → 恰好一个成功，另一个 SYLLABUS_CHANGED；最终恰好一个 current 与一个 rev 包", async () => {
    const { service, store, events } = await makeService();
    const gen = await service.generateOutline({ userBrief: "我想学日语" }, "conc-gen-1");
    const results = await Promise.allSettled([
      service.activate(gen.courseId, { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 0 }, "conc-act-a"),
      service.activate(gen.courseId, { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 0 }, "conc-act-b")
    ]);
    const fulfilled = results.filter((r) => r.status === "fulfilled") as PromiseFulfilledResult<ActivateSyllabusResult>[];
    const rejected = results.filter((r) => r.status === "rejected") as PromiseRejectedResult[];
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0].reason).toMatchObject({ status: 409, code: "SYLLABUS_CHANGED" });

    const winner = fulfilled[0].value;
    expect(await store.listRevisions(gen.courseId)).toEqual(["rev-1"]); // 恰好一个 rev 包
    const pointer = await store.readCurrentPointer(gen.courseId); // 恰好一个 current
    expect(pointer.syllabusRevisionId).toBe(winner.overview.current!.syllabusRevisionId);
    // 败者在 appendStarted 之前被乐观令牌拦下：只有一个激活 started 事件
    const started = (await events.startedEvents()).filter((e) => e.action === "syllabus-activate");
    expect(started).toHaveLength(1);
    expect(["conc-act-a", "conc-act-b"]).toContain(started[0].key);
  });

  it("同 key 并发重放 → 两次都成功且同一 syl id；最终恰好一个 rev-1", async () => {
    const { service, store } = await makeService();
    const gen = await service.generateOutline({ userBrief: "我想学日语" }, "conc-gen-2");
    const [a, b] = await Promise.all([
      service.activate(gen.courseId, { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 0 }, "conc-act-c"),
      service.activate(gen.courseId, { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 0 }, "conc-act-c")
    ]);
    expect(a.overview.current?.syllabusRevisionId).toBe(b.overview.current?.syllabusRevisionId);
    expect(await store.listRevisions(gen.courseId)).toEqual(["rev-1"]);
  });
});
```

- [ ] **Step 2: 运行确认失败**

Run: `pnpm exec vitest run tests/syllabus/syllabus-activate.test.ts`
Expected: FAIL（`activate is not a function` — S-5 的类尚无 activate）。

- [ ] **Step 3: 实现（对 syllabus-service.ts 做两个精确编辑）**

**Edit 1 — 替换文件顶部导入区**（把 Task S-5 写下的导入块整体换成下方内容）：

```ts
import { createHash } from "node:crypto";
import { mkdir, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import type {
  ActivatedSyllabusDTO,
  ActivationIdentity,
  ActivateSyllabusResult,
  AiCourseSummaryRow,
  GenerateOutlineResult,
  OutlineDraft,
  SyllabusCourseOverviewDTO,
  SyllabusCourseRecord,
  SyllabusCurrentPointer,
  SyllabusDraft,
  SyllabusDraftDTO,
  SyllabusManifest,
  SyllabusRevisionContent
} from "../../shared/syllabus-contracts.js";
import type { IdempotencyEvent } from "../../shared/authoring-contracts.js";
import { AIGatewayError } from "../ai/ai-gateway.js";
import type { CourseLock } from "../authoring/course-lock.js";
import { AuthoringError } from "../authoring/errors.js";
import type { EventLog } from "../authoring/event-log.js";
import { courseIdFromKey, newSyllabusRevisionId } from "./ids.js";
import type { OutlineGenerateInput, OutlineGenerator } from "./outline-generator.js";
import type { SyllabusStore } from "./syllabus-store.js";
```

（`hashRequest` 函数体不变，仍在导入区之下。）

**Edit 2 — 把下列方法追加进 `SyllabusService` 类体**（锚点 = Task S-5 中 `listAiCourses` 方法的收尾 `return rows; }` 与类结束 `}` 之间插入）：

```ts
  /**
   * 事件化激活（spec §5.6/§5.7）：课程级锁内完成 appendStarted → durable mutation → completed。
   * durable mutation 顺序：**原子 rev-N 包 rename 成功之后**才写 current.json 指针（指针绝不
   * 指向不存在/不完整包，spec §5.7），再删 draft、更新 course、写 completed。
   * 幂等闸：同 key 已完成 → 直接返回既有结果；同 key 已 started（上次崩溃）→ 先 reconcileActivate
   * 再决定（§15「绝不跳过 started 事件」）。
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
        // ① 原子 rev-N 包（.activating-<eventId>/ → 校验 → rename）
        await this.deps.store.writeRevisionPackage(courseId, revisionId, content, activation, pointer.syllabusRevisionId);
        // ② 包 rename 成功后才写指针（指针绝不指向不存在的包）
        const newPointer: SyllabusCurrentPointer = {
          syllabusRevisionId: targetSyllabusRevisionId,
          revisionNumber,
          activation
        };
        await this.deps.store.writeCurrentPointer(courseId, newPointer);
        // ③④ 收尾：删 draft、更新 course.currentSyllabusRevisionId（任一失败走 catch 对账）
        await this.deps.store.deleteDraft(courseId);
        const record = await this.requireCourse(courseId);
        await this.deps.store.saveCourse({ ...record, title: draft.title, currentSyllabusRevisionId: targetSyllabusRevisionId });
        // ⑤ completed 只在全部收尾成功后写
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
   * 激活崩溃闭环（spec §5.7 / §15）：只处理 syllabus-activate 的 started 事件（authoring 事件
   * 跳过，skip-guard）。三支判定（v2 修订：全字段身份核对 + 收尾不吞错）：
   * ① current.json 指向 target 且指针 activation identity（eventId/key/requestHash/target）与
   *    started 全同、rev-N 包完整（manifest 身份全字段匹配 + content.json 实际字节 sha 通过）
   *    → 依次执行收尾修复（删 draft → 更新 course.currentSyllabusRevisionId）后补 completed；
   *    **收尾任一步失败即抛出，事件保持 started**（不吞错、不先写 completed），下次对账重试；
   * ② current.json 指向 target 但身份不同（§15 反例）→ 保持 started，不补 completed、不隔离，
   *    交运维按日志裁决；
   * ③ current.json 指向别处/空 → 隔离与本次事件同 key+requestHash 的孤儿 rev 包，写 aborted
   *    （原大纲保持有效）。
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
      identity.requestHash === requestHash &&
      identity.targetSyllabusRevisionId === targetSyllabusRevisionId;

    if (pointer.syllabusRevisionId === targetSyllabusRevisionId) {
      if (!pointerIsOurs) return; // ② 身份不同 → 保持 started
      if (pointer.revisionNumber === null) return;
      if (!(await this.activationPackageCommitted(courseId, `rev-${pointer.revisionNumber}`, event))) return; // 包缺/身份不符/sha 不符 → 保持 started
      // ① 收尾修复：全部成功后才 completed；任一失败抛出 → 事件保持 started，供恢复继续处理
      await this.deps.store.deleteDraft(courseId);
      const record = await this.deps.store.readCourse(courseId);
      if (record === null) throw new Error(`course record missing during activation reconcile: ${courseId}`);
      if (record.currentSyllabusRevisionId !== targetSyllabusRevisionId) {
        await this.deps.store.saveCourse({ ...record, currentSyllabusRevisionId: targetSyllabusRevisionId });
      }
      await this.deps.events.appendTerminal(event, "completed", {
        syllabusRevisionId: pointer.syllabusRevisionId,
        revisionNumber: pointer.revisionNumber
      });
      return;
    }
    // ③ durable mutation 未完成：隔离孤儿包并写 aborted
    await this.quarantineOrphansOf(courseId, key, requestHash);
    await this.deps.events.appendTerminal(event, "aborted");
  }

  /**
   * rev-N 包对本次事件是否已提交（v2 修订：全字段身份核对）：
   * manifest 可读且 schema 合法；revisionId/revisionNumber/courseId 自洽；
   * activation 的 eventId/key/requestHash/targetSyllabusRevisionId 与事件全同；
   * content.json **实际字节** sha256 与 manifest.contentSha256 一致。
   */
  private async activationPackageCommitted(courseId: string, revisionId: string, event: IdempotencyEvent): Promise<boolean> {
    const manifest = await this.deps.store.readManifest(courseId, revisionId);
    if (manifest === null) return false;
    if (manifest.revisionId !== revisionId) return false;
    if (manifest.courseId !== event.courseId) return false;
    if (manifest.revisionNumber !== Number(revisionId.replace("rev-", ""))) return false;
    if (manifest.activation.eventId !== event.id) return false;
    if (manifest.activation.key !== event.key) return false;
    if (manifest.activation.requestHash !== event.requestHash) return false;
    if (manifest.activation.targetSyllabusRevisionId !== event.targetSyllabusRevisionId) return false;
    const actualSha = await this.deps.store.contentSha256(courseId, revisionId);
    return actualSha !== null && actualSha === manifest.contentSha256;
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
```

（保存后类尾应仍是单个 `}` 收束 `export class SyllabusService`。）

- [ ] **Step 4: 运行测试确认通过**

Run: `pnpm exec vitest run tests/syllabus/syllabus-activate.test.ts`
Expected: PASS（激活 7 例 + 并发 2 例全绿）。

- [ ] **Step 5: 回归**

Run: `pnpm exec vitest run tests/syllabus tests/authoring`
Expected: PASS（S-5 服务层测试不受追加方法影响）。

- [ ] **Step 6: typecheck**

Run: `pnpm typecheck`
Expected: PASS。

- [ ] **Step 7: 提交**

```bash
git add apps/learning-studio/src/modules/syllabus/syllabus-service.ts \
        apps/learning-studio/tests/syllabus/syllabus-activate.test.ts
git commit -m "feat(syllabus): evented activate with full-identity reconcile and concurrency tests"
```

Co-Authored-By: Claude <noreply@anthropic.com>

**Self-review checklist（提交前）**：durable mutation 顺序 = 原子包 rename → 指针 → 删 draft → course → completed（指针绝不指向不存在包）；`reconcileActivate` 身份核对含指针四元组 + manifest 全字段（eventId/key/requestHash/target/courseId/revisionId/revisionNumber）+ content.json 实际字节 sha；收尾无 `.catch(() => {})` 吞错——失败即抛、事件保持 started；并发测试锁定「不同 key 恰一胜出/同 key 双成功重放/最终恰一 rev」；`hashRequest` 对 `{ courseId, body }` 求哈希与 S-5 同源。

## Task S-7: 启动恢复与完整性（startupRecovery / runSyllabusIntegrity）+ 崩溃窗口/反例测试

在 `SyllabusService` 类上追加启动编排：`startupRecovery`（临时目录清理 → 逐个 `reconcileActivate`（S-6 的对账算法）→ 孤儿包 sweep → 非阻塞完整性）与 `runSyllabusIntegrity`。测试覆盖崩溃窗口 A/B、§15 反例、sha 完整性失败、skip-guard、孤儿 sweep 与完整性检查（v2 修订：`EventLog` 用**值导入**——测试在运行时 `new EventLog(...)`，`import type` 无运行时绑定会直接炸，BLOCKER 5）。

**Files:**
- Modify: `apps/learning-studio/src/modules/syllabus/syllabus-service.ts`（类尾追加两个方法）
- Test: `apps/learning-studio/tests/syllabus/syllabus-recovery.test.ts`（NEW）

**Interfaces:** `SyllabusService.startupRecovery(): Promise<{ reconciled: number; quarantined: string[] }>`、`runSyllabusIntegrity(): Promise<IntegrityResult>`；启动幂等（对已闭合事件 no-op）。
**Consumes:** S-6 `reconcileActivate`/`quarantineRevision`；S-2 `cleanupTempDirs`/`listCourseIds`/`listRevisions`/`readManifest`/`checkCourseIntegrity`；既有 `EventLog.startedEvents/completedEvent`。
**Produces:** S-8 app.ts 启动接线调用；S-14 崩溃窗口冷启动验收的恢复语义。

- [ ] **Step 1: 写失败测试**

新建 `tests/syllabus/syllabus-recovery.test.ts`：

```ts
import { mkdtemp, mkdir, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { CourseLock } from "../../src/modules/authoring/course-lock.js";
import { EventLog } from "../../src/modules/authoring/event-log.js";
import type { IdempotencyEvent } from "../../src/shared/authoring-contracts.js";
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
async function craftStarted(events: EventLog, courseId: string, key: string, target: string, requestHash = "a".repeat(64)): Promise<IdempotencyEvent> {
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

    // 二次启动幂等：已闭合事件不再产生任何动作
    const again = await service.startupRecovery();
    expect(again.reconciled).toBe(0);
    expect(again.quarantined).toEqual([]);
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

  it("§15 反例：current 指向 target 但 activation 身份不同（eventId/key/requestHash）→ 保持 started（不补 completed、不隔离）", async () => {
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

  it("完整性失败（content.json 字节被改、sha 与 manifest 不符）→ 保持 started；损坏包按孤儿 sweep 隔离，交运维裁决", async () => {
    const { service, store, events, quarantineRoot } = await makeService();
    const { courseId, content } = await generateContent(service, "我想学日语", "rec-d-gen");
    const target = "syl-cccceeee00002222";
    const started = await craftStarted(events, courseId, "rec-d-key", target);
    const identity = { eventId: started.id, key: "rec-d-key", requestHash: "a".repeat(64), targetSyllabusRevisionId: target };
    await store.writeRevisionPackage(courseId, "rev-1", content, identity, null);
    await store.writeCurrentPointer(courseId, { syllabusRevisionId: target, revisionNumber: 1, activation: identity });
    await writeFile(join(store.syllabusRoot, courseId, "rev-1", "content.json"), JSON.stringify({ ...content, description: "篡改" }), "utf8");

    await service.startupRecovery();
    expect(await events.latestTerminal("rec-d-key")).toBeNull(); // 不补 completed
    expect(await store.readDraft(courseId)).not.toBeNull(); // 不删 draft
    expect(await store.listRevisions(courseId)).toEqual([]); // 损坏包（无 completed 事件）按孤儿隔离
    expect(await readdir(quarantineRoot)).toContain(`${courseId}-rev-1`);
  });

  it("skip-guard：startupRecovery 忽略 authoring 事件（create/publish），不写 terminal", async () => {
    const { service, events } = await makeService();
    await events.appendStarted({ key: "auth-create-1", courseId: "cwhatever", action: "create", requestHash: "c".repeat(64) });
    await events.appendStarted({ key: "auth-publish-1", courseId: "cwhatever", action: "publish", requestHash: "c".repeat(64) });

    const { reconciled } = await service.startupRecovery();
    expect(reconciled).toBe(0);
    expect(await events.latestTerminal("auth-create-1")).toBeNull();
    expect(await events.latestTerminal("auth-publish-1")).toBeNull();
    const started = await events.startedEvents();
    expect(started.filter((e) => e.key === "auth-create-1" || e.key === "auth-publish-1")).toHaveLength(2);
  });

  it("孤儿 sweep：无 started 事件且 activation 无 completed 的遗留 rev 包也被隔离；残留 .activating-* 被清理", async () => {
    const { service, store, quarantineRoot } = await makeService();
    const { courseId, content } = await generateContent(service, "我想学日语", "rec-f-gen");
    const ghost = { eventId: "evt-ghost-1", key: "ghost-1", requestHash: "d".repeat(64), targetSyllabusRevisionId: "syl-0000abcdeeeeffff" };
    await store.writeRevisionPackage(courseId, "rev-1", content, ghost, null);
    // 事件日志中完全没有这条 key；另留一个崩溃 temp 残留
    await mkdir(join(store.syllabusRoot, courseId, ".activating-evt-ghost-2"), { recursive: true });

    const { quarantined } = await service.startupRecovery();
    expect(await store.listRevisions(courseId)).toEqual([]);
    expect(await readdir(quarantineRoot)).toContain(`${courseId}-rev-1`);
    expect(quarantined).toContain(`${courseId}-rev-1`);
    const residue = (await readdir(join(store.syllabusRoot, courseId))).filter((name) => name.startsWith(".activating-"));
    expect(residue).toEqual([]);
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

- [ ] **Step 2: 运行确认失败**

Run: `pnpm exec vitest run tests/syllabus/syllabus-recovery.test.ts`
Expected: FAIL（`startupRecovery is not a function` / `runSyllabusIntegrity is not a function`）。

- [ ] **Step 3: 实现（类尾追加两个方法）**

在 Task S-6 追加的 `quarantineRevision` 方法之后、类结束 `}` 之前插入（另需把导入区的 `IdempotencyEvent` 保留，并补充 `IntegrityCourseResult, IntegrityResult` 类型导入——见下方精确说明）：

**Edit 1 — 导入区补充**：在 `import type { IdempotencyEvent } from "../../shared/authoring-contracts.js";` 之后新增一行：

```ts
import type { IntegrityCourseResult, IntegrityResult } from "../../shared/api-contracts.js";
```

**Edit 2 — 类尾追加方法**：

```ts
  /**
   * 启动恢复（spec §5.7/§9.5，v2 拆分）：① 清残留 .activating-* 临时目录 →
   * ② 逐个对账 syllabus-activate 的 started 事件（S-6 reconcileActivate；authoring
   * 事件跳过，skip-guard）→ ③ 孤儿 sweep：activation 无同身份 completed 事件的 rev 包
   * 一律隔离 → ④ 非阻塞完整性（runSyllabusIntegrity 结果不抛出）。单个事件/包失败不
   * 阻塞启动：保留 started / 留在原地，下次启动再试。
   */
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
        // 对账中收尾失败（IO 等）不阻塞启动；保留 started，下次启动再试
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
          completed.action === "syllabus-activate" &&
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

- [ ] **Step 4: 运行测试确认通过**

Run: `pnpm exec vitest run tests/syllabus/syllabus-recovery.test.ts`
Expected: PASS（7 例全绿）。

- [ ] **Step 5: 回归 + typecheck**

Run: `pnpm exec vitest run tests/syllabus tests/authoring`
Expected: PASS。

Run: `pnpm typecheck`
Expected: PASS。

- [ ] **Step 6: 提交**

```bash
git add apps/learning-studio/src/modules/syllabus/syllabus-service.ts \
        apps/learning-studio/tests/syllabus/syllabus-recovery.test.ts
git commit -m "feat(syllabus): startup recovery sweep and integrity check for activation closure"
```

Co-Authored-By: Claude <noreply@anthropic.com>

**Self-review checklist（提交前）**：`EventLog` 是**值导入**（运行时 `new EventLog(...)`，BLOCKER 5 修复）；对账只在 `reconcileActivate`/`startupRecovery` 内发生且只对 syllabus-activate started 写 terminal（skip-guard 测试锁定）；窗口 A 断言「completed ⟹ draft 已删 + course 已更」（收尾不吞错的直接证据）；损坏包（sha 不符）→ 事件留 started + 包按孤儿隔离；二次启动幂等。

## Task S-8: Fastify 路由（syllabus-routes.ts）+ app.ts 共享锁/事件接线 + outlineGenerator 注入口

S-A 的五个端点（架构决定 #8）：`POST /api/authoring/syllabus/generate`（必带 Idempotency-Key，201）、`PUT /api/authoring/courses/:courseId/syllabus`（微调，**必带 Idempotency-Key**，spec §14.3）、`POST /api/authoring/courses/:courseId/syllabus/activate`（必带 key，200 返回 overview）、`GET /api/authoring/courses/:courseId/syllabus`（overview）、`GET /api/authoring/syllabus/courses`（库行）。路由层只做三类事：courseId slug 字符集守卫、Idempotency-Key 提取、zod 请求体解析（400 INVALID_DRAFT，永不当 500）——全部复用 authoring-routes 的 guard 模式。**app.ts 把单个 EventLog + CourseLock 提升为共享实例**（架构决定 #5，S-B 生成/激活同锁串行），并新增 `outlineGenerator` 注入口：缺省按环境装配（`createOutlineGeneratorFromEnv`，未配置 → null → 503 AI_UNAVAILABLE），测试/开发显式注入（Fake 仅此途径进入运行态）。启动时依次跑 authoring → syllabus 两个 startupRecovery。

**Files:**
- Create: `apps/learning-studio/src/modules/syllabus/syllabus-routes.ts`
- Modify: `apps/learning-studio/src/server/app.ts`
- Test: `apps/learning-studio/tests/syllabus/syllabus-routes.test.ts`

**Interfaces:** `registerSyllabusRoutes(app, service)`；`BuildServerOptions.outlineGenerator?: OutlineGenerator | null`（undefined = 按 env 装配；null = 强制未配置；传入实例 = 测试/开发显式注入）。
**Consumes:** S-1 zod schema；S-5 服务方法；S-4 `createOutlineGeneratorFromEnv`/`OutlineGenerator`；既有 authoring-routes guard 模式、`AuthoringError`。
**Produces:** S-9 client 与 S-10..S-13 页面调用的 HTTP 端点；S-14 验收的整链 HTTP。

- [ ] **Step 1: 写失败测试**

新建 `tests/syllabus/syllabus-routes.test.ts`：

```ts
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { buildServer } from "../../src/server/app.js";
import { createFakeCatalog } from "../authoring/fake-catalog.js";
import { FakeOutlineGenerator } from "../../src/modules/syllabus/outline-generator.js";
import type { OutlineGenerator } from "../../src/modules/syllabus/outline-generator.js";

const tempRoots: string[] = [];
afterAll(async () => {
  await Promise.all(tempRoots.map((root) => rm(root, { recursive: true, force: true })));
});

async function makeApp(options: { outline?: OutlineGenerator | null } = {}) {
  const runtimeRoot = await mkdtemp(join(tmpdir(), "syllabus-routes-"));
  tempRoots.push(runtimeRoot);
  const app = await buildServer({
    catalog: createFakeCatalog(),
    runtimeRoot,
    // 测试默认显式注入 Fake（离线、确定性）；显式 null 用于 AI_UNAVAILABLE 用例
    outlineGenerator: options.outline === undefined ? new FakeOutlineGenerator() : options.outline
  });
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

  it("未配置生成器（outlineGenerator=null）→ generate 503 AI_UNAVAILABLE（不静默回落模板）", async () => {
    const { app } = await makeApp({ outline: null });
    const res = await generate(app, "g-noai", "我想学日语");
    expect(res.statusCode).toBe(503);
    expect(res.json().code).toBe("AI_UNAVAILABLE");
    const lib = await app.inject({ method: "GET", url: "/api/authoring/syllabus/courses" });
    expect(lib.json().courses).toHaveLength(0); // 未建课程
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

  it("overview GET + fineTune happy（draftRevision 1、反馈并入、PUT 必带 key）+ 过期乐观锁 409 DRAFT_STALE + 同 key 重放", async () => {
    const { app } = await makeApp();
    const gen = await generate(app, "g3");
    const courseId = gen.json().courseId;

    const overview = await app.inject({ method: "GET", url: `/api/authoring/courses/${courseId}/syllabus` });
    expect(overview.statusCode).toBe(200);
    expect(overview.json().draft.draftRevision).toBe(0);

    // PUT 缺 key → 400
    const noKey = await app.inject({ method: "PUT", url: `/api/authoring/courses/${courseId}/syllabus`, payload: { feedback: "x", expectedDraftRevision: 0 } });
    expect(noKey.statusCode).toBe(400);

    const stale = await app.inject({ method: "PUT", url: `/api/authoring/courses/${courseId}/syllabus`, headers: { "idempotency-key": "t1" }, payload: { feedback: "x", expectedDraftRevision: 5 } });
    expect(stale.statusCode).toBe(409);
    expect(stale.json().code).toBe("DRAFT_STALE");

    const tuned = await app.inject({ method: "PUT", url: `/api/authoring/courses/${courseId}/syllabus`, headers: { "idempotency-key": "t1" }, payload: { feedback: "请多安排口语练习", expectedDraftRevision: 0 } });
    expect(tuned.statusCode).toBe(200);
    expect(tuned.json().draft.draftRevision).toBe(1);
    expect(tuned.json().draft.description).toContain("请多安排口语练习");

    // 同 key 同 body 重放（响应丢失重试）→ 200、draftRevision 仍 1
    const replay = await app.inject({ method: "PUT", url: `/api/authoring/courses/${courseId}/syllabus`, headers: { "idempotency-key": "t1" }, payload: { feedback: "请多安排口语练习", expectedDraftRevision: 0 } });
    expect(replay.statusCode).toBe(200);
    expect(replay.json().draft.draftRevision).toBe(1);

    // 同 key 异 body → 409
    const reused = await app.inject({ method: "PUT", url: `/api/authoring/courses/${courseId}/syllabus`, headers: { "idempotency-key": "t1" }, payload: { feedback: "别的", expectedDraftRevision: 0 } });
    expect(reused.statusCode).toBe(409);
    expect(reused.json().code).toBe("IDEMPOTENCY_KEY_REUSED");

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

  it("无快照阶段 fork 重激活（HTTP 全链）：rev-1 → 微调（带 key）→ rev-2（base=rev-1）", async () => {
    const { app } = await makeApp();
    const gen = await generate(app, "g6");
    const courseId = gen.json().courseId;

    const act1 = await app.inject({ method: "POST", url: `/api/authoring/courses/${courseId}/syllabus/activate`, headers: { "idempotency-key": "a6a" }, payload: { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 0 } });
    const syl1 = act1.json().overview.current.syllabusRevisionId;

    const tuned = await app.inject({ method: "PUT", url: `/api/authoring/courses/${courseId}/syllabus`, headers: { "idempotency-key": "t6" }, payload: { feedback: "请增加复习环节", expectedDraftRevision: 0 } });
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

  // 微调（spec §14.3：Idempotency-Key 必带——同键同体重放、同键异体 409，服务层凭 draft.lastRequest 判定）
  app.put("/api/authoring/courses/:courseId/syllabus", async (request, reply) => {
    return guard(reply, async () => {
      const parsed = fineTuneBodySchema.safeParse(request.body);
      if (!parsed.success) throw new AuthoringError(400, "INVALID_DRAFT", "请求体需含 feedback 与 expectedDraftRevision");
      const { feedback, expectedDraftRevision } = parsed.data;
      return service.fineTune(courseParam(request), { feedback, expectedDraftRevision }, idempotencyKey(request.headers));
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

**3b. 修改 `src/server/app.ts`。** 把第 9–14 行的 authoring 导入块替换为（追加 syllabus 导入）：

```ts
import { AuthoringService } from "../modules/authoring/authoring-service.js";
import { registerAuthoringRoutes } from "../modules/authoring/authoring-routes.js";
import { CourseLock } from "../modules/authoring/course-lock.js";
import { DraftStore } from "../modules/authoring/draft-store.js";
import { EventLog } from "../modules/authoring/event-log.js";
import { PublishedStore } from "../modules/authoring/published-store.js";
import { createOutlineGeneratorFromEnv } from "../modules/syllabus/outline-provider.js";
import type { OutlineGenerator } from "../modules/syllabus/outline-generator.js";
import { registerSyllabusRoutes } from "../modules/syllabus/syllabus-routes.js";
import { SyllabusService } from "../modules/syllabus/syllabus-service.js";
import { SyllabusStore } from "../modules/syllabus/syllabus-store.js";
```

在 `BuildServerOptions` 中新增一个字段（`webRoot?: string;` 之前）：

```ts
  /** 显式注入大纲生成器（测试/开发）；缺省按环境装配（AI_GATEWAY_* / OUTLINE_GENERATOR=fake），未配置 → null（AI_UNAVAILABLE）。 */
  outlineGenerator?: OutlineGenerator | null;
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
      // 正常运行 = 环境装配的真实 provider；未配置 = null（503 AI_UNAVAILABLE，不回落模板）。
      // Fake 只能经本参数显式注入（测试/开发）——v2 BLOCKER 1 修订。
      generator: options.outlineGenerator !== undefined ? options.outlineGenerator : createOutlineGeneratorFromEnv(process.env),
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
Expected: PASS（6 例全绿）。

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
git commit -m "feat(syllabus): expose syllabus routes with keyed fine-tune and AI provider wiring"
```

Co-Authored-By: Claude <noreply@anthropic.com>

**Self-review checklist（提交前）**：PUT 微调也走 `idempotencyKey(request.headers)`（spec §14.3 对齐，v2 IMPORTANT 修订）；路由不复制服务语义——只有 slug 守卫 + key 提取 + zod 解析；`outlineGenerator=null` → 503 AI_UNAVAILABLE 且不建课程（测试锁定）；测试显式注入 Fake，环境变量不影响测试结果；generate 返回 201、其余 200，库端点包 `{ courses }` 信封（S-9 client 同形）。

## Task S-9: web syllabus client（typed fetch）

制作端新页面的 HTTP 客户端，镜像 authoring-client 的模式（同一个 `ApiError` 类、本地私有 `request` / `idempotencyHeaders`）。服务端错误经 `ApiError.status/code` 暴露给 UI 分派（S-10..S-12 对 `409 SYLLABUS_CHANGED`/`DRAFT_STALE`/`503 AI_UNAVAILABLE` 显示引导文案，其余按 code 渲染）。**fineTune 也带 Idempotency-Key**（v2 修订：同键同体重放的凭据由调用方绑定「意图签名」生成）。

**Files:**
- Create: `apps/learning-studio/src/web/api/syllabus-client.ts`
- Test: `apps/learning-studio/tests/web/syllabus-client.test.ts`

**Interfaces:** `SyllabusClient`（`generate`/`getOverview`/`fineTune(courseId, feedback, expectedDraftRevision, idempotencyKey)`/`activate`/`listAiCourses`）、`createSyllabusClient()`。
**Consumes:** S-1 DTO 契约；既有 `authoring-client.ApiError`；S-8 端点形状。
**Produces:** S-10/S-11/S-12/S-13 页面唯一 HTTP 出口。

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

  it("fineTune 以 PUT 发送 feedback/expectedDraftRevision 并携带 Idempotency-Key（v2）", async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ ...overview, draft: { ...overview.draft, draftRevision: 1 } }));
    vi.stubGlobal("fetch", fetchMock);
    const client = createSyllabusClient();
    const result = await client.fineTune("cabc", "请多安排口语练习", 0, "tune-key-1");
    expect(result.draft?.draftRevision).toBe(1);
    expect(fetchMock).toHaveBeenCalledWith("/api/authoring/courses/cabc/syllabus", expect.objectContaining({
      method: "PUT",
      headers: expect.objectContaining({ "Idempotency-Key": "tune-key-1" }),
      body: expect.stringContaining("请多安排口语练习")
    }));
    vi.unstubAllGlobals();
  });

  it("activate 返回 { courseId, overview }；409 SYLLABUS_CHANGED / 503 AI_UNAVAILABLE 映射为 ApiError", async () => {
    const okFetch = vi.fn(async () => jsonResponse({ courseId: "cabc", overview }));
    vi.stubGlobal("fetch", okFetch);
    const client = createSyllabusClient();
    const result = await client.activate("cabc", { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 0 }, "act-key-1");
    expect(result.overview.courseId).toBe("cabc");
    expect(okFetch).toHaveBeenCalledWith("/api/authoring/courses/cabc/syllabus/activate", expect.objectContaining({ headers: expect.objectContaining({ "Idempotency-Key": "act-key-1" }) }));
    vi.unstubAllGlobals();

    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ code: "SYLLABUS_CHANGED" }, 409)));
    await expect(client.activate("cabc", { expectedCurrentSyllabusRevisionId: "syl-x", expectedDraftRevision: 0 }, "act-key-2")).rejects.toMatchObject({ status: 409, code: "SYLLABUS_CHANGED" });
    vi.unstubAllGlobals();

    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ code: "AI_UNAVAILABLE" }, 503)));
    await expect(client.fineTune("cabc", "再改改", 0, "tune-key-2")).rejects.toMatchObject({ status: 503, code: "AI_UNAVAILABLE" });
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

- [ ] **Step 2: 运行测试确认失败**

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
  /** 微调也走 Idempotency-Key（spec §14.3）：key 由页面绑定「意图签名」（同反馈重试复用、变更换新）。 */
  fineTune(courseId: string, feedback: string, expectedDraftRevision: number, idempotencyKey: string): Promise<SyllabusCourseOverviewDTO>;
  activate(courseId: string, body: { expectedCurrentSyllabusRevisionId: string | null; expectedDraftRevision: number }, idempotencyKey: string): Promise<ActivateSyllabusResult>;
  listAiCourses(): Promise<AiCourseSummaryRow[]>;
}

export function createSyllabusClient(): SyllabusClient {
  const esc = encodeURIComponent;
  return {
    generate: (userBrief, key) =>
      request(`/api/authoring/syllabus/generate`, { method: "POST", headers: idempotencyHeaders(key), body: JSON.stringify({ userBrief }) }),
    getOverview: (courseId) => request(`/api/authoring/courses/${esc(courseId)}/syllabus`),
    fineTune: (courseId, feedback, expectedDraftRevision, key) =>
      request(`/api/authoring/courses/${esc(courseId)}/syllabus`, { method: "PUT", headers: idempotencyHeaders(key), body: JSON.stringify({ feedback, expectedDraftRevision }) }),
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
git commit -m "feat(syllabus): add typed web syllabus client with keyed fine-tune"
```

Co-Authored-By: Claude <noreply@anthropic.com>

**Self-review checklist（提交前）**：与 authoring-client 共享 `ApiError`；`fineTune` 第四参 key 必传（类型层强制，S-11 页面绑定意图签名）；fetch 失败 → `status 0`（网络层）与 HTTP 错误 → `code` 两级语义对齐既有 client；`listAiCourses` 解包 `{ courses }` 与 S-8 路由一致。

## Task S-10: NlSyllabusCreatePage（NL 描述 → 生成）+ 路由 `/author/syllabus/new` → 【UI 暂停点 #A】

NL 大纲生成入口（spec §3.1 第 1 步、§16「NL 大纲页 = 唯一的常规 create 入口」）。页面：一个 textarea（学习目标描述）+「生成大纲」；成功后在**页内**显示完成摘要（课程名称 / 课程 ID / draftRevision 0）并提示审阅在下一步提供——**不**导航到尚未实现的审阅流程（S-12 才把成功处理改为跳转 `/author/syllabus/:courseId`）。幂等 key 绑定「最近一次提交的描述」：描述未变重试复用同 key（重放语义），用户改了描述则自动换新 key；服务端 `IDEMPOTENCY_KEY_REUSED` 时给出可读文案并强制下次换新；**`503 AI_UNAVAILABLE` 显示受控文案**（未配置/网关失败，不回落模板）。任务在提交后进入 **UI 暂停点 #A**（旧向导/地图发布主线仍保持暂停；审阅通过前不进入 S-11）。

**Files:**
- Create: `apps/learning-studio/src/web/pages/NlSyllabusCreatePage.tsx`
- Modify: `apps/learning-studio/src/web/app/App.tsx`（导入 + 一条路由）
- Test: `apps/learning-studio/tests/web/nl-syllabus-create.test.tsx`

**Interfaces:** `NlSyllabusCreatePage`（props：`client?: SyllabusClient` 注入口）；路由 `/author/syllabus/new`。
**Consumes:** S-9 `createSyllabusClient`/`SyllabusClient`；既有 `ApiError`；App.tsx 路由壳。
**Produces:** S-12 改写为「成功 → 跳转」的基线页面与测试；S-13 侧栏/库页的「用 AI 创建大纲」入口目标。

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

  it("AI_UNAVAILABLE（未配置/网关失败）显示受控文案，可重试且同描述复用同一 key（v2）", async () => {
    let calls = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "/api/authoring/syllabus/generate" && init?.method === "POST") {
        calls += 1;
        if (calls === 1) return json({ code: "AI_UNAVAILABLE", message: "未配置 AI provider" }, 503);
        return json(GENERATED, 201);
      }
      return json({ code: "NOT_FOUND" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    renderPage();
    await user.type(screen.getByLabelText(/你的学习目标/), "我想学日语五十音");
    await user.click(screen.getByRole("button", { name: "生成大纲" }));

    expect(await screen.findByText(/AI 服务不可用/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "重试" }));
    expect(await screen.findByRole("heading", { name: "生成完成" })).toBeInTheDocument();

    const generateCalls = fetchMock.mock.calls.filter(([url]) => url === "/api/authoring/syllabus/generate");
    const key1 = (generateCalls[0][1] as RequestInit)?.headers as Record<string, string>;
    const key2 = (generateCalls[1][1] as RequestInit)?.headers as Record<string, string>;
    expect(key2["Idempotency-Key"]).toBe(key1["Idempotency-Key"]);
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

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
  if (error instanceof ApiError && error.code === "AI_UNAVAILABLE") {
    return "AI 服务不可用：未配置或暂时无法访问，请稍后重试（管理员需配置 AI_GATEWAY_* 环境变量）";
  }
  return error instanceof Error ? error.message : "生成失败";
}

/**
 * NL 大纲入口（spec §3.1 第 1 步）：一句话描述 → 生成大纲。幂等 key 绑定
 * 「最近一次提交的描述」：描述未变时重试复用同 key（重放语义），描述变了则
 * 自动换新 key；IDEMPOTENCY_KEY_REUSED / AI_UNAVAILABLE 之外的失败不清空绑定。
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
Expected: PASS（新增 4 例 + 既有 web 测试全绿，App.tsx 只增不改无回归）。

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

- [ ] **【UI 暂停点 #A】** 提交后**暂停执行**。向用户报告：改动文件路径、commit SHA、自查结果。**等待界面审阅批准后再进入 Task S-11**；Task 19–23 保持暂停；不开始旧向导/发布主线的恢复。

**Self-review checklist（提交前）**：成功态只做页内摘要、不链接尚不存在的 `/author/syllabus/:courseId`（S-12 把成功处理改为导航到该页）；幂等 key 由描述绑定 + 409 复位（测试锁定）；AI_UNAVAILABLE 文案受控且重试复用同 key（测试锁定）；错误文案全中文；`crypto.randomUUID()` 在事件回调里调用（非 render）。

## Task S-11: 课程大纲页 · 草稿审阅（SyllabusCoursePage 草稿态 + 微调）【v2 拆分 1/2】

一条路由 `/author/syllabus/:courseId` 的第一段：**草稿审阅态**（spec §3.1 第 2–4 步）。本任务交付：加载 overview、渲染大纲内容/课程规范/学习路线蓝图（不显示「开始 v1」——尚未激活）、**微调表单（PUT 带 Idempotency-Key，意图签名绑定）**、错误分派（含 `AI_UNAVAILABLE`）、锁定态与「已激活」过渡形态的最小渲染。激活按钮、已激活路线页完整形态、fork 微调与 NL 成功跳转在 Task S-12。

视图状态判定（来自 `SyllabusCourseOverviewDTO`）：
- **草稿审阅态**（`!locked && draft !== null`）：大纲内容 + 课程规范 + 学习路线蓝图 + 微调表单（`expectedDraftRevision = draft.draftRevision`）。
- **已激活态**（`current !== null`）：本任务先渲染最小形态（标题/修订号/内容/规范/路线，无操作入口）；S-12 升级为完整路线页（禁用的「开始 v1」、fork 微调）。
- **锁定态**（`locked`）：锁定提示，隐藏一切修改入口。

错误分派（`ApiError.code` → 文案 + 是否自动重载）：`SYLLABUS_CHANGED`/`DRAFT_STALE`/`DRAFT_NOT_FOUND`/`SYLLABUS_LOCKED`/`IDEMPOTENCY_KEY_REUSED` →「文案 + reload()」刷新到最新状态；`AI_UNAVAILABLE` → 受控文案、不重载；其余按 message 展示。微调幂等 key 绑定「意图签名」`courseId | expectedDraftRevision | feedback`（同反馈重试复用同 key、变化自动换新，与 S-10 描述绑定同构）。获取 URL：`GET/PUT /api/authoring/courses/:courseId/syllabus`；GET 无 method（镜像 map-editor 测试判定）。

**Files:**
- Create: `apps/learning-studio/src/web/pages/SyllabusCoursePage.tsx`
- Create: `apps/learning-studio/tests/web/syllabus-course-page.test.tsx`
- Modify: `apps/learning-studio/src/web/app/App.tsx`（导入 + 路由）

**Interfaces:** `SyllabusCoursePage`（本任务形态：草稿审阅 + 最小已激活 + 锁定）；路由 `/author/syllabus/:courseId`。
**Consumes:** S-9 `createSyllabusClient`（`fineTune` 四参签名）；S-1 DTO；既有 `ApiError`。
**Produces:** S-12 在此页面/测试上升级为完整激活路线页。

- [ ] **Step 1: 写失败测试**

新建 `tests/web/syllabus-course-page.test.tsx`（全文；fetch-stub 风格镜像 course-map-editor.test.tsx）：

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

describe("课程大纲页 · 草稿审阅（S-11）", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("草稿态：展示审阅内容并保存微调（expectedDraftRevision 取当前草稿修订、PUT 带 Idempotency-Key）", async () => {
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
    expect(screen.queryByRole("button", { name: /开始 v1/ })).not.toBeInTheDocument(); // 尚未激活，无起点
    expect(screen.queryByRole("button", { name: /激活大纲/ })).not.toBeInTheDocument(); // S-12 才接

    await user.type(screen.getByLabelText(/微调反馈/), "请多安排口语练习");
    await user.click(screen.getByRole("button", { name: /保存微调/ }));

    expect(await screen.findByText("微调后的草稿描述")).toBeInTheDocument();
    const put = fetchMock.mock.calls.find(([url, init]) => url === OVERVIEW_URL && init?.method === "PUT");
    const headers = (put?.[1] as RequestInit)?.headers as Record<string, string>;
    expect(headers["Idempotency-Key"]).toBeTruthy(); // PUT 必带 key（v2）
    const sent = JSON.parse(String(put?.[1]?.body)) as { feedback: string; expectedDraftRevision: number };
    expect(sent).toMatchObject({ expectedDraftRevision: 2 });
    expect(sent.feedback).toContain("口语练习");
  });

  it("微调网络失败可重试，同反馈复用同一 Idempotency-Key；变化反馈换新 key", async () => {
    let calls = 0;
    let current = DRAFT_ONLY;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === OVERVIEW_URL && !init?.method) return json(current);
      if (url === OVERVIEW_URL && init?.method === "PUT") {
        calls += 1;
        if (calls === 1) return json({ code: "INTERNAL" }, 500);
        current = { ...current, draft: { ...current.draft!, description: "微调后的草稿描述", draftRevision: 3 } };
        return json(current);
      }
      return json({ code: "NOT_FOUND" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    renderPage();

    await screen.findByRole("button", { name: /保存微调/ });
    await user.type(screen.getByLabelText(/微调反馈/), "请多安排口语练习");
    await user.click(screen.getByRole("button", { name: /保存微调/ }));
    expect(await screen.findByText(/请求失败/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "重试" }));
    expect(await screen.findByText("微调后的草稿描述")).toBeInTheDocument();

    const puts = fetchMock.mock.calls.filter(([url, init]) => url === OVERVIEW_URL && init?.method === "PUT");
    const key1 = (puts[0][1] as RequestInit).headers as Record<string, string>;
    const key2 = (puts[1][1] as RequestInit).headers as Record<string, string>;
    expect(key2["Idempotency-Key"]).toBe(key1["Idempotency-Key"]); // 同反馈重试复用
  });

  it("DRAFT_STALE：显示引导文案并自动刷新到最新", async () => {
    let current = DRAFT_ONLY;
    const CHANGED: SyllabusCourseOverviewDTO = {
      ...DRAFT_ONLY,
      draft: { ...DRAFT_ONLY.draft!, description: "另一窗口已更新的草稿", draftRevision: 3 }
    };
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === OVERVIEW_URL && !init?.method) return json(current);
      if (url === OVERVIEW_URL && init?.method === "PUT") {
        current = CHANGED; // 模拟另一窗口先更新了大纲
        return json({ code: "DRAFT_STALE" }, 409);
      }
      return json({ code: "NOT_FOUND" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    renderPage();

    await screen.findByRole("button", { name: /保存微调/ });
    await user.type(screen.getByLabelText(/微调反馈/), "改改");
    await user.click(screen.getByRole("button", { name: /保存微调/ }));

    expect(await screen.findByText(/草稿已在其他窗口更新/)).toBeInTheDocument();
    expect(await screen.findByText("另一窗口已更新的草稿")).toBeInTheDocument();
  });

  it("AI_UNAVAILABLE：显示受控文案（不自动重载）", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === OVERVIEW_URL && !init?.method) return json(DRAFT_ONLY);
      if (url === OVERVIEW_URL && init?.method === "PUT") return json({ code: "AI_UNAVAILABLE" }, 503);
      return json({ code: "NOT_FOUND" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    renderPage();

    await screen.findByRole("button", { name: /保存微调/ });
    await user.type(screen.getByLabelText(/微调反馈/), "再改改");
    await user.click(screen.getByRole("button", { name: /保存微调/ }));

    expect(await screen.findByText(/AI 服务不可用/)).toBeInTheDocument();
    expect(fetchMock.mock.calls.filter(([url, init]) => url === OVERVIEW_URL && !init?.method)).toHaveLength(1); // 未触发 reload
  });

  it("已激活（过渡形态）：最小渲染修订号与内容，无任何操作入口（完整路线页在 S-12）", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === OVERVIEW_URL) return json(ACTIVATED);
      return json({ code: "NOT_FOUND" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    renderPage();

    expect(await screen.findByRole("heading", { name: /课程大纲（已激活）/ })).toBeInTheDocument();
    expect(screen.getByText(/修订 #1/)).toBeInTheDocument();
    expect(screen.getByText(/状态：已激活/)).toBeInTheDocument();
    expect(screen.getByText("面向零基础学员的日语入门大纲（已激活）。")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /保存微调/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /开始 v1/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /微调当前大纲/ })).not.toBeInTheDocument();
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
    expect(screen.queryByRole("button", { name: /保存微调/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /微调当前大纲/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /激活大纲/ })).not.toBeInTheDocument();
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm exec vitest run tests/web/syllabus-course-page.test.tsx`
Expected: FAIL（`SyllabusCoursePage` 不存在）。

- [ ] **Step 3: 最小实现**

**3a. 新建 `src/web/pages/SyllabusCoursePage.tsx` 全文（S-11 形态）：**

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
      case "AI_UNAVAILABLE":
        return { message: "AI 服务不可用：未配置或暂时无法访问，请稍后重试", reload: false };
      case "COURSE_NOT_FOUND":
        return { message: "课程不存在或已被删除", reload: false };
      default:
        return { message: error.message, reload: false };
    }
  }
  return { message: error instanceof Error ? error.message : "操作失败", reload: false };
}

/** 学习路线蓝图卡：大纲确认后停止于此（spec §5.2）。S-11 不渲染「开始 v1」起点（未激活）。 */
function BlueprintList({ blueprints }: { blueprints: VersionBlueprint[] }) {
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
  const [actionRetry, setActionRetry] = useState<(() => void) | null>(null);
  const [busy, setBusy] = useState<"tune" | null>(null);
  const [feedback, setFeedback] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  // 微调幂等 key 绑定「意图签名」：courseId/期望修订/反馈任一变化自动换 key（与 S-10 描述绑定同构）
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
    const sig = `${courseId}|${expectedDraftRevision}|${trimmed}`;
    const key = attempt?.sig === sig ? attempt.key : crypto.randomUUID();
    if (attempt?.sig !== sig) setAttempt({ sig, key });
    setBusy("tune");
    setActionError(null);
    setActionRetry(null);
    try {
      setOverview(await client.fineTune(courseId, trimmed, expectedDraftRevision, key));
      setFeedback("");
    } catch (error) {
      const { message, reload: shouldReload } = actionMessage(error);
      setActionError(message);
      setActionRetry(() => () => void submitTune(expectedDraftRevision));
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
          {actionRetry !== null && (
            <button type="button" className="button secondary" disabled={busy !== null} onClick={actionRetry}>
              重试
            </button>
          )}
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
          <BlueprintList blueprints={draft.versionBlueprints} />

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
            <p className="muted">微调由 AI 结合完整大纲上下文重新生成整份草案；激活入口将在下一步提供。</p>
          </form>
        </div>
      ) : current !== null ? (
        <div>
          <h2>课程大纲（已激活）</h2>
          <p className="page-meta">
            修订 #{current.revisionNumber} · 激活于 {formatTime(current.activatedAt)}
          </p>
          <p>{current.content.description}</p>

          <h3>课程规范</h3>
          <NormsList norms={current.content.teachingNorms} />

          <h3>学习路线</h3>
          <BlueprintList blueprints={current.content.versionBlueprints} />
          <p className="muted">版本学习入口将在下一版本接入（S-C）。</p>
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

**3b. 修改 `src/web/app/App.tsx` 两处：**

导入（在 `NlSyllabusCreatePage` 导入行后新增）：

```tsx
import { SyllabusCoursePage } from "../pages/SyllabusCoursePage.js";
```

路由（在 S-10 的 `/author/syllabus/new` 路由行后新增）：

```tsx
              <Route path="/author/syllabus/:courseId" element={<SyllabusCoursePage />} />
```

- [ ] **Step 4: 运行测试确认通过**

Run: `pnpm exec vitest run tests/web/syllabus-course-page.test.tsx tests/web`
Expected: PASS（新增 6 例 + 既有 web 测试全绿）。

- [ ] **Step 5: typecheck**

Run: `pnpm typecheck`
Expected: PASS。

- [ ] **Step 6: 提交**

```bash
git add apps/learning-studio/src/web/pages/SyllabusCoursePage.tsx \
        apps/learning-studio/src/web/app/App.tsx \
        apps/learning-studio/tests/web/syllabus-course-page.test.tsx
git commit -m "feat(syllabus): add course outline draft review page with keyed fine-tune"
```

Co-Authored-By: Claude <noreply@anthropic.com>

**Self-review checklist（提交前）**：微调用 `draft.draftRevision`、PUT 带 Idempotency-Key 且同反馈重试复用（测试锁定）；错误分派覆盖全部新错误码（含 AI_UNAVAILABLE 不重载）；锁定态隐藏微调入口；已激活为最小过渡形态、无操作入口（S-12 升级）；GET 无 method 的 fetch-stub 判定与 map-editor 测试一致。

## Task S-12: 课程大纲页 · 激活与路线页 + NL 成功跳转 → 【UI 暂停点 #B】【v2 拆分 2/2】

升级 S-11 的页面为完整形态，接通 S-A 主流程后半（spec §3.1 第 5 步）：草稿态新增**「激活大纲」**（携带乐观令牌与草稿修订、幂等 key 绑定激活意图签名）；已激活态升级为完整**课程大纲路线页**（修订 #N、禁用的「开始 {id}」起点——版本生成由 S-B 接入；`!locked` 时提供「微调当前大纲」fork 入口，`expectedDraftRevision = 0`，spec §5.6 无快照阶段允许微调并重新激活）。同时改写 S-10 的 NlSyllabusCreatePage：生成成功后从页内摘要改为 `navigate(/author/syllabus/:courseId)` 直连审阅页。

**Files:**
- Modify: `apps/learning-studio/src/web/pages/SyllabusCoursePage.tsx`（整体替换为完整形态）
- Modify: `apps/learning-studio/tests/web/syllabus-course-page.test.tsx`（整体替换为完整套件）
- Modify: `apps/learning-studio/src/web/pages/NlSyllabusCreatePage.tsx`（整体替换：成功 → 跳转）
- Modify: `apps/learning-studio/tests/web/nl-syllabus-create.test.tsx`（整体替换：成功 → 断言跳转到审阅页）

**Interfaces:** `SyllabusCoursePage` 完整形态（草稿审阅 + 激活 + 已激活路线页 + fork + 锁定）；NL 页成功跳转 `/author/syllabus/:courseId`。
**Consumes:** S-11 页面与测试基线；S-9 client（`activate`）；S-5/S-6 服务端语义。
**Produces:** S-A 常规主流程 UI 闭环（生成 → 审阅 → 激活 → 路线页）；S-13 课程库「打开大纲」目标页。

- [ ] **Step 1: 整体替换 `tests/web/syllabus-course-page.test.tsx`（完整套件：S-11 用例 + 激活/变更/fork）**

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

describe("课程大纲页（审阅 / 已激活 / 激活）", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("草稿态：展示审阅内容并保存微调（PUT 带 Idempotency-Key，expectedDraftRevision 取当前草稿修订）", async () => {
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
    expect(screen.queryByRole("button", { name: /开始 v1/ })).not.toBeInTheDocument();

    await user.type(screen.getByLabelText(/微调反馈/), "请多安排口语练习");
    await user.click(screen.getByRole("button", { name: /保存微调/ }));

    expect(await screen.findByText("微调后的草稿描述")).toBeInTheDocument();
    const put = fetchMock.mock.calls.find(([url, init]) => url === OVERVIEW_URL && init?.method === "PUT");
    const headers = (put?.[1] as RequestInit)?.headers as Record<string, string>;
    expect(headers["Idempotency-Key"]).toBeTruthy();
    const sent = JSON.parse(String(put?.[1]?.body)) as { feedback: string; expectedDraftRevision: number };
    expect(sent).toMatchObject({ expectedDraftRevision: 2 });
    expect(sent.feedback).toContain("口语练习");
  });

  it("激活：携带乐观令牌与草稿修订（Idempotency-Key）；成功后转为已激活路线页（开始 v1 为禁用起点）", async () => {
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
    expect(screen.getByRole("button", { name: /开始 v2/ })).toBeDisabled();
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

  it("AI_UNAVAILABLE（微调）：显示受控文案（不自动重载）", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === OVERVIEW_URL && !init?.method) return json(DRAFT_ONLY);
      if (url === OVERVIEW_URL && init?.method === "PUT") return json({ code: "AI_UNAVAILABLE" }, 503);
      return json({ code: "NOT_FOUND" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    renderPage();

    await screen.findByRole("button", { name: /保存微调/ });
    await user.type(screen.getByLabelText(/微调反馈/), "再改改");
    await user.click(screen.getByRole("button", { name: /保存微调/ }));

    expect(await screen.findByText(/AI 服务不可用/)).toBeInTheDocument();
    expect(fetchMock.mock.calls.filter(([url, init]) => url === OVERVIEW_URL && !init?.method)).toHaveLength(1);
  });
});
```

- [ ] **Step 2: 运行确认失败**

Run: `pnpm exec vitest run tests/web/syllabus-course-page.test.tsx`
Expected: FAIL（页面缺「激活大纲」按钮 / 已激活形态无「开始 v1」——S-11 形态尚未升级）。

- [ ] **Step 3: 整体替换 `src/web/pages/SyllabusCoursePage.tsx`（完整形态全文）：**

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
      case "AI_UNAVAILABLE":
        return { message: "AI 服务不可用：未配置或暂时无法访问，请稍后重试", reload: false };
      case "COURSE_NOT_FOUND":
        return { message: "课程不存在或已被删除", reload: false };
      default:
        return { message: error.message, reload: false };
    }
  }
  return { message: error instanceof Error ? error.message : "操作失败", reload: false };
}

/** 学习路线蓝图卡：大纲确认后停止于此（spec §5.2），showStart 时展示禁用的「开始 {id}」起点。 */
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
  const [actionRetry, setActionRetry] = useState<(() => void) | null>(null);
  const [busy, setBusy] = useState<"tune" | "activate" | null>(null);
  const [feedback, setFeedback] = useState("");
  const [forkOpen, setForkOpen] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  // 微调幂等 key 绑定「意图签名」（courseId/期望修订/反馈）；激活幂等 key 绑定「激活意图签名」
  // （期望令牌 / 草稿修订）——变化自动换 key，与 S-10 描述绑定同构。
  const [tuneAttempt, setTuneAttempt] = useState<{ sig: string; key: string } | null>(null);
  const [activateAttempt, setActivateAttempt] = useState<{ sig: string; key: string } | null>(null);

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
    const sig = `${courseId}|${expectedDraftRevision}|${trimmed}`;
    const key = tuneAttempt?.sig === sig ? tuneAttempt.key : crypto.randomUUID();
    if (tuneAttempt?.sig !== sig) setTuneAttempt({ sig, key });
    setBusy("tune");
    setActionError(null);
    setActionRetry(null);
    try {
      setOverview(await client.fineTune(courseId, trimmed, expectedDraftRevision, key));
      setFeedback("");
    } catch (error) {
      const { message, reload: shouldReload } = actionMessage(error);
      setActionError(message);
      setActionRetry(() => () => void submitTune(expectedDraftRevision));
      if (shouldReload) reload();
    } finally {
      setBusy(null);
    }
  };

  const submitActivate = async () => {
    if (overview === null || overview.draft === null || busy !== null) return;
    const sig = `${overview.expectedCurrentSyllabusRevisionId ?? ""}|${overview.draft.draftRevision}`;
    const key = activateAttempt?.sig === sig ? activateAttempt.key : crypto.randomUUID();
    if (activateAttempt?.sig !== sig) setActivateAttempt({ sig, key });
    setBusy("activate");
    setActionError(null);
    setActionRetry(null);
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
      setActionRetry(() => () => void submitActivate());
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
          {actionRetry !== null && (
            <button type="button" className="button secondary" disabled={busy !== null} onClick={actionRetry}>
              重试
            </button>
          )}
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

- [ ] **Step 4: 整体替换 `src/web/pages/NlSyllabusCreatePage.tsx`（成功 → `navigate`，删除页内完成摘要与「再创建一门」）：**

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
  if (error instanceof ApiError && error.code === "AI_UNAVAILABLE") {
    return "AI 服务不可用：未配置或暂时无法访问，请稍后重试（管理员需配置 AI_GATEWAY_* 环境变量）";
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

- [ ] **Step 5: 整体替换 `tests/web/nl-syllabus-create.test.tsx`（成功断言从「页内完成摘要」改为「跳转到审阅页」）：**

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

/** 占位课程大纲页：验证生成成功后跳转的目标路径（S-12 起成功 = 导航到审阅页）。 */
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

  it("AI_UNAVAILABLE 显示受控文案，同描述重试复用同一 key", async () => {
    let calls = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "/api/authoring/syllabus/generate" && init?.method === "POST") {
        calls += 1;
        if (calls === 1) return json({ code: "AI_UNAVAILABLE", message: "未配置 AI provider" }, 503);
        return json(GENERATED, 201);
      }
      return json({ code: "NOT_FOUND" }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    renderPage();

    await user.type(screen.getByLabelText(/你的学习目标/), "我想学日语五十音");
    await user.click(screen.getByRole("button", { name: "生成大纲" }));

    expect(await screen.findByText(/AI 服务不可用/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "重试" }));
    expect(await screen.findByText("大纲审阅页：c-a1b2c3")).toBeInTheDocument();

    const generateCalls = fetchMock.mock.calls.filter(([url, init]) => url === "/api/authoring/syllabus/generate" && init?.method === "POST");
    const key1 = (generateCalls[0][1] as RequestInit)?.headers as Record<string, string>;
    const key2 = (generateCalls[1][1] as RequestInit)?.headers as Record<string, string>;
    expect(key2["Idempotency-Key"]).toBe(key1["Idempotency-Key"]);
  });
});
```

- [ ] **Step 6: 运行测试确认通过**

Run: `pnpm exec vitest run tests/web`
Expected: PASS（syllabus-course-page 6 例 + nl-syllabus-create 4 例 + 既有 web 全绿）。

- [ ] **Step 7: typecheck**

Run: `pnpm typecheck`
Expected: PASS。

- [ ] **Step 8: 提交**

```bash
git add apps/learning-studio/src/web/pages/SyllabusCoursePage.tsx \
        apps/learning-studio/src/web/pages/NlSyllabusCreatePage.tsx \
        apps/learning-studio/tests/web/syllabus-course-page.test.tsx \
        apps/learning-studio/tests/web/nl-syllabus-create.test.tsx
git commit -m "feat(syllabus): activation route page, fork fine-tune, and NL create redirect"
```

Co-Authored-By: Claude <noreply@anthropic.com>

- [ ] **【UI 暂停点 #B】** 提交后**暂停执行**。向用户报告：改动文件路径、commit SHA、自查结果。**等待界面审阅批准后再进入 Task S-13**；Task 19–23 保持暂停；不开始旧向导/发布主线的恢复。至此常规主流程（NL 生成 → 审阅 → 激活 → 课程大纲页）在 UI 层已闭环，但**尚未在导航/课程库露出入口**（S-13 做）。

**Self-review checklist（提交前）**：激活带 `expectedCurrentSyllabusRevisionId`（首激活 null）与 `expectedDraftRevision = draft.draftRevision`、幂等 key 由激活意图签名绑定（测试锁定）；fork 微调 `expectedDraftRevision=0`（测试锁定）；已激活路线页渲染禁用的「开始 {id}」与 baseSyllabusRevisionId 溯源；锁定态隐藏微调与激活入口；NL 成功跳转后无 S-10 过渡摘要残留。

## Task S-13: 制作库「AI 课程」区 + 主导航改版（NL 页 = 唯一常规入口，旧制作入口**完全退出**普通 UI）→ 【UI 暂停点 #C】

落实 spec §12#7-8/12 与 §16 S-A 的信息架构（v2 BLOCKER 2 修订：改分组名称不等于退出主流程）：**NL 大纲页 = 普通用户唯一新建课程入口**；三步向导 / 课程地图编辑器 / 发布记录冻结并**从普通侧栏与普通课程库操作中完全移除**——不设「内部诊断」侧栏组、不保留行内「编辑地图/发布记录」链接；这些页面**仅直接 URL 可达**（路由保持注册，文件保留不删，§12#7-8「文件保留」）。实现：
- App.tsx 侧栏「制作」组只剩：课程库、**用 AI 创建大纲**（`/author/syllabus/new`）。移除「发布记录」链接与占位 `<span>AI 任务（Slice 5）</span>`；**不新增任何内部诊断组**。
- AuthoringCoursesPage 顶部主 CTA 改为「用 AI 创建大纲」；新增「AI 课程」区（`SyllabusClient.listAiCourses()` 行 + 状态文本 + 「打开大纲」→ `/author/syllabus/:courseId`，空态与错误态独立、互不阻塞）；旧合并列表（legacy 只读 + authored 草稿/发布行）保留为「其他课程」区，**行内不渲染任何操作链接**（编辑地图/发布记录全部移除；需要时直接输入 URL 访问）。原「新建课程」按钮删除。
- 既有页面文件**不删除不重构**：`CreateCourseWizardPage` / `CourseMapEditorPage` / `AuthorRevisionsPage` 与其路由保持现状（仅直接 URL 可达；向导创建完成后的内部跳转不受影响）。

**Files:**
- Modify: `apps/learning-studio/src/web/pages/AuthoringCoursesPage.tsx`（整体替换）
- Modify: `apps/learning-studio/src/web/app/App.tsx`（侧栏导航）
- Modify: `apps/learning-studio/tests/web/App.test.tsx`（mock 补 syllabus 路由 + 工作区断言更新：旧入口不再可见）
- Modify: `apps/learning-studio/tests/web/authoring-library.test.tsx`（整体替换：AI 行 / 空态 / 错误隔离 / 无旧操作链接）

**Interfaces:** 侧栏「制作」组（课程库 + 用 AI 创建大纲）；课程库两区（AI 课程 / 其他课程-只读行）。
**Consumes:** S-9 `SyllabusClient.listAiCourses`；S-10 NL 页路由；既有 `AuthoringClient.listCourses`。
**Produces:** S-A 最终信息架构；S-14 验收的 UI 基线。

- [ ] **Step 1: 更新失败测试**

**1a. `tests/web/App.test.tsx` 两处编辑。**

编辑一（`createFetchMock` 内、`/api/authoring/courses` 分支后追加）：

```ts
    if (url === "/api/authoring/syllabus/courses" && method === "GET") {
      return jsonResponse({ courses: [] });
    }
```

编辑二（"switches to the 制作 workspace…" 用例，**替换**原 `expect(screen.getByRole("link", { name: "新建课程" }))…` 一行为）：）

```tsx
    const aiLinks = screen.getAllByRole("link", { name: "用 AI 创建大纲" });
    expect(aiLinks.length).toBeGreaterThan(0); // 侧栏 + 库页主 CTA
    for (const link of aiLinks) {
      expect(link).toHaveAttribute("href", "/author/syllabus/new");
    }
    expect(screen.getByText(/还没有 AI 课程/)).toBeInTheDocument();
    // 旧制作入口完全退出普通 UI（仅直接 URL 可达，v2 BLOCKER 2）
    expect(screen.queryByRole("link", { name: "新建课程" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "新建课程向导" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "发布记录" })).not.toBeInTheDocument();
    expect(screen.queryByText("内部诊断")).not.toBeInTheDocument();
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

describe("authoring course library（AI 课程 + 其他课程·只读行）", () => {
  afterEach(() => {
    window.history.replaceState({}, "", "/");
    cleanup();
    vi.unstubAllGlobals();
  });

  it("AI 区空态 + 旧合并列表共存（只读行，无任何旧制作操作链接）；主 CTA 指向 NL 页", async () => {
    await openAuthoring(fetchMockFor());

    await waitFor(() => {
      expect(screen.getByText("示例课程")).toBeInTheDocument();
    });
    expect(screen.getByText(/已发布 rev-3 · 存在未发布草稿 draftRevision 8/)).toBeInTheDocument();
    expect(screen.getByText(/旧课程 · 2 条导入提醒/)).toBeInTheDocument();
    expect(screen.getByText(/还没有 AI 课程/)).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: "用 AI 创建大纲" })[0]).toHaveAttribute("href", "/author/syllabus/new");
    // 旧制作入口从普通课程库操作中完全移除（仅直接 URL，v2 BLOCKER 2）
    expect(screen.queryByRole("link", { name: "新建课程" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "编辑地图" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "发布记录" })).not.toBeInTheDocument();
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
Expected: FAIL（侧栏仍有「发布记录」链接、库页仍有「新建课程」按钮与「编辑地图/发布记录」行内链接、AI 区缺失）。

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

/**
 * 制作库 = 大纲管理壳（spec §12#12）：AI 课程区 + 其他课程（旧课程/既有制作课程）只读行。
 * 旧制作操作（新建向导/编辑地图/发布记录）不在此页出现——仅直接 URL 可达（§12#7-8，v2）。
 */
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
            </li>
          ))}
        </ul>
      )}
      {state.phase === "loading" && <p role="status">正在加载课程库…</p>}
    </section>
  );
}
```

**3b. 修改 `src/web/app/App.tsx` 侧栏「制作」组**（替换现有第 34–37 行：两条 NavLink 与占位 `<span>`）：）

```tsx
            <p className="side-nav-group">制作</p>
            <NavLink to="/author/courses">课程库</NavLink>
            <NavLink to="/author/syllabus/new">用 AI 创建大纲</NavLink>
```

（`/author/courses/new`、`/author/courses/:courseId/map`、`/author/revisions` 三条路由**保持注册不动**——仅直接 URL 可达；页面文件不删。）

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
git commit -m "feat(syllabus): AI course section and normal nav with legacy authoring fully removed"
```

Co-Authored-By: Claude <noreply@anthropic.com>

- [ ] **【UI 暂停点 #C】** 提交后**暂停执行**。向用户报告：改动文件路径、commit SHA、自查结果。**等待界面审阅批准后再进入 Task S-14**（端到端 acceptance）；Task 19–23 保持暂停。

**Self-review checklist（提交前）**：侧栏只有两个常规入口（课程库 / 用 AI 创建大纲），「发布记录」链接与占位 span 已删、无「内部诊断」组（测试锁定）；课程库行内无「编辑地图/发布记录」链接（测试锁定）；三条旧路由保持注册（直接 URL 可达），页面文件未动（冻结保留）；AI 区与旧列表各自 loading/error/done 互不阻塞。

## Task S-14: 端到端验收（acceptance/slice-sa.test.ts：主链 + 重启持久 + 崩溃窗口冷启动恢复）

**Files:**
- Create: `apps/learning-studio/tests/acceptance/slice-sa.test.ts`

**Interfaces:** 无新实现接口——纯验收门（三条 it：全主链 / 重启持久 / 崩溃窗口冷启动恢复）；`makeApp()` 的 Fake 显式注入约定供后续切片验收复用。
**Consumes:** S-1..S-13 的全部成果（buildServer 整链 + `outlineGenerator` 注入口 + `SyllabusStore`/`EventLog` 白盒构造残局）。
**Produces:** S-A 切片的最终验收证据；S-B 复用本文件模式追加生成验收。

本任务在 S-1..S-13 全部提交之后执行，是一个**纯验收门**：没有新实现代码，只有真实服务器接线（`buildServer({ catalog, runtimeRoot, outlineGenerator })` + `app.inject()`，与 `tests/acceptance/slice-1.test.ts` 同款）把 S-A 主链整链跑通，并断言磁盘布局、事件落盘、重启持久性与**真实崩溃窗口的冷启动恢复**（v2 修订：在真实 runtimeRoot 上构造 `started + rev 包 + current 指针` 残局 → 冷启动 buildServer → 验证 completed 修复、同 key 重放、不产生 rev-2）。`tests/acceptance` 不在 `pnpm typecheck` 覆盖内，Vitest 运行即其类型门。Fake 生成器经 `outlineGenerator` **显式注入**（测试的显式开发模式，v2 BLOCKER 1）。

断言只依赖**服务端不变式与结构**，不锁 Fake 的合成内容细节：feedback 并入 description、userBrief 存根、courseId/syl-id 正则、幂等重放与乐观令牌冲突、磁盘文件与 completed 事件。未来换真实 provider 只改注入，不必改本验收。

- [ ] **Step 1: 写验收测试**

新建 `tests/acceptance/slice-sa.test.ts`（全文）：

```ts
import { createHash } from "node:crypto";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { buildServer } from "../../src/server/app.js";
import { FileCourseCatalog } from "../../src/modules/catalog/file-course-catalog.js";
import { EventLog } from "../../src/modules/authoring/event-log.js";
import { FakeOutlineGenerator } from "../../src/modules/syllabus/outline-generator.js";
import { SyllabusStore } from "../../src/modules/syllabus/syllabus-store.js";

const tempRoots: string[] = [];

afterAll(async () => {
  await Promise.all(tempRoots.map((root) => rm(root, { recursive: true, force: true })));
});

async function makeTempDir(prefix: string): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), prefix));
  tempRoots.push(root);
  return root;
}

/** 真实接线：空 data 目录的 FileCourseCatalog（acceptance 不碰旧课程）+ 独立 runtimeRoot；Fake 经 outlineGenerator 显式注入（测试的显式开发模式）。 */
async function makeApp() {
  const dataRoot = await makeTempDir("learning-studio-sa-data-");
  const runtimeRoot = await makeTempDir("learning-studio-sa-runtime-");
  const app = await buildServer({
    catalog: new FileCourseCatalog(dataRoot),
    runtimeRoot,
    outlineGenerator: new FakeOutlineGenerator()
  });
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

/** 与 syllabus-service 的 hashRequest 同构：sha256(JSON.stringify({ courseId, body }))；body 键序必须与服务端一致。 */
function activateRequestHash(courseId: string, body: unknown): string {
  return createHash("sha256").update(JSON.stringify({ courseId, body })).digest("hex");
}

describe("S-A end-to-end acceptance", () => {
  it("全主链：生成→审阅→微调（带 key）→激活→磁盘布局 + completed 事件", async () => {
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

    // 4) NL 微调（PUT 必带 key，spec §14.3）：expectedDraftRevision 0 → draftRevision 1、反馈并入
    const tuned = await app.inject({
      method: "PUT",
      url: `/api/authoring/courses/${courseId}/syllabus`,
      headers: { "idempotency-key": "t1" },
      payload: { feedback: "请多安排口语练习与复习环节", expectedDraftRevision: 0 }
    });
    expect(tuned.statusCode).toBe(200);
    expect(tuned.json().draft.draftRevision).toBe(1);
    expect(tuned.json().draft.description).toContain("请多安排口语练习与复习环节");

    // 同 key 同 body 重放（响应丢失重试）→ 200 且不重复并入
    const tuneReplay = await app.inject({
      method: "PUT",
      url: `/api/authoring/courses/${courseId}/syllabus`,
      headers: { "idempotency-key": "t1" },
      payload: { feedback: "请多安排口语练习与复习环节", expectedDraftRevision: 0 }
    });
    expect(tuneReplay.statusCode).toBe(200);
    expect(tuneReplay.json().draft.draftRevision).toBe(1);

    // 过期 draft 令牌再微调 → 409 DRAFT_STALE
    const staleTune = await app.inject({
      method: "PUT",
      url: `/api/authoring/courses/${courseId}/syllabus`,
      headers: { "idempotency-key": "t2" },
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

    // 8) 磁盘布局（S-2）：激活即弃 draft；course/current/rev-1 就位；无 .activating-* 残留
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
    const entries = await readdir(courseDir);
    expect(entries.filter((name) => name.startsWith("rev-"))).toEqual(["rev-1"]);
    expect(entries.filter((name) => name.startsWith(".activating-"))).toEqual([]);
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

    // 冷启动：同一 runtimeRoot 重建（Fake 显式注入）；两个 startupRecovery 对账 no-op，不得重放/再生
    const restarted = await buildServer({
      catalog: new FileCourseCatalog(dataRoot),
      runtimeRoot,
      outlineGenerator: new FakeOutlineGenerator()
    });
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

  it("崩溃窗口冷启动恢复（v2）：started + rev 包 + 指针已就位、completed 缺失 → recovery 补 completed 并收尾；同 key 重放不产生 rev-2", async () => {
    const { app, dataRoot, runtimeRoot } = await makeApp();
    const gen = await generate(app, "cw-gen", "我想学日语五十音");
    const courseId = gen.json().courseId as string;
    const courseDir = join(runtimeRoot, "syllabus", courseId);
    await app.close();

    // 在真实 runtimeRoot 上手工构造崩溃残局（窗口 A）：draft 仍在；started 事件已写；
    // rev-1 包与 current 指针已提交（durable mutation 完成）；completed 未写、course.current 未更。
    const store = new SyllabusStore(join(runtimeRoot, "syllabus"), join(runtimeRoot, "versions"));
    const events = new EventLog(join(runtimeRoot, "authoring", "events.jsonl"));
    const draft = await store.readDraft(courseId);
    expect(draft).not.toBeNull();
    const body = { expectedCurrentSyllabusRevisionId: null, expectedDraftRevision: 0 };
    const requestHash = activateRequestHash(courseId, body); // 与服务端 hashRequest({courseId, body}) 同构
    const target = `syl-${"ab".repeat(8)}`;
    const started = await events.appendStarted({
      key: "cw-act",
      courseId,
      action: "syllabus-activate",
      requestHash,
      targetSyllabusRevisionId: target
    });
    const identity = { eventId: started.id, key: "cw-act", requestHash, targetSyllabusRevisionId: target };
    await store.writeRevisionPackage(
      courseId,
      "rev-1",
      {
        description: draft!.description,
        userBrief: draft!.userBrief,
        teachingNorms: draft!.teachingNorms,
        versionBlueprints: draft!.versionBlueprints
      },
      identity,
      null
    );
    await store.writeCurrentPointer(courseId, { syllabusRevisionId: target, revisionNumber: 1, activation: identity });

    // 冷启动：同 runtimeRoot 重建 → startupRecovery 三元对账通过 → 补 completed 并收尾（删 draft、更新 course）
    const restarted = await buildServer({
      catalog: new FileCourseCatalog(dataRoot),
      runtimeRoot,
      outlineGenerator: new FakeOutlineGenerator()
    });
    const overview = await restarted.inject({ method: "GET", url: `/api/authoring/courses/${courseId}/syllabus` });
    expect(overview.statusCode).toBe(200);
    expect(overview.json().draft).toBeNull();
    expect(overview.json().current).toMatchObject({ syllabusRevisionId: target, revisionNumber: 1 });
    expect(overview.json().expectedCurrentSyllabusRevisionId).toBe(target);

    const eventLines = (await readFile(join(runtimeRoot, "authoring", "events.jsonl"), "utf8"))
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as { key: string; phase: string });
    const terminals = eventLines.filter((event) => event.key === "cw-act" && event.phase !== "started");
    expect(terminals).toEqual([{ key: "cw-act", phase: "completed" }]);

    const courseJson = JSON.parse(await readFile(join(courseDir, "course.json"), "utf8")) as { currentSyllabusRevisionId: string | null };
    expect(courseJson.currentSyllabusRevisionId).toBe(target);
    expect((await readdir(courseDir)).filter((name) => name.startsWith("rev-"))).toEqual(["rev-1"]);
    expect((await readdir(courseDir)).filter((name) => name.startsWith(".activating-"))).toEqual([]);

    // 同 key 同 body 重放（HTTP）：返回原激活结果，不产生 rev-2
    const replay = await restarted.inject({
      method: "POST",
      url: `/api/authoring/courses/${courseId}/syllabus/activate`,
      headers: { "idempotency-key": "cw-act" },
      payload: body
    });
    expect(replay.statusCode).toBe(200);
    expect(replay.json().overview.current.syllabusRevisionId).toBe(target);
    expect((await readdir(courseDir)).filter((name) => name.startsWith("rev-"))).toEqual(["rev-1"]);
    await restarted.close();
  });
});
```

- [ ] **Step 2: 运行验收确认**

Run: `pnpm exec vitest run tests/acceptance/slice-sa.test.ts`
Expected: PASS（S-1..S-13 已实现，本文件是纯验收门）。若 FAIL，是跨任务回归（不绕过，先修复对应任务）。

- [ ] **Step 3: 全量回归**

Run: `pnpm exec vitest run tests/acceptance tests/ai tests/syllabus tests/web tests/authoring tests/server`
Expected: PASS（全绿）。

- [ ] **Step 4: typecheck**

Run: `pnpm typecheck`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add apps/learning-studio/tests/acceptance/slice-sa.test.ts
git commit -m "test(syllabus): end-to-end acceptance incl. crash-window cold-start recovery"
```

Co-Authored-By: Claude <noreply@anthropic.com>

**Self-review checklist（提交前）**：HTTP header 用小写 `"idempotency-key"`（fastify 归一化后 S-8 已锁定）；PUT 微调带 key 且同 key 重放不重复并入（v2）；崩溃窗口测试在**真实 runtimeRoot** 上构造 started + rev 包 + 指针残局（store/eventlog 白盒构造、HTTP 黑盒验证），冷启动后 completed 恰好一条、draft 已删、course.current 已更、同 key 重放 200 且无 rev-2；`activateRequestHash` 与服务端 `hashRequest` 同构（`{courseId, body}`，body 键序 = schema 序）；断言不锁 Fake 合成内容，只锁服务不变式与结构正则；磁盘断言包含「无 `.activating-*` 残留」。

**S-A 计划完成说明**：本任务是 S-A writing-plans 的最后一个任务。完成后 S-A 大纲闭环全部落地（NL 大纲页为唯一常规新建入口；大纲生成走真实 AI provider，未配置时受控 AI_UNAVAILABLE）；**不开始任何 S-B 内容生成**（S-B 复用 `modules/ai/AIGateway` 与本切片的锁/事件/包底座）。向用户报告后等待下一步切片指令；Task 19–23 保持暂停。

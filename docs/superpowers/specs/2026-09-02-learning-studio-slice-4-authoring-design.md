# Learning Studio Slice 4 设计规范（制作与发布闭环）

日期：2026-09-02  
状态：设计审批通过（已纳入 9 项约束、5 项技术修正、正式审阅 5 项阻塞 + 2 项文档修正、复审 3 项；最终审批通过，进入实施计划编写）  
状态补充（2026-09-03）：**冲突一律以 AI-first 新规范为准**（[2026-09-03-learning-studio-ai-first-version-runtime-design.md](./2026-09-03-learning-studio-ai-first-version-runtime-design.md)）；其 §13B 为明确差异表而非保证穷举；未冲突条款继续有效。其中 §8 仅保留备份、恢复、路径安全原则，published 根目录语义不整体保留（以新规范 §14.2 `.learning-studio/` 布局为准）。
前置规范：[2026-09-02-learning-studio-design.md](./2026-09-02-learning-studio-design.md)

## 1. 背景与目标

Slice 1 已完成只读导入：扫描 `data/` 现有课程、规范化状态、沙箱查看 legacy HTML、制作区导入报告。
本 slice 让制作工作区可以**创建并发布新课程**，走通完整制作闭环：

```text
课程库 → 新建课程（三步向导）→ 保存草稿 → 课程地图编辑（骨架 + 旧内容挂载）
      → 校验与预览 → 课程级发布（不可变修订）→ 回滚
```

### 1.1 范围内

- 新建课程的完整生命周期：草稿 → 校验 → 预览 → 发布 → 回滚。
- 课程地图编辑：模块/章节的增删改、排序、标题、目标。
- 每章挂载已有 legacy HTML 作为内容（快照进草稿包），学习端经沙箱查看。
- `.learning-studio/published/` 定义为持久内容，配套备份、恢复、完整性检查与迁移策略。
- 发布课程出现在学习端课程列表，可查看课程地图并打开挂载内容。

### 1.2 范围外（明确不做）

- AI 生成内容（Slice 5）。
- 结构化学习播放器与学习进度（Slice 2 / 3）。
- 旧课程结构化迁移（规范"阶段三"）。
- 可视化拖拽 / WYSIWYG 编辑器（规范 16.2 延后项）。
- 多用户、权限、云端同步。

## 2. 核心决策

1. **发布内容写入 `.learning-studio/published/`**，`data/` 保持只读归档。这是对原规范 13.2 节"发布课程内容继续位于 data/"的显式偏差（见 §10）。
2. **草稿与当前发布修订可以同时存在**。草稿记录 `draftRevision`、`baseContentRevisionId`（分叉基线，持久化）、`expectedPublishedRevisionId`（当前指针镜像，仅并发防护）三个字段；两个基线概念职责分开，状态转换规则见 §6.7。
3. **课程级发布**；发布生成不可变修订 + 原子指针（`current.json`），回滚 = 指针切回上一修订。
4. **文件包 + manifest.json + 内容快照**。挂载 legacy 内容时把文件复制进草稿包，发布包自包含、不可变。
5. **旧内容挂载只接受 catalog 已发现的 opaque `assetId`**，不接受任意路径。
6. **学习 DTO 与制作 DTO 完全分离**（见 §4）。
7. **空骨架不得发布**：学习端可见章节必须有可渲染内容。
8. **幂等**：create / publish / rollback 使用持久化 `Idempotency-Key` + 课程级锁（create 另加原子目录创建兜底）；普通草稿保存依赖 `draftRevision` 乐观锁。
9. **`.learning-studio/published/` 为持久内容**，配套备份 / 恢复 / 完整性 / 迁移策略。
10. **Lesson 内容使用 `legacy-html | structured` 联合类型**，为 Slice 5 预留入口，但 Slice 4 只产生 `legacy-html`，`structured` 出现即校验拒绝。

## 3. 数据模型

### 3.1 草稿（`.learning-studio/drafts/<courseId>/draft.json`）

```ts
interface CourseDraft {
  id: string;                      // 用户提供的 slug，见 §3.3
  title: string;
  description: string;
  language: string;
  layoutPreset: LayoutPreset;      // 默认 "workbook-two-column"
  modules: ModuleDraft[];
  draftRevision: number;           // 每次保存递增，乐观锁
  createdByIdempotency: { key: string; requestHash: string }; // 建草稿请求的幂等记录，用于启动对账（§6.5）
  baseContentRevisionId: string | null;    // 草稿真正分叉自哪个发布修订；持久化，不因普通读/写/保存/回滚而改变；首次发布成功时更新；显式重设基线时更新（§6.7）
  expectedPublishedRevisionId: string | null; // 并发令牌：读取时由服务端按 current.json 在内存中计算并返回，GET 不回写 draft.json；保存时可随草稿落盘仅作参考；只用于发布按钮期间的并发变化防护（§6.3 step 3），不代表基线有效
  updatedAt: string;
}

interface ModuleDraft {
  id: string;
  title: string;
  lessons: LessonDraft[];
}

interface LessonDraft {
  id: string;
  title: string;
  goal?: string;
  content: LessonContent | null;   // null = 无内容，不可发布
}
```

### 3.2 Lesson 内容联合类型

```ts
type LessonContent =
  | { type: "legacy-html"; assetId: string; file: "lessons/<lessonId>.html" }
  | { type: "structured";   file: "lessons/<lessonId>.json" }; // 仅预留，Slice 4 校验拒绝
```

- `structured` 变体**只作为预留指针**，具体 Activity Schema 复用 Slice 2 的定义，**Slice 4 不创建第二套临时结构**。
- Slice 4 校验遇到 `structured` 一律拒绝（"该内容类型由后续切片支持"）。
- **聚合关系必须与原规范一致**：`Lesson → Activity[] → (ContentBlock[] | QuestionBinding[])`。任何实现都不得在 Lesson 级直接挂 QuestionBinding 或扁平化 Activity。

### 3.3 稳定标识

- `courseId`：用户在向导中提供的 slug，正则 `^[a-z0-9][a-z0-9-]*$`。创建冲突语义统一为：**同一创建请求重试**（同 `Idempotency-Key` + 同请求哈希）→ 重放原草稿；**相同 slug、不同创建请求** → `409 COURSE_ID_TAKEN`。`data/`（legacy）、`.learning-studio/drafts/`、`.learning-studio/published/` **任一命中均视为 ID 已占用**。规则见 §6.1。
- `moduleId` / `lessonId`：稳定 ID，沿用 `createCourseId` 的 `--` 拼接规则。
- `assetId`：挂载来源沿用 catalog 发现的 opaque legacy 资产 ID；包内资源 ID 沿用 `createLegacyAssetId`（SHA-256 派生）规则。

### 3.4 发布修订（`.learning-studio/published/<courseId>/`）

```text
published/<courseId>/
├── current.json            # { "revisionId": "rev-3" } —— 原子指针
└── rev-3/                  # 不可变完整包快照
    ├── manifest.json
    └── lessons/<lessonId>.html
```

`manifest.json`：

```json
{
  "schemaVersion": 1,
  "contentRevisionId": "rev-3",
  "draftRevision": 7,
  "idempotency": { "key": "<publish Idempotency-Key>", "requestHash": "sha256..." },
  "publishedAt": "2026-09-02T00:00:00.000Z",
  "course": {
    "id": "my-course",
    "title": "示例课程",
    "description": "",
    "language": "zh-CN",
    "layoutPreset": "workbook-two-column",
    "modules": [
      {
        "id": "m1",
        "title": "模块一",
        "lessons": [
          {
            "id": "l1",
            "title": "第一课",
            "goal": "",
            "content": { "type": "legacy-html", "assetId": "SBTBQ8iI_Qa4oIlsO-bloo", "file": "lessons/l1.html" }
          }
        ]
      }
    ]
  },
  "files": [
    { "path": "lessons/l1.html", "size": 12345, "sha256": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855" }
  ]
}
```

- `files[]` 记录每个包内文件的 `size` 与 `sha256`，用于完整性检查（见 §8）。
- `manifest.idempotency` 记录产生该修订的发布请求的 `Idempotency-Key` 与请求哈希，供启动时重建事件日志（§6.5）；`current.json` 同时记录最近一次切指针操作的幂等信息（发布或回滚），使对账无需猜测。
- 修订号 `rev-N` 单调递增；**编号不连续只记为警告**，不判定整个课程不可用。
- 发布采用"先写临时目录 `.publishing-<courseId>-<uuid>`，完成后 rename 为 `rev-N`"，临时目录由启动恢复逻辑识别并清理。

## 4. 目录 / API

### 4.1 学习端（learning DTO，不含任何制作诊断）

```text
GET /api/courses
    -> { courses: (LegacyLearningCourseSummary | PublishedLearningCourseSummary)[] }
GET /api/courses/:courseId
    -> { course: (LegacyLearningCourseSummary | PublishedLearningCourseSummary) }   // 判别联合
GET /api/courses/:courseId/revisions/:revisionId/lessons/:lessonId
    -> Lesson 元数据 JSON（id、title、goal、renderer: "legacy-html" | "structured"、contentRef.assetId）
GET /api/content/courses/:courseId/revisions/:revisionId/assets/:assetId
    -> sandbox HTML（与 legacy 查看器相同 CSP）
```

```ts
interface LegacyLearningCourseSummary {
  source: "legacy";
  id: string; title: string;
  status: LearningStatus;
  currentVersion: string | null;
  versions: CourseVersionSummary[];   // 含 legacyAssets
}
interface PublishedLearningCourseSummary {
  source: "published";
  id: string; title: string;
  status: LearningStatus;             // Slice 4 恒为 "not-started"（无学习记录）
  publishedRevisionId: string;
  publishedAt: string;
  language: string;
  layoutPreset: string;
  modules: Array<{ id: string; title: string; lessons: Array<{ id: string; title: string }> }>;
}
```

- 学习 DTO **不包含** `sourcePath`、`warningCount`、草稿状态、修订计数等制作诊断字段。
- **正式内容读取必须携带固定 `revisionId`**（置于路径中）。课程详情 DTO 提供 `publishedRevisionId`，客户端据其请求。由于 revision 在路径中恒存在，不存在的修订 → `404 REVISION_NOT_FOUND`；课程尚无发布修订时请求章节/资源 → 同样 `404 REVISION_NOT_FOUND`（该课程没有可用的发布内容）。
- JSON 元数据接口与 HTML 资源接口严格分离：`.../lessons/:lessonId` 只返回 JSON，`.../assets/:assetId` 只返回 HTML，避免同一接口时而 JSON 时而 HTML。

### 4.2 制作端（authoring DTO）

```text
POST /api/authoring/courses                                  # 三步向导第 3 步：建草稿（Idempotency-Key 持久化幂等；slug 冲突见 §3.3/§6.1）
GET  /api/authoring/courses                                  # AuthoringCourseSummary[]，每课一行
GET  /api/authoring/courses/:courseId/draft                  # 读草稿（无草稿 → 404；服务端按 current.json 在内存中计算 expectedPublishedRevisionId 令牌并返回，**不回写 draft.json**）
PUT  /api/authoring/courses/:courseId/draft                  # 存草稿（仅 draftRevision 乐观锁；允许发布指针已变化；不触碰 baseContentRevisionId）
POST /api/authoring/courses/:courseId/draft/mount            # { lessonId, assetId } 挂载旧内容
DELETE /api/authoring/courses/:courseId/draft/lessons/:lessonId/content   # 卸载
POST /api/authoring/courses/:courseId/draft/rebase           # 显式「以当前发布修订为新基线」（BASELINE_CHANGED 后由用户确认触发；无发布修订时为 no-op）
POST /api/authoring/courses/:courseId/validate               # 校验草稿，返回 { valid, errors[] }
GET  /api/authoring/courses/:courseId/preview/:lessonId      # 草稿 Lesson 元数据 JSON
GET  /api/authoring/courses/:courseId/draft/assets/:assetId  # 草稿 sandbox HTML（预览资源）
POST /api/authoring/courses/:courseId/publish                # 见 §6（Idempotency-Key 必填）
POST /api/authoring/courses/:courseId/rollback               # 见 §6（Idempotency-Key 必填）
GET  /api/authoring/courses/:courseId/revisions              # 发布记录（rev-N、publishedAt、current 标记）
POST /api/authoring/integrity                                # 全库完整性检查（见 §8）
POST /api/authoring/export                                   # 一致性导出（备份，见 §8）
```

```ts
interface AuthoringCourseSummary {
  id: string;
  title: string;
  kind: "legacy" | "authored";
  legacy?: { importWarningCount: number };                    // kind === "legacy"
  draft?: { draftRevision: number; updatedAt: string };       // kind === "authored"
  published?: { revisionId: string; publishedAt: string };    // 可选
  hasUnpublishedChanges: boolean;                             // 派生值，见下
}
// hasUnpublishedChanges = 草稿 draftRevision !== current manifest.draftRevision
//   （课程从未发布但有草稿 → true；课程无草稿 → false）

```

**同一门新课程同时存在草稿和发布版本时，制作课程库只显示一行**，合并呈现，例如：

```text
示例课程 · 已发布 rev-3 · 存在未发布草稿 draftRevision 8
```

不得把同一课程分别显示成"草稿课程"与"已发布课程"两行。

### 4.3 错误码（约定）

| 码 | 含义 |
|---|---|
| `COURSE_ID_TAKEN` | slug 冲突 |
| `DRAFT_NOT_FOUND` | 无草稿 |
| `DRAFT_STALE` | draftRevision 过期（草稿已被他人保存） |
| `PUBLISHED_CHANGED` | 发布/回滚并发冲突（请求的 `expectedPublishedRevisionId` / `fromRevisionId` 与 `current.json` 不一致，按钮期间发生其他发布/回滚） |
| `BASELINE_CHANGED` | 草稿基线已失效（`baseContentRevisionId` 与 `current.json` 不一致，如发布后回滚；需显式重设基线或放弃草稿） |
| `IDEMPOTENCY_KEY_REUSED` | 同一 key 携带不同请求内容 |
| `ASSET_NOT_FOUND` / `LESSON_NOT_FOUND` | 资源/章节不存在 |
| `REVISION_NOT_FOUND` | 修订不存在（revision 位于 URL 路径中，恒存在，无需 REQUIRED 码） |
| `INVALID_DRAFT` | 校验失败（附 errors[]） |

## 5. 校验规则

**发布前置条件（全部满足才算 `valid`，否则 `INVALID_DRAFT` 且不发布）：**

1. 课程标题非空。
2. 至少 1 个模块；每模块标题非空且至少 1 个章节。
3. 每章节标题非空；模块/章节 ID 在课程内唯一。
4. **每章节必须有可渲染内容**：`content` 存在且类型为 `legacy-html`；`structured` 出现 → 校验拒绝。
5. `content.file` 指向草稿包内存在的文件，且文件非空。

**完整性检查（integrity，见 §8）独立于草稿校验。**

## 6. 发布 / 回滚 / 幂等 / 并发

### 6.1 写操作分类

- **create**：`Idempotency-Key` 必填，幂等结果持久化（§6.2）。幂等查找优先：同 key + 同请求哈希 → 重放原草稿；否则查 slug 占用——`data/`（legacy）、`drafts/`、`published/` 任一命中 → `409 COURSE_ID_TAKEN`（同一请求的重试不会被误判，因为重试先命中幂等）。**并发原子性**：create 同样持有目标 courseId 的课程级锁（与 publish / rollback 同锁，串行化「查占用 + 写草稿」）；草稿目录另用**原子创建**（非递归 `mkdir`，EEXIST → `409 COURSE_ID_TAKEN`）作为进程外兜底，双保险下不可能产生两个草稿。
- **普通草稿写**（save / mount / unmount）：主要依赖 `draftRevision` 乐观锁。**保存允许发布指针已变化**（基线检查只发生在发布时，见 §6.7）。
- **publish / rollback**：`Idempotency-Key` **必填**（持久化）+ 课程级锁 + 基线检查。

### 6.2 幂等记录持久化

- 幂等结果**持久化到 authoring 事件日志**：`.learning-studio/authoring/events.jsonl`（追加式），覆盖 `create` / `publish` / `rollback`。
- 每条事件为**三状态两阶段**：`{ id, ts, key, courseId, action, requestHash, phase: "started" | "completed" | "aborted", result? }`。先写 `started`；操作成功写 `completed`、确认未提交写 `aborted`（同一 `id`）。
- `requestHash` = 请求正文（courseId + action + body）的 SHA-256。
- 启动时重建内存索引（key → 最新 completed entry），因此**应用重启后使用相同 key 仍返回原结果**。
- 同一 key 命中但 `requestHash` 不一致 → `409 IDEMPOTENCY_KEY_REUSED`。
- **关闭崩溃窗口**：`publish` 在 `manifest.json` 记录产生它的 `idempotency`；`rollback` 在 `current.json` 记录切指针操作的幂等信息。启动对账见 §6.5，保证"指针已更新但事件未写完"的请求仍能用相同 key 重放原结果。
- **运行时 I/O 错误（进程未崩溃）**：操作中途抛错时——
  - durable mutation 尚未发生（指针 / 草稿 / 修订均未写入）→ 追加 `phase: "aborted"` 后返回 5xx，相同 key 可重试；
  - durable mutation 可能已发生（写入结果未知）→ **立即执行与启动恢复相同的对账**（§6.5 step 2），按结果补 `completed` 或标记 `aborted`，再返回结果；
  - 请求命中「只有 `started`、无 `completed`」的既有事件 → **先对账、不得直接再次执行**；确认未提交后，相同 key 才允许重试。
  - 这样同一次运行期间，相同 key 也不会留下重复 `started` 或孤儿修订。

### 6.3 publish 流程（持课程锁）

1. 幂等查找（completed 事件）：命中且 hash 一致 → 重放原结果；命中但 hash 不一致 → `409 IDEMPOTENCY_KEY_REUSED`；未命中但存在「只有 `started`、无 `completed`」的未完成事件 → **先按 §6.2 对账**：已提交 → 补 `completed` 并重放原结果；确认未提交 → 标记 `aborted` 后才允许相同 key 重试执行；完全未命中 → 继续。
2. 校验 `draftRevision` 与最新草稿一致，否则 `409 DRAFT_STALE`。
3. **双重基线检查**（发布时必须同时满足，否则拒绝）：
   - **并发防护**：请求携带的 `expectedPublishedRevisionId` 与服务端 `current.json` 实际值一致，否则 `409 PUBLISHED_CHANGED`（发布按钮期间发生并发发布/回滚，重新读取草稿后再试）；
   - **基线校验**：草稿持久化的 `baseContentRevisionId` 与服务端 `current.json` 实际值一致，否则 `409 BASELINE_CHANGED`（草稿分叉自的修订已不再是当前修订，如发布后回滚；必须显式「以当前版本为新基线」（rebase）或放弃草稿，不得自动重试）；
   - **首次发布**：课程从未发布（无 `current.json`）时，`expectedPublishedRevisionId`、`baseContentRevisionId` 与 current 三者均为 `null`，检查通过；请求携带非 null 而服务端无发布 → `409 PUBLISHED_CHANGED`。
4. 执行草稿校验（§5）；不通过 → `400 INVALID_DRAFT`，指针不动。
5. 追加 `started` 事件。
6. 写 `rev-<n+1>`：先写临时目录 `.publishing-<courseId>-<uuid>`，计算每个文件 `size`/`sha256` 并在 `manifest.json` 记录 `idempotency`，完成后 rename 为 `rev-<n+1>`。
7. 临时文件 + rename 原子更新 `current.json`。
8. 更新草稿元数据：`baseContentRevisionId = newRevisionId`、`expectedPublishedRevisionId = newRevisionId`（`draftRevision` 不变）。`expectedPublishedRevisionId` 是派生镜像，本步失败会在下次读草稿时自愈；`baseContentRevisionId` 是持久化基线，本步失败（指针已更新、草稿未更新）由启动对账按已提交 manifest 修复（§6.5 step 2），**绝不**在普通读/写上静默刷新——否则会掩盖回滚后的基线冲突（§6.7）。
9. 追加 `completed` 事件。
10. 返回 `{ revisionId, publishedAt }`。

崩溃窗口由 §6.5 对账闭环：任何一步之后崩溃，重启后都能判定该操作是否已提交并补全事件。

### 6.4 rollback 流程（持课程锁）

- 幂等查找同 publish（三状态两阶段，§6.2/§6.3 step 1）。
- 校验请求携带的 `fromRevisionId` === `current.json.revisionId`，否则 `409 PUBLISHED_CHANGED`。
- 追加 `started` 事件。
- 将指针原子切到上一修订，并在 `current.json` 记录本次回滚操作的 `idempotency`；**旧修订文件保留**（被历史引用的修订不物理删除）。
- 追加 `completed` 事件。
- **回滚不覆盖草稿**：草稿的 `baseContentRevisionId` 保持原分叉点（持久化，不变）；`expectedPublishedRevisionId` 镜像在下次读草稿时刷新为新指针值（客户端据此看到当前指针，但**不**据此推断基线有效）。草稿与回滚后的基线是否冲突，留到下次发布时由基线校验（§6.3 step 3 的 `BASELINE_CHANGED`）判定，冲突必须显式处理（rebase 或放弃草稿）。

### 6.5 启动恢复

启动时按序执行：

1. 清理 `.publishing-*` 临时目录（未完成发布的残骸）。
2. **对账未完成事件**：对只有 `started`、没有 `completed` 的事件，用持久化状态判定——
   - `publish`：查当前 `current.json.revisionId` 对应 `manifest.idempotency`；命中（已提交）时，同时把草稿 `baseContentRevisionId` 修复为该修订号（修补「指针已更新、草稿元数据未写」窗口，§6.3 step 8），`draftRevision` 不变；
   - `rollback`：查 `current.json` 的幂等记录；
   - `create`：查是否已有 `createdByIdempotency` 与该事件 key + hash 一致的 `draft.json`；
   - 匹配 → 补写 `completed` 并重放原结果；不匹配 → 标记 `aborted`（该操作未提交，指针/草稿未反映它）。
3. **隔离孤儿修订**：`manifest.idempotency` 找不到对应 `completed` 事件的 `rev-N` 目录（指针更新前崩溃的产物）→ 移入 `.learning-studio/quarantine/` 并告警。
4. 重建幂等索引（key → 最新 completed entry）。
5. 跑一次完整性检查（告警级日志，不阻断启动）。

这样即使「指针已更新、事件未写入」的崩溃窗口发生，重启后相同 key 的重试也能重放原结果。

### 6.6 并发语义（测试基线）

- **同一 `Idempotency-Key` 并发发布** → 只产生一个修订，其他请求重放相同结果。
- **不同 key、相同 `draftRevision` 并发发布** → 第一个成功；第二个获得课程锁后，因发布基线（`current.json`）已变化，返回 `409 PUBLISHED_CHANGED`。（这是"基线变化被拒绝"，**不是**"被幂等拒绝"——幂等拒绝专指同 key 重放/复用语义。）
- **发布与回滚并发** → 课程级锁串行化，后到者按 §6.3/§6.4 的基线检查处理。
- **不同 key 并发创建同一 slug** → 课程级锁串行化（create 与其他课程操作同锁）+ 原子目录创建（EEXIST → `COURSE_ID_TAKEN`）兜底；恰好一个成功，另一个 `409 COURSE_ID_TAKEN`，只留下一个完整 draft.json。
- **故障注入测试点**（见 §9.2）：① revision 完成、指针更新前崩溃；② 指针更新后、`completed` 事件写入前崩溃；③ rollback 指针更新后、`completed` 事件写入前崩溃。重启后对账必须给出正确结果。

### 6.7 草稿与发布状态转换

两个基线概念职责分开（**不可混用**，否则回滚后的基线冲突会被静默刷新掉）：

- `baseContentRevisionId`：草稿**真正分叉自**哪个发布修订。持久化，普通读/写、保存、回滚一律不变；只在 ①首次发布成功 ②再次发布成功 ③用户显式「以当前版本为新基线」（rebase）时更新。
- `expectedPublishedRevisionId`：**并发令牌**。读取草稿时由服务端按 `current.json` 在内存中计算并返回（GET 不回写 draft.json）；**只用于发布按钮期间的并发变化防护**，不代表基线有效。

状态转换：

- **首次发布成功后**：`baseContentRevisionId = expectedPublishedRevisionId = 新修订`；`draftRevision` 不变。此后编辑即视为"分叉自该修订"。
- **修改已发布课程时**：`hasUnpublishedChanges` 是派生值，不落盘：`hasUnpublishedChanges = (草稿 draftRevision) !== (current manifest.draftRevision)`（课程有发布时）；课程从未发布但有草稿 → `true`。
- **保存草稿（PUT）**：只校验 `draftRevision`（`409 DRAFT_STALE`）；读取时服务端按 `current.json` 在内存中计算 `expectedPublishedRevisionId` 并发令牌并返回（GET 不回写 draft.json），保存时将其随草稿落盘仅作参考；**不**触碰 `baseContentRevisionId`——普通保存不得把基线冲突静默刷新掉。
- **发布时**：双重检查（§6.3 step 3）——`expectedPublishedRevisionId === current`（并发防护）与 `baseContentRevisionId === current`（基线校验）必须同时成立。
- **回滚后发布**：`baseContentRevisionId`（旧修订）与 current（回滚后的修订）不一致 → `409 BASELINE_CHANGED`，UI 显示明确冲突；用户显式选择「以当前版本为新基线」（`POST .../draft/rebase`，将 `baseContentRevisionId` 更新为当前修订）或放弃草稿后，才能发布。
- **发布成功但草稿元数据更新失败**：`expectedPublishedRevisionId` 由下次读草稿自愈；`baseContentRevisionId` 由启动对账按已提交 manifest 修复（§6.5 step 2）。两者都**不会**在普通读/写上静默刷新。发布结果已由指针 + `completed` 事件持久化，无数据丢失。

## 7. Web UI

沿用既有样式系统与响应式/无障碍约束（H5 单列、44px 目标、状态=文字+形状+颜色、表单语义化）。

- **制作侧栏导航**：课程库 / 草稿 / 发布记录 / AI 任务（占位，Slice 5）。
- **课程库**（`/author/courses`）：`AuthoringCourseSummary[]` 合并列表；「新建课程」为主按钮；每行按 §4.2 合并展示发布与草稿状态；legacy 行保持只读并显示导入提醒数。
- **新建课程向导**（三步）：
  1. 基本信息：标题、slug（实时预览完整 ID）、描述、语言、布局预设下拉。
  2. 模块与章节：添加模块，模块内添加章节（标题+目标）。
  3. 确认与保存：摘要 → 保存草稿 → 跳转课程地图编辑器。
- **课程地图编辑器**（`/author/courses/:courseId/map`）：模块/章节树，增删改/排序；每章「挂载内容」从 catalog 已发现资产中选择（assetId）、沙箱预览、卸载；「校验」按钮内联展示错误；「保存」展示 draftRevision；草稿保存冲突提示 `DRAFT_STALE`（他人已保存，需刷新合并）。`PUBLISHED_CHANGED` 只属于发布/回滚时的基线冲突，**不作为普通保存错误展示**。
- **发布与发布记录**（`/author/revisions`）：每课修订历史、当前标记、「回滚」、完整性检查与导出按钮。发布遇 `PUBLISHED_CHANGED`（按钮期间并发变化）→ 提示重新读取草稿再试；遇 `BASELINE_CHANGED`（回滚后基线失效）→ 显示明确冲突，提供「以当前版本为新基线」与「放弃草稿」两个显式操作，不得静默重试。

## 8. 备份 / 恢复 / 完整性 / 迁移

### 8.1 持久内容定义

`.learning-studio/published/` 是**权威发布存储**，应用重启后仍为当前已发布内容；drafts 与事件日志同属持久运行数据。

### 8.2 备份

- **推荐使用一致性导出**：`POST /api/authoring/export` 在持有课程锁（或要求服务空闲）时，把指定课程/修订复制为一致快照到 `.learning-studio/exports/<courseId>/<revisionId>/`。**不要随意复制正在被修改的目录。**
- 完整离线备份：在**应用停止**状态下复制 `.learning-studio/`。
- 操作说明写入 README 与运维文档。

### 8.3 恢复

- 替换 `.learning-studio/`（或其中的 published 目录）后，运行 `POST /api/authoring/integrity` 验证；指针指向的修订缺失时进入受控恢复，保留其他修订。

### 8.4 完整性检查（`POST /api/authoring/integrity`）

对每门已发布课程检查：

- `current.json` 指向存在的修订目录；
- `manifest.json` 可解析且 `schemaVersion` 匹配；
- **路径安全**：`files[].path` 为规范化相对路径；禁止绝对路径、`..`、符号链接；每个文件的 `realpath` 必须停留在该修订目录内（防越界读取）；
- **身份校验**：`manifest.course.id` === 父目录 `courseId`；`manifest.contentRevisionId` === `rev-N` 目录名；`files[].path` 不重复；
- `files[]` 中每个 `path` 存在、`size` 一致、**`sha256` 一致**；
- 无孤儿文件（包内存在但未在 `files[]` 声明的文件；**明确排除 `manifest.json` 自身**）；
- 修订编号不连续 → **仅警告**，不判为不可用。

否则在恢复或迁移一个被改动的发布包时，读取接口仍可能越界——路径安全与身份校验是读取接口的硬前提。

结果：`{ courses: Array<{ courseId, ok, warnings[], errors[] }> }`。启动时自动跑一次（告警级），发布记录页可手动触发。

### 8.5 迁移策略

- 现阶段权威发布存储为 `.learning-studio/published/`。
- 未来若要迁回 `data/`（原规范 13.2）或切换到远程 ContentRepository：走**「导出 published → 导入目标存储 → 切换 catalog 读取源」**的显式步骤。
- 迁移前以完整性检查保证数据可信。此决策对原规范的偏差见 §10.1。

## 9. 测试策略

### 9.1 单元

- ID 生成与 slug 查重；draft schema（Zod）；mount 仅接受 opaque assetId（未知 → 404）。
- 校验规则（含"空骨架不可发布"、`structured` 拒绝）。
- 修订编号、幂等发布判定（同草稿已发布 → 返回既有修订）、回滚指针切换、`PUBLISHED_CHANGED` / `DRAFT_STALE` 判定。
- 内容联合类型与聚合关系约束（Lesson → Activity → ContentBlock | QuestionBinding）。
- **草稿↔发布状态转换**：首次发布后 `baseContentRevisionId` / `expectedPublishedRevisionId` 更新、保存允许指针变化且不触碰基线、回滚不改草稿、镜像更新失败自愈（§6.7）。
- **回滚后基线冲突**：草稿基于 rev-3，回滚到 rev-2 → 发布 `409 BASELINE_CHANGED`；普通保存不改变 `baseContentRevisionId`（不静默刷新）；`rebase` 后发布成功；放弃草稿后重新发布（§6.7）。
- **create 幂等语义**：同 key + 同请求重试 → 原草稿；同 slug 不同请求 → `COURSE_ID_TAKEN`；legacy / draft / published 任一命中均占用。

### 9.2 并发

- 同 key 并发发布 → 单修订，其他请求重放同一结果。
- 不同 key、同 draftRevision 并发发布 → 第一个成功，第二个 `409 PUBLISHED_CHANGED`。
- 发布与回滚并发 → 课程锁串行化。
- 重启后同 key 重试 → 返回原结果（幂等持久化）。
- **故障注入**（§6.6 注入点 + create）：① revision 完成、指针更新前；② 指针更新后、`completed` 事件写入前；③ rollback 指针更新后、`completed` 事件写入前；④ create 草稿写入后、`completed` 事件写入前；⑤ 发布指针更新后、草稿元数据更新前（`baseContentRevisionId` 由启动对账修复）。各注入点崩溃重启后：同 key 重试返回正确结果（create 返回原草稿而非 `409 COURSE_ID_TAKEN`），孤儿修订被隔离，无指针漂移、无基线假阳性。
- **运行时 I/O 错误（进程未崩溃）**：未发生 durable mutation → 标记 `aborted`，同 key 可重试；已发生/未知 → 立即对账；命中 started 事件 → 先对账再决定重试，不留重复 `started` 或孤儿修订（§6.2）。
- **并发创建**：两个不同 key 并发创建同一 slug → 恰好一个成功，另一个 `409 COURSE_ID_TAKEN`，只留下一个完整 draft.json（§6.6）。
- **路径安全**：被篡改的 `manifest`（越界路径、`..`、符号链接、`course.id`/`contentRevisionId` 不一致、重复 `path`）必须被完整性检查拒绝。

### 9.3 集成（临时目录）

- 创建 → 挂载 → 保存 → 校验 → 发布 → 按 revisionId 读取 → 回滚 全链路。
- `data/` 字节级不变；发布包自包含（移动 published 目录后仍可读取）。
- 启动恢复：`.publishing-*` 临时目录被清理；未完成事件被对账（补 `completed` 或标记 `aborted`）；孤儿修订被隔离到 `quarantine/`。

### 9.4 API / Web / 验收

- API：全部作者端路由的 404 / 400 / 409；幂等键重放与复用。
- Web（Testing Library）：向导建草稿、地图编辑保存、校验报错、发布成功、已发布课程出现在学习端列表（单行合并展示）。
- 验收：临时运行时目录完整跑通「创建 → … → 发布 → 学习端可见」；沙箱头存在；备份/完整性冒烟。
- 响应式 / 无障碍：390 / 768 / 1280 断点覆盖向导、地图编辑器与发布记录。

## 10. 对已批准规范的偏差（显式记录）

1. **13.2 存储位置**：原"发布课程内容位于 data/" → 本 slice 发布到 `.learning-studio/published/`，`data/` 保持只读。经用户确认，并配套备份 / 恢复 / 完整性 / 迁移（§8）。
2. **14 发布粒度**：原 lesson 级 publish（`POST /api/authoring/lessons/:lessonId/publish`）→ 本 slice 采用**课程级发布**；lesson 级留待后续。
3. **5.3 / 12.1 状态流水线**：`generating` / `in-review` / `changes-requested` 不在本 slice；仅 `draft → published`，AI（Slice 5）引入后补齐。
4. **16.1 结构化草稿生成**：由 AI（Slice 5）承担；本 slice 提供手动骨架 + legacy 挂载，`structured` 内容变体仅作预留。
5. **内容读取带固定 revisionId**：提前对齐规范 10.2 意图（LearningSession 固定 `contentRevisionId` 由 Slice 2 落地）。
6. **交付顺序调整 + 依赖门**：原规范 21 节顺序为 2（学习闭环）→ 4（制作）→ 5（AI），本 slice 按用户决策把 4 / 5 提前。**硬性依赖门**：Slice 5 可以提前规划，但 AI 生成的结构化章节要进入学习端，**必须依赖 Slice 2 的 Lesson、Activity、QuestionBinding Schema 与播放器**；不得在 Slice 5 重新定义一套结构化内容协议。**实施顺序明确为**：`Slice 4 实现完成 → Slice 2 结构化 Schema 与播放器 → Slice 5 AI 生成与增强`。Slice 5 可以提前设计，但结构化章节生成**不得先于 Slice 2 实现**。

## 11. 固定约束与后续

- 发布课程的内容由文件快照构成；`data/` 永不因本 slice 被写入。
- 学习记录（SQLite）不属本 slice。
- 实现前依据本规范编写分阶段实施计划；每个任务按 TDD 独立提交。
- 后续（实施顺序，见 §10.6）：**Slice 2（结构化学习闭环，为 Slice 5 提供 Lesson / Activity / QuestionBinding Schema 与播放器）→ Slice 5（AI 生成与增强，依赖门见 §10.6）**。Slice 5 可提前设计，但结构化章节生成不得先于 Slice 2 实现。

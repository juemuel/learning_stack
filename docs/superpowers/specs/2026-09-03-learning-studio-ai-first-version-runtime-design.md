# Learning Studio AI-First Version Runtime 设计规范（架构纠偏）

日期：2026-09-03
状态：设计审批通过（2026-09-03 v4 协议闭合收口；批准基线 52fefc19，进入 S-A→S-F writing-plans）
前置规范（部分条款被本规范取代，逐条见 §13）：
- [2026-09-02-learning-studio-design.md](./2026-09-02-learning-studio-design.md)（旧总规范）
- [2026-09-02-learning-studio-slice-4-authoring-design.md](./2026-09-02-learning-studio-slice-4-authoring-design.md)（Slice 4 制作与发布规范）
实施计划：[2026-09-02-learning-studio-slice-4-authoring-plan.md](../plans/2026-09-02-learning-studio-slice-4-authoring-plan.md)（Task 19–23 已暂停）

---

## 即时声明（立即生效）

在旧计划 Task 19 及其后续任务获批继续之前，必须执行以下约束：

1. **旧计划 Task 19–23 暂停。** 立即停止实现「人工挂载 legacy 内容、课程地图编辑继续打磨、人工审核章节、课程内容发布」等流程。已完成的 Task 1–18 代码保留，处置见 §12。
2. **新规范批准前不继续实施。** 本规范获批并产出新实施计划之前，任何开发线程不得推进 Task 19–23 或启动替代实现。
3. **不允许通过换名偷偷保留 Lesson/Chapter 层。** Module、UnitBlueprint、LessonBlueprint、Lesson、Chapter、ChapterSnapshot 作为领域概念从新模型中删除；旧名称只允许出现在 legacy adapter 内部，不得泄漏到新领域协议、学习 UI 或用户可见术语。
4. **不允许把人工编辑器重新包装成 AI 生成后的必审步骤。** 三步向导与课程地图编辑器不是 Version 内容发布前的强制人工审核入口；普通用户新建课程的唯一入口是 NL 大纲页。
5. **用户唯一审核的内容是大纲（Syllabus）。** Version 的生成内容不要求用户审阅或发布。
6. **AI Version 内容通过机器校验后直接进入学习。** 机器校验 = Schema 校验 + 机器质量门（§9.8），全部通过、快照持久化成功即进入学习页，无「内容审核 / 发布 Version」步骤。

---

## 1. 背景与错误假设

### 1.1 事实核对结论

原 AI 学习系统（`data/` 下七门课程 + `docs/skills/ai-course-coach`）的真实内容层级只有 **Course → Version → Step/段**，不存在稳定的 Module、Unit、Lesson、Chapter 层。

对 JLPT N5 课程状态文件与四份原始内容文件、skill 文件的结构审计（逐项证据）：

| 证据项 | 发现 |
|---|---|
| `course-state.json` 顶层键 | `course / versions[] / interactionRules / reviewModel`。`versions[]` 每行 `{ id, title, goal, status, mastery, focus[], knowledgeTags[], learnMd, summaryMd, learnHtml, summaryHtml }`，v1..v20。**全文无任何 Module/Unit/Lesson/Chapter 键**，也无 per-step 内嵌列表或 per-step id。 |
| `vN_learn.md` 结构 | 单文件恰好一个 Version：H1 为该版本标题；下一级为 H2 Step（JLPT/CFA）或无标签编号节（中华术数）。JLPT-V1 = Step 1–3，JLPT-V2 = Step 1–4，CFA-V1 = Step 1–15，CM-V1 = 1.–9.。Step 在文件内编号、每版本重新从 1 开始。 |
| 术语普查（四份课程文件） | `Lesson` 0、`Chapter` 0、`Unit` 0、`Module` 0、`Activity` 0；`Step` 在 JLPT/CFA 是 H2 标题词；`Version` 只在正文互引与命令文本出现，不作为结构键。 |
| SKILL.md | 以 Version 为推进单位，定义版本状态机 `planned/teaching/waiting-confirmation/reviewing/needs-review/mastered`；`lesson` 仅 2 处口语化出现；无 Module/Unit/Chapter/Activity 结构；无内容发布/修订概念。 |
| 版本内容互引 | 后一版本正文引用前一版本摘要（如 V2 中「V1 你已经会读：…」），说明**跨版本内容摘要**是生成后续版本的真实前置上下文。 |
| 要求内容集 | `interactionRules` / `reviewModel.requiredVersionSections` 规定每版本必须包含 假名/词汇卡、语法卡、例句、短阅读、小练习、情景对话、复盘检查点、Day1/3/7 复习建议。 |

因此真实系统形态是：Course（课程状态 + 大纲版本路线）→ Version（路线条目，AI 按需生成整版内容）→ 版内教学推进段（Step/节），段内由词汇卡、语法卡、例句、短阅读、小练习、情景对话、复盘检查点等**重复内容段**构成；题目与检查点回答内嵌在 Markdown 中。

### 1.2 错误假设

2026-09-02 旧总规范与 Slice 4 制作规范在设计「新课程」时，从通用课件直觉出发采用了 **Course → Module[] → Lesson[] → Activity[]** 的层级（旧总规范 §9.1），并把「章节学习/章节地图/章节进度/章节发布」作为学习与制作主对象（§3.1、§6.1、§10、§12）。Slice 4 进一步据此实现了「新建课程向导（模块/章节）+ 课程地图编辑器 + 人工挂载 legacy HTML 逐章 + 课程级发布不可变修订」的制作管线。

该层级是对真实系统的**未经验证假设**：原系统根本没有 Module/Lesson/Chapter 稳定层，教学推进单位是 Version 内的 Step/Activity 级内容。把「章节」当作要编排、挂载、审核、发布的一等对象，会迫使未来课程走「手工建模块→手工建章节→手工挂内容→人工审核→发布」的路径，与用户目标（用户只描述学习意图，其余交给 AI）冲突，也与 legacy 课程的真实形态不可兼容。

### 1.3 本规范的任务

- 固定新的 canonical 领域模型（§4），明确删除 Module/UnitBlueprint/LessonBlueprint/Lesson/Chapter/ChapterSnapshot 与「动态生成若干章节并判断 Unit 覆盖完成」机制。
- 定义 AI-first 的用户流程（§3）、大纲粒度（§5）、按需 Version 生成（§6）、结构化内容 Schema（§7）、学习记录与复习分轨（§8）、生成任务幂等与失败恢复（§9）。
- 给出 legacy 课程的映射示例（§11）与当前 Slice 4 已实现内容的保留/冻结/废弃处置（§12），并对旧总规范、Slice 4 规范、旧计划做逐条 supersession（§13）。
- 把快照身份、原子性与崩溃恢复补成可实施闭环（§4.5/§5.6/§9），这是 v2 修订的核心。

---

## 2. 已确认产品原则

1. **AI-first。** 用户用自然语言描述想学什么、目标、当前水平与偏好；课程大纲由 AI 生成；用户只审阅 V1/V2/V3 路线。**用户不承担课程设计与结构化编辑工作。**
2. **大纲是唯一人工审核对象。** Version 生成内容经机器校验（Schema + 机器质量门，§9.8）后直接进入学习，不设人工内容审核与发布步骤。
3. **Version 是真实课程推进单位，Activity 是版内教学推进单位。** 不存在 Module/Unit/Lesson/Chapter 中间层。
4. **VersionBlueprint 不预设内容。** 大纲确认只到 VersionBlueprint（id/title/introduction/learningGoal/scope/软学习时长/边界），不规定 Activity 标题、数量、题目、页面区块、章节或具体内容；这些全部由 AI 在生成 Version 时决定。
5. **Version 内容按需一次性生成并留存。** 第一次进入某 Version 时生成整版快照；生成成功后持久化，刷新/退出/重启不重新生成，学习中的快照不被静默覆盖。
6. **内容稳定且结构化。** AI 返回服务端 Schema 一致的结构化内容（GeneratedVersionSnapshot = metadata + activities[] + questions），不是任意 Markdown/HTML。Markdown 只作导出、归档或展示；结构化 JSON 是唯一 canonical source，用户不查看/不编辑。
7. **主线与复习分轨。** 主线 `not-started → in-progress → completed`；掌握 `unassessed → reviewing → mastered(→ needs-review)`。复习不阻塞主线，主线推进也不跳过复习生成。
8. **学习行为与内容层级分离。** LearningSession / ReviewSession 是行为记录，不属于课程内容层级。
9. **legacy 只读。** 旧课程通过 legacy adapter 只读访问，不阻塞新模型；`data/` 永不因本产品被写入。
10. **多学科视觉自由。** 不同课程组合不同 ContentBlock、布局预设与主题，JLPT/CFA/中华术数不被迫使用同一种视觉页面。
11. **快照身份绑定大纲。** 每次生成的业务身份 = `courseId + syllabusRevisionId + versionBlueprintId`；快照读取以 `snapshotId` 为唯一主键，不能只按 blueprintId 寻址（§4.5/§6.1/§7.1）。
12. **大纲一经产出快照即锁定（MVP）。** 课程一旦产生任意 Version 快照，不允许改换当前大纲；后续路线修改走「复制/派生新课程」，MVP 不做在线迁移（§5.6）。

---

## 3. 用户流程

### 3.1 主航路（AI-first）

1. 用户用自然语言描述想学习的内容、目标、当前水平与偏好。
2. AI 生成现代化课程大纲（course 级 + V1/V2/V3… 路线草案）。
3. 用户只审阅大纲中的 V1/V2/V3 路线。
4. 如需微调，用户输入自然语言反馈；AI **必须结合完整大纲上下文**修改（整份大纲再生，而非对单个字段打补丁）。
5. 用户确认大纲：产生并激活一条 `SyllabusRevision`，成为课程当前有效大纲（乐观并发激活，§5.6）。
6. 激活后**只存在 VersionBlueprint**，不提前生成任何 Version 内容。
7. 用户第一次点击「开始 V1」时，触发异步生成任务（202 + jobId，§9.1）；AI **一次性生成整个 V1 的 GeneratedVersionSnapshot**。
8. Schema 校验与机器质量门（§9.8）全部通过 → 自动原子保存 → 直接进入学习；不要求用户审阅或发布内容。
9. 完成 V1 的**全部 Activity**（各自 completionRule 达标，§8.2）后：服务端推导并保存 V1 主线记录、按表现创建独立复习任务、**立即允许开始 V2**。
10. 第一次进入 V2 时再生成并留存 V2；其后各版本依此类推。

### 3.2 流程约束

- 步骤 5 与 7 之间不存在任何内容生成；课程路线页在「开始首个 Version」前只展示 VersionBlueprint 路线（可含各版本 introduction/goal），不展示 Activity。
- 步骤 7–10 不出现「内容审核」「发布 Version」入口；生成任务失败时显示受控错误与重试入口（§9.5），不推进主线。
- 中途退出未完成的 Version：学习页恢复到上次 Activity（LearningSession.lastActivityId）。已完成的 Version **不**自动作为「继续学习」主入口；复习从独立入口进入（§8）。
- 用户对大纲的修改（步骤 4、5）只作用于 SyllabusRevision 层级，不回写、不重写任何已生成 Version 快照。已有任意快照后大纲锁定，不能再改（§5.6）；无快照阶段的改动以乐观令牌（§5.6）防并发覆盖。
- 已生成快照的读取一律以 `snapshotId` 定位（§7.1）；blueprint v1 只在大纲修订内有意义，不作为内容读取键。

### 3.3 legacy 课程路径

旧课程（存在 `course-state.json` 的课程）通过 legacy adapter 进入学习端只读查看，且可以作为 AI 新大纲/新生成的 grounding 输入（§11）。旧课程内容不做人工逐章转换，也不在本规范批准前自动迁移。

- **MVP 只读 + grounding**：legacy 课程不原地重生成、不继承旧学习/复习进度身份。
- **升级路径** = 基于旧课程**创建新的 AI 课程**（复制大纲基线、把旧版本内容摘要作为 grounding，见 §11），新课程从自己的大纲与快照空间独立起步。
- **隐私过滤**：把 legacy 内容作为 grounding 发给 AI 前，必须过滤 `学员检查点回答`、`学习者回答/推导/笔记`、`互动记录` 等学习者个人内容与私人笔记，只保留中立教学内容与规范。

---

## 4. Course → Version → Activity 数据模型

### 4.1 Canonical 模型

```text
Course
└── SyllabusRevision                      # 用户审阅/确认大纲产生的修订（激活一条为当前）
    └── VersionBlueprint[]                 # 大纲中的 V1、V2、V3… 路线条目
        └── GeneratedVersionSnapshot       # AI 为某 (courseId, syllabusRevisionId, blueprintId) 生成并留存的完整内容
            ├── metadata                   # snapshotId 为主键；含业务身份
            ├── content.json               # activities[]（ContentBlock[] + QuestionBinding[]）
            └── questions.json             # 本快照 Question 集合（语义独立、随快照留存）
```

### 4.2 术语（必须区分，不得混用）

| 术语 | 定义 | 反例 / 边界 |
|---|---|---|
| **Course** | 稳定的课程容器，以 `courseId` 标识；挂载大纲历史、生成版本存储、学习/复习记录。 | 不是「章」也不是「章节地图的一行」。 |
| **SyllabusRevision** | 用户修改大纲产生的修订；当前有效大纲 = 指向某条 SyllabusRevision 的指针。用户审阅与确认的对象。 | 不承载教学内容；不是 VersionBlueprint 的别名。 |
| **VersionBlueprint** | 大纲中的 V1/V2/V3… 路线条目，只描述「这一版本学什么/目标/边界」，不描述具体内容（§5）。 | 不含 Activity 列表；其 id 只在所属大纲修订内稳定。 |
| **GeneratedVersionSnapshot** | AI 为某业务身份（courseId + syllabusRevisionId + versionBlueprintId）一次性生成、经机器校验并持久化的完整学习内容。不可变、不静默覆盖；`snapshotId` 是唯一稳定读取键。 | 不是「正在生成的任务中间态」；任务中间态不属于快照。 |
| **Activity** | Version 内真正的教学推进单位，含完整教学目的（§7）。 | 不是单题、不是单张 UI 卡片。 |
| **ContentBlock / QuestionBinding / Question** | 语义内容块 / 题目归属绑定 / 题目。Question 语义上独立、物理上随快照留存（§7.4/§14.2）。 | 见 §7。 |
| **LearningSession** | 一次学习行为记录（进入某快照开始学习到结束）。 | **不属于内容层级**。 |
| **ReviewSession** | 一次复习行为记录（来源快照/来源 Activity/题目/结果/下次复习时间）。 | **不属于内容层级**。 |

### 4.3 明确删除的旧概念

新模型中**不再存在**：

- Module、UnitBlueprint、LessonBlueprint、Lesson、Chapter、ChapterSnapshot；
- 「动态生成若干章节后判断 Unit 是否覆盖完成」的覆盖机制；
- 以 Lesson/Chapter 为主对象的「章节学习进度 / 章节发布 / 章节地图」。

旧名称（Module/Lesson/Chapter/Unit 及其蓝图）只允许在 **legacy adapter** 内部作为对旧数据结构的解析/兼容标签存在，不得泄漏到：新领域协议、Schema、HTTP DTO、学习 UI、复习 UI、用户可见文案、学习与复习记录表。

### 4.4 Course 对象与大纲历史

- Course 记录（最小字段集合，持久化 schema 由实施计划按本模型展开）：

```ts
interface Course {
  courseId: string;            // 稳定 id，沿用 slug 字符集
  title: string;
  kind: "new" | "legacy-adapter";   // legacy = 原 course-state.json 课程只读
  currentSyllabusRevisionId: string | null;
  activeVersionBlueprintIds: string[];  // 由当前 SyllabusRevision 派生，只读引用
  legacy?: { sourceCourseId: string; importWarnings: string[] }; // kind === "legacy-adapter"
}
```

- SyllabusRevision 内容：`syllabusRevisionId`、`revisionNumber`、`courseId`、`description`（course 级，用户 NL 提炼）、`userBrief`（用户原始 NL，供追溯）、`teachingNorms`（course 级教学/学科规范来源，§5.4）、`versionBlueprints: VersionBlueprint[]`、`activatedAt`（激活时间）、`baseSyllabusRevisionId`（编辑分叉基线，可选）。

### 4.5 身份与状态（内容层不承载推进态）

- **生成业务身份（generationBusinessIdentity）= `courseId + syllabusRevisionId + versionBlueprintId`。** 快照是某业务身份的一次不可变产物；同一 blueprint id（如 v1）在不同大纲修订下是**不同内容**，不得互相寻址或覆盖。
- **快照读取主键 = `snapshotId`**（唯一稳定）。`courseId + syllabusRevisionId + versionBlueprintId` 只用于生成与归属，不作为内容读取键。
- **snapshotId 自身属性先于算法固定**：不透明（不编码任何业务含义）、不可变、全局唯一、URL 与 Windows 路径安全（仅小写字母 / 数字 / 短横线，不含冒号等字符）。具体生成算法由实施计划确定，但上述属性是约束。
- VersionBlueprint 无「teaching/mastered」状态——推进状态全部落在学习与复习记录层（§8）。Blueprint 只表达「路线存在」。快照只表达「某业务身份已有留存的生成内容」。

---

## 5. AI 大纲生成与自然语言微调

### 5.1 大纲生成请求

用户 NL（内容、目标、当前水平、偏好）→ `AIGateway` 结构化请求 → 服务端拿到**大纲草案**（尚未成为 revision），供用户审阅。大纲草案至少包含：course 级 description + teachingNorms 候选 + `versionBlueprints[]`。

### 5.2 VersionBlueprint 最小字段（大纲确认停止于此）

```ts
interface VersionBlueprint {
  id: string;                 // 例 "v1"；稳定，沿用 slug 字符集
  title: string;              // 例 "平假名基础"
  introduction: string;       // 一屏内说清本版本是什么、为何
  learningGoal: string;
  scope: string;              // 简明学习范围
  estimatedStudyTime: string; // 软提示，不承诺、不作完成判定
  boundaries: {               // 专业 / 安全 / 版权边界（可为空数组）
    professional: string[];
    safety: string[];
    copyright: string[];
  };
}
```

### 5.3 大纲不得预先规定的内容

VersionBlueprint **不得**携带：Activity 标题、Activity 数量、题目、页面区块、章节结构、具体教学内容、练习列表。上述全部由 AI 在 Version 生成时（§6）决定。

### 5.4 教学与学科规范进入生成上下文

- course 级 `teachingNorms`（源自 legacy `interactionRules`/`reviewModel` 的映射，或新课程由 AI 依据学科与用户偏好提炼）属于大纲层，作为后续 Version 生成的稳定规范；它**约束如何教**，不**规定教什么/教几段**。
- 示例（legacy 映射，见 §11）：每版本负载上限（如每交互 10–15 词、1–3 个语法点）、「先给短文再给问题最后解析」「对话日中对照」「完成教学进入复习不直接掌握」「必修内容集」等，进入 `VersionGenerationContext`。

### 5.5 自然语言微调

- 用户反馈只以 NL 给出；AI 必须结合完整大纲上下文重新生成整份大纲草案（保留用户已认可路线的稳定 id），而不是只改单个字段。
- 任何修改都产生新的草案修订；用户确认后才激活为新的 `SyllabusRevision`（§3.1 步骤 5）。
- 微调不触碰任何已生成 Version 快照。

### 5.6 激活并发与大纲锁定（MVP）

- **乐观并发 token**：激活接口携带 `expectedCurrentSyllabusRevisionId`（由服务端按课程大纲指针计算并返回的令牌）。不一致 → `409 SYLLABUS_CHANGED`，重新读取后再确认。派生令牌不回写存储。
- **大纲锁定**：课程一旦已产生**任意 Version 快照**，MVP 拒绝改换当前大纲（激活 → `409 SYLLABUS_LOCKED`）。理由：快照业务身份绑定 `syllabusRevisionId`，换大纲会使 blueprint v1 语义漂移且无法安全迁移已留存的快照。
- **路线后续修改** = **复制/派生新课程**：以当前大纲草案为基线创建新的 Course，在其独立的大纲与快照空间内重新走 §3 主航路；MVP 不做在线迁移（不把旧快照改挂到新大纲下）。
- 无任何快照阶段：允许微调与重新激活，由乐观令牌防止并发覆盖（覆盖前的一次生成仍以请求开始时固定的大纲修订为准，见 §6.2）。
- **激活在课程级锁内原子完成**：乐观 token 校验 → 无快照检查 → `current.json` 指针更新三者在同一把课程级锁内完成（锁复用 §12#1）。生成提交与激活**共用同一把锁**，并在最终 rename 前锁内重核当前大纲（§6.1/§9.2），杜绝「rev-1 生成中、rev-2 激活成功、rev-1 仍提交」的竞态（交错顺序测试见 §15）。激活自身的崩溃闭环见 §5.7。

---

### 5.7 大纲激活的崩溃闭环（activate 事件化）

激活是一个事件化的 durable mutation，与生成提交共用同一套「事件日志 → 持久化 → 对账」原语（§9.5）：

- 事件序列：`started`（记录 `eventId / key / requestHash / targetSyllabusRevisionId`）→ **durable mutation**（新大纲 rev-N 包落盘 + `current.json` 指针原子更新）→ `completed`（或 `aborted`）。
- **激活结果与事件唯一绑定（activation identity）**：rev-N 大纲包 **manifest** 与 `current.json` 指针**都记录同一组身份**——`eventId + key + requestHash + targetSyllabusRevisionId`。单凭「指针存在 + 大纲包存在」不能证明二者属于本次 `started` 事件，必须三元对账（§9.5 同款判定）。
- **指针已更新、completed 未写（崩溃窗口）**：启动对账同时读取 events.jsonl 的 `started` 事件、`rev-N/` 大纲包 manifest、`current.json`——三者的 `eventId/key/requestHash` **全部一致**、大纲包完整、且指针确实指向 `targetSyllabusRevisionId` → 才补写 `completed`；同 key 重试**返回原激活结果**（幂等，不重复激活、不报 5xx）。
- **身份不匹配（含目标 revision 相同但 eventId 或 requestHash 不同）或完整性失败** → 保持 `started` / 隔离（quarantine），**不补 completed、不重复激活**，交由运维依事件日志裁决（§15 有该反例测试）。
- durable mutation 完成前崩溃：无已提交状态；清理后写 `aborted`，原大纲保持有效。
- `current.json` 只能通过原子替换更新，指针绝不指向不存在的大纲包——大纲包写入失败时保持 `started`（对账可判定），不产生半激活的可见状态。

## 6. Version 按需生成

### 6.1 触发与产物（异步任务）

- 触发点唯一：用户在主线对「当前最早未完成（或进行中断点）的 VersionBlueprint」点击「开始 Vn」且该业务身份（courseId + 当前 syllabusRevisionId + blueprintId）尚无已留存快照（§8 主线目标）。
- 生成是**异步任务**：`POST …/generation` 返回 **202 + jobId**；**Job 记录先持久化（`queued`）再返回 202**；状态查询与失败重试经 `…/generation-jobs/:jobId`，统一绑定见 §9.1。
- 业务身份在请求开始时固定为当前激活大纲的 `syllabusRevisionId`；任务执行期间若大纲指针变化（仅无快照阶段可能）→ 任务在**最终提交的锁内重核**（§9.2）时失败，`errorCode=SYLLABUS_CHANGED`（§9.5）。**202 之后的大纲变化以 Job 失败呈现，不产生迟到的 HTTP 409。**
- 若该业务身份已存在 `GeneratedVersionSnapshot`（生成成功并持久化），直接进入学习，**永不重新生成**（§9.3）；读取按 `snapshotId`。
- 若生成任务已在途，复用同一任务（§9.5），绝不并行生成两个 Vn。
- 已完成版本的复习、错题重练从复习入口进入，不触发生成。

### 6.2 策略接口

```ts
interface VersionGenerationStrategy {
  generate(context: VersionGenerationContext): Promise<GeneratedVersion>;
}

interface VersionGenerationContext {
  syllabusRevision: SyllabusRevision;      // 已确认的大纲修订（激活；请求开始即固定）
  blueprint: VersionBlueprint;             // 当前要生成的版本（id 限定在 syllabusRevision 内）
  previousVersions: VersionSummary[];      // 之前版本内容摘要（§9.7）
  learnerMainLine: { completedBlueprintIds: string[] }; // 用户主线进度（只读引用）
  norms: TeachingNorms;                    // 教学规范与学科规范（§5.4）
}
```

- 第一版实现：**`OneShotVersionGenerator`** —— 一次请求生成整个 Version 的全部 Activities。
- 未来可新增：**`AdaptiveVersionGenerator`**。第一版不做基于实时作答的自适应定制。
- 生成的业务身份即 `(courseId, context.syllabusRevision.syllabusRevisionId, context.blueprint.id)`；策略输入与快照存储都必须携带该身份。

### 6.3 策略切换不变量

从 OneShot 切换到其他策略（或新增策略）时，**不得修改**：

- Activity / ContentBlock / Question Schema（§7）；
- 学习页面与学习 UI；
- 答题协议（attempt 提交/判定）；
- 学习记录结构（LearningSession）；
- 复习记录结构（ReviewSession/ReviewItem）；
- 已生成 Version 的存储结构与读取协议。

策略只影响「从 Context 到 GeneratedVersion 的生成过程」。

### 6.4 输出约束

- `generate` 的返回必须可直接通过 §7 Schema 校验；整版返回后统一走 **机器质量门（§9.8）**；任一环节失败走 §9.5 的自动修复/有限重试，**不会**把半成品落盘。
- 生成时 AI 不得向快照写入任意 Markdown/HTML 作为 canonical；只能产出 Schema 内的结构化块。需要展示的 prose/list 等以对应块承载；Markdown 渲染仅存在于展示层（§10）。
- AI 返回的内容中包含的题目答案与讲解不得自相矛盾；由质量门的「内容与答案一致性」检查兜底（§9.8 检查 3）。

---

## 7. Activity / ContentBlock / QuestionBinding Schema

### 7.1 GeneratedVersionSnapshot

```ts
interface GeneratedVersionSnapshot {
  metadata: {
    snapshotId: string;              // 唯一稳定读取主键；不透明、随机、URL/路径安全（§4.5），如 "snap-3fa2c1"
    courseId: string;
    syllabusRevisionId: string;      // 生成时依据的大纲修订（业务身份之一）
    versionBlueprintId: string;      // "v1"（业务身份之一）
    generatorStrategy: string;       // "one-shot-v1"
    generatedAt: string;
    schemaVersion: number;           // 内容协议版本
    validation: { status: "valid"; gateVersion: string; checkedAt: string };  // §9.8 质量门全绿证明
    summaryForNextVersion: string;   // 供下一版本生成的摘要（§9.7）
  };
  activities: Activity[];
  questions: Question[];             // 本快照题目集（语义独立、随快照留存，§7.4）
}
```

- `snapshotId` 是**唯一**内容读取键；`courseId + syllabusRevisionId + versionBlueprintId` 是业务身份，不单独用于读取寻址。
- 机器校验通过的证据写入 `metadata.validation`（质量门版本与时间，§9.8）。

### 7.2 Activity

Activity 是 Version 内真实教学推进单位，含完整教学目的，可以只有内容，也可以绑定一至多道题。

```ts
interface Activity {
  id: string;                        // 快照内稳定，如 "v1-step-1"
  title: string;
  kind: string;                      // 见 7.3 kind 注册表（可扩展）
  purpose: string;                   // 一句话教学目的
  contentBlocks: ContentBlock[];     // 讲解正文，见 7.4
  questionBindings: QuestionBinding[]; // 见 7.6；可为空（内容型）
  completionRule: { type: "required-questions-correct" }
                | { type: "content-read" }
                | { type: "review-checkpoint" };
}
```

- kind 建议首批（沿用旧总规范 §6.2 的 Activity 语义，非卡片）：`orientation`、`concept`、`vocabulary`、`dialogue`、`formula`、`case`、`experiment`、`summary`，并允许按学科注册扩展 kind。
- 完成规则：`required-questions-correct`（默认 = 该 Activity 全部 `required` binding 判对）、`content-read`（读到末尾一次「继续」）、`review-checkpoint`（明确检查点操作）。可选题不阻塞完成（§7.6）。
- **completionRule 与 binding 自洽**：含 `required: true` binding 的 Activity 必须 `completionRule: "required-questions-correct"`；`content-read` / `review-checkpoint` 只能挂可选题（无 `required` binding）。违规由质量门检查 2 拦下（§7.5/§9.8#2）。
- **MVP：Activity 不设 required/optional 字段**——Version 内**所有 Activity 都参与完成**；Version 完成 = 全部 Activity 的 completionRule 达标（§8.2）。「必做/可做」只发生在 binding/题目粒度（§7.5）。

### 7.3 ContentBlock（语义内容块）

公共类型：

`heading`、`prose`、`list`、`table`、`callout`、`quote`、`code`、`formula`、`image`、`summary`、`divider`

学科领域类型（注册表，可按课程组合、可扩展，不强制全用）：

`vocabulary-grid`、`kana-grid`、`grammar-pattern`、`dialogue-table`、`reading-passage`、`formula-example`、`ethics-scenario`、`case-study`、`rationality-warning`、`experiment`

- 每个块有稳定 `blockId` 与封闭的载荷 Schema；`image` 引用媒体资产而非任意内嵌 HTML。
- 块**不含**页面 CSS/布局决定；布局由「布局预设 + 主题令牌」（§10）在渲染层决定。
- legacy 无法结构化的页面只允许走 sandbox `legacy-html` 只读渲染器（§12），不得成为新课程主内容形态。

### 7.4 Question（QuestionCommon & QuestionVariant；语义独立、随快照留存）

Question 在**语义上独立**（有稳定 `questionId`、可跨用途复用），在**物理上随快照留存**（MVP：`questions.json` 与快照一体，§14.2）。QuestionBinding 引用**本快照内**的 questionId；复习引用 = `sourceSnapshotId + questionId`。集中题库未来可以是可重建索引，不是权威数据源。

Question 是**封闭判别联合**：`QuestionCommon & QuestionVariant`——公共字段进入 `QuestionCommon`、成为类型的一部分，题型专属判定载荷闭合在 `QuestionVariant`，不设自由 `answer` 字段。

```ts
interface QuestionCommon {
  id: string;                    // 语义独立 questionId
  prompt: string;
  feedback: { correct: string; incorrect: string };
  knowledgePointIds: string[];   // 仅标签，不驱动调度（§8.4）
  reviewable: boolean;           // 是否可进入复习轨复用
}

type QuestionVariant =
  | { type: "single-choice";   choices: { id: string; text: string }[]; correctChoiceId: string }
  | { type: "multiple-choice"; choices: { id: string; text: string }[]; correctChoiceIds: string[] }
      // 判定：所选集合与正确集合全等
  | { type: "short-answer";    accepted: { normalize: "trim" | "trim-lower" | "none"; values: string[] };
      aiEnhanceFeedback: boolean }
      // false = 纯 rule；true = 允许在该次 rule 判定结果之上追加 AI 结构化反馈
  | { type: "self-check";      rubric: string[] }
  | { type: "recall-prompt";   hints: string[] };

type Question = QuestionCommon & QuestionVariant;
```

`feedback / knowledgePointIds / reviewable` 是 **`QuestionCommon` 类型的一部分**，不是游离的旁路字段。答案与判定载荷只在服务端判定与保存（§14.4）。

- **判定策略与题型绑定**（旧 `evaluationPolicy` 三值的落地，由题型推导、不再保留独立字段，避免字段与类型矛盾）：
  - 客观题（single/multiple）→ `rule`，确定性判定。
  - short-answer → `rule`（模型答案归一匹配）为**基线判定**；`aiEnhanceFeedback: false` 时全程纯 rule；`true` 时允许 AI 只作**结构化反馈增强**——绝不成为完成条件，AI 不可用时回落 rule 结果、仅省略 AI 反馈，不阻塞判定。
  - self-check / recall-prompt → `self-check`（学习者自评）。
  全程不存在「必须等待 AI 才能判定」的形态。
- **必做约束**：`required` binding（§7.5）只能挂 `rule` 判定的题——必做题必须有**确定性完成结果**；short-answer 无论是否开启 `aiEnhanceFeedback`，基线判定恒为 rule，可作必做题；`self-check`/`recall-prompt` 只能作可选题或复习轨题目。AI 结构化反馈不改写学习者历史答案、不改变 rule 判定结果。
- 掌握/复习复用依赖 `sourceSnapshotId + questionId`，使复习可从任意来源快照复用原题。

### 7.5 QuestionBinding

```ts
interface QuestionBinding {
  bindingId: string;           // 稳定，区分同一题在不同 Activity/位置/用途下的使用
  questionId: string;          // -> 本快照 questions.json 中的 Question
  placement: "activity-end" | { anchorBlockId: string };
  required: boolean;           // 必做 or 可做（可做进入「稍后练习」，不影响完成）
  order: number;
}
```

- 一个 binding 恰好绑定**一道题**：**不存在 `min-correct`/`total` 之类的单题聚合规则**。`required-questions-correct` 的 Activity 完成条件 = 其全部 `required` binding 判对；若未来需要「N 题答对 M 道」式聚合，聚合属于 Activity 完成规则（§7.2），不回落到单题 binding（MVP 不实现）。
- `required: true` 的 binding 只能引用 `rule` 判定的题（§7.4）；`self-check`/`recall-prompt` 只作可选题或复习轨题目。**Activity 完成规则与 binding 自洽**：含 `required` binding 的 Activity 必须 `completionRule: "required-questions-correct"`；`content-read`/`review-checkpoint` 的 Activity 只能挂可选题（§7.2/§9.8#2）。
- 呈现规则：默认 `activity-end` —— 先完成讲解/示例/小结，再进入绑定题。**必做题不得放在桌面侧栏**；右栏只承载目录、进度、笔记、AI 助教。
- `anchorBlockId`（字段统一名）只用于需要立即回忆的微型题（假名辨认、公式代入、代码输出判断），必须指向所属 Activity 内已存在的 `contentBlock.blockId`（质量门检查引用闭合，§9.8）。
- 题目的判分、反馈与 attempt 记录只发生在服务端（§14.4）；不依赖前端隐藏答案字段。

### 7.6 Activity 与题目的关系边界

- Activity 可以只含内容（`content-read` 或 `review-checkpoint`），也可以绑定 1+ 题。
- 绑定题默认出现在所属 Activity 讲解之后（学习流内），不进入桌面侧栏、不拆散成逐题沉浸卡（复习/错题/模拟除外，见 §8 复习轨）。
- `contentBlocks` 与 `questionBindings` 都挂在 Activity 上；**不得把题目绑定扁平化到 Version/快照级别**（旧的 Lesson/Chapter 层级已删除，不存在对应挂载点）。

---

## 8. 学习记录与复习分轨

### 8.1 状态模型（两轨独立）

主线（按 VersionBlueprint 推进）：

```text
not-started -> in-progress -> completed
```

掌握与复习（按题目派生，独立于主线；知识点仅作标签，Version 用于聚合展示）：

```text
unassessed -> reviewing -> mastered
                     └-> needs-review
```

**reviewing/needs-review 不阻塞主线；主线完成也不阻塞复习任务创建。**

### 8.2 Version 完成语义（服务端推导）

- **MVP：Version 内所有 Activity 都参与完成**（无「可跳过 Activity」，§7.2）。Version 完成 = 该快照**全部 Activity 的 completionRule 达标**（`required-questions-correct` → 其全部 `required` binding 判对；`content-read`/`review-checkpoint` → 各自满足）。完成由**服务端推导**，客户端不能直接声明完成——服务端核对当前 LearningSession 所固定快照的全部 Activity 后才写完成记录并解锁下一版本；未达标 → `409`/`400`，不推进。
- 完成某 Version 后，服务端依次：
  1. 保存该 Version 的主线学习记录（version 完成，服务端推导）；
  2. 主线立即允许进入下一个 VersionBlueprint；
  3. 依据学习表现（错题、弱知识点、可选题作答等）创建独立复习任务；
  4. 主线推进不等待复习；复习完成与否不改变主线是否可进入下一版本。

### 8.3 LearningSession（学习行为记录）

只记录：

```ts
interface LearningSession {
  sessionId: string;
  generatedVersionSnapshotId: string;   // 本次会话固定的内容（snapshotId 主键）
  lastActivityId: string | null;        // 断点恢复目标
  activityProgress: { activityId: string; state: "not-started" | "in-progress" | "completed" }[];
  attempts: Attempt[];                  // 见 8.5
  startedAt: string;
  endedAt: string | null;
}
```

- 创建 LearningSession 时固定 `generatedVersionSnapshotId`；同一会话的内容读取、作答、Activity 完成、断点恢复都使用该快照，不静默切换到其他快照/新大纲。
- **归属校验**：attempt / activity complete / version complete 请求都必须携带 `learningSessionId`；服务端从会话解析并校验 session → snapshot → activity → binding 归属一致，拒绝跨快照/跨 Activity 提交（§14.4）。
- **会话创建的服务端校验**：`POST /learning/sessions` 时服务端一并校验——请求快照属于当前大纲（`metadata.syllabusRevisionId` = 课程当前激活修订；MVP 单一修订线）；目标是**当前最早未完成（或进行中断点）的 Version**（§6.1 主线目标）；该 Version **尚未 completed**（已完成 Version 只能经复习/历史入口进入，§8.4）；同一学习者 + snapshot + mainline 下**最多一个未结束会话**，以 SQLite **唯一约束兜底并发**。并发/幂等键重复创建 → **幂等恢复已有进行中会话**，不产生双会话（§14.3）。
- 中途退出：恢复到最后一次 Activity（`lastActivityId` 优先于快照顶部）。

### 8.4 ReviewSession 与 ReviewItem（复习行为记录）

复习以**题目**为主要复习对象；知识点只作标签，Version 只用于聚合展示，版本级不产生独立调度。

```ts
interface ReviewItem {
  itemId: string;
  questionId: string;             // 复习主对象 = 题目
  sourceSnapshotId: string;       // 题目所在快照（必填；MVP 复习题唯一来源 = 原快照）
  sourceActivityId: string | null;
  originBindingId: string | null; // 生成该复习项的原始绑定
  knowledgePointIds: string[];    // 仅作标签，不驱动调度
  reviewResult: "pass" | "gap-found" | null;
  nextReviewAt: string | null;
}

interface ReviewSession {
  reviewSessionId: string;
  items: ReviewItem[];                     // 原题复用（MVP 只复用来源快照题目，见下）
  reviewResult: "pass" | "gap-found" | null;
  nextReviewAt: string | null;
}
```

- 复习从独立入口进入，不占用主线的「继续学习」入口。
- 已完成 Version **不是**主线的自动「继续学习」目标；主线入口回到当前未完成或可进入的下一版本。
- 原题复用一律 `sourceSnapshotId + questionId` 寻址；快照被历史会话/复习引用时保留、只停止新会话使用（§9.3）。
- **MVP 不生成「补充/新编复习题」**：复习只复用已留存快照内的原题，不引入无存储位置的游离题目。未来如需新编复习题，将作为**独立、不可变的复习题快照**在后续切片生成——不混入 Version 快照，也不复用学习快照的业务身份（§9.3/§16）。

### 8.5 Attempt（答题记录）

每次 attempt 记录：`questionId`、`bindingId`、`activityId`、`generatedVersionSnapshotId`、`mode`（`mainline` | `review` | `wrong-answer` | `mock`）、`submittedAt`、`result`。从复习队列发起的 attempt 另记 `reviewSessionId`/`reviewItemId`，并保留生成该复习项的原始 `bindingId`（题目复用不混淆 Activity 完成度与统计来源）。

- attempt 请求必须携带 `learningSessionId`（复习 attempt 携带 `reviewSessionId`/`reviewItemId`）；服务端校验归属一致（§8.3/§14.4）。

---

## 9. 生成任务、幂等、失败恢复

### 9.1 整版一次性生成（异步任务与统一绑定）

- 一个 VersionBlueprint 的生成是**整版一次**的：一次 `generate(context)` 产出该 Version 全部 Activities 与 Questions，随后整体通过 Schema 校验与机器质量门（§9.8）再整体落盘。第一版不做 Activity 分批生成。
- 生成以**异步任务**运行：`POST …/generation` → `202 Accepted` + `jobId`。**Job 记录必须先持久化（`queued`）再返回 202**——202 只可能发出在 Job 已可见之后。
- **两组身份，寿命不同**：
  - **Job 级身份全生命周期稳定**：`jobId`（API/运行标识：202 返回、状态查询、retry 寻址）与 `businessIdentity`（`courseId + syllabusRevisionId + versionBlueprintId`）在 Job 一生中不变；Job 不换业务身份。
  - **Attempt 级身份每次执行新生成**：Job 的**每次执行 attempt** 有递增 `attemptNo` 与**新 `eventId`**（该 attempt `started` 事件的标识；activate 与 generation 共用事件谱系，§5.7）。Job 记录按 attempt 追加绑定与结果，**不覆盖**历史 attempt。

  | 身份 | 角色 |
  |---|---|
  | `jobId` | Job 生命周期 API 标识（稳定；202 返回、状态查询、retry 寻址） |
  | `businessIdentity` | `courseId + syllabusRevisionId + versionBlueprintId`（稳定） |
  | `jobIdempotencyKey` | **标识 Job 的创建**：原 generate 请求幂等键；同键同体重放返回原 Job 与当前状态，同键异请求体 → `409`（§9.5） |
  | `attemptNo` / `eventId` | 每次执行 attempt 的序号与该 attempt 的 `started` 事件标识（每次 retry 递增 attemptNo、新 eventId） |

- Job 状态机（**MVP 无用户取消**）：

  ```text
  queued -> running -> succeeded | failed | recovery-required
  failed(retryable) --显式 retry--> queued -> running
  ```

  不存在 `cancelled`；取消能力未来需要时再引入（届时补充取消端点及其与 rename 的竞争规则）。`failed` 携带结构化 `errorCode` 与 `retryable` 标志：`AI_UNAVAILABLE` / `SCHEMA_FAILED` / `QUALITY_GATE_FAILED` / `ID_CONFLICT` 为 `retryable: true`；**`SYLLABUS_CHANGED` 为 `retryable: false`**（业务身份已失效，同 Job retry 无意义；用户只能基于新大纲发起新业务身份 → 新 Job，见下第 4 行）。**`recovery-required` 是终态**——对账无法安全恢复（started 未决、quarantine 或 unknown）时的落点，**拒绝 retry、绝不再次生成**，以事件日志人工裁决。每次 attempt 记录输入摘要、模型配置、结果位置与错误，不记录密钥。
- **重启恢复**：`queued` Job 重启后**自动继续调度**；`running` Job 由事件/manifest 对账裁决成 `succeeded`/`failed`/`recovery-required`（§9.5）。
- **retry 语义（新 attempt，非重放）**：`…/generation-jobs/:jobId/retry` **恢复原 Job**（同一 `jobId`/`businessIdentity`，attemptNo+1、新 eventId），**不创建新 Job**；**retry 请求使用自己的幂等键**，不用原 generate 键重放（避免与「同键异请求体 → 409」冲突、避免两个 attempt 争同一 eventId）。仅当 (a) 已确认**无 durable mutation**（无 manifest / 无已提交状态）、(b) 事件已 `aborted`、或 (c) `failed(retryable)`（AI/SCHEMA/质量门等机器判定失败）时允许 retry；`recovery-required` 一律拒绝。业务身份仍有效（无已留存快照且大纲未变）才允许 retry；大纲已变时原 Job 保持 `failed(SYLLABUS_CHANGED)`，用户只能基于新大纲发起新业务身份 → 新 Job 的生成。
- **manifest 绑定成功 attempt**：快照 `manifest.json` 记录**最终成功那次 attempt** 的 `attemptNo + eventId` 与同组 `key / requestHash / businessIdentity`（§9.2/§9.5），不是「第一次 started 的 eventId」。
- **202 之后的大纲变化不是迟到的 HTTP 409**：任务在最终提交的锁内重核（§9.2）发现 `current.syllabusRevisionId` 与业务身份不一致 → 丢弃临时包，Job 置 `failed(SYLLABUS_CHANGED)`，客户端经任务状态查询可见（§9.5）。

### 9.2 成功持久化（锁内提交、原子落盘、事件身份）

- 机器校验（Schema + §9.8 质量门）全部通过后进入**最终提交**：
  1. 持有与 syllabus activate **相同的课程级锁**（§5.6）；
  2. **锁内重核** `current.syllabusRevisionId` 与本次业务身份一致——防止「rev-1 生成中、rev-2 激活成功、rev-1 仍提交」的竞态（交错顺序测试见 §15）；
  3. 重核不一致 → **丢弃临时包**，Job 置 `failed`，`errorCode=SYLLABUS_CHANGED`（§9.5）；
  4. 一致 → GeneratedVersionSnapshot **整体原子落盘**（临时目录写入 → 原子改名；复用 §12 保留的不可变快照模式）；
  5. 释放锁。
- **事件身份贯通（成功 attempt 绑定）**：本次成功 attempt 的 `started` 事件保存 `attemptNo / eventId / key / requestHash / businessIdentity`；快照 `manifest.json` **显式写入该成功 attempt 的 `attemptNo + eventId`**，连同同组 `key / requestHash / businessIdentity`。这是崩溃恢复的判定证据，**但不是充分证据**——是否补写 `completed` 还需通过完整性校验（§9.5）。
- 未整体落盘前，任何版本都不算已生成。

### 9.3 不重复生成与不可覆盖（MVP 留存语义）

- 已成功生成并持久化的 Version：刷新、退出、重启应用后直接读取快照进入学习，**永不重新生成**。
- 已进入学习的快照不被 AI 静默覆盖。**MVP 不提供「编辑或重新生成已生成快照」能力**；未来任何内容修正只能是显式产生**新的不可变快照**，且旧快照被 LearningSession/ReviewSession/历史引用时仍保留、只停止新会话使用。

### 9.4 大纲锁定 vs 已生成快照

- 课程**无任何快照**时：微调/重新激活大纲合法（乐观令牌，§5.6）；未开始版本的后续生成以激活后的新大纲为准。
- 课程**已有任意快照**后：当前大纲锁定（§5.6），不存在「换大纲导致旧 v1 语义漂移」的路径；已生成快照按 `metadata.syllabusRevisionId` 与所属业务身份留存，系统不得擅自替换、合并或改写。

### 9.5 失败处理、幂等与崩溃恢复闭环（统一 activate 与 generation）

- **统一事件化 durable mutation**：syllabus activate（§5.7）与 generation commit（本小节）共用同一原语——attempt `started` 事件（含该 attempt 的 `attemptNo + eventId` 与 `key / requestHash / businessIdentity`）→ durable mutation（大纲指针原子更新 / 快照 rename）→ `completed | aborted`；启动对账据此裁决。重启后 `running` Job 由事件/manifest 对账成 `succeeded`/`failed`/`recovery-required`，`queued` Job **自动继续调度**——不存在悬空 `running`、也不丢弃排队任务。
- **生成失败不留半成品**：进程中断/超时只留下可识别、可清理的临时态（临时目录 + 启动清理复用），不产生可见的「半个 Version」。
- **崩溃窗口闭环**（rename 之后、completed 之前崩溃必须有证据可判）：
  1. 每次执行 attempt 先持久化 `started` 事件（新 `attemptNo + eventId`），Job 记录同步追加该 attempt 绑定（§9.1），再执行；
  2. 快照 `manifest.json` 写入**本次成功 attempt 的 `attemptNo + eventId`** 及同组 `key / requestHash / businessIdentity`；
  3. **rename 后崩溃**：启动对账读 manifest，与**该 Job 最近一次 attempt** 的 `attemptNo/eventId/key/requestHash/businessIdentity` **全部匹配**，**且**目录身份、文件清单、sha256、引用完整性（`questionId`/`anchorBlockId` 引用与 QA 一致性）校验通过 → 才补写 `completed` 并重放快照结果；**仅凭「manifest 存在」不判成功**；
  4. **manifest 校验不通过**（身份不符或完整性失败）→ 快照隔离（quarantine），Job 置 **`recovery-required`**，绝不补写 completed、**拒绝 retry、绝不自动重生成**，交由运维依事件日志裁决；
  5. **未提交**（无 manifest / 仅临时目录残留）：清理临时目录后该 attempt 写 `aborted`，Job 回落 `failed(retryable)` 供显式 retry；
  6. **状态未知**（对账无法判定）：Job 置 **`recovery-required`**，不重生成；以事件日志为准人工裁决；
  7. **generate 同键同体** → 返回原 Job 与当前状态（不新建）；**同键异请求体** → `409 IDEMPOTENCY_KEY_REUSED`；retry 请求用自己的幂等键（§9.1）；
  8. **不同 key、相同业务身份**也只能产生一个快照（课程级 + 业务身份级锁串行化，后到者重放或返回在途 Job）。
- **机器校验失败**：先做确定性自动修复。**ID 冲突不得静默重排**——若自动修复会改动 id 或引用，必须同步重写全部引用并**重新跑完整质量门**（§9.8），否则判失败（`SCHEMA_FAILED`/`ID_CONFLICT`）并让模型有限重试（同一 Job 内 ≤2 次新 attempt，attemptNo+1、新 eventId）；达到上限后进入受控 `failed(retryable)`，不推进主线。
- **AI 不可用**：该 attempt `failed(AI_UNAVAILABLE)`（retryable）并记录错误；学习端显示受控错误与「重试进入」入口（同一 Job、新 attempt，§9.1）；不推进学习进度、不创建半成品、不写失败快照。
- 用户不需要执行「内容审核」或「发布 Version」——内容通过机器校验即视为可进入学习。

### 9.6 对 §12 已有能力的复用

草稿乐观锁、事件日志三状态幂等、课程级锁、不可变快照、启动对账、完整性检查等已实现能力（Slice 4）尽量复用为：SyllabusRevision 持久化与激活并发、Version 生成任务幂等与启动恢复的底层原语。复用方式与逐条处置见 §12、§13。

### 9.7 跨版本内容摘要

每版快照 `metadata.summaryForNextVersion` 保存该版本的结构化摘要，供生成后续版本时作为 `previousVersions[]` 上下文（对应 legacy 中「V2 引用 V1 已会读内容」的真实需求）。摘要只含中立教学内容与规范，不含学习者个人内容。

### 9.8 GeneratedContentQualityGate（机器质量门）

用户不审核 Version 内容，因此自动质量门必须比「JSON 结构合法」更强——它是**机器审核**，不增加任何用户审核步骤。任一必要检查不通过，快照不得进入学习（不落盘 / 不视为已生成）。

1. **Schema 与引用完整性**：GeneratedVersionSnapshot（content + questions）全量 Schema 校验；Activity/Block/Binding 引用闭合；`QuestionBinding.questionId` 必须落在本快照 `questions.json`；`anchorBlockId` 落在所属 Activity 的 `contentBlock.blockId`。
2. **结构关系一致性**：Activity 的 `completionRule` 与 binding 的 `required` **完全自洽**——含 `required: true` binding 的 Activity 必须用 `required-questions-correct`；`content-read` / `review-checkpoint` 只能挂可选题（无 `required` binding）；`required-questions-correct` 的活动至少含一道必做题，且该必做题只能引用 `rule` 判定的题（§7.4）；必做题 placement/order 合法；`activity-end` 默认位置成立。
3. **内容与答案一致性**：题目 prompt/答案与相关讲解 Block 不互相矛盾（服务端启发式检查 + AI 复核）。
4. **teachingNorms 满足**：负载上限（如 10–15 词、1–3 语法点）、必备内容集（如 legacy 映射课程的假名/词汇卡、语法卡、例句、小练习、复盘等）在 activities 中得到满足。
5. **专业 / 安全 / 版权边界**：`VersionBlueprint.boundaries` 与 course 级边界不被越界。
6. **高风险课程领域规则**：注册的学科规则通过（如 CFA 考点边界与信息使用纪律、术数理性警示等）。
7. **内容摘要可生成**：`summaryForNextVersion` 可由快照稳定导出（供 §9.7）。

- 检查为静态规则 + 可判定的 AI 复核（确定性部分先跑，AI 部分带超时与降级，降级结果视同未通过并进入有限重试，而非放行）。
- `metadata.validation.gateVersion/checkedAt` 记录通过证据（§7.1）。

---

## 10. 不同学科的布局扩展

### 10.1 三层渲染模型（沿用并明确）

```text
语义内容（ContentBlock）-> 布局预设 -> 主题令牌 -> 页面
```

- ContentBlock 只表达教学含义；布局与主题在渲染层决定。
- **不得强迫 JLPT、CFA、中华术数使用同一种视觉页面。**

### 10.2 布局预设注册表

首批可用预设（可扩展）：

- `workbook-two-column`：JLPT/讲义式（词汇/假名网格、语法卡、例句、短读、对话）
- `exam-prep`：CFA 式（公式、案例、考点信号、计时练习）
- `narrative`：中华术数式（叙事、关系解释、`rationality-warning` 警示）
- `code-lab`：技术实验课程式（`experiment`、`code`、运行结果）
- `focused-practice`：复习、抽认、模拟测试（单题沉浸）

每门课程默认一个布局预设；主题令牌在**课程级**确定（无 Lesson/Chapter 级覆盖）。领域 ContentBlock 注册表允许新增学科类型，而不改动其他学科的 Schema 与学习页面。

### 10.3 Markdown/HTML 的地位

- Markdown 只作导出、归档或 Markdown 风格展示，**不是**新内容的唯一 canonical source。
- 学习页面的形态来自「语义块 + 布局预设 + 主题」，不重新引入为每个 Version 生成独立 HTML 的旧做法。

---

## 11. 原有课程映射示例

以下映射是描述性的：说明 canonical 模型能无损容纳 legacy 课程形态。映射实现只存在于 legacy adapter / 导入报告内，**本规范批准前不执行任何自动转换**，不修改 `data/` 原课程。把 legacy 内容作为 grounding 发给 AI 前，必须过滤学习者回答、私人笔记与互动记录等个人内容（§3.3）。

### 11.1 结构映射表

| 原系统（legacy） | 形态 | 新模型映射 |
|---|---|---|
| `course-state.json`（course 元数据 + versions[] + interactionRules + reviewModel） | 课程索引 | Course（legacy-adapter）+ SyllabusRevision（从 outline 提炼的路线）+ course 级 teachingNorms（§5.4） |
| `versions[]` 行（id vN/title/goal/status/mastery/focus/knowledgeTags/learnMd…） | 版本路线条目 | VersionBlueprint（id/title/learningGoal/scope…；focus/knowledgeTags 仅作参考元数据）。status/mastery 属旧推进态 → §11.3 |
| `versions[].status`（planned/teaching/waiting-confirmation/reviewing/mastered） | 旧推进态 | 不进入新内容层；导入报告保留原值并映射到主/复两轨（§11.3），无法识别的字段留在导入报告不静默丢弃 |
| `vN_learn.md` H1 = 一个完整 Version | 单版本内容载体 | GeneratedVersionSnapshot（整版一次生成后留存，业务身份 = courseId + syllabusRevisionId + blueprintId） |
| `vN_learn.md` H2 Step（JLPT/CFA）或无标签编号节（CM） | 版内教学推进段 | **Activity**（step 1/2/3 → activity `v1-step-1` 等） |
| 假名/词汇卡、语法卡、例句、例句朗读、逐句解析 | 版内重复内容段 | ContentBlock 领域/公共类型：`kana-grid`/`vocabulary-grid`、`grammar-pattern`、例句 prose/list、逐句解析 callout/prose |
| 短阅读、情景对话、案例、阅读 | 阅读/情境段 | ContentBlock：`reading-passage`（+ 先文后题再解析的三段式可由 Activity 顺序表达）、`dialogue-table`、`case-study`、`ethics-scenario` |
| 小练习（编号列表内嵌题目） | 练习题 | Question（single-choice/multiple/short-answer/self-check）+ QuestionBinding（activity-end、按表现 required/optional） |
| 复盘检查点、Day1/3/7 复习建议、错题复盘 | 复习/检查点 | 复习轨（§8）：ReviewItem 以题目为主（`sourceSnapshotId + questionId`）、Version 聚合展示；`review-checkpoint` completionRule |
| `学员检查点回答：`（blockquote）+ `教练反馈：` | 一次问答交互 | **Attempt**（学习者作答）+ **AI Feedback**（服务端生成的结构化反馈记录，不改写历史答案） |
| CFA `核心公式`、CM `关键句/讲解校正/补全`、`rationality` | 教学组件 | ContentBlock：`formula`/`formula-example`、quote/callout、`rationality-warning`、prose（讲解反馈进 AI Feedback/助教） |
| CM `## N. V1 小测记录`、`题目与学习者答案：`、CFA 综合测试 Step | 版内小测 | 绑定多题的 Activity（self-check/混合题），答案走 attempt |
| `vN_summary.md` / `vN_summary.html` | 版本总结 | 快照的版本摘要来源 + 复习轨的总结内容；`summaryForNextVersion`（§9.7，过滤个人内容后） |
| 每版本必备内容集、perInteractionLoad（10–15 词、1–3 语法） | 教学规范 | course 级 `teachingNorms` → `VersionGenerationContext.norms`（§5.4/§6.2） |
| `/course teach vN` | 推进命令 | 主航路「开始 Vn」（§3.1 步骤 7）；NL 命令仅作为补充能力，不是推进唯一方式 |
| `/course complete-version vN` → reviewing | 版本完成 | 服务端推导完成必做 → 主线下一版本立即可进入 + 独立复习任务（§8.2） |
| `/course record-step` / `互动记录：Step N 小练习反馈` | 逐步记录 | LearningSession.activityProgress + attempts 自动记录；不靠对话逐步记录 |
| `/course revise-version vN` | 修订已生成版本 | MVP 不编辑、不重新生成已生成快照（§9.3）；未来内容修正 = 显式产生新不可变快照，历史会话与复习继续固定旧快照 |
| `vN_learn.html`/`progress.html` 等 | 旧可视化 | 学习/进度 UI 由语义渲染承担；旧 HTML 经 sandbox 只读查看器（§12 legacy）保留 |

### 11.2 课程级示例（Activity 拆法，说明性）

- **JLPT N5 V1**（legacy Step 1–3）→ activities：`v1-step-1`（先把 N5 看成地图：orientation + kana-grid + 词汇 + 首个语法卡 + 1 道辨识题）、`v1-step-2`（短阅读：reading-passage 先文，Questions 后题，callout 解析）、`v1-step-3`（两句自我介绍输出：short-answer/self-check + 反馈）。每版本必备集由 teachingNorms 约束。
- **CFA L1 V1 Ethics**（legacy Step 1–15）→ 前若干 Step 为概念 Activity（fact-code-action 框架 + 案例），末尾 Step 12–15 的原创综合练习/小测 → 绑定多题 Activity；`核心公式` → `formula` 块；blockquote 学员回答 + 教练反馈 → attempt + AI Feedback。
- **中华术数 V1**（legacy 1.–9. 无标签节）→ narrative 布局；节「3. 五行相生：一条生产链」→ 关系解释型 Activity（prose 串联 + list + `callout` 提炼，关系图类块按学科扩展注册表后续新增）；`关键句` → quote/callout；`练习题/小测` → 绑定题；`讲解校正/补全` → AI Feedback/助教。理性警示用 `rationality-warning`。

### 11.3 旧推进态映射

- planned → 主线 not-started（该版本无快照、未开始）；teaching/waiting-confirmation → 主线 in-progress（该版本在学习或待继续）或「可开始」；
- reviewing/mastered/needs-review（版本掌握）→ 掌握轨（unassessed→reviewing→mastered / needs-review），新模型下逐题收敛；「完成一课→reviewing，闭卷回忆后才 mastered」的规则进入 teachingNorms（§5.4）。
- 映射是导入报告语义，不静默改写 legacy 状态文件。

---

## 12. 当前 Slice 4 已实现内容的保留/冻结/废弃表

本表逐项判定本轮（2026-09-03）不改动、也不进入 Task 19–23 继续开发的既有实现。**本轮不删除任何已实现成果**；「待删」表示未来删除的处置方向，需在 S-A/S-B 复用到位后再执行（附录 B 裁定 1）。

| # | 已实现组件 / 能力 | 位置 | 处置 | 依据 |
|---|---|---|---|---|
| 1 | 服务端底层：错误码、fs-utils、课程级锁 | `src/modules/authoring/…` | **复用** | 作为 syllabus 激活（锁内原子）与 generation 最终提交**共用**的课程级锁，及任务幂等/对账原语（§5.6/§9.2/§9.6） |
| 2 | EventLog 三状态两阶段幂等 + Idempotency-Key | authoring | **复用（范围扩展）** | 覆盖 syllabus activate 与 Version generation；started 事件扩展保存 eventId/key/requestHash/businessIdentity 绑定（§9.1/§9.2/§9.5） |
| 3 | DraftStore 原子创建 + draftRevision 乐观锁 + 内容文件快照 | authoring | **复用（改语义）** | 「草稿/修订/乐观锁/原子目录」模式复用于 SyllabusRevision 存储与激活令牌；Module/Lesson 语义废弃（§13B） |
| 4 | PublishedStore current.json 指针 + rev-N 不可变包 + manifest size/sha256 + 临时目录 rename | authoring | **复用** | GeneratedVersionSnapshot 与 SyllabusRevision 的不可变留存底座（§9.2/§9.3）；快照包 = manifest + content.json + questions.json（§14.2） |
| 5 | IntegrityChecker + 启动对账 + 孤儿隔离 quarantine + `.publishing-*` 清理 | authoring | **复用（范围扩展）** | 完整性覆盖大纲指针、快照 manifest、questions 引用、SQLite 会话引用、孤儿快照与临时生成目录（§14.4/§15） |
| 6 | CourseRegistry 合并 legacy + published 学习摘要 | server | **保留，扩展为 adapter 边界** | legacy 只读入口与新旧课程发现（§4.4/§11） |
| 7 | 三步新建课程向导（模块/章节 + slug + COURSE_ID_TAKEN 恢复） | `CreateCourseWizardPage` | **冻结；退出普通用户主导航，仅保留内部诊断访问** | 手工模块/章节编排不再属于 MVP（§2/§13）；普通用户唯一入口 = NL 大纲页（§3.1/§16 S-A）。文件保留，不删除 |
| 8 | 课程地图编辑器（模块/章节树 + 增删改/排序 + DRAFT_STALE 恢复 + 保存防丢） | `CourseMapEditorPage` | **冻结；退出普通用户主导航，仅保留内部诊断访问** | 停止继续打磨；Module/Lesson 概念被新模型取代（§4.3）。Task 18 暂停点 #2 的复审需求被本处置取代：排序等已补齐并复评通过，代码维持现状，不再迭代 |
| 9 | legacy 资产 catalog 只读发现 + sandbox `legacy-html` 只读查看器 | catalog/legacy viewer | **保留** | legacy adapter / 旧内容只读访问（§3.3/§11）；手动挂载作为「新课程主流程」被废止（下） |
| 10 | 「人工挂载 legacy HTML 到 Lesson」作为新课程主流程 | authoring mount/… | **废弃为主流程，降为内部诊断/legacy 工具** | 新课程内容 = AI 生成快照（§6）；mount/unmount 接口保留但不再进入普通用户流程（Task 19 暂停） |
| 11 | 课程级内容发布 / revision / 回滚页面 | authoring publish/… | **冻结、不进主流程** | 内容发布概念被 SyllabusRevision 修订 + 快照留存取代（§13A/B）；Task 20 暂停 |
| 12 | 制作 UI 库列表 + 合并行展示 + 草稿/发布徽标 | `/author/courses` | **冻结，保留** | 复用为新课程库/大纲管理壳（§16） |
| 13 | CourseDraft / ModuleDraft / LessonDraft / CreateCourseInput / LessonContent 等契约 | `authoring-contracts.ts` | **冻结** | 作为旧（module/lesson）协议停止演进；新协议在 §4/§7 定义。新领域协议不得引用这些名称 |
| 14 | `data/` 课程内容与 `vN_learn/…` 等 | data/ | **只读，永不写入** | 全项目固定约束 |
| 15 | 既有学习端壳（今日/课程/legacy 视图/导入报告） | learning web | **保留** | 后续按 §8 接入 Version 学习/复习 |
| 16 | 157 项既有测试 | tests/ | **保留** | 冻结的既有行为回归基线；新模型测试见 §15 |

---

## 13. 对旧总规范、Slice 4 规范与旧计划的逐条 supersession

**规则**：**冲突时本规范优先。** §13 是「明确差异表」而非保证穷举——若旧条款与本规范任意内容冲突，即使未列入下表，也以本规范为准；与差异表无冲突的旧条款继续有效。被取代条款不再作为新开发依据。

### 13A. 对 2026-09-02-learning-studio-design.md（旧总规范）

| 旧条目 | 位置 | 判定 | 取代条款 |
|---|---|---|---|
| 核心决策 6「核心课程内容在发布前生成并审核；AI 只在解释/评价/补充练习/制作中调用」 | §2 | **取代** | 主内容生成 = 点击开始 Version 时 AI 按需生成，机器校验后直接入学习（§3/§6/§9）；学习端按需解释/评价/追问仍可保留 |
| 产品目标 3.1「查看章节地图、从上次位置继续」「生成下一章、审核草稿、预览发布」 | §3.1 | **取代** | 章节地图 → VersionBlueprint 路线；生成/审核/发布 → 大纲 + 按需整版生成（§3/§5/§6） |
| 非目标「不经人工审核直接发布 AI 内容」 | §3.2 | **取代** | 取消「内容审核/发布 Version」；唯一审核对象是大纲，Version 内容经机器质量门（§2/§3/§9.8） |
| 设计原则 4.2「学习端始终读取一个明确的已发布 revision」 | §4.2 | **取代（语义改写）** | 学习端固定读取 `snapshotId` 定位的快照（§8.3/§14.3）；不存在「内容发布 revision」寻址 |
| 信息架构 §5 学习端「课程地图：未开始/学习中/待复习/已掌握」 | §5 | **取代** | 学习端为 VersionBlueprint 路线 + 独立复习入口（§3/§8）；无 Lesson 层地图 |
| Activity 含义、绑定题呈现规则、必做题不进侧栏、可选题「稍后练习」 | §6.2/§6.3 | **保留** | §7 采用（绑定于 Activity 不变） |
| 章节连续阅读与章节布局（响应式章节工作簿/目录） | §7 | **取代** | Version 学习流按 Activity 渲染（§7/§10）；布局预设课程级指定（§10.2），目录为学习流内结构 |
| 主题令牌「允许单个 Lesson 覆盖布局预设」 | §8.1 | **取代** | 布局预设与主题在课程级确定，删除 Lesson 级覆盖（§10.2） |
| 聚合关系 Course→Module[]→Lesson[]→Activity[] | §9.1 | **取代** | §4.1 Course→SyllabusRevision→VersionBlueprint[]→GeneratedVersionSnapshot→Activity[]（+ questions.json） |
| Activity 示例含 `lessonId` | §9.2 | **取代** | 示例去掉 lessonId；归属 = versionBlueprintId + activityId（§7） |
| 稳定标识段：attempt 记录 lessonId/contentRevisionId；章节学习固定 contentRevisionId | §9.4 | **取代** | attempt 记录 versionSnapshotId + activityId（§8.5）；LearningSession 固定 generatedVersionSnapshotId（§8.3） |
| 学习端内容隔离（答案服务端判定、DTO 分离） | §9.5 | **保留** | §7.5/§14.4 沿用 |
| 内容生成生命周期 10.1：制作区生成→草稿→校验→人工审核→预览→发布 | §10.1 | **取代** | 按需整版生成→机器校验+质量门→自动留存→直接入学习（§3/§6/§9） |
| 发布规则 10.2（revision 发布/回滚/学习固定 revision） | §10.2 | **取代（部分语义保留）** | 「不可变快照、失败不破坏现行、学习固定快照」语义保留并落到 GeneratedVersionSnapshot/SyllabusRevision（§8.3/§9）；「内容发布/回滚」流程废止 |
| AI 任务状态 queued→running→…、任务记录规则 | §10.3 | **保留（范围扩展）** | §9.1 生成任务沿用该状态模型（MVP 移除 cancelled） |
| 旧课程导入阶段二/三（legacy-html 只读；结构化转换 + 人工预览确认发布） | §11 | **取代** | legacy adapter 只读 + 映射为大纲 grounding（§11，过滤个人内容）；逐章人工结构化转换不做 |
| 制作状态流水线 uncreated→generating→draft→in-review→published | §12.1 | **取代** | 内容层无发布流水线；版本只有「未生成/已生成快照」，大纲有 SyllabusRevision 修订（§4/§9） |
| 学习状态 Lesson 级 not-started→in-progress→reviewing→mastered/needs-review；Lesson 完成进入 reviewing | §12.2 | **取代** | 主线/掌握两轨（§8）；Version 完成服务端推导，复习以题目为主对象 |
| SQLite 表（含 lesson_progress）与 contentRevisionId | §12.3 | **取代** | 表集随 §8 调整：version 主线记录 + activity 进度 + attempt + review_item/session；字段引用 generatedVersionSnapshotId（§8.3–8.5） |
| 技术架构 13.2「发布课程内容继续位于 data/」 | §13.2 | **取代** | 留存/发布内容位于 `.learning-studio/`（§14.2/§12#4）；`data/` 保持只读归档 |
| 核心边界 ContentRepository/LearningRepository/AuthoringService/AIGateway/JobRunner | §13.3 | **保留（责任重述）** | 内容服务读 syllabus revision + 快照；learning 记录不变；authoring 增加 syllabus + generation 编排（§14） |
| HTTP API（lessons/lesson 级发布等） | §14 | **取代（部分）** | 学习/复习 API 以 version/activity 组织；lesson 级发布 API 废止（§14） |
| 错误处理 15.1/15.2 | §15 | **保留（重述快照与修订引用）** | §9 失败恢复采用；「固定 revision 缺失」→ 快照缺失恢复 |
| 验收范围 16.1（章节学习、草稿审核预览发布、发布回滚、课程地图等词条） | §16.1 | **取代** | 以 §16 后续切片交付验收为准 |
| 成功标准 §19#4「从结构化草稿、审核、预览到发布的完整制作闭环」 | §19 | **取代** | 验收 = syllabus → generate → 质量门 → learn → review 闭环（§3/§16） |
| 实施前固定约束「任何 AI 生成结果必须经过 Schema 校验和人工发布」 | §20 | **取代** | Schema 校验 + 机器质量门（§9.8）后直接入学习；取消人工发布 |
| 交付顺序 §21（slice 2 学习闭环→4 制作→5 AI；依赖门：AI 结构化章节不先于 Slice 2 实现） | §21 | **取代** | 结构化内容层级上移到 Version（§4/§6）；不再需要独立 Lesson 层 Schema 之上的 Slice 依赖链，实施顺序见 §16 |

### 13B. 对 2026-09-02-learning-studio-slice-4-authoring-design.md（Slice 4 制作规范）

| 旧条目 | 位置 | 判定 | 取代条款 |
|---|---|---|---|
| 目标：创建并发布新课程；课程地图编辑（模块/章节）为主对象 | §1/§1.1 | **取代** | 新课程 = NL 大纲 + 按需生成快照；模块/章节编辑不再是主流程（§3/§4/§12#7-8） |
| 范围外：AI 生成内容留待「Slice 5」 | §1.2 | **取代** | AI 大纲生成 + Version 生成是本模型核心（§5/§6）；不再以「Slice 5 前无 AI」为前提 |
| 核心决策 1（发布到 `.learning-studio/published/`） | §2#1 | **保留（语义扩展）** | 权威运行时数据留在 `.learning-studio/`；快照存储复用（§12#4） |
| 核心决策 3/5（课程级发布不可变修订；空骨架不得发布） | §2#3/#7 | **取代（语义改写）** | 内容发布废止；「空骨架」语义 = 版本无快照时学习端不可进入主线（§9.2）；大纲修订取代课程内容发布 |
| 核心决策 10 + §3.2（Lesson 内容 legacy-html\|structured 联合类型；Lesson→Activity 聚合约束） | §2#10/§3.2 | **取代** | structured 内容不再是某 Lesson 的载荷，而是 GeneratedVersionSnapshot.activities[] + questions（§7）；legacy-html 仅 legacy 只读 |
| §3.1 草稿数据模型（CourseDraft.modules[].lessons[]） | §3.1 | **取代为 canonical** | Course/SyllabusRevision/VersionBlueprint/GeneratedVersionSnapshot（§4/§5/§7）；ModuleDraft/LessonDraft 冻结为旧协议（§12#13） |
| §3.3 稳定 ID：moduleId/lessonId 规则 | §3.3 | **取代** | 保留 course/version id 字符集；删除 module/lesson id 作为新协议（§4.3/§5.2/§7） |
| §3.4 发布修订 rev-N 包 + manifest | §3.4 | **保留（复用底座）** | GeneratedVersionSnapshot/SyllabusRevision 的不可变包模式（§9.2/§12#4） |
| §4.1 学习 DTO（PublishedLearningCourseSummary.modules[].lessons[]） | §4.1 | **取代** | 学习 DTO 暴露 versionBlueprint 路线 + 快照 activities/questions（§4/§7） |
| §4.2 制作 API（create/mount/publish/rollback/rebase/integrity/export） | §4.2 | **部分取代** | 幂等/完整性/导出保留；create-wizard 语义 → syllabus 生成；mount/publish/rollback 从普通用户流程移除（§12#10-11/§14） |
| §5 校验规则（至少 1 模块；每模块≥1 章节；每章 legacy-html 内容） | §5 | **取代** | 校验对象 = SyllabusRevision + GeneratedVersionSnapshot Schema + 质量门（§7/§9.5/§9.8） |
| §6 发布/回滚/幂等/并发（PUBLISHED_CHANGED/BASELINE_CHANGED/rebase） | §6 | **部分取代** | 内容发布/回滚废止；幂等、锁、对账、崩溃恢复原语复用并扩展事件身份（§9/§12#2-5） |
| §7 UI：向导 / 课程地图编辑器 / 发布记录页 | §7 | **部分取代** | 向导与地图编辑器冻结并退出普通主流程（§12#7-8）；发布记录页不建（Task 20 暂停）；学习/复习 UI 见 §16 |
| §8 备份/恢复/完整性/迁移 | §8 | **部分保留** | 仅保留「备份、恢复、路径安全」原则并范围扩展（§12#4-5/§14.4）；不整体保留 published 根目录语义（留存布局以 §14.2 `.learning-studio/` 为准） |
| §9 测试 | §9 | **保留（对象调整）** | 新测试目标见 §15；既有测试为回归基线（§12#16） |
| §10 对旧总规范偏差，尤其 10.6 交付顺序与「Slice 2→5 依赖门」 | §10.6 | **取代** | 结构上移 Version，取消 Lesson 层依赖链（§4/§13A §21 行） |
| §11 固定约束与后续 | §11 | **取代** | §16 实施切片建议替代原「Slice 2 → Slice 5」后续 |

### 13C. 对 2026-09-02-learning-studio-slice-4-authoring-plan.md（旧计划）逐 Task

| 计划 Task | 处置 | 依据 |
|---|---|---|
| Task 1–15（服务端 authoring 底层 + HTTP + 启动恢复） | **保留/复用** | §12#1–6；能力并入大纲/生成底座 |
| Task 16（侧栏 + 合并课程库） | **保留** | §12#12 |
| Task 17（三步向导） | **冻结 + 退出主导航（仅内部诊断）** | §12#7 |
| Task 18（课程地图编辑器） | **冻结 + 退出主导航（仅内部诊断）；暂停点 #2 复审被 §12#8 取代** | §12#8 |
| Task 19（挂载/unmount + sandbox 预览 + validate） | **⏸ 暂停；废弃为主流程，降级为内部诊断/legacy 工具** | §12#10；§13B §4.2 行 |
| Task 20（发布 + 修订记录 + 回滚页） | **⏸ 暂停；主流程不再需要** | §12#11 |
| Task 21（已发布课程学习页） | **⏸ 暂停；改版为 Version 学习/复习切片** | §16 S-C/S-D |
| Task 22（全链路验收：create→mount→validate→publish→read→rollback） | **⏸ 暂停；验收目标被新闭环取代（syllabus→generate→质量门→learn→review）** | §16；§3 |
| Task 23（README 运维文档） | **⏸ 暂停；随新实施切片改写** | §16 |

---

## 14. API 与存储边界

### 14.1 分层

```text
Responsive Web UI
      |
   HTTP API
      |
Application Services
  |        |         |          |
Content  Learning   Authoring   AI/Generation
Service   Service    Service     Service
  |        |         |          |
File/     SQLite    Syllabus +  AIGateway +
Snapshot            Generation   JobRunner
Repo                (复用 Slot)
```

模块只能通过公开接口通信，不跨模块直访表/文件。

### 14.2 存储布局（建议布局；最终目录与文件名在实施计划确定）

```text
data/                                   # 只读 legacy 归档，永不写入
.learning-studio/
├── syllabus/<courseId>/                 # SyllabusRevision 存储（复用 rev-N 模式）
│   ├── current.json                     # 当前激活大纲指针（乐观令牌来源，§5.6）
│   └── rev-N/                           # 大纲修订包（description + versionBlueprints[] + teachingNorms）
├── versions/<courseId>/<syllabusRevisionId>/<blueprintId>/
│   └── snap-<id>/                       # 不可变快照（自包含）
│       ├── manifest.json                # metadata + 事件身份 + sha256 完整性（§9.2/§9.5）
│       ├── content.json                 # activities[]（含 binding refs）
│       └── questions.json               # 本快照 Question 集合（MVP 权威，语义独立）
├── learning.sqlite                      # LearningSession / ReviewSession / ReviewItem / attempts
├── authoring/
│   ├── events.jsonl                     # 幂等事件日志（syllabus activate、generation 的 started/completed/aborted）
│   └── jobs.jsonl                       # 异步 Job 记录（先持久化再 202；Job 级 jobId/businessIdentity 稳定，attempt 级 attemptNo+eventId 每执行新生成）
└── exports/ quarantine/
```

- 快照按 `syllabusRevisionId` 归档，保证同一 blueprint v1 在不同大纲修订下物理隔离、永不互相寻址。
- Question **随快照自包含**（`questions.json`），无独立权威题库目录；未来集中题库只作为可重建索引，不成为权威数据源。
- 生成任务临时目录（如 `.generating-<courseId>-<uuid>`）由启动清理识别并清理（复用 §9.5 崩溃闭环）。

### 14.3 API 端点（建议骨架）

```text
大纲：
POST /api/authoring/syllabus/generate           # NL -> 大纲草案（非 revision）
PUT  /api/authoring/courses/:courseId/syllabus  # 微调草案（Idempotency-Key）
POST /api/authoring/courses/:courseId/syllabus/activate   # 确认激活（乐观令牌；快照已存在 -> SYLLABUS_LOCKED）
GET  /api/courses/:courseId/syllabus/current     # 当前大纲（审阅 DTO + 乐观令牌）

Version 生成（异步）：
POST /api/courses/:courseId/versions/:blueprintId/generation        # 202 + jobId（服务端固定业务身份）
GET  /api/courses/:courseId/generation-jobs/:jobId                  # 任务状态（queued/running/succeeded/failed/recovery-required）
POST /api/courses/:courseId/generation-jobs/:jobId/retry            # 重试 = 原 Job 的新 attempt（同 jobId/businessIdentity，attemptNo+1/新 eventId；retry 用自有幂等键，§9.1）
GET  /api/courses/:courseId/snapshots/:snapshotId/snapshot          # 已生成快照读取（学习 DTO；snapshotId 主键）

学习 / 复习（写操作均携带 learningSessionId / reviewSessionId）：
POST /api/learning/sessions
POST /api/learning/sessions/:sessionId/activities/:activityId/complete
POST /api/learning/sessions/:sessionId/question-bindings/:bindingId/attempts
POST /api/learning/sessions/:sessionId/complete-version             # 服务端推导全部 Activity 达标后写完成并解锁下一版本（§8.2）
GET  /api/learning/reviews
POST /api/learning/review-sessions/:reviewSessionId/attempts
GET  /api/learning/history
```

- 学习 DTO 与制作/诊断 DTO 分离；快照读取（学习 DTO）永不返回答案与判定细节。
- 新增错误码：`SYLLABUS_LOCKED`（已有快照后换大纲被拒）、`SYLLABUS_CHANGED`（激活令牌不一致；也是 Job 的失败 `errorCode`——202 后大纲变化以 Job 失败呈现，不作为迟到的 HTTP 409）、`GENERATION_IN_PROGRESS` / `JOB_NOT_FOUND`（任务在途或不存在）、`IDEMPOTENCY_KEY_REUSED`（同 key 异请求）、`RECOVERY_REQUIRED`（Job 终态：对账无法安全恢复，拒绝 retry 与再次生成）。
- `POST /api/learning/sessions` 由服务端校验：请求快照属于当前大纲（`metadata.syllabusRevisionId` = 课程当前激活修订；MVP 单一修订线）；目标是**当前最早未完成（或进行中断点）的 Version**；该 Version **尚未 completed**（已完成 Version 仅复习/历史入口可达）；同一学习者 + snapshot + mainline 最多一个未结束会话，以 SQLite **唯一约束兜底并发**；并发/幂等键重复创建 → **幂等恢复已有进行中会话**，不产生双会话（§8.3）。

### 14.4 边界与安全

- 答案、评分 rubric 判定、AI 反馈只在服务端判定与保存；attempt API 提交后返回该次作答允许展示的结果/反馈/后续动作。
- 所有写 API 使用客户端请求 ID 或业务幂等键；attempt / activity complete / version complete 必须携带 `learningSessionId`，服务端校验 session → snapshot → activity → binding 归属一致，拒绝跨快照/跨 Activity/跨绑定提交。
- **Version 完成 = 快照全部 Activity 达标，由服务端推导**（§8.2）；客户端不能直接声明完成。
- 内容读取固定 `snapshotId`（置于路径或会话字段）；缺失 → 受控恢复，不静默套用其他快照。
- **完整性检查覆盖**：大纲指针（`syllabus/current.json`）、快照 manifest 与 content/questions 引用、SQLite 会话/attempt/复习对快照与题目的引用、孤儿快照与临时生成目录（§15）。
- `data/` 永不写入；legacy adapter 只读解析，grounding 发送前过滤个人内容（§3.3）。

---

## 15. 测试策略

- **Schema 与质量门测试**：GeneratedVersionSnapshot/Activity/ContentBlock/Question/QuestionBinding 的校验与自动修复规则；`anchorBlockId`/`questionId` 引用闭合；Question 封闭联合各题型正/反例、`QuestionCommon` 公共字段与 `QuestionVariant` 判定载荷分离、short-answer `aiEnhanceFeedback` 语义，及「必做 binding 只挂 `rule` 判定题」约束；`completionRule` 与 binding `required` **自洽**（含必做的 Activity 必须 `required-questions-correct`；`content-read`/`review-checkpoint` 只能挂可选题）；GeneratedContentQualityGate 各检查项的正/反例（§7/§9.8）。
- **身份与锁定**：同 blueprint 在不同 syllabusRevision 下产生互不寻址的快照；已有快照后激活 → `SYLLABUS_LOCKED`；激活乐观令牌并发 → `SYLLABUS_CHANGED`；快照读取只认 `snapshotId`（§4.5/§5.6/§6.1）。
- **激活/生成交错顺序（两种顺序）**：(a) rev-1 生成中 → rev-2 activate 成功（token 一致、仍无快照）→ rev-1 最终提交锁内重核发现大纲已变 → 丢弃临时包、Job `failed(SYLLABUS_CHANGED)`；(b) rev-1 快照已落盘 → rev-2 activate 被 `SYLLABUS_LOCKED` 拒绝（§5.6/§9.2）。
- **Job/attempt/事件/manifest 统一绑定**：Job 先持久化再 202；`jobId`/`businessIdentity` 全生命周期稳定；**每次 retry 为同一 Job 的新 attempt（attemptNo+1、新 eventId）**；retry 请求用**自己的幂等键**、generate 原键只标识 Job 创建；重启后 `running` 对账成 `succeeded`/`failed`/`recovery-required`、`queued` **自动继续调度**，无悬空 `running`；manifest 绑定**最终成功 attempt** 的 `attemptNo + eventId`；`failed(retryable)` → 显式 retry → `queued`；started 未决/quarantine/unknown → `recovery-required`（拒绝 retry、不重新生成）；202 后大纲变化 → Job `failed(SYLLABUS_CHANGED)` 而非迟到 409（§9.1/§9.5）。
- **生成幂等与留存**：同业务身份并发/重试 generate → 单快照重放；不同 key 同业务身份也只产生一个快照；成功落盘后重启不重生成；失败不留半成品；AI 不可用受控态不推进主线（§9）。
- **崩溃恢复故障注入**：started 写入后崩溃（无 manifest）→ 清理临时 + attempt `aborted`、Job 回落 `failed(retryable)`；rename 成功、completed 前崩溃 → manifest 身份与完整性校验通过才补 `completed`、失败则 quarantine 且 Job `recovery-required`；AI 返回后崩溃；临时包写入崩溃；completed 写后崩溃 → generate 原键重放原结果；generate 同键异请求体 → `409`；**syllabus activate 崩溃窗口**（指针已更新、completed 未写 → 事件/manifest/current.json 三元身份对账通过才补写 completed；同 key 重试返回原结果、不报 5xx）；**激活身份反例：目标 revision 相同但 eventId 或 requestHash 不同 → 保持 started/隔离、不补 completed、不重复激活**；大纲激活并发（§9.5/§5.7/§5.6）。
- **不可变覆盖**：已进入学习的快照不被静默覆盖；MVP 无「编辑/重生成」入口；新快照不破坏旧引用（§9.3）。
- **主线/复习分轨与推导完成**：Version 完成 = 快照**全部 Activity** 的 completionRule 达标（任一未达标不可声明完成）；主线 completing 不等待 reviewing/needs-review；复习创建不阻塞主线下一版本；已完版本不作为自动「继续学习」入口；attempt/activity/version 写请求缺 `learningSessionId` 或归属不符被拒；`POST /learning/sessions` 校验大纲归属 + **目标为当前最早未完成 Version** + **Version 未 completed** + 每 (学习者/snapshot/mainline) 至多一个未结束会话（**SQLite 唯一约束**并发反例）+ 幂等恢复进行中会话；**重新进入已完成 V1 的会话创建请求被拒**，已完成 Version 只能经复习/历史入口（§8.2–8.5/§14.3）。
- **复习对象**：MVP 复习仅复用来源快照原题（`sourceSnapshotId + questionId`），无游离「补充题」（§8.4）。
- **断点恢复**：中途退出恢复到 lastActivityId；完成版本进入复习轨而非主线继续学习入口（§8.3–8.4）。
- **策略不变量（共享 contract suite）**：Activity/ContentBlock/Question Schema、学习页、答题协议、学习/复习记录与存储结构由同一份契约测试套件锁定；任何 strategy（含新增的第二个）都必须通过同一 contract suite（§6.3）。
- **legacy 映射**：JLPT/CFA/中华术数 的映射夹具与回归（§11）；导入报告保留无法识别字段；grounding 输出不含学习者个人内容（§3.3）。
- **多学科布局**：workbook-two-column / exam-prep / narrative / code-lab 各自回归；390/768/1280 断点；无障碍（44px、状态=文字+形状+颜色、表单语义）。
- **回归基线**：既有 157 项测试保持绿；Slice 4 冻结组件测试保留（§12#16）。

---

## 16. 后续实施切片建议

> 前置门：本规范已获批（批准基线 52fefc19，2026-09-03 设计审批通过）；据此另写分阶段实施计划（S-A 先行 writing-plans）；旧计划 Task 19–23 维持暂停，不恢复旧制作/发布主线。

建议切片（每切片保持应用可启动、独立验收、独立提交）。**状态（2026-09-15 MVP 收口）**：S-A、S-B 已完成并随 B-1（Generic Learning Design Contract）固化为可验收 MVP 基线；S-C 核心能力已并入 S-B 交付（SB-9~SB-14：LearningService 会话/判题/完成解锁、学习路由、版本状态与学习客户端、Version 学习页、S-B 七场景端到端验收、运行时运维文档）——S-C 不再单独立项，避免重复排期，其未吸收的余项（更多布局预设等）并入 S-F；下一切片为 S-D。

- **S-A 大纲闭环**：NL 大纲生成 → 草案审阅 → NL 微调 → 激活 SyllabusRevision（乐观令牌 + 快照锁定语义，**激活在课程级锁内原子完成** + activate 崩溃闭环 §5.6/§5.7）→ 课程大纲页（VersionBlueprint 路线）。**NL 大纲页是普通用户唯一的新建课程入口**；向导/地图编辑器退出主导航，仅保留内部诊断访问（§12#7-8）。
- **S-B Version 生成底座**：`VersionGenerationStrategy` 接口 + `OneShotVersionGenerator` + fake AIGateway；异步 Job（**先持久化再 202**；**Job 级稳定身份（jobId/businessIdentity）+ Attempt 级新身份（attemptNo/eventId，retry 时 attemptNo+1、新 eventId、retry 用自有幂等键）**；状态查询；`failed(retryable) → queued → running`；重启 queued 自动继续 / running 对账；manifest 绑定**最终成功 attempt 的 eventId**）；快照持久化（复用 rev-N/临时目录/完整性，快照 = manifest + content.json + questions.json，manifest 含成功 attempt 的 attemptNo/eventId 与完整性证据）；**生成提交与 activate 共用课程级锁并在 rename 前锁内重核**（不一致 → Job `failed(SYLLABUS_CHANGED)`，`retryable: false`）；机器校验 + GeneratedContentQualityGate + 自动修复/有限重试；业务身份（courseId + syllabusRevisionId + blueprintId）与 snapshotId 寻址。
- **S-C 结构化 Version 学习播放**（状态：**核心能力已并入 S-B**，见上）：快照读取 DTO + Activity/ContentBlock/QuestionBinding 渲染（第一布局预设）+ 答题协议（learningSessionId 归属校验）+ LearningSession 断点 + Version 主线完成（服务端推导）解锁下一版本。吸收旧「Slice 2/学习闭环」并在 Version 范围实现。
- **S-D 复习分轨 UI**：ReviewSession/ReviewItem（题目为主、知识点标签、Version 聚合展示）、复习入口、错题/闭卷回忆、mastered/needs-review、调度；确认与主线完全解耦。
- **S-E legacy adapter**：旧课程只读进入 + 导入报告语义映射（§11）+ 大纲 grounding（过滤个人内容后输出）；升级路径 = 基于旧课创建新的 AI 课程（§3.3），`data/` 只读。
- **S-F 学科布局与验收**：exam-prep / narrative / code-lab 样本与领域 ContentBlock；响应式/无障碍全断点；完整闭环验收（syllabus → generate → 质量门 → learn → review）。

---

## 附录 A：自审记录

（v4 第三轮协议闭合收口后已重跑）

- [x] 无占位符与待办遗留：全文无占位符式字段、悬空待办或未决问题；涉及「实施计划展开项」（持久化字段、目录名、领域块扩展）处均给出确定方向与默认值，只做展开、不做新决策。
- [x] 无 Unit/Lesson/Chapter 活概念残留：出现处均为「被删除对象」「legacy 旧名（仅 adapter）」「冻结旧协议」或逐条 supersession 引用；新协议 attempt 的 `mode` 已用 `mainline`，无 `lesson` 残留。
- [x] Version 与 SyllabusRevision 无混淆：§4.2 术语表 + §4.5/§5.6/§6.2；Blueprint 只表路线、Revision 是用户大纲修订，业务身份三元素明确。
- [x] 快照身份绑定大纲：generationBusinessIdentity = courseId + syllabusRevisionId + versionBlueprintId；读取主键 = snapshotId（§4.5/§6.1/§7.1）。
- [x] 主线与复习不互相阻塞：§8.1/§8.2/§8.4 双向显式声明；Version 完成服务端推导。
- [x] 生成失败不污染已保存内容：§9.2/§9.5 原子落盘 + 事件身份 + 崩溃闭环 + 无半成品 + 不静默覆盖。
- [x] JLPT / CFA / 中华术数均可映射：§11.1/§11.2。
- [x] 新旧规范冲突均有明确取代关系：§13A/B/C 逐条；§13 规则明确「冲突时新规范优先、差异表不保证穷举」。
- [x] 机器校验高于 Schema：GeneratedContentQualityGate 定义于 §9.8，落盘前全绿。
- [x] v3 收口落实：激活与生成提交共用课程级锁、锁内重核（§5.6/§9.2）；syllabus activate 崩溃闭环（§5.7）；Job/事件/manifest 统一绑定、Job 先持久化再 202、retry 恢复原 Job、MVP 去 cancelled（§9.1/§9.5）；复习 MVP 只复用原题（§8.4）；Version 完成 = 全部 Activity 达标（§7.2/§8.2）；Question 封闭联合 + 必做确定性 + 单题 binding 无聚合（§7.4/§7.5）；manifest 恢复证据含同 eventId + 完整性校验（§9.5）；snapshotId 属性固定、去冒号示例（§4.5/§7.1）；学习会话服务端校验与幂等恢复（§8.3/§14.3）；策略不变量改共享 contract suite（§15）。
- [x] v4 协议闭合落实：Job/attempt/事件身份分离——jobId/businessIdentity 全生命周期稳定、每次执行 attempt 新 attemptNo+eventId、retry 用自己的幂等键、`failed(retryable) → queued → running`、重启 queued 自动继续、`recovery-required` 终态拒绝 retry/不再生成、manifest 绑定最终成功 attempt 的 eventId（§9.1/§9.2/§9.5）；activate 结果与事件唯一绑定——rev-N manifest 与 current.json 同记 activation identity、三元对账全匹配才补 completed、身份不匹配保持 started/隔离（§5.7）；学习会话创建补齐四重校验——目标 = 当前最早未完成 Version、Version 未 completed、每 (学习者/snapshot/mainline) 至多一个未结束会话（SQLite 唯一约束）、已完成 Version 仅复习/历史可达（§8.3/§14.3）；`completionRule` 与 binding 自洽约束（§7.2/§7.5/§9.8#2）；Question 改为 `QuestionCommon & QuestionVariant`、公共字段入类型、short-answer 显式 `aiEnhanceFeedback` 字段（§7.4）。
- [x] 附录 B 六项裁定已全部落体（见下）；附录 C 记录第二轮收口；附录 D 记录第三轮协议闭合。

## 附录 B：第一轮复审裁定记录（2026-09-03）

| # | 待确认问题 | 裁定 | 规范落点 |
|---|---|---|---|
| 1 | Slice 4 已实现代码去留 / 旧规范头部标记 | 保留/冻结，S-A/S-B 复用到位后再删；被取代指针可保留 | §12 表 + 表下说明；旧规范头部指针已提交（1fcf9fa6） |
| 2 | Question 存储位置 | **快照自包含**（manifest + content.json + questions.json）；集中题库仅作未来可重建索引 | §7.4/§14.2 |
| 3 | 掌握轨粒度 | **题目为主对象**；knowledgePointIds 仅标签；Version 只聚合展示 | §8.1/§8.4（ReviewItem） |
| 4 | 旧课程主航路 | MVP 只读 + grounding；升级 = 基于旧课创建新 AI 课程，不原地重生成、不继承旧进度身份；发给 AI 前过滤学习者回答/私人笔记/互动记录 | §3.3/§11/§16 S-E |
| 5 | 新建课程入口 | NL 大纲页为普通用户唯一入口；向导/地图编辑器仅内部诊断、不进主导航 | §3.1/§12#7-8/§16 S-A |
| 6 | 快照修订未来形态 | MVP 不编辑、不重新生成已生成快照；未来仅显式产生新不可变快照；历史会话与复习继续固定旧快照 | §9.3/§9.4/§11.1 revise-version 行 |

## 附录 C：第二轮复审收口记录（2026-09-03）

| # | 阻塞问题 | 修订落点 |
|---|---|---|
| 1 | 大纲激活与生成提交**共用课程级锁**；activate 锁内完成 token 校验/无快照检查/指针更新；generation 最终 rename 前锁内重核 syllabusRevisionId；不一致丢弃临时包、Job `failed(SYLLABUS_CHANGED)`；两种交错顺序测试 | §5.6/§6.1/§9.2；测试 §15 |
| 2 | syllabus activate 自身崩溃闭环：`started → revision/current durable mutation → completed/aborted`；指针已更新但 completed 未写 → 启动对账补写；durable mutation 成功则同 key 重试返回原结果而非 5xx | §5.7/§9.5 |
| 3 | 统一 Job/事件日志/manifest：`jobId↔eventId↔key↔businessIdentity`；Job 先持久化再 202；重启由事件/manifest 将 running 对账成 succeeded/failed；retry = 恢复原 Job；MVP 不支持取消 → 删除 cancelled；202 后大纲变化 = Job 失败 `SYLLABUS_CHANGED`（非迟到 409） | §9.1/§9.5/§14.3/§14.2 |
| 4 | 复习删「补充题」：MVP 只复用来源快照原题（`sourceSnapshotId + questionId`）；未来新编复习题 = 独立不可变复习题快照 | §8.4 |
| 5 | Version 完成 = 快照**全部 Activity** completionRule 达标；Activity 不设 required 字段；Question 改为按题型封闭联合；单题 binding 不用 min-correct/total 聚合；必做绑定必须确定性（`rule` 判定） | §7.2/§7.4/§7.5/§8.2 |
| 6 | 收紧恢复证据：manifest 必须含**同一 eventId**；eventId/key/requestHash/businessIdentity 全部匹配 + 目录身份/文件清单/哈希/引用完整性通过才补 completed；仅凭 manifest 存在不判成功 | §9.2/§9.5 |

同步修正：`POST /learning/sessions` 服务端校验快照属当前大纲、版本已解锁，幂等恢复进行中会话（§8.3/§14.3）；旧规范头部统一「冲突以 AI-first 新规范为准」（旧文件头部与 §13）；旧 Slice 4 §8 只保留备份/恢复/路径安全原则，不整体保留 published 根语义（§13B）；snapshotId 算法留实施计划但先固定属性（不透明、不可变、全局唯一、URL/路径安全、去冒号示例）（§4.5/§7.1）；「第二个 strategy diff 为空」改为共享 contract suite 测试（§15）。

## 附录 D：第三轮协议闭合收口记录（2026-09-03）

| # | 阻塞问题 | 修订落点 |
|---|---|---|
| 1 | Job 重试与事件身份冲突：jobId/businessIdentity 全生命周期稳定；每次执行 attempt 用新 attemptNo + eventId；原 generate 幂等键标识 Job 创建、retry 请求用自己的幂等键；状态机补 `failed(retryable) → queued → running`；重启 queued 自动继续调度；仅「无 durable mutation / 事件 aborted / AI·Schema·质量门失败」可 retry；started 未决、quarantine、unknown → `recovery-required`（拒绝 retry、不再生成）；manifest 绑定最终成功 attempt 的 eventId | §9.1/§9.2/§9.5/§14.2/§14.3 |
| 2 | Activate 持久化结果未与事件唯一绑定：rev-N manifest 与 current.json 都记录 activation identity（eventId + key + requestHash + targetSyllabusRevisionId）；对账在身份全部匹配 + 大纲包完整 + 指针确实指向目标 revision 才补 completed；不匹配保持 started/隔离；新增「目标 revision 相同但 eventId 或 requestHash 不同」反例测试 | §5.7/§9.5/§15 |
| 3 | LearningSession 可重新进入已完成的 V1：会话创建须目标 = 当前最早未完成 Version、Version 尚未 completed、每 (学习者/snapshot/mainline) 至多一个未结束会话（SQLite 唯一约束）、已完成 Version 仅复习/历史入口 | §8.3/§14.3/§15 |

Schema 收紧：含 `required: true` binding 的 Activity 必须 `required-questions-correct`；`content-read`/`review-checkpoint` 只能挂可选题；质量门检查 2 同步验证（§7.2/§7.5/§9.8）；Question 改为真正的 `QuestionCommon & QuestionVariant`（`feedback`/`knowledgePointIds`/`reviewable` 纳入类型），short-answer 以显式 `aiEnhanceFeedback: boolean` 字段落地 AI 增强协议，删除「可声明 ai-assisted」的悬空协议承诺（§7.4）。

已复核无需再改：共锁与 TOCTOU、快照身份、Question 自包含、复习只复用原题、Version 全 Activity 完成、snapshotId 约束、旧规范 supersession、学习写入归属校验、共享 contract suite。Tasks 19–23 维持暂停。

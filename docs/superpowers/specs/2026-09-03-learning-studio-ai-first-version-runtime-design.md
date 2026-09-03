# Learning Studio AI-First Version Runtime 设计规范（架构纠偏）

日期：2026-09-03
状态：草稿，待原设计线程审批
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
4. **不允许把人工编辑器重新包装成 AI 生成后的必审步骤。** 三步向导与课程地图编辑器不是 Version 内容发布前的强制人工审核入口。
5. **用户唯一审核的内容是大纲（Syllabus）。** Version 的生成内容不要求用户审阅或发布。
6. **AI Version 内容通过机器校验后直接进入学习。** Schema 校验通过、快照持久化成功即进入学习页，无「内容审核 / 发布 Version」步骤。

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

---

## 2. 已确认产品原则

1. **AI-first。** 用户用自然语言描述想学什么、目标、当前水平与偏好；课程大纲由 AI 生成；用户只审阅 V1/V2/V3 路线。**用户不承担课程设计与结构化编辑工作。**
2. **大纲是唯一人工审核对象。** Version 生成内容经 Schema 机器校验后直接进入学习，不设人工内容审核与发布步骤。
3. **Version 是真实课程推进单位，Activity 是版内教学推进单位。** 不存在 Module/Unit/Lesson/Chapter 中间层。
4. **VersionBlueprint 不预设内容。** 大纲确认只到 VersionBlueprint（id/title/introduction/learningGoal/scope/软学习时长/边界），不规定 Activity 标题、数量、题目、页面区块、章节或具体内容；这些全部由 AI 在生成 Version 时决定。
5. **Version 内容按需一次性生成并留存。** 第一次进入某 Version 时生成整版快照；生成成功后持久化，刷新/退出/重启不重新生成，学习中的快照不被静默覆盖。
6. **内容稳定且结构化。** AI 返回服务端 Schema 一致的结构化内容（GeneratedVersionSnapshot = metadata + activities[]），不是任意 Markdown/HTML。Markdown 只作导出、归档或展示；结构化 JSON 是唯一 canonical source，用户不查看/不编辑。
7. **主线与复习分轨。** 主线 `not-started → in-progress → completed`；掌握 `unassessed → reviewing → mastered(→ needs-review)`。复习不阻塞主线，主线推进也不跳过复习生成。
8. **学习行为与内容层级分离。** LearningSession / ReviewSession 是行为记录，不属于课程内容层级。
9. **legacy 只读。** 旧课程通过 legacy adapter 只读访问，不阻塞新模型；`data/` 永不因本产品被写入。
10. **多学科视觉自由。** 不同课程组合不同 ContentBlock、布局预设与主题，JLPT/CFA/中华术数不被迫使用同一种视觉页面。

---

## 3. 用户流程

### 3.1 主航路（AI-first）

1. 用户用自然语言描述想学习的内容、目标、当前水平与偏好。
2. AI 生成现代化课程大纲（course 级 + V1/V2/V3… 路线草案）。
3. 用户只审阅大纲中的 V1/V2/V3 路线。
4. 如需微调，用户输入自然语言反馈；AI **必须结合完整大纲上下文**修改（整份大纲再生，而非对单个字段打补丁）。
5. 用户确认大纲：产生并激活一条 `SyllabusRevision`，成为课程当前有效大纲。
6. 激活后**只存在 VersionBlueprint**，不提前生成任何 Version 内容。
7. 用户第一次点击「开始 V1」时，AI **一次性生成整个 V1 的 GeneratedVersionSnapshot**。
8. Schema 校验成功 → 自动保存 → 直接进入学习；不要求用户审阅或发布内容。
9. 完成 V1 的必做 Activity 后：保存 V1 学习记录、按表现创建独立复习任务、**立即允许开始 V2**。
10. 第一次进入 V2 时再生成并留存 V2；其后各版本依此类推。

### 3.2 流程约束

- 步骤 5 与 7 之间不存在任何内容生成；课程路线页在「开始首个 Version」前只展示 VersionBlueprint 路线（可含各版本 introduction/goal），不展示 Activity。
- 步骤 7–10 不出现「内容审核」「发布 Version」入口；AI 不可用时显示受控错误与重试入口（§9.6），不推进主线。
- 中途退出未完成的 Version：学习页恢复到上次 Activity（LearningSession.lastActivityId）。已完成的 Version **不**自动作为「继续学习」主入口；复习从独立入口进入（§8）。
- 用户对大纲的修改（步骤 4、5）只作用于 SyllabusRevision 层级，不回写、不重写任何已生成 Version 快照。改变路线后，未开始版本的后续生成以新大纲为准；已生成快照按 §9.4 处理。

### 3.3 legacy 课程路径

旧课程（存在 `course-state.json` 的课程）通过 legacy adapter 进入学习端只读查看，且可以作为 AI 新大纲/新生成的 grounding 输入（§11）。旧课程内容不做人工逐章转换，也不在本规范批准前自动迁移。

---

## 4. Course → Version → Activity 数据模型

### 4.1 Canonical 模型

```text
Course
└── SyllabusRevision                      # 用户审阅/确认大纲产生的修订（激活一条为当前）
    └── VersionBlueprint[]                 # 大纲中的 V1、V2、V3… 路线条目
        └── GeneratedVersionSnapshot       # AI 为某 Version 生成并留存的完整学习内容
            └── Activity[]                 # Version 内真实教学推进单位
                ├── ContentBlock[]         # 语义内容块
                └── QuestionBinding[] -> Question   # Question 独立存储，绑定归属
```

### 4.2 术语（必须区分，不得混用）

| 术语 | 定义 | 反例 / 边界 |
|---|---|---|
| **Course** | 稳定的课程容器，以 `courseId` 标识；挂载大纲历史、生成版本存储、学习/复习记录。 | 不是「章」也不是「章节地图的一行」。 |
| **SyllabusRevision** | 用户修改大纲产生的修订；当前有效大纲 = 指向某条 SyllabusRevision 的指针。用户审阅与确认的对象。 | 不承载教学内容；不是 VersionBlueprint 的别名。 |
| **VersionBlueprint** | 大纲中的 V1/V2/V3… 路线条目，只描述「这一版本学什么/目标/边界」，不描述具体内容（§5）。 | 不含 Activity 列表。 |
| **GeneratedVersionSnapshot** | AI 为某个 VersionBlueprint 一次性生成、经 Schema 校验并持久化的完整学习内容。不可变、不静默覆盖。 | 不是「正在生成的任务中间态」；任务中间态不属于快照。 |
| **Activity** | Version 内真正的教学推进单位，含完整教学目的（§7）。 | 不是单题、不是单张 UI 卡片。 |
| **ContentBlock / QuestionBinding / Question** | 语义内容块 / 题目归属绑定 / 独立存储的题目。 | 见 §7。 |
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

### 4.5 状态：课程/版本属学习行为层，不属内容层

VersionBlueprint 无「teaching/mastered」状态——推进状态全部落在学习与复习记录层（§8）。Blueprint 只表达「路线存在」。快照只表达「某路线条目已有留存的生成内容」。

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

---

## 6. Version 按需生成

### 6.1 触发与产物

- 触发点唯一：用户在主线对「当前最早未完成（或进行中断点）的 VersionBlueprint」点击「开始 Vn」且该版本尚无已留存快照时，触发整版生成（§8 主线目标）。
- 若该 Version 已存在 `GeneratedVersionSnapshot`（生成成功并持久化），直接进入学习，**永不重新生成**（§9.3）。
- 若生成任务已在途，复用同一任务（§9.5），绝不并行生成两个 Vn。
- 已完成版本的复习、错题重练从复习入口进入，不触发生成。

### 6.2 策略接口

```ts
interface VersionGenerationStrategy {
  generate(context: VersionGenerationContext): Promise<GeneratedVersion>;
}

interface VersionGenerationContext {
  syllabusRevision: SyllabusRevision;      // 已确认的大纲修订（激活）
  blueprint: VersionBlueprint;             // 当前要生成的版本
  previousVersions: VersionSummary[];      // 之前版本内容摘要（§9.7）
  learnerMainLine: { completedBlueprintIds: string[] }; // 用户主线进度（只读引用）
  norms: TeachingNorms;                    // 教学规范与学科规范（§5.4）
}
```

- 第一版实现：**`OneShotVersionGenerator`** —— 一次请求生成整个 Version 的全部 Activities。
- 未来可新增：**`AdaptiveVersionGenerator`**。第一版不做基于实时作答的自适应定制。

### 6.3 策略切换不变量

从 OneShot 切换到其他策略（或新增策略）时，**不得修改**：

- Activity / ContentBlock / Question Schema（§7）；
- 学习页面与学习 UI；
- 答题协议（attempt 提交/判定）；
- 学习记录结构（LearningSession）；
- 复习记录结构（ReviewSession）；
- 已生成 Version 的存储结构与读取协议。

策略只影响「从 Context 到 GeneratedVersion 的生成过程」。

### 6.4 输出约束

- `generate` 的返回必须可直接通过 §7 Schema 校验；校验失败走 §9.5 的自动修复/有限重试，**不会**把半成品落盘。
- 生成时 AI 不得向快照写入任意 Markdown/HTML 作为 canonical；只能产出 Schema 内的结构化块。需要展示的 prose/list 等以对应块承载；Markdown 渲染仅存在于展示层（§10）。

---

## 7. Activity / ContentBlock / QuestionBinding Schema

### 7.1 GeneratedVersionSnapshot

```ts
interface GeneratedVersionSnapshot {
  metadata: {
    snapshotId: string;              // 稳定；如 courseId:v1:snap-1
    courseId: string;
    syllabusRevisionId: string;      // 生成时依据的大纲修订
    versionBlueprintId: string;      // "v1"
    generatorStrategy: string;       // "one-shot-v1"
    generatedAt: string;
    schemaVersion: number;           // 内容协议版本
    validation: { status: "valid"; checkedAt: string };  // 通过机器校验的证明
    summaryForNextVersion: string;   // 供下一版本生成的摘要（§9.7）
  };
  activities: Activity[];
}
```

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
- 完成规则：`required-questions-correct`（默认，绑定必做题全部答对才完成）、`content-read`（读到末尾一次「继续」）、`review-checkpoint`（明确检查点操作）。可选题不阻塞完成（§7.6）。

### 7.3 ContentBlock（语义内容块）

公共类型：

`heading`、`prose`、`list`、`table`、`callout`、`quote`、`code`、`formula`、`image`、`summary`、`divider`

学科领域类型（注册表，可按课程组合、可扩展，不强制全用）：

`vocabulary-grid`、`kana-grid`、`grammar-pattern`、`dialogue-table`、`reading-passage`、`formula-example`、`ethics-scenario`、`case-study`、`rationality-warning`、`experiment`

- 每个块有稳定 `blockId` 与封闭的载荷 Schema；`image` 引用媒体资产而非任意内嵌 HTML。
- 块**不含**页面 CSS/布局决定；布局由「布局预设 + 主题令牌」（§10）在渲染层决定。
- legacy 无法结构化的页面只允许走 sandbox `legacy-html` 只读渲染器（§12），不得成为新课程主内容形态。

### 7.4 Question 与题型

Question 独立存储（全局稳定 `questionId`），通过 QuestionBinding 绑定到 Activity；同一道题可在原 Activity、复习、错题等处以单题卡片复用。

```ts
interface Question {
  id: string;
  type: "single-choice" | "multiple-choice" | "short-answer"
      | "self-check" | "recall-prompt";
  prompt: string;
  choices?: { id: string; text: string }[];  // 选择题
  answer: {...};          // 判定所需；只在服务端判定与保存（§14.4）
  feedback: { correct: string; incorrect: string };
  knowledgePointIds: string[];
  evaluationPolicy: "rule" | "ai-assisted" | "self-check"; // "ai-required" 见下
  reviewable: boolean;
}
```

- 开放题评价方式保留旧总规范 §9.3 的约束：必做题不能仅依赖 `ai-required`；AI 不可用时按 `ai-assisted` 降级（排队待评/self-check）。AI 返回结构化评分、依据与改进建议，不改写用户历史答案。
- 掌握/复习复用依赖 `questionId`（独立于快照的稳定引用），使复习可从任意来源快照复用原题。

### 7.5 QuestionBinding

```ts
interface QuestionBinding {
  bindingId: string;           // 稳定，区分同一题在不同 Activity/位置/规则下的使用
  questionId: string;          // -> Question
  placement: "activity-end" | { afterBlock: string /* blockId */ };
  required: boolean;           // 必做 or 可做（可做进入「稍后练习」）
  order: number;
  passingRule: { type: "correct" } | { type: "min-correct"; min: number; total: number };
}
```

- 呈现规则：默认 `activity-end` —— 先完成讲解/示例/小结，再进入绑定题。**必做题不得放在桌面侧栏**；右栏只承载目录、进度、笔记、AI 助教。
- `afterBlock` 只用于需要立即回忆的微型题（假名辨认、公式代入、代码输出判断），必须给 `anchorBlockId`。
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

掌握与复习（按知识点/题目/版本派生，独立于主线）：

```text
unassessed -> reviewing -> mastered
                     └-> needs-review
```

**reviewing/needs-review 不阻塞主线；主线完成也不阻塞复习任务创建。**

### 8.2 Version 完成语义

完成某 Version 的**必做 Activity**（required bindings 全部达标 + completionRule 满足）后：

1. 保存该 Version 的主线学习记录（version 完成）；
2. 主线立即允许进入下一个 VersionBlueprint；
3. 依据学习表现（错题、弱知识点、未达标的可选题等）创建独立复习任务；
4. 主线推进不等待复习；复习完成与否不改变主线是否可进入下一版本。

### 8.3 LearningSession（学习行为记录）

只记录：

```ts
interface LearningSession {
  sessionId: string;
  generatedVersionSnapshotId: string;   // 本次会话固定的内容
  lastActivityId: string | null;        // 断点恢复目标
  activityProgress: { activityId: string; state: "not-started" | "in-progress" | "completed" }[];
  attempts: Attempt[];                  // 见 8.5
  startedAt: string;
  endedAt: string | null;
}
```

- 创建 LearningSession 时固定 `generatedVersionSnapshotId`；同一会话的内容读取、作答、Activity 完成、断点恢复都使用该快照，不静默切换到其他快照/新大纲。
- 中途退出：恢复到最后一次 Activity（`lastActivityId` 优先于快照顶部）。

### 8.4 ReviewSession（复习行为记录）

独立记录：

```ts
interface ReviewSession {
  reviewSessionId: string;
  sourceVersionSnapshotId: string | null;  // 复习项来源（可为空：跨版本/题库）
  sourceActivityId: string | null;
  items: ReviewItem[];                     // 原题复用或补充题
  reviewResult: "pass" | "gap-found" | null;
  nextReviewAt: string | null;             // 调度时间
}
```

- 复习从独立入口进入，不占用主线的「继续学习」入口。
- 已完成 Version **不是**主线的自动「继续学习」目标；主线入口回到当前未完成或可进入的下一版本。

### 8.5 Attempt（答题记录）

每次 attempt 记录：`questionId`、`bindingId`、`activityId`、`generatedVersionSnapshotId`、`mode`（`lesson` | `review` | `wrong-answer` | `mock`）、`submittedAt`、`result`。从复习队列发起的 attempt 另记 `reviewSessionId`/`reviewItemId`，并保留生成该复习项的原始 `bindingId`（题目复用不混淆 Activity 完成度与统计来源）。

---

## 9. 生成任务、幂等、失败恢复

### 9.1 整版一次性生成

一个 VersionBlueprint 的生成是**整版一次**的：一次 `generate(context)` 产出该 Version 全部 Activities，随后整体通过 Schema 校验再整体落盘。第一版不做 Activity 分批生成。

### 9.2 成功持久化

- 生成成功 + Schema 校验通过后，GeneratedVersionSnapshot **整体原子落盘**（临时目录写入 → 原子改名，复用 §12 保留的不可变快照模式），落盘成功后写入完成标记。
- 未整体落盘前，任何版本都不算已生成。

### 9.3 不重复生成（留存语义）

- 已成功生成并持久化的 Version：刷新、退出、重启应用后直接读取快照进入学习，**永不重新生成**。
- 已进入学习的快照不被 AI 静默覆盖。重新生成（若未来提供显式能力）必须产生**新快照**，并满足「旧快照被 LearningSession/ReviewSession/历史引用时仍保留、只停止新会话使用」的规则。

### 9.4 大纲变化 vs 已生成快照

大纲微调/新 SyllabusRevision 激活后：

- 未开始版本：后续生成以新大纲为准。
- 已生成快照：保持原样；快照 `metadata.syllabusRevisionId` 记录生成依据。系统不得擅自替换、合并或改写已生成快照。

### 9.5 失败处理与幂等

- **生成失败不留半成品**：进程中断/超时只留下可识别、可清理的临时态（§12 临时目录 + 启动清理复用），不产生可见的「半个 Version」。
- **Schema 校验失败**：先做确定性自动修复（可机械归一化的字段，如缺失默认值、id 冲突重排）；仍失败则**有限次数重试**（如 ≤2，且为新的生成请求）；达到上限后进入受控失败态，不推进主线。
- **重试幂等**：同一 VersionBlueprint 的生成携带持久化幂等键 + 版本级锁；同一时刻至多一个生成任务在途；并发/重试命中已完成结果时重放原结果，绝不同时生成两个 V1。
- **AI 不可用**：显示受控错误与「重试进入」入口；不推进学习进度、不创建半成品、不写失败快照。
- 用户不需要执行「内容审核」或「发布 Version」——内容通过机器校验即视为可进入学习。

### 9.6 对 §12 已有能力的复用

草稿乐观锁、事件日志三状态幂等、课程级锁、不可变快照、启动对账、完整性检查等已实现能力（Slice 4）尽量复用为：SyllabusRevision 持久化、Version 生成任务幂等与启动恢复的底层原语。复用方式与逐条处置见 §12、§13。

### 9.7 跨版本内容摘要

每版快照 `metadata.summaryForNextVersion` 保存该版本的结构化摘要，供生成后续版本时作为 `previousVersions[]` 上下文（对应 legacy 中「V2 引用 V1 已会读内容」的真实需求）。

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

每门课程默认一个布局预设；主题令牌在课程级确定。领域 ContentBlock 注册表允许新增学科类型，而不改动其他学科的 Schema 与学习页面。

### 10.3 Markdown/HTML 的地位

- Markdown 只作导出、归档或 Markdown 风格展示，**不是**新内容的唯一 canonical source。
- 学习页面的形态来自「语义块 + 布局预设 + 主题」，不重新引入为每个 Version 生成独立 HTML 的旧做法。

---

## 11. 原有课程映射示例

以下映射是描述性的：说明 canonical 模型能无损容纳 legacy 课程形态。映射实现只存在于 legacy adapter / 导入报告内，**本规范批准前不执行任何自动转换**，不修改 `data/` 原课程。

### 11.1 结构映射表

| 原系统（legacy） | 形态 | 新模型映射 |
|---|---|---|
| `course-state.json`（course 元数据 + versions[] + interactionRules + reviewModel） | 课程索引 | Course（legacy-adapter）+ SyllabusRevision（从 outline 提炼的路线）+ course 级 teachingNorms（§5.4） |
| `versions[]` 行（id vN/title/goal/status/mastery/focus/knowledgeTags/learnMd…） | 版本路线条目 | VersionBlueprint（id/title/learningGoal/scope…；focus/knowledgeTags 仅作参考元数据）。status/mastery 属旧推进态 → §11.3 |
| `versions[].status`（planned/teaching/waiting-confirmation/reviewing/mastered） | 旧推进态 | 不进入新内容层；导入报告保留原值并映射到主/复两轨（§11.3），无法识别的字段留在导入报告不静默丢弃 |
| `vN_learn.md` H1 = 一个完整 Version | 单版本内容载体 | GeneratedVersionSnapshot（整版一次生成后留存） |
| `vN_learn.md` H2 Step（JLPT/CFA）或无标签编号节（CM） | 版内教学推进段 | **Activity**（step 1/2/3 → activity `v1-step-1` 等） |
| 假名/词汇卡、语法卡、例句、例句朗读、逐句解析 | 版内重复内容段 | ContentBlock 领域/公共类型：`kana-grid`/`vocabulary-grid`、`grammar-pattern`、例句 prose/list、逐句解析 callout/prose |
| 短阅读、情景对话、案例、阅读 | 阅读/情境段 | ContentBlock：`reading-passage`（+ 先文后题再解析的三段式可由 Activity 顺序表达）、`dialogue-table`、`case-study`、`ethics-scenario` |
| 小练习（编号列表内嵌题目） | 练习题 | Question（single-choice/multiple/short-answer/self-check）+ QuestionBinding（activity-end、按表现 required/optional） |
| 复盘检查点、Day1/3/7 复习建议、错题复盘 | 复习/检查点 | 完成复习轨（§8）：ReviewItem/ReviewSession 调度；`review-checkpoint` completionRule |
| `学员检查点回答：`（blockquote）+ `教练反馈：` | 一次问答交互 | **Attempt**（学习者作答）+ **AI Feedback**（服务端生成的结构化反馈记录，不改写历史答案） |
| CFA `核心公式`、CM `关键句/讲解校正/补全`、`rationality` | 教学组件 | ContentBlock：`formula`/`formula-example`、quote/callout、`rationality-warning`、prose（讲解反馈进 AI Feedback/助教） |
| CM `## N. V1 小测记录`、`题目与学习者答案：`、CFA 综合测试 Step | 版内小测 | 绑定多题的 Activity（self-check/混合题），答案走 attempt |
| `vN_summary.md` / `vN_summary.html` | 版本总结 | 快照的版本摘要来源 + 复习轨的总结内容；`summaryForNextVersion`（§9.7） |
| 每版本必备内容集、perInteractionLoad（10–15 词、1–3 语法） | 教学规范 | course 级 `teachingNorms` → `VersionGenerationContext.norms`（§5.4/§6.2） |
| `/course teach vN` | 推进命令 | 主航路「开始 Vn」（§3.1 步骤 7）；NL 命令仅作为补充能力，不是推进唯一方式 |
| `/course complete-version vN` → reviewing | 版本完成 | 完成必做 → 主线下一版本立即可进入 + 独立复习任务（§8.2） |
| `/course record-step` / `互动记录：Step N 小练习反馈` | 逐步记录 | LearningSession.activityProgress + attempts 自动记录；不靠对话逐步记录 |
| `/course revise-version vN` | 修订已生成版本 | 不产生「编辑快照」路径；内容修订的未来形态 = 显式生成**新快照**并遵守 §9.3 留存，主线大纲修订见 §9.4 |
| `vN_learn.html`/`progress.html` 等 | 旧可视化 | 学习/进度 UI 由语义渲染承担；旧 HTML 经 sandbox 只读查看器（§12 legacy）保留 |

### 11.2 课程级示例（Activity 拆法，说明性）

- **JLPT N5 V1**（legacy Step 1–3）→ activities：`v1-step-1`（先把 N5 看成地图：orientation + kana-grid + 词汇 + 首个语法卡 + 1 道辨识题）、`v1-step-2`（短阅读：reading-passage 先文，Questions 后题，callout 解析）、`v1-step-3`（两句自我介绍输出：short-answer/self-check + 反馈）。每版本必备集由 teachingNorms 约束。
- **CFA L1 V1 Ethics**（legacy Step 1–15）→ 前若干 Step 为概念 Activity（fact-code-action 框架 + 案例），末尾 Step 12–15 的原创综合练习/小测 → 绑定多题 Activity；`核心公式` → `formula` 块；blockquote 学员回答 + 教练反馈 → attempt + AI Feedback。
- **中华术数 V1**（legacy 1.–9. 无标签节）→ narrative 布局；节「3. 五行相生：一条生产链」→ 关系解释型 Activity（prose 串联 + list + `callout` 提炼，关系图类块按学科扩展注册表后续新增）；`关键句` → quote/callout；`练习题/小测` → 绑定题；`讲解校正/补全` → AI Feedback/助教。理性警示用 `rationality-warning`。

### 11.3 旧推进态映射

- planned → 主线 not-started（该版本无快照、未开始）；teaching/waiting-confirmation → 主线 in-progress（该版本在学习或待继续）或「可开始」；
- reviewing/mastered/needs-review（版本掌握）→ 掌握轨（unassessed→reviewing→mastered / needs-review）；「完成一课→reviewing，闭卷回忆后才 mastered」的规则进入 teachingNorms（§5.4）。
- 映射是导入报告语义，不静默改写 legacy 状态文件。

---

## 12. 当前 Slice 4 已实现内容的保留/冻结/废弃表

本表逐项判定本轮（2026-09-03）不改动、也不进入 Task 19–23 继续开发的既有实现。**本轮不删除任何已实现成果**；「待删」表示未来删除的处置方向，需后续明确后再执行。

| # | 已实现组件 / 能力 | 位置 | 处置 | 依据 |
|---|---|---|---|---|
| 1 | 服务端底层：错误码、fs-utils、课程级锁 | `src/modules/authoring/…` | **复用** | 作为 syllabus/生成任务的持久化与并发原语（§9.6） |
| 2 | EventLog 三状态两阶段幂等 + Idempotency-Key | authoring | **复用** | 大纲修订产生、Version 生成请求的幂等基础（§9.5） |
| 3 | DraftStore 原子创建 + draftRevision 乐观锁 + 内容文件快照 | authoring | **复用（改语义）** | 「草稿/修订/乐观锁/原子目录」模式复用于 SyllabusRevision 存储；Module/Lesson 语义废弃（§13B） |
| 4 | PublishedStore current.json 指针 + rev-N 不可变包 + manifest size/sha256 + 临时目录 rename | authoring | **复用** | GeneratedVersionSnapshot 与 SyllabusRevision 的不可变留存底座（§9.2/§9.3） |
| 5 | IntegrityChecker + 启动对账 + 孤儿隔离 quarantine + `.publishing-*` 清理 | authoring | **复用** | 快照完整性、崩溃恢复沿用（§9.5） |
| 6 | CourseRegistry 合并 legacy + published 学习摘要 | server | **保留，扩展为 adapter 边界** | legacy 只读入口与新旧课程发现（§4.4/§11） |
| 7 | 三步新建课程向导（模块/章节 + slug + COURSE_ID_TAKEN 恢复） | `CreateCourseWizardPage` | **冻结 + 从普通用户主流程隐藏** | 手工模块/章节编排不再属于 MVP（§2/§13）；新主流程 = NL 大纲（§3）。文件保留，不删除 |
| 8 | 课程地图编辑器（模块/章节树 + 增删改/排序 + DRAFT_STALE 恢复 + 保存防丢） | `CourseMapEditorPage` | **冻结 + 从普通用户主流程隐藏** | 停止继续打磨；Module/Lesson 概念被新模型取代（§4.3）。Task 18 暂停点 #2 的复审需求被本处置取代：排序等已补齐并复评通过，代码维持现状，不再迭代 |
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

**规则**：本规范未列入的旧条款继续有效；下表列出的冲突条款由本规范相应条目**正式取代（supersede）**。被取代条款不再作为新开发依据。

### 13A. 对 2026-09-02-learning-studio-design.md（旧总规范）

| 旧条目 | 位置 | 判定 | 取代条款 |
|---|---|---|---|
| 核心决策 6「核心课程内容在发布前生成并审核；AI 只在解释/评价/补充练习/制作中调用」 | §2 | **取代** | 主内容生成 = 点击开始 Version 时 AI 按需生成，机器校验后直接入学习（§3/§6/§9）；学习端按需解释/评价/追问仍可保留 |
| 产品目标 3.1「查看章节地图、从上次位置继续」「生成下一章、审核草稿、预览发布」 | §3.1 | **取代** | 章节地图 → VersionBlueprint 路线；生成/审核/发布 → 大纲 + 按需整版生成（§3/§5/§6） |
| 非目标「不经人工审核直接发布 AI 内容」 | §3.2 | **取代** | 取消「内容审核/发布 Version」；唯一审核对象是大纲（§2/§3/§9） |
| Activity 含义、绑定题呈现规则、必做题不进侧栏、可选题「稍后练习」 | §6.2/§6.3 | **保留** | §7 采用（绑定于 Activity 不变） |
| 聚合关系 Course→Module[]→Lesson[]→Activity[] | §9.1 | **取代** | §4.1 Course→SyllabusRevision→VersionBlueprint[]→GeneratedVersionSnapshot→Activity[] |
| Activity 示例含 `lessonId` | §9.2 | **取代** | 示例去掉 lessonId；归属 = versionBlueprintId + activityId（§7） |
| 稳定标识段：attempt 记录 lessonId/contentRevisionId；章节学习固定 contentRevisionId | §9.4 | **取代** | attempt 记录 versionSnapshotId + activityId（§8.5）；LearningSession 固定 generatedVersionSnapshotId（§8.3） |
| 学习端内容隔离（答案服务端判定、DTO 分离） | §9.5 | **保留** | §7.5/§14.4 沿用 |
| 内容生成生命周期 10.1：制作区生成→草稿→校验→人工审核→预览→发布 | §10.1 | **取代** | 按需整版生成→机器校验→自动留存→直接入学习（§3/§6/§9） |
| 发布规则 10.2（revision 发布/回滚/学习固定 revision） | §10.2 | **取代（部分语义保留）** | 「不可变快照、失败不破坏现行、学习固定快照」语义保留并落到 GeneratedVersionSnapshot/SyllabusRevision（§8.3/§9）；「内容发布/回滚」流程废止 |
| AI 任务状态 queued→running→…、任务记录规则 | §10.3 | **保留（范围扩展）** | §9 生成任务沿用该状态模型 |
| 旧课程导入阶段二/三（legacy-html 只读；结构化转换 + 人工预览确认发布） | §11 | **取代** | legacy adapter 只读 + 映射为大纲 grounding（§11）；逐章人工结构化转换不做 |
| 制作状态流水线 uncreated→generating→draft→in-review→published | §12.1 | **取代** | 内容层无发布流水线；版本只有「未生成/已生成快照」，大纲有 SyllabusRevision 修订（§4/§9） |
| 学习状态 Lesson 级 not-started→in-progress→reviewing→mastered/needs-review；Lesson 完成进入 reviewing | §12.2 | **取代** | 主线/掌握两轨，按版本与复习分轨（§8） |
| SQLite 表（含 lesson_progress）与 contentRevisionId | §12.3 | **取代** | 表集随 §8 调整：version 主线记录 + activity 进度 + attempt + review_item/session；字段引用 generatedVersionSnapshotId（§8.3–8.5） |
| 核心边界 ContentRepository/LearningRepository/AuthoringService/AIGateway/JobRunner | §13.3 | **保留（责任重述）** | 内容服务读 syllabus revision + 快照；learning 记录不变；authoring 增加 syllabus + generation 编排（§14） |
| HTTP API（lessons/lesson 级发布等） | §14 | **取代（部分）** | 学习/复习 API 以 version/activity 组织；lesson 级发布 API 废止（§14） |
| 错误处理 15.1/15.2 | §15 | **保留（重述快照与修订引用）** | §9 失败恢复采用；「固定 revision 缺失」→ 快照缺失恢复 |
| 验收范围 16.1（章节学习、草稿审核预览发布、发布回滚、课程地图等词条） | §16.1 | **取代** | 以 §16 后续切片交付验收为准 |
| 交付顺序 §21（slice 2 学习闭环→4 制作→5 AI；依赖门：AI 结构化章节不先于 Slice 2 实现） | §21 | **取代** | 结构化内容层级上移到 Version（§4/§6）；不再需要独立 Lesson 层 Schema 之上的 Slice 依赖链，实施顺序见 §16 |

### 13B. 对 2026-09-02-learning-studio-slice-4-authoring-design.md（Slice 4 制作规范）

| 旧条目 | 位置 | 判定 | 取代条款 |
|---|---|---|---|
| 目标：创建并发布新课程；课程地图编辑（模块/章节）为主对象 | §1/§1.1 | **取代** | 新课程 = NL 大纲 + 按需生成快照；模块/章节编辑不再是主流程（§3/§4/§12#7-8） |
| 范围外：AI 生成内容留待「Slice 5」 | §1.2 | **取代** | AI 大纲生成 + Version 生成是本模型核心（§5/§6）；不再以「Slice 5 前无 AI」为前提 |
| 核心决策 1（发布到 `.learning-studio/published/`） | §2#1 | **保留（语义扩展）** | 权威运行时数据留在 `.learning-studio/`；快照存储复用（§12#4） |
| 核心决策 3/5（课程级发布不可变修订；空骨架不得发布） | §2#3/#7 | **取代（语义改写）** | 内容发布废止；「空骨架」语义 = 版本无快照时学习端不可进入主线（§9.2）；大纲修订取代课程内容发布 |
| 核心决策 10 + §3.2（Lesson 内容 legacy-html\|structured 联合类型；Lesson→Activity 聚合约束） | §2#10/§3.2 | **取代** | structured 内容不再是某 Lesson 的载荷，而是 GeneratedVersionSnapshot.activities[]（§7）；legacy-html 仅 legacy 只读 |
| §3.1 草稿数据模型（CourseDraft.modules[].lessons[]） | §3.1 | **取代为 canonical** | Course/SyllabusRevision/VersionBlueprint/GeneratedVersionSnapshot（§4/§5/§7）；ModuleDraft/LessonDraft 冻结为旧协议（§12#13） |
| §3.3 稳定 ID：moduleId/lessonId 规则 | §3.3 | **取代** | 保留 course/version id 字符集；删除 module/lesson id 作为新协议（§4.3/§5.2/§7） |
| §3.4 发布修订 rev-N 包 + manifest | §3.4 | **保留（复用底座）** | GeneratedVersionSnapshot/SyllabusRevision 的不可变包模式（§9.2/§12#4） |
| §4.1 学习 DTO（PublishedLearningCourseSummary.modules[].lessons[]） | §4.1 | **取代** | 学习 DTO 暴露 versionBlueprint 路线 + 快照 activities（§4/§7） |
| §4.2 制作 API（create/mount/publish/rollback/rebase/integrity/export） | §4.2 | **部分取代** | 幂等/完整性/导出保留；create-wizard 语义 → syllabus 生成；mount/publish/rollback 从普通用户流程移除（§12#10-11/§14） |
| §5 校验规则（至少 1 模块；每模块≥1 章节；每章 legacy-html 内容） | §5 | **取代** | 校验对象 = SyllabusRevision + GeneratedVersionSnapshot Schema（§7/§9.5） |
| §6 发布/回滚/幂等/并发（PUBLISHED_CHANGED/BASELINE_CHANGED/rebase） | §6 | **部分取代** | 内容发布/回滚废止；幂等、锁、对账、崩溃恢复原语复用（§9/§12#2-5） |
| §7 UI：向导 / 课程地图编辑器 / 发布记录页 | §7 | **部分取代** | 向导与地图编辑器冻结并退出普通主流程（§12#7-8）；发布记录页不建（Task 20 暂停）；学习/复习 UI 见 §16 |
| §8 备份/恢复/完整性/迁移 | §8 | **保留** | §12#4-5 复用 |
| §9 测试 | §9 | **保留（对象调整）** | 新测试目标见 §15；既有测试为回归基线（§12#16） |
| §10 对旧总规范偏差，尤其 10.6 交付顺序与「Slice 2→5 依赖门」 | §10.6 | **取代** | 结构上移 Version，取消 Lesson 层依赖链（§4/§13A §21 行） |
| §11 固定约束与后续 | §11 | **取代** | §16 实施切片建议替代原「Slice 2 → Slice 5」后续 |

### 13C. 对 2026-09-02-learning-studio-slice-4-authoring-plan.md（旧计划）逐 Task

| 计划 Task | 处置 | 依据 |
|---|---|---|
| Task 1–15（服务端 authoring 底层 + HTTP + 启动恢复） | **保留/复用** | §12#1–6；能力并入大纲/生成底座 |
| Task 16（侧栏 + 合并课程库） | **保留** | §12#12 |
| Task 17（三步向导） | **冻结 + 隐藏于主流程** | §12#7 |
| Task 18（课程地图编辑器） | **冻结 + 隐藏于主流程；暂停点 #2 复审被 §12#8 取代** | §12#8 |
| Task 19（挂载/unmount + sandbox 预览 + validate） | **⏸ 暂停；废弃为主流程，降级为内部诊断/legacy 工具** | §12#10；§13B §4.2 行 |
| Task 20（发布 + 修订记录 + 回滚页） | **⏸ 暂停；主流程不再需要** | §12#11 |
| Task 21（已发布课程学习页） | **⏸ 暂停；改版为 Version 学习/复习切片** | §16 S-C/S-D |
| Task 22（全链路验收：create→mount→validate→publish→read→rollback） | **⏸ 暂停；验收目标被新闭环取代（syllabus→generate→learn→review）** | §16；§3 |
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
│   ├── current.json                     # 当前激活大纲修订指针
│   └── rev-N/                           # 大纲修订包（description + versionBlueprints[]）
├── versions/<courseId>/<blueprintId>/   # GeneratedVersionSnapshot 存储
│   └── snap-<id>/                       # 不可变快照：manifest + content.json
│       ├── manifest.json                # metadata + sha256 完整性
│       └── content.json                 # activities[]（含 questionBinding refs）
├── questions/<courseId>/                # Question 独立存储（可选：随快照或集中）
├── learning.sqlite                      # LearningSession / ReviewSession / attempts / 复习项
├── authoring/events.jsonl               # 幂等事件日志（syllabus create、generation）
└── exports/ quarantine/
```

### 14.3 API 端点（建议骨架）

```text
大纲：
POST /api/authoring/syllabus/generate           # NL -> 大纲草案（非 revision）
PUT  /api/authoring/courses/:courseId/syllabus  # 微调草案（Idempotency-Key）
POST /api/authoring/courses/:courseId/syllabus/activate   # 确认 -> 激活 SyllabusRevision
GET  /api/courses/:courseId/syllabus/current     # 当前大纲（用户审阅 DTO）

Version 生成与读取：
POST /api/courses/:courseId/versions/:blueprintId/generate   # 幂等；入队/返回快照
GET  /api/courses/:courseId/versions/:blueprintId/snapshot   # 已生成快照（学习 DTO）

学习 / 复习：
POST /api/learning/sessions
POST /api/learning/activities/:activityId/complete
POST /api/learning/question-bindings/:bindingId/attempts
POST /api/learning/versions/:blueprintId/complete           # 必做完成 -> 主线下一版本解锁
GET  /api/learning/reviews
POST /api/learning/review-sessions/:reviewSessionId/attempts
GET  /api/learning/history
```

学习 DTO 与制作/诊断 DTO 分离；Version 快照读取永不返回答案与判定细节。

### 14.4 边界与安全

- 答案、评分 rubric 判定、AI 反馈只在服务端判定与保存；attempt API 提交后返回该次作答允许展示的结果/反馈/后续动作。
- 所有写 API 使用客户端请求 ID 或业务幂等键；同快照同题并发 attempt 不产生重复记录。
- 内容读取固定 `snapshotId`/`syllabusRevisionId`（置于路径或会话字段）；缺失 → 受控恢复，不静默套用其他快照。
- `data/` 永不写入；legacy adapter 只读解析。

---

## 15. 测试策略

- **Schema 测试**：GeneratedVersionSnapshot/Activity/ContentBlock/Question/QuestionBinding 的 Zod 校验与自动修复规则（§7/§9.5）。
- **生成幂等与留存**：同 blueprint 并发/重试 generate → 单快照重放；成功落盘后重启不重生成；失败不留半成品；AI 不可用受控态不推进主线（§9）。
- **不可变覆盖**：已进入学习的快照不被静默覆盖；新快照不破坏旧引用（§9.3）。
- **复习分轨**：主线 completing 不等待 reviewing/needs-review；复习创建不阻塞主线下一版本；已完版本不作为自动「继续学习」入口（§8）。
- **断点恢复**：中途退出恢复到 lastActivityId；完成版本进入复习轨而非主线继续学习入口（§8.3–8.4）。
- **策略不变量**：伪造第二个 strategy 时 Activity/ContentBlock/Question Schema、学习页、答题协议、学习/复习记录、存储结构 diff 为空（§6.3）。
- **legacy 映射**：JLPT/CFA/中华术数 的映射夹具与回归（§11）；导入报告保留无法识别字段。
- **多学科布局**：workbook-two-column / exam-prep / narrative / code-lab 各自回归；390/768/1280 断点；无障碍（44px、状态=文字+形状+颜色、表单语义）。
- **回归基线**：既有 157 项测试保持绿；Slice 4 冻结组件测试保留（§12#16）。

---

## 16. 后续实施切片建议

> 前置门：本规范获批前不实施。获批后据本规范另写分阶段实施计划；旧计划 Task 19–23 维持暂停。

建议切片（每切片保持应用可启动、独立验收、独立提交）：

- **S-A 大纲闭环**：NL 大纲生成 → 草案审阅 → NL 微调 → 激活 SyllabusRevision → 课程大纲页（VersionBlueprint 路线）。复用 DraftStore 原子性、EventLog 幂等；向导/地图编辑器从普通主流程隐藏但保留文件。
- **S-B Version 生成底座**：`VersionGenerationStrategy` 接口 + `OneShotVersionGenerator` + fake AIGateway；快照持久化（复用 rev-N/临时目录/完整性）、生成任务幂等与启动恢复、机器校验 + 自动修复 + 有限重试。
- **S-C 结构化 Version 学习播放**：快照读取 DTO + Activity/ContentBlock/QuestionBinding 渲染（第一布局预设）+ 答题协议 + LearningSession 断点 + Version 主线完成解锁下一版本。吸收旧「Slice 2/学习闭环」并在 Version 范围实现。
- **S-D 复习分轨 UI**：ReviewSession、复习入口、错题/闭卷回忆、mastered/needs-review、调度；确认与主线完全解耦。
- **S-E legacy adapter**：旧课程只读进入 + 导入报告语义映射（§11）+ 大纲 grounding（旧版本内容摘要作为新生成上下文），`data/` 只读。
- **S-F 学科布局与验收**：exam-prep / narrative / code-lab 样本与领域 ContentBlock；响应式/无障碍全断点；完整闭环验收（syllabus → generate → learn → review）。

---

## 附录 A：自审记录

（撰写时已执行）

- [x] 无 TBD / TODO：全文无占位符；涉及「实施计划展开项」（如持久化字段、目录名、领域块扩展）处均给出确定方向与默认值，并指明其只做展开、不做新决策。
- [x] 无 Unit/Lesson/Chapter 概念残留：出现在本规范中的 Module/Lesson/Chapter/Unit 均为「被删除对象」「legacy 旧名（仅 adapter）」或逐条 supersession 的引用，无新协议引用。
- [x] Version 与 SyllabusRevision 无混淆：§4.2 术语表 + §5.2/§6 的职责边界；Blueprint 只表路线，Revision 是用户大纲修订。
- [x] 主线与复习不互相阻塞：§8.2/§8.4 显式声明双向不阻塞。
- [x] 生成失败不污染已保存内容：§9.2/§9.5 原子落盘 + 无半成品 + 不静默覆盖。
- [x] JLPT / CFA / 中华术数均可映射：§11.2 三课程 Activity 拆法示例。
- [x] 新旧规范冲突均有明确取代关系：§13A/B/C 逐条。

## 附录 B：待原设计线程确认的问题

1. **既有 Slice 4 已提交代码的最终去留**：§12 默认「保留/冻结」而非删除。是否同意按该表维持，直到 S-A/S-B 复用到位后再执行表内「待删」项？是否需要在已批准的两份旧规范文件头部补一行「2026-09-03 被本规范部分取代，见 §13」的状态标记？
2. **Question 存储位置**：§14.2 建议 Question 随快照或独立集中存储均可。独立存储支持跨版本复习复用最彻底；随快照则自包含。倾向哪一种作为 MVP（复习复用是硬需求，倾向独立 + 快照内嵌引用镜像）？
3. **掌握轨的粒度**：复习轨以「题目/知识点」还是「版本」为主对象生成 ReviewItem？legacy 是版本级 reviewing→mastered；新模型希望更细（知识点）。MVP 采用哪种粒度？
4. **旧课程是否进入 AI-first 主航路**：legacy 课程（已有 vN 内容）是先只读 + 作为 grounding，还是允许用户对旧课走「新大纲 + 重新生成」？§3.3/§11 默认先只读，生成能力由后续 S-E 决定。
5. **Course 的「新建课程」入口**：确认 S-A 以 NL 大纲页取代向导作为新课程唯一入口（向导/地图编辑器只作内部诊断保留），并允许旧课先只读占位？
6. **快照内容修订的未来形态**：确认内容修订 = 显式生成新快照并遵守留存规则，MVP 阶段不提供「编辑已生成快照」能力（§9.4/§11.1 revise-version 行）？

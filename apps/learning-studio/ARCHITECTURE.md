# Learning Studio 内容架构参考（Content Architecture）

日期：2026-09-22（首次归档）  
状态：**维护中的活文档**。用于统一内容层级与术语口径，避免以聊天记忆或旧系统直觉为准。  
优先级：与本文冲突时，以已批准的 dated specs 为准（见 §8）；本文之上无其他口径来源。

---

## 1. 为什么有这份文档

legacy 系统（`course-state.json` + `/course` 指令）与新版契约系统（learning-studio）之间，
Step / Activity / 卡片 / section / 学习页 等概念多次产生混淆（最近一次为 2026-09-22 讨论：
「Activity 是不是卡片」「要不要加 version→step→activity 三层」）。本文把已厘清并经
规范背书的结论固化为唯一口径：

- **不加新层级**。canonical 模型就是 Course → SyllabusRevision → VersionBlueprint →
  VersionSnapshot → Activity → ContentBlock，共三层内容（Version / Activity / Block）。
- **旧系统的「卡片」是 ContentBlock**（词汇卡、假名卡、语法卡、情景对话等领域类型），
  不是 Activity。
- **旧系统的「Step」映射为 Activity**（09-03 规范 §1.1 调研结论：Step = 版内教学推进段）。

## 2. Canonical 内容层级

```text
Course（稳定容器，courseId）
└── SyllabusRevision（用户审阅/确认大纲产生的修订；激活一条为当前）
    └── VersionBlueprint[]（大纲中的 V1/V2/V3… 路线条目，只描述"学什么/边界"）
        └── VersionSnapshot（AI 按需一次性生成、机器校验、不可变；三文件 manifest/content/questions）
            ├── content.json → Activity[]（版内教学推进单位）
            │                   ├── ContentBlock[]（有序语义内容块，含领域"卡片"类型）
            │                   └── QuestionBinding[]（题目挂接：activity-end 或锚到 blockId）
            └── questions.json → Question[]（语义独立、物理随快照留存）
```

LearningSession / ReviewSession 是**行为记录，不属于内容层级**。

各层职责一句话：

| 层 | 职责 | 不承担 |
|---|---|---|
| VersionBlueprint | 本版学什么、目标、范围、边界（大纲层，用户唯一审阅对象） | 不预设 Activity 标题/数量/内容 |
| VersionSnapshot | 某业务身份（courseId+syllabusRevisionId+blueprintId）的完整生成内容，不可变 | 不是任务中间态；永不静默覆盖 |
| Activity | 版内真正的教学推进单位，含完整教学目的与完成规则 | 不是单题、不是单张 UI 卡片、不是 section 容器 |
| ContentBlock | 有序语义块（公共 11 类 + 领域类型注册表） | 不携带布局/CSS 决定 |
| Question | 题目与判定载荷/反馈文案 | 不内嵌在 Activity 里；经 QuestionBinding 关联，可在复习/错题复用 |

## 3. 术语口径（含反例）

| 术语 | 是什么 | **不是什么** |
|---|---|---|
| Activity | 有完整教学目的的学习段落；粒度由课程契约 `learningUnit` 声明，弹性大小（可以是一组假名，也可以是一个大概念案例） | 不是单题；不是固定大小的 UI 卡片；不是"section"实体 |
| ContentBlock 领域类型 | 旧系统所说的"卡片"：`vocabulary-grid`（词汇卡）、`kana-grid`（假名卡）、`grammar-pattern`（语法卡）、`dialogue-table`（情景对话）、`reading-passage`（短阅读） | 不是独立实体，没有自己的完成规则 |
| section | Activity 内部的内容分段：heading 块打头 + 跟随块 + 锚点题，纯渲染分组约定 | **不是数据实体**；不进入 schema、不参与寻址 |
| QuestionBinding | Activity ↔ Question 的连接（placement / required / order） | 不是题目本身；bindingId 全快照唯一 |
| 锚点题（after-block） | `placement.anchorBlockId` 指向块后立即出现的微型题，用于"需要立即回忆"的检查点 | 不用于替代逐段确认（§6.4 裁定：不逐段确认） |

## 4. 基数关系（以 `src/shared/version-contracts.ts` 为准）

| 关系 | 基数 | 依据 |
|---|---|---|
| Version(Blueprint) → Snapshot | 1 → 0..1 | 触发点唯一：首次点击生成，之后永不重生成 |
| Snapshot → Activity | **1 → N**（1 ≤ N ≤ 100），Activity 属于唯一快照 | `activities: min(1).max(100)` |
| Activity → ContentBlock | **1 → N**（0 ≤ N ≤ 200）；**0 块合法**（纯练习型 Activity），但"无块且无题"被质量门拒绝 | `contentBlocks: max(200)` 无下限 + 质量门检查 2 |
| Activity → QuestionBinding | 1 → N（0 ≤ N ≤ 100） | `questionBindings: max(100)` |
| Activity ↔ Question | **多对多**，经 QuestionBinding（binding 1:1 属于 Activity；同一 Question 可被多个 binding 引用——复习/错题复用的基础） | 一致性校验只查 bindingId 重复，不查 questionId 重复 |
| ContentBlock → 锚点题 | 1 → 0..N（多题可同锚一块）；`activity-end` 题不挂块 | `placement.anchorBlockId` |
| Snapshot → Question | 1 → N（现行 `min(1)`；纯阅读小课程的 `min(0)` 放宽见 2026-09-22 design 提案） | `questions: min(1).max(500)` |

以上关系均为**快照内**关系；题目不跨版本共享，跨场景复用走 binding/questionId 寻址。

## 5. 粒度的两个轴（高频混淆点）

- **数量轴**：一个 Version 里 Activity 的个数（1..100）。
- **粒度轴**：单个 Activity 的大小，由契约 `learningUnit`（label/rationale/expectedScope）声明。

两个轴独立：

| 场景 | 数量轴 | 粒度轴 |
|---|---|---|
| CFA v1 Ethics（旧 15 个 Step） | 多（≈15） | 大概念（一个 Step 一个考点主题） |
| 语言课假名/词汇版 | 多 | 小（一组假名卡、一组词汇） |
| 小课程 / 导学版 | **1** | 整版一段 |
| ~~单 Activity = 小假名卡~~ | —— | 混淆：那是粒度轴小，通常伴随数量轴多 |

**单 Activity Version 的预期行为**：直接渲染该 Activity 的 ContentBlocks，导航轨道与
"进度 X/N" 计数隐藏，达成 completionRule 后直接出"完成本版本"。

## 6. Legacy（course-state.json 旧系统）映射

旧系统调研结论（09-03 规范 §1.1 证据表，基于四门真实旧课程）：
「真实系统形态是 Course → Version → 版内教学推进段（Step/节），段内由词汇卡、语法卡、
例句、短阅读、小练习、情景对话、复盘检查点等**重复内容段**构成；题目与检查点回答内嵌
在 Markdown 中。」

| 旧系统 | 新系统 | 备注 |
|---|---|---|
| Course（course-state.json） | Course + SyllabusRevision | 状态字符串经 `normalize-course-state.ts` 归一 |
| Version（versions[] 行） | VersionBlueprint + 首次生成的 VersionSnapshot | |
| 学习页 vN_learn.md/html | content.json 的 activities 渲染 | 旧 HTML 只是 md 的可视化摘要 |
| **Step（版内教学推进段）** | **Activity** | CFA-V1 = Step 1–15 → 15 个 Activity |
| 词汇卡/假名卡/语法卡/情景对话/短阅读 | ContentBlock 领域类型 | 即"卡片"层 |
| 小练习 / 检查点 | QuestionBinding（锚点或 activity-end）+ Question | |
| 学员检查点回答（自由文本） | short-answer（accepted 精确匹配；AI 增强判定见 2026-09-22 design） | |
| 教练反馈（逐句点评） | feedback.correct/incorrect（+ AI 增强反馈） | |
| 总结页 vN_summary | summary 块 + `summaryForNextVersion` | |
| progress.html | 课程总览页 / 版本状态 API | |

**处置边界**：legacy 只读（adapter + 沙箱 iframe），不自动迁移；旧课程作为新课程 grounding
输入前必须过滤学习者个人内容（学员回答/推导/笔记）。升级路径 = 基于旧课程创建新 AI 课程。

## 7. 代码落点

| 对象 | 契约/Schema | 存储 | 服务 |
|---|---|---|---|
| SyllabusRevision / VersionBlueprint | `shared/syllabus-contracts.ts`、`modules/syllabus/syllabus-schema.ts` | `.learning-studio/syllabus/<courseId>/rev-N/` | `modules/syllabus/syllabus-service.ts` |
| VersionSnapshot（manifest/content/questions） | `shared/version-contracts.ts` | `.learning-studio/versions/<courseId>/<syl>/<bp>/snap-<id>/` | `modules/generation/generation-service.ts`（生成+质量门） |
| Activity / ContentBlock / Question / Binding | `shared/version-contracts.ts`（单一事实源，zod） | 同上 content.json / questions.json | 质量门 `modules/generation/quality-gate.ts` |
| LearningSession / Attempt / 主线进度 | `shared/learning-contracts.ts` | `.learning-studio/learning/` | `modules/learning/learning-service.ts` |
| 判定与脱敏 | `shared/question-judging.ts` | — | 学习/复习共用 |
| legacy 只读 | `shared/api-contracts.ts` | `data/`（永不写入） | `modules/legacy/legacy-asset-service.ts` |
| 学习页 UI | — | — | `src/web/pages/VersionLearningPage.tsx` |

## 8. 既定裁定与规范索引

推翻以下任何一条都需要走 dated spec 修订 + 审批，不得在实现任务里顺手改：

1. **无 Module/Lesson/Chapter 中间层**（09-03 §1.2/§4；09-02 旧层级已被裁撤）。
2. **Activity 不是卡片、不是单题**（09-02 §6.2 / 09-03 §4.2 反例条款）。
3. **不逐段确认**：不在每段正文后显示"我理解了，下一步"；"边讲边练"只通过锚点题实现
   （09-02 §6.3/§6.4）。
4. **Version 一次性生成、快照不可变、触发点唯一**；生成失败不污染已保存快照（09-03 §2.5/§6）。
5. **主线顺序解锁**：版本级（更早版本未完成不开新版本）与活动级（当前活动未达标不推进）。
6. **判定载荷只在服务端**；题目脱敏后外发（`question-judging.ts` sanitizeQuestion）。
7. **section 不是实体**（2026-09-22 厘清）：Activity 内分段 = heading 块 + 跟随块 + 锚点题，
   纯渲染约定。

规范索引（按时间序）：

- `docs/superpowers/specs/2026-09-02-learning-studio-design.md`（Activity/Block/Binding 语义原始定义）
- `docs/superpowers/specs/2026-09-03-learning-studio-ai-first-version-runtime-design.md`（canonical 层级、legacy 调研与映射）
- `docs/superpowers/specs/2026-09-14-generic-learning-design-contract-design.md`（契约粒度声明 learningUnit）
- `docs/superpowers/specs/2026-09-15-review-track-design.md`（题目复用与复习分轨）
- `docs/superpowers/specs/2026-09-21-autonomous-course-design-design.md`（Contract 绑定）
- `docs/superpowers/specs/2026-09-22-activity-teaching-page-design.md`（Activity 教学页与教练式反馈，本文 §4/§5 部分提案的落地设计）

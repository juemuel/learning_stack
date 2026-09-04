# S-11 课程大纲页 · 草稿审阅 —— 设计三件套（用例 / 原型 / 实现步骤）

状态：**待确认**（按新流程：确认后才写码）
范围：v2 计划 Task S-11（`/author/syllabus/:courseId` 草稿审阅态）。激活按钮、已激活完整路线页、fork 微调、NL 成功跳转均属 S-12，本文档只在形态上为其预留位置。

---

## 1. 用例清单（含反例）

数据源：`GET /api/authoring/courses/:courseId/syllabus`（overview DTO）+ `PUT` 同 URL（微调，带 Idempotency-Key）。

| # | 用例 | 断言要点 | 反例（不得出现） |
|---|---|---|---|
| U1 | 草稿态渲染 | h1 课程标题；`课程 ID：xx · 状态：待审阅草稿`；你的目标（userBrief）；description；课程规范 4 行（语言风格 / 新词汇 ≤ N 个 · 语法点 ≤ M 个 / 互动规则 / 必备板块）；路线蓝图卡逐张渲染（title+id、introduction、学习目标、范围、时长、三边界）；微调表单（label「微调反馈」+ textarea + 「保存微调」） | 不出现「开始 v1」（未激活）；不出现「激活大纲」「微调当前大纲」（S-12 才接） |
| U2 | 微调 happy path | 输入反馈 → 保存微调 → PUT 携带 `Idempotency-Key` 头 + body `{feedback, expectedDraftRevision: draft.draftRevision}` → 界面更新为 draftRevision+1、description 含反馈、蓝图 id 顺序不变（v1,v2…） | body 里的 expectedDraftRevision 不得取错层（fork 场景才是 0，本用例取当前草稿值） |
| U3 | 微调失败重试的 key 绑定 | 网络失败（500）→ 错误面板 + 「重试」→ 同一反馈重试复用**同一** Idempotency-Key；修改反馈后自动换新 key | 不同反馈复用旧 key；重试丢失已输入的反馈文本 |
| U4 | DRAFT_STALE 并发 | PUT 409 DRAFT_STALE → 文案「草稿已在其他窗口更新，已刷新为最新状态」+ 自动重新 GET，界面呈现另一窗口的最新草稿 | 停留在旧 draftRevision 继续允许提交；静默吞掉 409 |
| U5 | AI_UNAVAILABLE | PUT 503 → 受控文案「AI 服务暂时不可用，请稍后重试」；**不自动重载**（GET 恰好一次）；反馈输入保留；「重试」可用且同反馈复用同 key | 文案出现 `AI_GATEWAY_*` 等配置词（pause-A 复审裁定）；自动 reload 冲掉输入 |
| U6 | 已激活过渡形态（S-11 最小渲染） | h2「课程大纲（已激活）」+ `修订 #N · 激活于 xx` + description + 课程规范 + 路线（无起点按钮） | 不出现任何操作入口（保存微调 / 激活 / 开始 / 微调当前大纲）——完整路线页属 S-12 |
| U7 | 锁定态 | 状态「已锁定」+「该课程已生成版本快照，大纲已锁定…」说明 | 任何修改入口可见（保存微调 / 激活 / fork） |
| U8 | 整页加载失败 | GET 404 COURSE_NOT_FOUND → 整页错误面板 + 「重试」按钮 | 白屏；把错误吞成空态 |
| U9 | a11y 基线（不宣称完整合规） | 错误面板 `role="alert"`；加载中 `role="status"`；textarea 有 label 关联；标题层级 h1→h2→h3；busy 时按钮 disabled | ——（键盘 Tab 顺序与读屏器专项验证按复审要求留待后续，不做合规宣称） |

## 2. 低保真原型（布局 + 断点标注）

### 桌面 ≥768px（1280 复审基准；内容列 max-width 700px，左对齐——与 pause-A 页一致）

```text
┌ app-shell ─────────────────────────────────────────────────────┐
│ header  Learning Studio        [学习] [制作]                    │
│ ┌ side-nav ─┐ ┌ main · content（max 700px）───────────────────┐ │
│ │ 学习       │ │ <h1> {课程标题}                              │ │
│ │  课程      │ │ <p class=page-meta> 课程 ID：{id} · 状态：待审阅草稿 │
│ │ 制作       │ │ [error-panel role=alert （文案 + 重试）]  ← U3/U4/U5 │
│ │  课程库    │ │ <h2> 大纲草稿 · 审阅                          │ │
│ │  (S-13 后  │ │ <p class=muted> 你的目标：{userBrief}         │ │
│ │  为：用AI  │ │ <p> {description}                             │ │
│ │  创建大纲) │ │ <h3> 课程规范                                 │ │
│ │            │ │   dl: 语言风格 / 新词汇≤N·语法点≤M / 互动规则 / 必备板块 │
│ │            │ │ <h3> 学习路线（大纲确认后进入版本生成）          │ │
│ │            │ │   <ol> 蓝图卡 ×N：                            │ │
│ │            │ │     ┌──────────────────────────────────┐    │ │
│ │            │ │     │ {title}  <span muted>{v1}</span> │    │ │
│ │            │ │     │ {introduction}                   │    │ │
│ │            │ │     │ 学习目标 / 范围 / 时长 / 三边界(dl) │    │ │
│ │            │ │     └──────────────────────────────────┘    │ │
│ │            │ │ <form>（沿用 pause-A 表单形态：label 纵向、全宽）│
│ │            │ │   <label> 微调反馈（告诉 AI 这一版要改什么）    │ │
│ │            │ │   <textarea rows=3 全宽>                    │ │
│ │            │ │   [保存微调 secondary]（busy→微调中…）         │ │
│ │            │ │   <p muted> 激活入口将在下一步提供 ← S-12 预留  │ │
│ └────────────┘ └──────────────────────────────────────────────┘ │
└────────────────────────────────────────────────────────────────┘
```

### 移动端 ≤560px（390 复审基准）

```text
┌ app（单列，side-nav 隐藏，仅顶部工作区切换）─────┐
│ Learning Studio            [学习] [制作]          │
│ ┌ content（padding 14px）────────────────────┐ │
│ │ <h1> {课程标题}（可换行）                    │ │
│ │ page-meta（两段，允许换行）                  │ │
│ │ 蓝图卡纵向堆叠（dl 逐行全宽）                │ │
│ │ 表单：label 纵向、textarea 全宽 ≥140px       │ │
│ │ [保存微调] 全宽行内按钮                      │ │
│ └────────────────────────────────────────────┘ │
└─────────────────────────────────────────────────┘
```

### 断点与样式要点

- 断点沿用 spec §15：1280 / 768–1279 / 560–767 / ≤560；现有 `@media (max-width: 767.98px)` 已隐藏侧栏，本页复用。
- 新增**页面专属作用域 `.syllabus-course`**（pause-A 教训：不依赖 `.wizard-step`）：`form/.error-panel/dl/ol` 限宽 700px；label 纵向 + textarea 全宽为全断点基础样式（≤560 时 min-height 140px）。
- 三种视图态（草稿 / 已激活-最小 / 锁定 / 无大纲）同一路由按 overview DTO 分支渲染；错误分派表与 v2 计划 S-11 一致（AI_UNAVAILABLE 不重载，其余并发类重载）。

## 3. 实现步骤（TDD，单任务提交）

1. 新建 `tests/web/syllabus-course-page.test.tsx`：覆盖 U1–U9（U1–U8 为行为用例；U9 无障碍基线由 DOM 测试断言承载——`role=alert/status`、`getByLabelText` 关联、标题层级——完整键盘/读屏验证留待专项，不做合规宣称；fetch-stub 风格镜像 course-map-editor/NL 页测试；GET 判定 `!init?.method`）→ 运行确认全败；
2. 新建 `src/web/pages/SyllabusCoursePage.tsx`（S-11 形态）：GET overview / `client.fineTune(courseId, feedback, expectedDraftRevision, key)`（S-9 四参签名）；微调 key 绑定意图签名 `courseId|expectedDraftRevision|feedback`（同反馈重试复用、变化换新）；错误分派 `actionMessage`（含 AI_UNAVAILABLE 不重载）；视图分支 = 草稿审阅 / 已激活最小 / 锁定 / 无大纲（空态给「用 AI 创建大纲」链接）；
3. `App.tsx` 追加一条路由 `/author/syllabus/:courseId`（只增一行导入 + 一行路由，不动既有导航——导航改版属 S-13）；
4. `styles.css` 追加 `.syllabus-course` 作用域（要点见上文断点节）；
5. 验证：`tests/web` 全绿 → `pnpm typecheck` **exit=0**（直接检查退出码，不经管道）→ 全量 vitest exit=0；
6. 单任务提交（页面/测试/路由/样式四类文件）→ 报告；随后出 **S-12 三件套**（同页升级：激活 + 已激活路线页 + fork + NL 成功跳转）再等确认。

---

附：API key 说明（本轮不需要）——S-11/S-12 全程离线（Fake 注入 + fetch stub）；真实 provider 验证安排在 S-14 验收前，届时需公网 OpenAI 兼容 endpoint 的三个环境变量（`AI_GATEWAY_BASE_URL/MODEL/API_KEY`），key 不入仓库与聊天记录。

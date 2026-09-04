# S-13 制作库「AI 课程」区 + 主导航改版 —— 设计三件套

状态：**待确认**（确认后才写码）
范围：v2 计划 Task S-13——落实 spec §12#7-8/12 与 §16 的信息架构（v2 BLOCKER 2 修订）：**NL 大纲页 = 普通用户唯一新建课程入口**；三步向导 / 地图编辑器 / 发布记录**从普通侧栏与普通课程库操作中完全移除**（不设「内部诊断」侧栏组、不保留行内链接），旧路由**仅直接 URL 可达**（保持注册、文件冻结保留）。完成后进入 **UI 暂停点 #C**。

---

## 1. 用例清单（含反例）

数据源：既有 `GET /api/authoring/courses`（旧行）+ `GET /api/authoring/syllabus/courses`（AI 行，`{courses}` 信封）。

| # | 用例 | 断言要点 | 反例（不得出现） |
|---|---|---|---|
| W1 | 侧栏改版 | **限定在 `.side-nav` 容器内**查询：制作组恰两个链接——「课程库」→ `/author/courses`、「用 AI 创建大纲」→ `/author/syllabus/new`（页头 CTA 与侧栏同名链接并存，href 一致） | 「发布记录」链接；「内部诊断」分组文本；「AI 任务（Slice 5）」占位 |
| W2 | 库页主 CTA | 页头主按钮「用 AI 创建大纲」指向 `/author/syllabus/new` | 原「新建课程」按钮（→ `/author/courses/new`）出现在页面任何位置 |
| W3 | AI 课程区·数据行 | 每行：标题 + courseId + 状态文本（`草稿 · draftRevision N` / `已激活 · 激活于 …`，无时间则「激活记录缺失」）；时间断言用稳定前缀/正则（如 `/已激活 · 激活于/`）或注入固定 `Date`，**不断言环境相关的完整本地时间字符串** + 「打开大纲」→ `/author/syllabus/:courseId` | —— |
| W4 | AI 课程区·空态 | 无 AI 课程时显示引导文案「还没有 AI 课程。用一句话描述想学的内容……」（不报错、不阻塞另一区） | 空态被当成错误渲染 |
| W5 | AI 课程区·错误隔离 | syllabus 端点 500 → AI 区「AI 课程加载失败：…」+ 重试按钮（role=alert）；旧行照常渲染。反向：旧 `/api/authoring/courses` 失败 → 旧区错误 + AI 区照常 | 一区失败拖垮整页或白屏 |
| W6 | 其他课程区·只读行 | legacy/authored 行保留既有信息（标题、id、状态文本：导入提醒 / 已发布 rev-N · 草稿 draftRevision N 等） | **任何行内操作链接**：「编辑地图」「发布记录」（v2 BLOCKER 2 核心） |
| W7 | 旧路由仅直接 URL 可达 | App 路由表**不删** `/author/courses/new`、`/author/courses/:courseId/map`、`/author/revisions` 三条路由（以既有 wizard/map-editor/revisions 页面测试原样通过为回归证明；本任务不改这些页面文件） | 为通过扫描或顺手重构而改动冻结页面 |
| W8 | a11y 基线（延续，不宣称合规） | AI 区加载中 `role=status`、错误 `role=alert`；两区 `h2` 标题层级；行内链接可读文本 | ——（键盘/读屏专项后续） |

## 2. 低保真原型（布局 + 断点标注）

### 桌面 ≥768px

```text
┌ app-shell ────────────────────────────────────────────────┐
│ header  Learning Studio                    [学习] [制作]   │
│ ┌ side-nav ─┐ ┌ main · /author/courses ──────────────────┐ │
│ │ 学习       │ │ <h1> 课程库                              │ │
│ │  课程      │ │ <p class=page-meta> 用自然语言让 AI 生成… │ │
│ │ 制作       │ │ <p> [用 AI 创建大纲]（主 CTA）            │ │
│ │  课程库    │ │                                          │ │
│ │  用 AI 创建│ │ <h2> AI 课程                             │ │
│ │    大纲    │ │   三态之一：                              │ │
│ │            │ │   · 加载（role=status）                  │ │
│ │ （仅此两项； │ │   · 错误（role=alert + 重试）            │ │
│ │  无发布记录/ │ │   · 行列表：                             │ │
│ │  内部诊断/  │ │     ┌ li.course-card-link 卡片 ───────┐  │ │
│ │  占位span） │ │     │ 标题        courseId           │  │ │
│ │            │ │     │ 草稿 · draftRevision 2          │  │ │
│ │            │ │     │ 打开大纲 → /author/syllabus/:id  │  │ │
│ │            │ │     └─────────────────────────────────┘  │ │
│ │            │ │ <h2> 其他课程（旧课程与既有制作课程）      │ │
│ │            │ │   只读行：标题 / id / 状态文本（无操作链接）│ │
│ └────────────┘ └──────────────────────────────────────────┘ │
└────────────────────────────────────────────────────────────┘
```

### 移动端 ≤560px

```text
┌ app（单列；侧栏在 ≤767.98 隐藏——既有规则）────┐
│ h1 课程库 / 主 CTA 全宽行                       │
│ h2 AI 课程：卡片纵向堆叠（.course-list 网格）    │
│ h2 其他课程：卡片纵向堆叠（只读，无操作链接）    │
└─────────────────────────────────────────────────┘
```

### 样式要点（v2 修订：评审指出 `.author-course-*` 在 styles.css 中不存在）

- 既有 CSS 实际卡片体系是 `.course-list`（grid、gap 12px、无列表样式）+ `.course-card-link`（panel 背景/边框/圆角/hover/focus-visible，移动端 ≤767.98 已有 gap 10px + padding 14px 规则）；组件里引用的 `.author-course-list/.author-course-row/...` 是**无定义类名**（历史遗留）。
- **修订（采用评审方案 1）**：库页两区行统一改用 `.course-list`（`ul`）+ `.course-card-link`（`a`/`li` 内卡片容器）；卡片内部结构用既有 `.course-title/.course-meta` + 新增两个**本页专用**小类 `.library-row-actions`（操作链接行）与 `.library-section`（仅 h2 间距，若需要），全部纳入本任务提交，styles.css 加入实现文件范围（新增 ≤10 行，纯附加不改既有规则）。
- 断点 1280 / 768–1279 / 560–767 / ≤560 仍由既有规则覆盖（侧栏隐藏、卡片间距/内边距收缩）；不新增媒体查询。

## 3. 实现步骤（TDD，单任务提交）

1. **改测试**：`App.test.tsx` 两处编辑——① `createFetchMock` 追加 `/api/authoring/syllabus/courses` 分支（返回空 `{courses: []}`）；② 「switches to the 制作 workspace」用例的「新建课程」断言块整体替换为 W1/W2/W4 断言（**`.side-nav` 内**恰两个制作链接且 href 正确、空态文案、新建课程/新建课程向导/发布记录/内部诊断全部不存在）。`authoring-library.test.tsx` **整体替换**为 W3–W6+W8（AI 行/空态/错误隔离/旧行只读、无操作链接；「激活于」用稳定正则断言，不锁完整本地时间串）→ 运行确认失败；
2. **改实现**：`AuthoringCoursesPage.tsx` 整体替换（双 client 双区、三态隔离、旧行只读、卡片类名改 `.course-list`/`.course-card-link`）；`App.tsx` 侧栏「制作」组替换为两项（路由表**不动**）；`styles.css` 追加 `.library-row-actions`（必要则 `.library-section`），纯附加不改既有规则；
3. **不动**：`CreateCourseWizardPage` / `CourseMapEditorPage` / `AuthorRevisionsPage` 页面文件与其既有测试（W7 回归证明）；
4. 验证：`tests/web` 全绿 → `pnpm typecheck` **exit=0**（直查退出码）→ 全量 vitest exit=0；
5. 单任务提交（页面/侧栏/样式/两测试文件）→ **UI 暂停点 #C**：截图归档 `docs/superpowers/ui-reviews/pause-c/`（desktop 库页含 AI 行 + mobile 390px 库页——沿用 IHDR 像素校验流程，viewport-only）→ 等待复审后进入 S-14 验收。

---

边界重申：旧路由仅直接 URL 可达（不设开发开关/内部模式入口，YAGNI）；向导内部「创建完成 → 地图编辑器」跳转不受影响（内部流程）；不宣称完整无障碍合规。

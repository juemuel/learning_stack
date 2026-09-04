# S-12 课程大纲页 · 激活与路线页 + NL 成功跳转 —— 设计三件套

状态：**待确认**（确认后才写码）
前置：S-11 已落地（`5bfd5028`，草稿审阅形态）。
范围：v2 计划 Task S-12——升级 S-11 页面为完整形态：草稿态新增**激活大纲**；已激活态升级为**完整路线页**（禁用的「开始 {id}」起点 + fork 微调入口）；NL 创建页成功后**跳转**到本页。整体替换 S-11 的页面与测试文件（S-11 用例全部保留并扩展）。

---

## 1. 用例清单（含反例）

数据源：`GET overview`、`PUT 微调`（同 S-11）、新增 `POST /api/authoring/courses/:courseId/syllabus/activate`（带 Idempotency-Key）。

### S-11 回归用例（保留，共 8 条）

U1–U8 原样保留（草稿渲染 / 微调 happy / key 绑定 / DRAFT_STALE / AI_UNAVAILABLE / 已激活形态 / 锁定 / 加载失败）；U6 的断言升级为下方 V 系用例。

### 新增用例（V1–V8）

| # | 用例 | 断言要点 | 反例（不得出现） |
|---|---|---|---|
| V1 | 草稿态出现「激活大纲」按钮 | 主按钮「激活大纲」（busy→激活中…）；说明文案「激活后成为课程的修订 #N」；微调成功后仍可激活 | 已激活/锁定态出现该按钮 |
| V2 | 激活 happy path | 点击 → POST activate 携带 `Idempotency-Key` 头 + body `{expectedCurrentSyllabusRevisionId: overview.expectedCurrentSyllabusRevisionId, expectedDraftRevision: draft.draftRevision}`（首激活为 null）→ 转为已激活路线页：h2「课程大纲（已激活）」、`修订 #N`、`由 {baseSyllabusRevisionId} 微调而来`（fork 时）、「开始 v1/v2」均为 **disabled** + title 提示「版本生成将在后续切片接入」；「激活大纲」消失 | body 令牌取错（取成 current.syllabusRevisionId 而非 overview 顶层字段）；已激活页出现可点击的开始按钮（S-B 才接） |
| V3 | 激活幂等 key 绑定 | 激活 key 绑定「激活意图签名」`expectedCurrent|draftRevision`；网络失败重试复用同 key；令牌/修订变化换新 key | 重试换 key（会造成服务端 IDEMPOTENCY_KEY_REUSED 假冲突） |
| V4 | SYLLABUS_CHANGED | 另一窗口先激活 → 409 → 文案「大纲已在其他窗口变更，已刷新为最新状态」+ 自动重载为已激活态 | 停留草稿态允许再次提交 |
| V5 | 已激活（无快照）fork 微调 | 「尚未生成任何版本快照——仍可微调并重新激活」说明 + 「微调当前大纲」按钮 → 展开表单 → `expectedDraftRevision=0` 提交 → 回到草稿审阅态（描述含反馈、`基于已激活大纲的工作副本；激活后发布为修订 #N+1`） | fork 表单用 `draft.draftRevision`（应为 0）；锁定态出现 fork 入口 |
| V6 | NL 创建页成功跳转 | NL 页生成 201 → `navigate(/author/syllabus/:courseId)`；成功后 NL 表单页不可见；失败路径（网络/409/503）不跳转、行为与 S-10 一致 | 跳转到不存在的占位路由；失败时也跳转 |
| V7 | 锁定态（已激活+快照） | 状态「已锁定」+ 锁定说明；「开始 {id}」可见但 disabled；fork/激活/保存微调全部隐藏 | 锁定态出现任何修改入口 |
| V8 | a11y 基线（延续 U9，不宣称合规） | 新增按钮均有可读文本（激活中…/开始 v1）；禁用按钮保留 disabled 语义；错误面板 role=alert 沿用 | ——（键盘/读屏专项后续） |

## 2. 低保真原型（布局 + 断点标注）

布局骨架、`.syllabus-course` 作用域、700px 内容列、纵向 label + 全宽 textarea 均沿用 S-11（不新增断点）。以下仅画**变化区域**：

### 草稿审阅态（新增激活区，位于微调表单之后）

```text
│ <form> 微调反馈 … [保存微调]           │  ← S-11 原样
│ <p>                                    │
│   [激活大纲 primary]（busy→激活中…）     │
│ </p>                                   │
│ <p class=muted> 激活后成为课程的修订 #N， │
│   并向学习端发布这份大纲与学习路线。</p>   │
```

### 已激活路线页（替换 S-11 最小形态）

```text
│ <h2> 课程大纲（已激活）                          │
│ <p class=page-meta> 修订 #1 · 激活于 2026/9/2 3:00 │
│ <p class=muted>（fork 时）由 syl-xxx 微调而来     │
│ <p> {description}                               │
│ <h3> 课程规范 …（同 S-11）                       │
│ <h3> 学习路线                                    │
│   蓝图卡 ×N：… 同 S-11，但每张卡底部新增：        │
│   [开始 {v1} primary disabled title="版本生成将在 │
│    后续切片接入"]                                │
│ ── 仅 !locked 时 ──                              │
│ <p class=muted> 尚未生成任何版本快照——仍可对这份  │
│   已激活大纲微调并重新激活，升级为新修订。</p>     │
│ [微调当前大纲 secondary] → 展开表单：             │
│   <label> 微调反馈（从当前激活大纲派生新的工作副本）│
│   <textarea rows=3>  [保存微调] [取消]            │
```

### NL 创建页（成功处理变化）

```text
生成成功（201）──► navigate(`/author/syllabus/${courseId}`)
失败（网络/409/503）──► 留在表单页：错误面板 + 重试（S-10 行为不变，删除页内完成摘要与「再创建一门」）
```

### 断点

无新断点：1280 / 768–1279 / 560–767 / ≤560 全部沿用 S-11 的 `.syllabus-course` 规则；激活按钮行与 fork 表单自动吃同一 700px 列与移动端堆叠。

## 3. 实现步骤（TDD，单任务提交，S-11→S-12 为整体替换）

1. **整体替换** `tests/web/syllabus-course-page.test.tsx`：**保留 U1–U9 全部回归**（含 U9 无障碍基线：`role=alert/status`、label 关联、标题层级——U1 中「无激活入口」的反例断言按 V1 升级为正向断言；U6 最小形态断言并入 V2/V5/V7）+ 新增 V1–V8；V8 只补**新增**按钮的无障碍断言，不替代 U9；NL 测试整体替换 `nl-syllabus-create.test.tsx`（成功断言改为跳转到占位审阅页 `<SyllabusProbe/>`，失败路径原样保留 4 例）→ 运行确认新用例失败；
2. **整体替换** `src/web/pages/SyllabusCoursePage.tsx`：新增 `submitActivate`（key 绑定激活意图签名，沿用 ref 防闭包旧值——S-11 U5 教训）；`BlueprintList` 增 `showStart` 渲染禁用「开始 {id}」；已激活分支升级（修订号/溯源/起点按钮/`!locked` 时 fork 表单 `expectedDraftRevision=0`）；busy 状态扩为 `"tune" | "activate"`；
3. **整体替换** `src/web/pages/NlSyllabusCreatePage.tsx`：成功 → `useNavigate` 跳转，删除完成摘要分支；
4. `App.tsx` 无需改动（路由 S-11 已加）；
5. 验证：`tests/web` 全绿 → `pnpm typecheck` **exit=0**（直查退出码）→ 全量 vitest exit=0；
6. 单任务提交（页面 ×2 / 测试 ×2）→ **UI 暂停点 #B** 报告（含桌面/390 截图归档，方法同 pause-A：`OUTLINE_GENERATOR=fake` + 4321 端口 + 临时 runtimeRoot）→ 等待复审后进入 S-13。

---

边界重申：不接 S-B 版本生成（「开始」恒禁用）；不动导航（S-13）；`expectedCurrentSyllabusRevisionId` 一律取 overview 顶层字段。

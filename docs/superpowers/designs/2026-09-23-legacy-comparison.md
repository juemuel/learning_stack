# Legacy HTML 与新系统学习体验对比（S-F 设计前置调研）

日期：2026-09-23  
状态：**调研归档**——作为 S-F「学科布局与验收」设计包的证据输入；本文不构成裁定，
任何改动仍需按 ARCHITECTURE.md §8 纪律走 dated spec。

对比对象：

- **legacy**：`data/cfa/level-1/docs/`（progress.html / v1_learn.html / v1_learn.md，
  15 Step 考试课形态）、`data/languages/japanese/jlpt-n5/docs/v1_learn.html`（语言课卡片形态）。
- **新系统**：`apps/learning-studio/src/web/pages/VersionLearningPage.tsx` +
  `CourseDetailPage.tsx`、`src/web/styles.css`、
  `src/modules/generation/oneshot-version-generator.ts`（SYSTEM_PROMPT）。

## 结论

四轴差距（路线图清晰度 / 文案生动性 / 教学实践性 / 块布局美观度）全部成立，且可精确
归因到三层：**渲染层**（纯 CSS / 组件，不动契约）、**schema 层**（块类型缺字段）、
**提示词层**（风格引导缺失）。三层审批门槛与风险不同，决定 S-F 的任务排序。

## 逐轴证据

### ① 版本路线图（legacy progress.html vs CourseDetailPage）

Legacy 是完整"课程仪表盘"：4 张统计卡（已完成 / 总数 / 当前版本 / 总进度%）+ 进度条 +
**卡片栅格路线图**（每版一卡：状态三色语义 Completed/Teaching/Risk + 一句话钩子 +
考试权重 meta + 学习记录 / 总结链接）。

现状：一行文字摘要（"共 N 个版本 · 已完成 X 个"）+ 纵向列表行 + 状态徽章。
**关键细节：每版一句话介绍 API 已有**（blueprint.introduction），页面未使用——
纯渲染层可补齐大半差距。

### ② 多 Activity 路线（legacy「15 个学习小步」vs 左侧轨道）

Legacy 用**预览卡栅格**一次摊开全部 Step（"Step N + 标题 + 一句话"），是可扫读的
"地图"。新轨道（2026-09-22 切片 Task 1 落地）是 216px 窄列、只有标题、三态可点——
是"导航"不是"地图"。差距方向：轨道项加一句话 purpose，或页首加全步预览栅格。

### ③ Activity 内 ContentBlock 布局（差距最直观）

Legacy JLPT 页：双栏（正文 1.4fr + 侧栏 0.8fr 放小练习 / 情景对话 / 复盘）、渐变 hero、
带阴影圆角卡片、**假名瓷砖栅格**（28px 大字 + 罗马音，5 列、移动端 2 列）、语法卡
标签化字段（接续 / 中文含义 / 使用场景 / 例句表 / 易错点绿 note）、任务卡橙色高亮。

现状：`ContentBlockView` 是裸语义 HTML（h3/p/dl/table/pre），styles.css 对学习页的全部
排版只有 760px 限宽。**最典型的浪费：`kana-grid` 数据齐全却渲染成平铺 `<dl>`**——
legacy 瓷砖效果纯 CSS 可复刻，零 schema 改动。

### ④ 文案生动性与教学实践性（根因在提示词）

Legacy CFA 每步教学微序列：**故事开场**（"研究员小林准备发布研究报告…"）→ 框架表 →
**口诀式公式**（"公平对待 ≠ 所有人完全相同"）→ 判断表（是否合规 / 理由）→ 练习 →
学员回答 → 教练逐句反馈（"判断正确。考试表达上更稳的说法是…"）。

新系统 SYSTEM_PROMPT 几乎全是结构契约与自检规则（JSON 形状 / 板块覆盖 / id 规则），
风格指导仅一句"全部内容使用学习者的语言风格"——没有故事开场、口诀化、判断表、
教练语气的引导。锚点题（Task 2）已补"边讲边练"骨架；教练式反馈 =
Task 3（AI 增强判定）；开场生动性与口诀化只能由提示词层解决。

### ⑤ ContentBlock 类型缺口（schema 层）

| Legacy 形态 | 现有类型 | 缺口 |
|---|---|---|
| 词汇表带"放进句子"语境列 | vocabulary-grid | 只有 term/reading/meaning，**无例句列** |
| 语法卡（接续 / 场景 / 易错点） | grammar-pattern | 无结构化的接续 / 使用场景 / 易错点字段 |
| 情景对话带中文对照列 | dialogue-table | **无译文列**，语言课几乎不可用 |
| 易错点 / 任务双色提示卡 | callout | 仅 info/warning/tip 三态纯文本 |
| Day 1/3/7 复习建议 | 无 | **不建议做成块类型**（见下） |

## 三层归因与落点

| 层 | 内容 | 审批门槛 | 风险 |
|---|---|---|---|
| 渲染层 | 卡片系统、瓷砖栅格、双栏、仪表盘、预览地图、响应式 / 无障碍 | 无契约改动，S-F 任务主体 | 低 |
| Schema 层 | 上表前三行扩字段（可选、旧快照兼容） | dated spec（注册表扩展，09-03 §10 允许） | 中 |
| 提示词层 | 教学微序列引导（故事 / 口诀 / 判断表 / 教练语气） | 同步 `oneshot-prompt-contract.test.ts` + **强制真实 provider 验收**（2026-09-15 教训：提示词漂移 Fake 测不出） | 高 |

建议任务排序 = 风险升序（渲染 → schema → 提示词）。

## 附带裁定建议

- 「Day 1/3/7 复习建议」**不做成块类型**：S-D 调度器（1/3/7/14 天阶梯）已是自动化
  等价物，复习会话结束页已展示每题 nextReviewAt——UI 呈现即可，不引入冗余内容形态。

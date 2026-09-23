# Activity 教学页与教练式反馈设计规范

日期：2026-09-22  
状态：**已批准，实施中**（2026-09-22 批准进入实施；Task 0–2 完成、暂停点①已关闭，Task 3/4 待执行——进度见 [progress](../progress/2026-09-22-activity-teaching-page-progress.md)，排期见 [ROADMAP](../ROADMAP.md) 阶段 1）  
评审修订（2026-09-22）：§6.2 补「锁内重读重验」硬要求；§13.5/§13.6 附评审倾向。  
范围：`VersionLearningPage` 学习播放层（Activity 轨道 / 单 Activity 退化 / 锚点题就地渲染）、
主线 short-answer 的 AI 增强判定（aiEnhanceFeedback 落地）、快照 schema 一处可选放宽  
内容层级口径：以 [apps/learning-studio/ARCHITECTURE.md](../../../apps/learning-studio/ARCHITECTURE.md) 为准（本文不改变层级）

## 1. 背景

结构厘清（2026-09-22，已归档进 ARCHITECTURE.md）确认：旧系统「Step」映射为 Activity、
「卡片」是 ContentBlock、不加新层级。但对照旧 CFA v1 学习页（`data/cfa/level-1/docs/v1_learn.md`，
15 个 Step，每个 Step 内含 引入→讲解→练习→检查点→教练反馈 的教学微序列），当前
`VersionLearningPage` 的播放层存在三处实现差距与一处形态缺口：

1. **锚点题被无视**：`placement.anchorBlockId` 在 schema、生成器提示词与质量门中齐备
   （09-02 §6.3 after-block 设计），但 UI 把所有题渲染在 Activity 末尾——"讲完概念当场检查"
   的节奏丢失。
2. **没有 Activity 轨道**：旧学习页有「15 个学习小步」卡片栏 + 左栏 step 导航；新页面只显示
   当前与已完成活动，无全局路径感。
3. **自由文本判定退化为精确匹配**：旧检查点是自由作答 + 教练逐句点评；新 short-answer 只做
   `accepted.values` 精确匹配（`question-judging.ts`），口语化正确答案会被判错，
   `aiEnhanceFeedback` 字段停留在 schema（`version-generator.ts` 硬编码 false，无实现）。
4. **单 Activity 版本体验未退化**：小课程/导学版本（整版一段）仍显示"进度 1/1 个活动"等噪音。
5. **（可选）纯阅读小课程被 schema 阻断**：`questions: min(1)` 强制每个快照至少一题。

## 2. 目标

1. 多 Activity 版本：学习页呈现 Activity 轨道（已完成 / 当前 / 未解锁三态），对齐旧系统
   「学习小步」导航心智。
2. 锚点题在其锚定的 ContentBlock 之后就地渲染；activity-end 题保持末尾。
3. 单 Activity 版本：隐藏轨道与进度计数，直接呈现内容块，达成后直接完成版本。
4. `aiEnhanceFeedback=true` 的 short-answer：rule 判错时由 AI 做语义判定并生成教练式反馈，
   复现旧「学员检查点回答 → 教练反馈」循环；AI 不可用时降级为 rule 结果，不阻断提交。
5. （可选，单独裁定）`questionSetSchema.questions` 放宽为 `min(0)`，支持纯阅读小课程。

## 3. 非目标

- 不新增内容层级（不做 version→step→activity 三层；section 不实体化）。
- 不做块级渐进披露/逐段确认（09-02 §6.4 已裁定反对）。
- 不改 LearningSession 协议、快照目录布局、复习轨（S-D）判定链路——复习会话的 AI 判定
  留待后续切片。
- 不做旧课程内容自动迁移（legacy 维持只读 + grounding）。
- 不在服务端引入学科分支或学科词表。

## 4. 任务 A：Activity 轨道与单 Activity 退化（纯前端）

### 4.1 轨道（多 Activity 时）

- 数据源：`learningView.activities` + `session.activityProgress`（已加载，**无 API 改动**）。
- 三态：`completed ✓`（可点，滚动定位）/ `当前`（高亮）/ `未解锁`（显示标题、置灰、不可点；
  顺序解锁语义与版本级解锁一致）。
- 顶部进度 `X/N`。
- 布局：桌面左侧栏（对齐旧两栏模板：左 steps / 右内容），移动端顶部折叠列表；
  样式沿用 `.version-learning` 作用域前缀。

### 4.2 单 Activity 退化

`activities.length === 1` 时：轨道隐藏、`X/N` 计数隐藏，页面 = 该 Activity 的块序列 + 题目；
completionRule 达成后直接出「完成本版本」。不做任何特殊分支逻辑，仅展示层条件渲染。

## 5. 任务 B：锚点题就地渲染（纯前端）

- 渲染规则：`placement` 为 `{ anchorBlockId }` 的 binding 渲染在对应 ContentBlock **之后**；
  `activity-end` 的 binding 渲染在全部块之后（现状位置）。同一锚多题按 `order` 排序。
- 作用范围：当前活动完整渲染锚点题；已完成活动维持现状（只显示内容块 + "✓ 已完成"，
  不重渲染题目——已完成活动的锚点题回看形态见 §13 裁定）。
- 生效场景：新快照的锚点题立即生效；存量快照（多为 activity-end）渲染结果与现状一致。

## 6. 任务 C：aiEnhanceFeedback 落地（后端）

### 6.1 触发条件（全部满足才外呼 AI）

1. `question.type === "short-answer"` 且 `question.aiEnhanceFeedback === true`；
2. rule 判定结果为 `incorrect`（**rule 判 correct 的短路径永不外呼**——AI 不能把 rule 正确
   降级为错误）；
3. 会话模式为 `mainline`（复习轨不接）。

### 6.2 判定流程（锁外判定，锁内落盘）

```text
submitAttempt(answer)
  ├─ 读快照与定位 binding（只读，不持锁）
  ├─ rule = judgeAnswer(question, answer)
  ├─ rule === "correct" ──────────────→ 直接进入落盘段（无 AI 调用）
  ├─ rule === "incorrect" 且 §6.1 全满足：
  │    AI 判定（课程锁外，复用 AIGateway.complete + extractJson）：
  │      输入：题目 prompt、accepted.values、知识意图、学员原文
  │      输出：{ "verdict": "correct"|"incorrect", "feedback": string }
  │      解析失败/网络失败/超时 → 最多重试 1 次；再失败 → 降级（verdict=rule 结果）
  └─ 落盘段（课程锁内）：append attempt（result = 最终 verdict）+ 推进进度 + 保存会话
```

- **AI 判定在 `CourseLock` 之外**：现状 `submitAttempt` 全程持锁，AI 秒级延迟不能进锁；
  判定产物（verdict/feedback）计算完成后短暂持锁落盘，append 仍原子。
- **落盘段锁内重读重验（硬要求）**：锁外读到的 session/binding 副本在 AI 延迟期间可能已
  过期（会话被完成、并发提交推进了进度）。落盘段必须在课程锁内**重新加载会话**并重验
  开放状态（`requireOpen`）与 binding 可定位，append 到重读后的会话对象上——不得沿用
  锁外副本。
- AI 可将 rule 的 incorrect 升级为 correct（语义等价即算对，复现旧教练判定）；
  attempt 以最终 verdict 参与 `required-questions-correct` 推进。
- 反馈文案：教练式逐句点评（指出对的部分、纠正错的部分、给标准表述），≤2000 字，
  语气沿用 `teachingNorms.languageStyle` 由提示词携带课程语言风格。

### 6.3 数据与响应

- `LearningAttemptRecord` 增加可选字段 `judgedBy: "rule" | "ai"`（旧记录无字段 = rule；
  读取兼容，不改写磁盘）。答案原文与 AI 反馈**均不落盘**（与现行 rule 反馈一致：响应返回、
  不持久）。（`shared/version-contracts.ts` 里的 `attemptSchema` 是复习轨预留且当前无使用方，
  不同步改动。）
- `AttemptOutcome` 响应增加可选 `judgedBy`，前端在反馈区标注判定来源。
- 隐私边界：学员自由文本仅发送给已配置的 AI provider（与大纲/版本生成同一通道、同一 SSRF
  守卫），不进事件日志、不进 job store。

### 6.4 降级语义

AI 通道任何失败（网络/解析/超时）→ verdict 取 rule 结果（incorrect）、feedback 用
`question.feedback.incorrect`、`judgedBy: "rule"`；提交本身永不因 AI 失败而报错。
服务端日志记录降级原因（不进用户文案）。

## 7. 任务 D（可选）：`questions: min(0)` 纯阅读小课程

- 改动点：`questionSetSchema.questions` 放宽为 `min(0)`；OneShot 提示词允许契约声明无评估时
  输出空 questions；`FakeVersionGenerator` 增加零题夹具；质量门 `question-count` 指标已按
  「未声明不设限」处理，无需改。
- 连带影响：零题快照的版本完成后无复习项（`reviewOpen=false` 路径已存在）；Activity 必须
  全部 `content-read`（含 required binding 的自洽规则天然禁止零题+required 组合）。
- **默认不做**：是否纳入本切片由 Plan 阶段单独裁定（见 §13）。

## 8. 错误与边界

| 情形 | 行为 |
|---|---|
| AI provider 未配置 | §6.1 触发路径直接走降级（rule 结果），无报错 |
| AI 返回非法 JSON / verdict 越界 | 重试 1 次；再失败降级 |
| 学员答案为空串 | rule 判 incorrect；是否仍外呼 AI 由提示词层拒绝（空输入不判定） |
| 并发重复提交同一 binding | 各自判定、锁内串行 append（现状语义不变） |
| 旧快照（无锚点题、无 aiEnhance 字段） | 渲染与判定路径与现状完全一致 |
| 单 Activity + 零题（若 D 批准） | content-read 达成即完成版本 |

## 9. 兼容与迁移

- 无磁盘迁移：`judgedBy` 为可选新字段，读取端默认 rule。
- 存量快照、存量 LearningSession、复习轨（按 result 统计，不区分 judgedBy）全部不受影响。
- 生成器提示词更新（锚点题与 aiEnhanceFeedback 的使用引导）随任务 B/C 同步，属于提示词
  契约测试（`oneshot-prompt-contract.test.ts`）的既有锁定范围。

## 10. 推进方式：Design → Plan → Progress → Step

沿用 [2026-09-21 规范 §10](./2026-09-21-autonomous-course-design-design.md) 的同一套流程：

- **Design**：本文件。用户审阅批准后进入 Plan。
- **Plan**：按任务拆分（建议 A/B 一个前端任务、C 一个后端任务、D 独立任务），每任务含
  失败测试、最小实现、验证、提交边界；创建
  `docs/superpowers/progress/2026-09-22-activity-teaching-page-progress.md`。
- **Step**：一次一个 Step，先失败测试再实现；每任务独立提交并更新 Progress。
- **审阅暂停点**：① 轨道/退化 UI 完成后（视觉验收）；② aiEnhanceFeedback 判定链路完成后
  （降级与隐私边界复核）；③ 最终回归。

## 11. 验收标准

1. 多 Activity 带锚点题夹具：轨道三态正确；锚点题渲染在锚定块之后；activity-end 题在末尾。
2. 单 Activity 夹具：无轨道、无计数；内容直达；达成后直接「完成本版本」。
3. `aiEnhanceFeedback=true` 的 short-answer：语义正确但字面不匹配的答案经 AI 判 correct，
   attempt 记录 `judgedBy:"ai"`，required 推进生效；provider 不可用时降级为 rule incorrect，
   提交成功且响应标注 `judgedBy:"rule"`。
4. rule 判 correct 的提交零 AI 外呼；choice 题零 AI 外呼。
5. 旧快照回放与判定结果逐字节不变（回归测试）。
6. `pnpm test`、`pnpm typecheck`、`pnpm build` 通过。

## 12. 明确决策

- 不新增层级；轨道/退化/锚点渲染全部是 `VersionLearningPage` 展示层改动，无 API 变更。
- AI 只在「主线 short-answer + aiEnhanceFeedback + rule 判错」时外呼；rule 正确永不外呼。
- AI 判定在课程锁外、落盘在锁内；attempt 增加可选 `judgedBy`。
- 答案原文与 AI 反馈不落盘（沿用现行反馈语义）。
- AI 失败一律降级为 rule 结果，不阻断提交、不向用户暴露配置细节。
- 任务 D 默认不做，需 Plan 阶段显式批准。

## 13. Plan 阶段必须回应的裁定

1. AI 判定请求的预算与超时（建议：每题 ≤2 次请求，单次超时沿用网关配置；是否需要在
   `learning-routes` 层加请求级上限）。
2. 轨道的移动端形态（顶部折叠列表 vs 底部抽屉）。
3. 已完成 Activity 的锚点题回看形态（仅正文 vs 正文+题+结果）。
4. `judgedBy` 是否进入复习轨掌握度统计口径（建议：不进，保持 result 单口径）。
5. 任务 D 是否纳入本切片；若纳入，`SYSTEM_PROMPT` 零题引导的提示词契约测试同步更新。
   （评审倾向 2026-09-22：**本切片不做 D，延后**。理由：A/B/C 已是完整可验收切片，C 自带
   AI 风险与审阅暂停点；D 触及生成侧提示词契约——2026-09-15 真实验收经验表明这类改动
   正是真实 provider 漂移高发区，并入会加重本已必要的真实验收负担；且当前无实际纯阅读
   课程需求，D 与 A/B/C 零依赖、延后无成本，建议登记 backlog 或并入 S-F。）
6. AI 反馈提示词中的语言风格来源（快照无 teachingNorms——建议由生成时把 languageStyle
   写入 manifest 或题目级提示词模板，Plan 需定落点）。
   （评审倾向 2026-09-22：**manifest.metadata 可选字段 `languageStyle`，生成时写入**，
   与 `contractRevisionId` 同款先例（可选、生成时捕获、存量快照读取兼容）；运行时缺省
   回退「简体中文」，同时提示词始终附题目自带 feedback.correct/incorrect 作为语气参照。
   不做运行时读大纲 teachingNorms——破坏快照自包含，且可能读到新修订的口径与快照不一致。）

# Review Track（S-D）设计规范：复习分轨

日期：2026-09-15（修订 2，2026-09-15：纳入收口评审意见——标记先行 + 启动恢复、锁纪律、结果映射、三项裁定）
状态：**实现完成**（修订 2 已批准；2026-09-21 按 plans/2026-09-15-review-track-plan.md 全部落地，含执行前计划校对 452ae2f2 与任务提交 49375dce…d51ca11d；验收 tests/acceptance/slice-sd.test.ts 全绿，真实 provider 复习场景为可选 manual 用例）
前置规范：[2026-09-03-learning-studio-ai-first-version-runtime-design.md](./2026-09-03-learning-studio-ai-first-version-runtime-design.md)（本规范细化其 §8.4/§8.5，不改变其任何裁定）
实施计划：[2026-09-15-review-track-plan.md](../plans/2026-09-15-review-track-plan.md)

## 1. 背景与目标

MVP 基线（S-A + S-B + 学习播放核心）已完成主线闭环：生成 → 学习 → 完成解锁。规范 §8.2 第 3 步
「依据学习表现创建独立复习任务」与 §8.4/§8.5 的复习分轨尚无实现——这是用户学习闭环的缺口：
学过的内容没有巩固路径，错题消失在会话记录里。

S-D 交付：**复习任务生成 → 复习 API → 错题/闭卷回忆 UI → mastered/needs-review → 调度**，
与主线完全解耦（复习不阻塞主线，主线推进不等待复习）。

## 2. 范围内 / 范围外

**范围内**：

- ReviewItem / ReviewSession 数据模型与文件存储（延续文件存储裁定，SQLite 仍延后）。
- Version 完成时依据学习表现创建复习任务（错题 + `reviewable` 题）。
- 复习 API：队列查询、开始复习会话、复习作答（服务端判题）、掌握态更新。
- 错题本与闭卷回忆 UI；`mastered` / `needs-review` 聚合展示。
- 简单确定性调度（间隔阶梯），无自适应算法。
- 复习项创建的 **rebuild 标记 + 启动恢复补齐**（§4.1）：一次写盘失败不得永久丢失复习任务。

**范围外**：

- AI 生成新复习题（MVP 只复用来源快照原题，规范 §8.4）。
- 知识点级调度（知识点仅作标签；调度对象是题目）。
- SQLite、跨课程复习池、通知/提醒推送。
- mock 模式（`mode: "mock"` 仅在 Attempt 枚举中保留，不实现入口）。

## 3. 数据模型

### 3.1 ReviewItem（复习项，题目的复习生命周期）

```ts
interface ReviewItem {
  itemId: string;                 // review-itm-<16hex>
  courseId: string;
  questionId: string;             // 复习主对象 = 题目（规范 §8.4）
  sourceSnapshotId: string;       // 题目所在快照（复习题唯一来源）
  sourceBlueprintId: string;      // Version 聚合展示用
  sourceActivityId: string | null;
  originBindingId: string | null; // 生成该复习项的原始绑定
  knowledgePointIds: string[];    // 仅作标签，不驱动调度
  origin: "wrong-answer" | "reviewable";   // 创建来源
  status: "pending" | "mastered" | "needs-review";
  passStreak: number;             // 连续判对次数（间隔阶梯输入）
  lastResult: "pass" | "gap-found" | null;
  nextReviewAt: string;           // 下次可复习时间（ISO；初始 = 创建时刻）
  createdAt: string;
  updatedAt: string;
}
```

掌握态（规范 §8.1 的题目级派生）：`unassessed`（无 ReviewItem）→ `reviewing`（pending）→
`mastered` / `needs-review`。`mastered` 后再次答错 → 回落 `needs-review`（`passStreak` 清零）。

### 3.2 ReviewSession（复习行为记录）

```ts
interface ReviewSessionRecord {
  reviewSessionId: string;        // review-ses-<16hex>
  courseId: string;
  items: Array<{                  // 本次会话复习的快照（创建时固定）
    itemId: string;
    questionId: string;
    sourceSnapshotId: string;
    answered: boolean;
    result: "pass" | "gap-found" | null;
  }>;
  mode: "review" | "wrong-answer";        // 队列来源：到期复习 / 错题本重练
  key: string;                    // 创建幂等键（同键重放返回原会话）
  requestHash: string;
  startedAt: string;
  endedAt: string | null;         // 全部 items answered 时服务端闭合
}
```

- 单次会话有界：至多 20 个 items（到期时间升序取）；不足一个则拒绝创建（404 REVIEW_QUEUE_EMPTY）。
- 复习 attempt（§8.5）：`mode` 取会话的 `mode`，记录 `reviewSessionId` / `reviewItemId`，
  并保留 `originBindingId` 语义（题目复用不混淆 Activity 完成度）。

### 3.3 存储（对齐规范 §14 文件布局风格）

```text
.learning-studio/review/
├── <courseId>/
│   ├── items/<itemId>.json        # 每复习项一个文件，原子写（同 LearningStore 模式）
│   └── sessions/<reviewSessionId>.json
└── rebuild/<courseId>/
    └── <snapshotId>.json          # 补齐标记（§4.1；意图先行，恢复成功后删除）
```

课程级队列 = 扫描 `items/` 全量（MVP 规模下无索引文件；若未来量大再引入聚合索引）。

标记内容：`{ courseId, snapshotId, syllabusRevisionId, blueprintId, requestedAt }`。
其存在本身就是「该快照的复习项集合可能不完整」的证据——恢复器据此补齐。

## 4. 复习任务生成（Version 完成钩子：标记先行，锁内创建）

**锁语义（硬约束）**：`CourseLock` 是非重入 mutex（promise-tail 实现，嵌套 `withLock(courseId)`
必然死锁）。`LearningService.completeVersion` 已在课程锁内执行；钩子 `createReviewItemsFromSession`
必须是**锁内普通方法，内部不得再调用 `withLock`**。独立的复习端点（队列/会话/作答）在
completeVersion 之外运行，由 `ReviewService` 各自自带 `withLock`——两类入口不得混用同一约束。

执行顺序（意图先行，对齐 events.jsonl 的 started→terminal 模式）：

1. **先落盘 rebuild 标记**（`review/rebuild/<courseId>/<snapshotId>.json`，原子写）——
   从这一刻起「该快照复习项可能不完整」成为持久事实，无论后续成败都可恢复；
2. 读取该会话全部 attempts，按 §4.0 映射推导应创建的 ReviewItem 集合：
   - `result === "incorrect"` 的题目 → `origin: "wrong-answer"`；
   - 快照内其余 `reviewable === true` 且尚无 ReviewItem 的题目 → `origin: "reviewable"`；
3. 按 `(courseId, sourceSnapshotId, questionId)` 自然键去重写入（同题已有 ReviewItem → 跳过；
   complete-version 幂等重放零新增）；
4. 新建项统一 `status: "pending"`、`passStreak: 0`、`nextReviewAt = 完成时刻`；
5. **全部项持久化成功后删除标记**；任一项失败则保留标记 + 服务端日志。主线完成
   **不回滚**（主线是主事务；缺失项由 §4.1 启动恢复补齐）。

### 4.0 主线 attempt → ReviewItem 的结果映射

`LearningAttemptRecord.result` 是四值枚举，创建期映射如下：

| 主线 result | origin | 新建项 lastResult / passStreak | 说明 |
|---|---|---|---|
| `incorrect` | `wrong-answer` | `"gap-found"` / 0 | 唯一进入错题本的来源 |
| `correct` | `reviewable`（仅 reviewable 题） | `null` / 0 | 主线判对不预支复习通过 |
| `self-checked` / `recalled` | `reviewable`（仅 reviewable 题） | `null` / 0 | 主线记录未保留自评细分值，MVP 不做二次解读 |

复习提交期（ReviewSession 作答）由 `judgeAnswer` 的四值映射为 pass/gap-found：
`correct → pass`；`incorrect → gap-found`；`self-checked → 按提交的自评值`；
`recalled → pass`（自报回忆成功，MVP 无失败通道）。

### 4.1 启动恢复（rebuild 补齐）

`app.ts` 装配序列在 generation 恢复之后追加 review 恢复。对每个 rebuild 标记：

1. 定位该 `(courseId, snapshotId)` 的**已结束** LearningSession（sessions 目录扫描），
   读其 attempts 与快照 `content.json + questions.json`，按 §4 步骤 2 的同一映射重算
   期望项集合；
2. 幂等补齐缺失项（自然键去重——补齐与实时创建共用同一批处理函数）；
3. 集合完整后删除标记；找不到对应会话或快照不可读 → **保留标记**（fail-closed，
   与 generation recovery-required 同款：不自动销毁证据，日志告警交人工裁决）；
4. 标记对应的项已全部存在（重复恢复）→ 直接删标记，零写入。

恢复器与实时创建**共用同一去重键与同一写入口**，二者并发（恢复中用户又完成版本）
由课程级锁串行化（恢复器按 courseId 逐个 `withLock`）。

## 5. 调度（确定性间隔阶梯；2026-09-15 已裁定）

`nextReviewAt = 本次判题时刻 + 阶梯[passStreak]`（阶梯取值已裁定：1/3/7/14 天，
mastered 阈值已裁定：连续 3 次判对）：

| passStreak（本次通过后） | 间隔 |
|---|---|
| 1 | +1 天 |
| 2 | +3 天 |
| 3 | +7 天 |
| ≥4 | +14 天（封顶，mastered 后仍按阶梯继续） |

- 判对：`passStreak += 1`；`status`：passStreak ≥ 3 → `mastered`，否则保持 `pending`。
- 判错或 self-check `gap-found`：`passStreak = 0`；`status: "needs-review"`；`nextReviewAt = +1 天`。
- 阶梯常量集中在 `review/scheduler.ts`，测试可直接注入时钟（不依赖真实时间睡眠）。
- 「到期」定义：`nextReviewAt <= now`。错题本（`wrong-answer` 模式）不受到期约束——
  全部 `origin === "wrong-answer"` 且未 mastered 的题随时可练。

## 6. API（沿用 Idempotency-Key 与脱敏约定）

| 方法与路径 | 语义 |
|---|---|
| `GET /api/review/courses/:courseId/summary` | `{ pending, due, mastered, needsReview, wrongAnswerOpen }` 计数（按 Version 分组的掌握聚合） |
| `GET /api/review/courses/:courseId/queue` | 到期 items 列表（脱敏题目视图，同 §14.4 sanitizeQuestion） |
| `POST /api/review/sessions` | 创建会话（Idempotency-Key 必带；body: `{ courseId, mode }`）；202 语义同学习会话 |
| `GET /api/review/sessions/:reviewSessionId` | 会话视图（items + 脱敏题目；**不含正确答案**） |
| `POST /api/review/sessions/:id/items/:itemId/attempts` | 提交答案；服务端复用 `judgeAnswer` 判定并推进 ReviewItem 状态与 `nextReviewAt` |
| `GET /api/courses/:courseId/mastery` | 按 VersionBlueprint 聚合的题目掌握分布（供课程页展示）。**已裁定保留独立端点**，不并入 overview，避免 overview 契约膨胀 |

判题复用学习侧 `judgeAnswer`（single/multiple/short-answer 客观判定；self-check 按
`pass/gap-found` 自评提交，服务端采信但记录自评值）。

## 7. UI

- **课程页**（SyllabusCoursePage）：已完成版本行显示掌握摘要（`mastered x/y · 待复习 n`），
  替换现有 disabled 提示为复习入口按钮（有到期/错题时可点）。
- **复习页**（`/review/courses/:courseId`）：队列摘要 + 「开始复习」（到期）/「错题重练」两个入口。
- **复习会话页**：闭卷回忆形态——只呈现题目（无来源 Activity 正文），逐题作答、即时反馈
  （对/错与既有时相同反馈文案）；会话结束显示本次 pass/gap 汇总与下次复习时间。
- 完成弹层文案（VersionLearningPage）从「复习任务将在后续切片提供」更新为指向复习入口。

## 8. 一致性与安全约束

- 复习视图题目一律走 `sanitizeQuestion`（正确答案/accepted 不出服务端）。
- **锁纪律**：`createReviewItemsFromSession` 只能被已持锁的 completeVersion 调用，
  内部禁止 `withLock`；独立复习端点各自 `withLock`（§4 硬约束，防非重入锁死锁）。
- **标记先行**：rebuild 标记写入成功之前，不得创建任何复习项；标记删除只能发生在
  全部项持久化成功之后（§4/§4.1）。
- 复习 attempt 校验归属：item 属于该 reviewSession 且 questionId/sourceSnapshotId 一致。
- 复习不写主线进度；主线 LearningSession 的 attempts 与复习 attempts 分域存储
  （复习 attempt 存 ReviewSession 内，不追加到 LearningSession）。
- `data/` 只读不变；复习数据全部位于 `.learning-studio/review/`。
- courseId 路径参数沿用 slug 字符集拦截（路径穿越防护同款）。

## 9. 验收标准

1. 完成含错题的 Version → 错题 + reviewable 题生成 ReviewItem；同题不重复；重放不重复。
2. 到期队列只含 `nextReviewAt <= now` 的 pending/needs-review 项；错题本不受到期约束。
3. 复习会话：创建 → 逐题作答（服务端判定）→ 全部作答自动闭合；脱敏视图无正确答案泄漏。
4. 掌握状态机：连续 3 次判对 → mastered；任一次判错 → needs-review 且 passStreak 清零；
   `nextReviewAt` 按阶梯推进（时钟注入断言）。
5. 主线解耦：存在未完成复习项时，主线下一 Version 照常可生成/学习；复习不阻塞、不被阻塞。
6. **恢复**：注入「部分项写入失败」故障 → 主线完成仍成功、标记留存；重启（启动恢复）后
   缺失项幂等补齐、标记删除、无重复项；无会话/快照的孤儿标记保留且告警。
7. **锁**：createReviewItemsFromSession 源码不出现 `withLock`（静态断言）；
   completeVersion → 钩子全链回归无死锁（现有套件含该路径）。
8. 全套测试 + typecheck + build 通过；真实 provider 主链验收不受影响（默认跳过）。

## 10. 裁定记录（2026-09-15）

1. **mastered 阈值 = 连续 3 次判对；间隔阶梯 = 1/3/7/14 天封顶**（自 legacy reviewModel
   Day1/3/7 保守外推）。后续调参只改 `scheduler.ts` 常量，不改结构。
2. **复习项创建失败**：主线完成不回滚；rebuild 标记先行落盘，启动恢复按自然键幂等补齐
   （§4.1）——不允许「仅日志、无恢复」的原方案。
3. **mastery 保留独立端点** `GET /api/courses/:courseId/mastery`，不并入 overview。

无其余待评审事项；修订后版本为批准基线。

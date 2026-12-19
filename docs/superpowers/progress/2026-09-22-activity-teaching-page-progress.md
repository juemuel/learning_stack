# Activity Teaching Page Progress

计划：[2026-09-22-activity-teaching-page-plan.md](../plans/2026-09-22-activity-teaching-page-plan.md)  
设计：[2026-09-22-activity-teaching-page-design.md](../specs/2026-09-22-activity-teaching-page-design.md)  
状态：`done`（Task 0–4 done；暂停点①②③均已关闭——③ 真实 provider 收口验收 2026-12-20 执行，
通过但覆盖范围有限，见执行记录末条）

| Task | 内容 | 状态 | Commit | 验证 | 风险/备注 |
|---|---|---|---|---|---|
| 0 | 计划落盘 + 基线回归 | done | docs: activity teaching page plan and progress scaffold | `pnpm test`（528 passed / 5 skipped） | 基线全绿 |
| 1 | Activity 轨道与单 Activity 退化 | done | feat: activity rail and single-activity layout in version learning page | `pnpm test`（530 passed）+ `pnpm typecheck` | 执行裁定：移动端为 CSS 横滑条而非 Collapse（见记录） |
| 2 | 锚点题就地渲染 | done | feat: render anchored question bindings inline after their blocks | `pnpm test`（532 passed）+ `pnpm typecheck` | 暂停点①已关闭：2026-09-23 实测验收通过（布局错位、已完成活动堆叠两轮修复，见执行记录） |
| 3 | AI 增强判定（aiEnhanceFeedback） | done | feat: ai-enhanced short-answer judging with rule fallback | `pnpm test`（542 passed）+ `pnpm typecheck` + `pnpm build` | 暂停点②已关闭（2026-09-23 三项复核通过，独立复跑确认） |
| 4 | judgedBy 标注 + 提示词引导 + 收尾 | done | feat: judged-by badge, prompt guidance and docs wrap-up | `pnpm test`（546 passed）+ `pnpm typecheck` + `pnpm build` | 暂停点③已关闭（2026-12-20 真实 provider 收口验收；覆盖范围有限，见记录） |

验证命令：`pnpm test` / `pnpm typecheck` / `pnpm build`

## 执行记录

- 2026-09-22 Task 0 done：基线回归全绿（528 passed / 5 skipped）；计划「关键实现缝隙」已逐条对拍代码确认（submitAttempt 现状全程持锁、judgeAnswer 精确匹配、aiEnhanceFeedback 停留 schema、placement 为 unknown、Collapse/grid 断点先例在位）。
- 2026-09-22 Task 1 done：ActivityRail（三态：已完成✓可点滚动回看 / 当前高亮 / 未解锁 aria-disabled）；活动容器加 id 供定位；单 Activity 隐藏轨道与 X/N 计数。执行裁定（偏离计划裁定 2）：移动端轨道用 CSS 响应式横滑条（<768px flex-row + overflow-x），不用 Collapse——Collapse 默认收起会隐藏路径感，双份 DOM 破坏可访问性与测试；桌面左栏 sticky 布局按计划实现。测试基建：makeBackend 参数化（activitiesOverride + initialProgress），既有 4 测试行为不变。
- 2026-09-22 Task 2 done：ActivityQuestions 重构为「当前活动渲染器」——内容块逐块渲染，placement={anchorBlockId} 的题就插在锚定块后（同锚按 order），activity-end 在全部块后；抽 renderBindingQuestion 单元共用；placement 窄化函数对未知形态按 activity-end 兜底。已完成活动仅渲染块（现状锁定，有防回归测试）。既有 activity-end 测试渲染结果不变（8/8 绿）。
- 2026-09-23 暂停点① 验收修复：用户实测发现完成 01 进入 02 后布局错位——活动 div 是 grid 直接子元素，双活动时第二个活动被自动布局进左栏（rail 下方）。修复：活动区 + allCompleted 包进单一 .version-learning-content 列（min-width:0），grid 恢复为恰好两列两子元素。jsdom 测试无法捕捉纯布局回归（无渲染布局），记为已知盲区。
- 2026-09-23 暂停点① 验收修复 2：用户指出推进到 04 时 01–03 已完成活动全文堆叠，当前活动被推深。裁定（验收中产品决策）：已完成活动默认折叠为标题行（h2 + 「展开回看/收起回看」按钮），展开仅显示内容块（题目不回放，现状口径）；轨道 ✓ 点击 = 展开该活动 + 滚动定位。React Hooks 顺序违规一次（useState 误置于早退分支后），已提升至组件顶部。
- 2026-09-23 v2 生成链修复（fix: reuse failed jobs on trigger, windows-safe rename）：用户报 v2 生成循环失败。三因叠加并逐层修复——①学习页自动启动流在「同身份已有 failed Job」的 409 下拿不到 jobId，重试按钮退化为再触发→再 409 死循环 → trigger 改为一律返回既有 Job（202，含 failed；页面轮询见真实 errorCode、重试按钮携带 jobId 走专用 retry），新增回归测试；②attempt 2 过 schema 后倒质量门（requiredSections「概念讲解」未逐字覆盖）→ 版本生成器自检清单增加「必备板块以 heading 逐字出现」规则（attempt 3 实证 AI 生成+质量门已通过）；③attempt 3 落盘时 Windows EPERM（Defender/索引器短暂持锁致目录 rename 被拒）→ fs-utils 新增 renameWithRetry（EPERM/EACCES/EBUSY/ENOTEMPTY 5 次退避重试），contract/syllabus/version 三 store 的不可变包落盘统一接入。attempt 4 成功（snap-e575a9f908204076）。全量 533 passed。
- 2026-09-23 收口确认（暂停点① 关闭）：用户实测验收通过——轨道/锚点题/已完成活动折叠三条路径走查无新问题。全量回归 `pnpm test`（533 passed / 5 skipped，跳过 = 手动 real-provider 用例）+ `pnpm typecheck` + `pnpm build` 全绿；工作区干净（HEAD f92ff341）。同窗口顺带收口 S-D 文档状态：spec「修订 2 待设计审批」→「实现完成」、plan 头部补完成标记。批次维持 in-progress：Task 3（AI 增强判定，暂停点②）与 Task 4（judgedBy 标注 + 提示词引导 + 收尾，暂停点③）待排期，开工前需按惯例复核暂停点②的降级/隐私/锁语义。
- 2026-09-23 测试去抖（test: deadline-based generation waits to deflake review suites under load，82d0dd4b）：全量套件并发负载下 slice-sd 验收与 review-routes 的固定 2s 生成等待预算偶发耗尽 → 静默带 undefined 继续造成偶发失败。改为 deadline 轮询（默认 15s 截止、25ms 间隔，failed/recovery-required/超时均响亮报错），两套件在负载下稳定。测试计数不变（533 passed / 5 skipped）。
- 2026-09-23 Task 3 done：新增 answer-judge.ts（AiAnswerJudge：extractJson+校验，仅 INVALID_RESPONSE 重试 1 次，网络错直抛；JUDGE_SYSTEM_PROMPT 导出待 Task 4 契约锁定；createAnswerJudgeFromEnv 未配置→null）。submitAttempt 重构为锁外判定（rule→满足五条件才外呼：short-answer+aiEnhanceFeedback+非空字符串+rule 判错+judge 在位；AI 只可把 incorrect 升级 correct）+锁内落盘（重读 session+requireOpen+重定位 binding 后 append——§6.2 硬要求落实，并发测试用受控 gate 验证锁不被长持有）。judgedBy：attempt 记录仅 ai 时落字段（旧记录无字段=rule）；AttemptOutcome 始终返回（降级也标 "rule"，design 验收 3）。languageStyle：采纳设计 §13.6 倾向（覆盖计划裁定 6）——versionSnapshotMetadataSchema 可选 languageStyle，生成时从 teachingNorms 捕获写入并纳入读回校验，判定输入携带、提示词缺省回退简体中文。执行备注：本地测试生成器把第一个 single-choice 改写为 aiEnhance short-answer（Fake 契约链不会自发产出该题型）；测试 judge 需按接口包对象（vi.fn 裸函数踩坑）。

- 2026-09-23 暂停点② 复核通过（审批方独立对拍 2aa68546 + 复跑全量）：①降级——未配置 provider→null→rule；judge 抛错→保持 rule 结果/judgedBy:"rule"/题库文案/提交不失败；仅 INVALID_RESPONSE 层内重试 1 次（REQUEST_FAILED 直抛由服务层降级，单元 4 用例）；rule 判对/choice/空串零外呼（spy 断言）；降级原因仅服务端日志。②隐私——attempt 仅增可选 judgedBy，答案原文与 AI 反馈不落盘；原文仅发已配置 provider（同 AIGateway 通道与 SSRF 守卫），不进事件日志/job store；学习视图脱敏既有锁定不变。③锁——AI 判定在课程锁外（并发 gate 测试实证：judge 挂起期间另一提交即时完成）；锁内重读 session + requireOpen + 重定位 binding 后 append（§6.2 硬要求落实）；升级单向（rule 正确永不外呼）。审批裁定 2 项：AttemptOutcome.judgedBy 始终返回（贴合设计验收 3 字面、客户端契约更简；Task 4 UI 徽章仅 AI 时显示——维持现状）；空字符串零外呼由设计 §8「提示词层拒绝」改为代码层短路——更 fail-closed，采纳为改良偏差。非阻塞备注（Task 4 顺手处理）：降级日志用 console.error 与库内 console.warn 惯例不一；测试夹具 choiceBindingId 实指 self-check（命名误导，注释已说明）。独立复跑：typecheck 0 错 / 542 passed + 5 skipped / build 绿，工作树干净。
- 2026-09-23 Task 4 done：前端反馈区 judgedBy==='ai' 时标注「AI 判定」徽标（仅 AI 显示，rule=无徽标；outcome 状态全程携带 judgedBy）；SYSTEM_PROMPT 追加 placement/aiEnhanceFeedback 使用引导（只增不删，锚定「需要立即回忆」微型题、incorrect 反馈引导方向）；JUDGE_SYSTEM_PROMPT 契约锁定入 oneshot-prompt-contract.test.ts（裁判角色/verdict 枚举/≤2000/教练式三要素/语言风格/不反问）；README 新增学习页与 AI 判定章节；backlog 落任务 D。复核顺手修：降级日志 console.error→console.warn（对齐库内惯例）；夹具 choiceBindingId→secondaryBindingId（消除 self-check 兜底的命名误导）。
- 切片收口提醒（2026-09-23）：本切片改动三个提示词（OneShot 自检+引导、JUDGE），真实 provider 收口验收（新课程走查锚点题渲染 + aiEnhance 判定/降级）为硬门槛，待排期。
- 2026-12-20 真实 provider 收口验收（暂停点③关闭，覆盖范围有限）：与 Eager Task 5 的真实验收合并执行（`tests/manual/real-provider-mainchain.test.ts`，第 5 轮 6/6 通过；前 4 轮暴露的是整版路径的生成可靠性问题，记录在 [Eager progress](./2026-09-24-eager-version-generation-progress.md)）。真实产物（天文入门课 v1，`snap-3dccf66ec6ff4167`）：2 个 Activity、4 道题（2 单选 + 2 简答）、4 个 required 绑定；锚点题 0、aiEnhance 简答 0——提示词对这两项是条件引导（「需要立即回忆」的微型题 / 契约允许自由文本时），该版本的真实输出没有触发。因此 AI 判定改为直接对判定模块做一次真实调用（语义等价的改写答案 → `correct`），证明 JUDGE 提示词与真实 provider 的契约成立；aiEnhance 判定/降级没有在该版本的学习 API 上复验（无 aiEnhance 绑定），仍由单元测试与 09-23 暂停点②复核覆盖。**未覆盖**：锚点题就地渲染与 aiEnhance 判定/降级的端到端真实走查——需要一个真实产出这两类题的版本；如需补齐，应先在提示词里明确这两项的出现条件（教学设计决定），而不是靠重采样。

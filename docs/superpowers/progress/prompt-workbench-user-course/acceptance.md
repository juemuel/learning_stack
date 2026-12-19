# 普通用户课程试跑验收

用户只输入：**我想从零学会做清晰的工作汇报，请循序渐进地教我。**

通过工作台网页操作启动真实 AI 流程，不填写高级 JSON、不上传材料。结果仅为试跑：生成课程设计、大纲、所选版本的路线及首个活动，未发布正式课程，未生成所有版本的全部教材。

**验收结论分开看：流程与结构检查已走通；教学内容仍未通过独立审阅。** 最新内容仍有分类选项交叉、错误反馈泄题、虚构标记缺失。不是稳定的一次成功，也没有证明已达到原HTML质量。

建议先读 [完整教材与题目](./lesson-preview.md) 中第3轮，再看 [最终内容审阅](./round-3-final-content-review.md)。检查上游实际过程使用第三轮原始完整流程，检查修订后的教材使用最新编辑续跑记录；链接在下方。

## 第 1 轮

[打开本轮工作台](http://127.0.0.1:4450/author/prompts?flowId=flow-624c3d78-5fe3-4018-bb43-e5f150a688ac)

状态：succeeded；真实 AI 调用 5 次；总耗时 207.1 秒；选择 v1 / slot0。

冻结提示词：`a685c75c08440d9f3329f4bacf693c3f8cd37704cb61bef1b574a93d47a82287`。

| 业务节点 | 实际操作及结果 | AI 耗时 |
|---|---|---|
| 课程设计 | 一句需求 → 教学目标与规则；succeeded | 20.4 秒 |
| 课程大纲 | 承接真实教学契约 → 多版本大纲；succeeded | 31.5 秒 |
| 活动规划 | 所选版本 → 活动顺序与当前槽位；succeeded | 50.4 秒 |
| 活动起草 | 当前槽位与冻结规则 → 初稿教材和题目；succeeded | 65.4 秒 |
| 教学编辑 | 原请求和真实初稿 → 修订后的完整教材；succeeded | 38.0 秒 |
| 题目复核 | 按实际条件执行或跳过；条件不满足，真实跳过 | 无调用 |
| 活动定稿 | 实际结构及确定性检查通过；内容来自已持久化响应 | 无新增 AI 调用 |

点击画布节点 → **输入与输出**查看实际承接的数据，逐层展开对象、列表及长文；点击**活动定稿**查看完整教材与题目。提示词页可查看本次冻结配置，当前编辑配置与历史运行配置分别显示。

程序检查：结构 passed，确定性 passed；语义自动审阅 not-run。结构通过不等于人工教学质量验收。

[本轮原始记录](./round-1/evidence.json) · [承接核验](./round-1/lineage-audit.json)

## 第 2 轮

[打开本轮工作台](http://127.0.0.1:4450/author/prompts?flowId=flow-6d5c4be1-0739-4fff-ba69-40ce3de1c064)

状态：succeeded；真实 AI 调用 5 次；总耗时 289.1 秒；选择 v1 / slot-0。

冻结提示词：`1cce3bb3e4b5ac16c678fd3731af8c0aa3723f2bc89a87d52ea4d067793706bc`。

| 业务节点 | 实际操作及结果 | AI 耗时 |
|---|---|---|
| 课程设计 | 一句需求 → 教学目标与规则；succeeded | 73.2 秒 |
| 课程大纲 | 承接真实教学契约 → 多版本大纲；succeeded | 38.4 秒 |
| 活动规划 | 所选版本 → 活动顺序与当前槽位；succeeded | 58.2 秒 |
| 活动起草 | 当前槽位与冻结规则 → 初稿教材和题目；succeeded | 54.1 秒 |
| 教学编辑 | 原请求和真实初稿 → 修订后的完整教材；succeeded | 64.1 秒 |
| 题目复核 | 按实际条件执行或跳过；条件不满足，真实跳过 | 无调用 |
| 活动定稿 | 实际结构及确定性检查通过；内容来自已持久化响应 | 无新增 AI 调用 |

点击画布节点 → **输入与输出**查看实际承接的数据，逐层展开对象、列表及长文；点击**活动定稿**查看完整教材与题目。提示词页可查看本次冻结配置，当前编辑配置与历史运行配置分别显示。

程序检查：结构 passed，确定性 passed；语义自动审阅 not-run。结构通过不等于人工教学质量验收。

[本轮原始记录](./round-2/evidence.json) · [承接核验](./round-2/lineage-audit.json)

## 第三轮失败后的编辑修复（仅后半段）

[打开本轮工作台](http://127.0.0.1:4450/author/prompts?flowId=flow-2ff18c4d-1e69-474a-bcf1-74599e9fe332)

状态：succeeded；真实 AI 调用 1 次；总耗时 76.3 秒；选择 v1 / slot0。

此记录通过网页恢复入口承接第三轮真实教学编辑输入。原请求和草稿保持原样，上游阶段在本次标为 seeded，未重新调用 AI；不能称第三轮从头成功。

冻结提示词：`92d886a18498b73f0f6ea652f2a6c71ca2e4517ccc472aeb20ffc2b8112a8c75`。

| 业务节点 | 实际操作及结果 | AI 耗时 |
|---|---|---|
| 课程设计 | 沿用原始前置输入，本次未执行 | 无调用 |
| 课程大纲 | 沿用原始前置输入，本次未执行 | 无调用 |
| 活动规划 | 沿用原始前置输入，本次未执行 | 无调用 |
| 活动起草 | 沿用原始前置输入，本次未执行 | 无调用 |
| 教学编辑 | 原请求和真实初稿 → 修订后的完整教材；succeeded | 76.1 秒 |
| 题目复核 | 按实际条件执行或跳过；条件不满足，真实跳过 | 无调用 |
| 活动定稿 | 实际结构及确定性检查通过；内容来自已持久化响应 | 无新增 AI 调用 |

点击画布节点 → **输入与输出**查看实际承接的数据，逐层展开对象、列表及长文；点击**活动定稿**查看完整教材与题目。提示词页可查看本次冻结配置，当前编辑配置与历史运行配置分别显示。

程序检查：结构 passed，确定性 passed；语义自动审阅 not-run。结构通过不等于人工教学质量验收。

[本轮原始记录](./round-3/evidence.json) · [承接核验](./round-3/lineage-audit.json)

## 观察问题与改进

- 首次真实尝试在大纲处失败：AI 将冻结规则中的字符串 "1000" 改成数字。保留失败响应，给现有大纲提示词追加类型保持要求后重跑。
- 第二轮首次尝试在课程设计检查处失败：AI 把规则引用写成 loadRules，漏掉父路径；保留响应，在同一节点补充完整路径 contentPolicy.loadRules 的说明后重跑。
- 原页面只能输入示例或技术 JSON，新增一句课程需求入口。
- 实际输出只能看到条目数：支持逐层展开完整数据和长文，保留原始字段及 JSON。
- 耗时、失败定位和配置来源容易混淆：分别显示流程/步骤耗时、直接显示真实错误并定位失败节点、区别当前生效与未启用草稿。
- 初稿节点完成后仍写“待编辑”：改成与实际状态一致的中性标签；完成流程进入真实定稿检查结果。
- 首轮教材偏记忆练习：只在现有起草和编辑提示词中追加新场景练习、明确干扰项及虚构案例要求，没有增加 AI 调用步骤。

两轮使用同一句用户需求，但第二轮提示词发生变化，因此不是只改变界面的严格 A/B 质量实验。实验配置保存为未启用草稿，正式 accepted 配置保持原样。

[首轮失败尝试](./round-1-attempt-1/evidence.json) · [第二轮失败尝试](./round-2-attempt-1/evidence.json) · [独立首轮内容审阅](./round-1-content-review.md) · [实验提示词审阅](./activity-prompt-review.md) · [路径说明审阅](./contract-path-review.md)

## 验收重点

1. 一句话是否足以形成符合预期的大纲与首个活动。
2. 从课程设计逐节点点击，输入是否来自上游真实输出；定稿是否可读、可回看。
3. 教材讲解、示范、新情境题目是否适合零基础，选项是否明确，虚构案例是否标记。
4. 此处没有学员作答，不能据此宣称已有掌握证据；当前活动质量由你最终验收。

## 失败及内容未通过的尝试

| 尝试 | 流程状态 | 调用 | 耗时 | 实际原因 |
|---|---|---|---|---|
| [round-1-attempt-1](./round-1-attempt-1/evidence.json) | failed | 2 | 114.9 秒 | AI 大纲输出未通过 Schema 校验：teachingNorms Invalid input（返回字段：title, description, teachingNorms, versionBlueprints） |
| [round-2-attempt-1](./round-2-attempt-1/evidence.json) | failed | 1 | 81.9 秒 | evidence.rulePath 锚点非法（loadRules）：必须指向 Contract 顶层字段 |
| [round-2-attempt-2](./round-2-attempt-2/evidence.json) | failed | 3 | 226.1 秒 | unallocated section: 结构学习; unallocated section: 内容组织; unallocated section: 表达练习; unallocated section: 综合应用 |
| [round-2-attempt-3](./round-2-attempt-3/evidence.json) | failed | 3 | 199.6 秒 | unallocated section: 结构化框架; unallocated section: 书面撰写技巧; unallocated section: 口头表达技巧; unallocated section: 案例与实践 |
| [round-2-attempt-4](./round-2-attempt-4/evidence.json) | failed | 1 | 82.1 秒 | AI Contract Draft 输出未通过 Schema 校验：evidence.2.source Invalid option: expected one of "seed"\|"reference"\|"legacy-data"\|"ai-inferred" |
| [round-2-attempt-5](./round-2-attempt-5/evidence.json) | failed | 3 | 158.7 秒 | each required slot needs coverage; each required slot needs coverage; each required slot needs coverage; each required slot needs coverage |
| [round-3-attempt-1](./round-3-attempt-1/evidence.json) | failed | 5 | 348.3 秒 | binding slot0-binding2: required binding must reference a rule-judged question (slot0-q2: self-check) |
| [round-3-attempt-2](./round-3-attempt-2/evidence.json) | succeeded | 1 | 75.9 秒 | 结构通过；独立内容审阅未通过，保留真实候选 |
| [round-3-attempt-3](./round-3-attempt-3/evidence.json) | succeeded | 1 | 60.5 秒 | 结构通过；独立内容审阅未通过，保留真实候选 |
| [round-3-attempt-4](./round-3-attempt-4/evidence.json) | succeeded | 1 | 72.4 秒 | 结构通过；独立内容审阅未通过，保留真实候选 |

第二轮虽然完成链路，但独立内容审阅未通过：附件在正文称可选，在标准答案中却必填；没有落实完整示范与独立新情境。第三轮追加编辑指导后，真实最终检查拒绝必做 self-check 绑定，失败原样保留。修复使用该轮真实编辑输入继续执行，不手工拼装上下文。

[第三轮原始完整流程：课程设计、大纲、活动路线和初稿](http://127.0.0.1:4450/author/prompts?flowId=flow-94d94e1b-ed0c-4813-8db9-cab0c4c96863)。在此记录看上游实际输出；续跑记录中的 seeded 只表示承接这些实际输入，不补造上游产物。续跑的版本 total=1 表示其输入只携带当前目标版本，不表示原课程只有一个版本。

[完整教材与题目](./lesson-preview.md) · [第二轮内容审阅](./round-2-content-review.md) · [界面源码审阅](./ux-source-review.md) · [续跑功能审阅](./editor-retry-source-review.md)

产品界面改动：本地提交 e258047c，114 项受影响测试、typecheck、隔离构建通过；续跑改动本地提交 e9245a18，另有109项相关测试及类型检查、隔离构建。未推送或合并。原课程与学习记录的文件核对见 data-preservation.json。

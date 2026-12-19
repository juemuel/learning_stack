# 提示词工作台：学习预览与候选课程发布 Design

日期：2026-10-11。状态：独立设计审阅 PASS（review_path_adapter，修订后）；实施计划独立审阅 PASS；实现与真实 AI 预览发布闭环完成，独立最终数据验收 PASS，可验收。

## 目标及授权

用户希望从普通课程需求或已有课程出发，在工作台看清每一步实际输入、输出，活动定稿后直接体验学习页面，并通过明确的确认操作发布课程。用户要求创建 design 后持续推进到可验收，沿用设计、计划的子代理审阅，不逐阶段等待人工确认。实现只操作隔离验收课程，不覆盖用户现有课程。

验收闭环：填写一句需求 / 选择已有课程及版本 → 流程试跑 → 活动定稿 → 学习页预览及试答 → 查看课程版本、活动规划 → 确认发布为新课程 → 正式课程入口及学习页面使用已生成教材，后续活动依真实学习进度生成。

## 方案及边界

采用“冻结候选 + 共享呈现 + 显式导入”的方式。直接挂正式学习页会创建会话并污染进度；独立复制学习页会逐渐偏离正式效果。共享纯正文和题目组件，预览使用独立试答状态，正式页面保留现有会话、提交及进度行为。

发布第一版限定为新课程。已有课程是派生来源：冻结课程的已批准 Contract、大纲与所选 Version，不覆盖冻结大纲，不复制学员作答，不把生成过的教材当作已掌握证据。派生大纲从所选版本开始，仅保留所选及其后续版本，保留 blueprintId；确认区明确显示前序版本不纳入、没有前序掌握证据，不保证后续版本适合零基础。界面文案明确“发布为新课程”。旧 HTML 课程若没有可验证 Contract/大纲，显示原因，允许用户按普通需求重新创作；不伪造可承接能力。

## 映照

Course 是课程入口；Contract 是教学设计不可变修订；Syllabus 是大纲不可变修订；VersionBlueprint.id 是学习版本；ActivityPlan.slots 是原 HTML Step 的顺序规划；Activity 是一个 slot 的实际教材与题目。Workbench flow 是独立创作记录，不是正式学习 run。现有 flow-trial 等身份只表示试跑，发布时显式转换为正式身份并保存转换记录。

## 页面交互

1. 流程输入增加“新课程需求 / 基于已有课程”。已有课程模式展示课程、版本选择及简短可选创作要求，不要求自定义 JSON。服务端冻结来源；当前版本没有合法已批准设计时显示可理解的原因。
2. 成功的活动定稿节点有突出操作：“预览学习效果”“查看课程预览”。运行中、失败或未执行节点不提供可发布入口。原输入输出仍可查。
3. 独立预览路由 `/author/prompts/flows/:flowId/preview`，保留返回工作台链接。以阅读和试答为主，顶部只显示“预览，试答不计入学习进度”、来源及发布操作。活动/课程两种视图切换，默认当前活动。错误不可用时显示原因和返回入口。
4. 当前活动使用正式教材、锚点插题、练习布局和反馈。支持重置试答；客观题使用现有规则判定，自检明确是本人自评，需要 AI 判分的题目说明预览未执行 AI 判分。浏览、刷新、试答不触发 AI、正式会话、学习 evidence 或进度写入。
5. 课程预览显示真实标题、设计目标、版本大纲及当前版本活动规划。已生成活动可进入；其他只标“尚未生成”，不能显示为已有教材。没有完整课程来源的独立后段试跑仍可预览当前活动，发布不可用并说明缺少课程设计/大纲。
6. 发布按钮打开确认区域，展示新课程标题、来源、版本和已生成/待生成数量，用户明确确认后提交。正在提交防重复点击；成功后提供正式课程入口。结构检查通过与教学质量未人工验收分别说明，不增加同级质量门节点。

## 服务及数据

新增独立 workbench candidate 模块，接收 PromptFlowService、Syllabus/Contract 存储、Adaptive 服务及共享 CourseLock。GET 只读取已存储产物，不创建候选课程、不调用 AI。

API（统一 `/api/prompt-workbench` 前缀）：

- `GET /course-sources`：服务端列出可选择课程及版本、可用性和原因。
- `POST /course-sources/freeze`：输入 courseId、blueprintId、可选 brief；返回不可变 sourceRef、用于 ActivityPlan 起点的 startContext 和来源展示信息。没有学习证据，evidence 为 unknown/空；在 fork 语境开始所选版本首活动。
- FlowStart/Preview 增加可选 sourceRef。服务端读取冻结来源并验证 startContext 一致，不能接受客户端伪造来源。冻结引用进入 execution hash；已有字段和旧 flow 保持可读。
- `GET /flows/:flowId/candidate`：返回当前定稿教材、题目、context、可验证课程设计/大纲、plan、来源、输出 hash、检查范围和发布资格/reasons。
- `POST /flows/:flowId/candidate/publish`：输入 clientRequestId、expectedOutputHash、title；服务端只采用实际存储产物，不接受客户端教材 JSON。返回 courseId 及正式入口身份。

前后端共享 `src/shared/workbench-candidate-contracts.ts` 定义 DTO。预览完整创作 payload 不进入正式学习 DTO，正式学习题目仍脱敏。来源冻结文件和发布 reservation 在 runtime/prompt-workbench/candidates，使用不可变 hash 校验和现有原子写入模式。

资格要求：adaptive-activity 流程已成功、actual final step 已通过结构和确定性校验；计划和输出一致；首活动 order=0；完整 Contract 与大纲来自实际成功上游步骤或服务端冻结来源。示例、独立自定义 seed、后槽孤立试跑及 compat-version 不能宣称可发布整课，仍展示可用的活动预览和明确原因。旧编辑续跑若无完整可信上游，仅预览活动。不能仅凭 run.status 判断发布资格。

## 正式导入及恢复

新增候选导入边界复用正式 Contract、Syllabus、Plan、Activity gate 和不可变存储。分配新 courseId、Contract/Syllabus 修订及真实 run/session/plan/snapshot 身份；转换身份字段后再校验。冻结 AI 原请求保持原字节/hash，并附原 flow、step、配置 hash、输出 hash 和 identity mapping，不伪称生成时已使用正式身份。

在 reservation 私有 staging runtime 内使用独立 SyllabusStore、ContractStore、AdaptiveStore 构造完整课程、设计、大纲、计划、job/input、首活动快照、run ref 和 session。staging 位于 candidates/imports 内，不进入正式课程列表及 adaptive 扫描。新学习 run 未完成任何活动、没有作答 evidence。正式 renderer 可恢复并读取已导入首活动；后续沿现有真实进度管线执行。

在共享课程锁内，先将 staging 的 adaptive 新课程目录 promote 至正式 adaptive 根，最后原子 rename 整个 syllabus 新课程目录作为课程可见提交点（course.json、contract、rev-1、current 一起可见）。正式目标已存在必须核验 reservation 身份及内容，不覆盖其它课程。不得调用普通 activate 的自动 bootstrap。候选发布 startupRecovery 在 syllabus/adaptive recovery 之前完成 pending reservation 的 promote/一致性核验，避免孤儿 run 提前被 assertLive 标为 recovery-required 或再次生成。目录已可见但 reservation 尚未完成的中断点允许显示完整课程，只有完整依赖包才可见。

reservation 由 clientRequestId 对请求 hash 幂等；分配 courseId 之前按请求键序列化并原子持久化 reservation，重试从同一 reservation 读取预分配身份。相同请求返回同一 courseId，不同请求复用键拒绝。导入步骤可从 reservation 恢复；未完成包不进入课程列表/学习入口。正式指针只在依赖包齐全后提交。发布前候选输出或可信来源校验失败拒绝，不静默修补教材。发布后不修改源课程。进程重启恢复不重新调用 AI。

## 验证

服务测试：成功/失败/seeded/后段缺来源/compat 候选；来源冻结篡改及混用；output hash 冲突；真正并发同键双提交与同键异请求；每个持久边界模拟中断，提交前列表不可见，提交后依赖完整；重启恢复无 AI；导入正式身份、manifest/hash、课程入口和首活动可学习；来源课程及正式进度不变；导入不触发 AI bootstrap。

界面测试：定稿入口、来源简表、选择后起点、活动/课程预览、试答和重置、待生成标记、资格原因、发布确认及回链；切换 flow 后不保留旧答案。适当运行 TypeScript、相关单测和构建，不重复无关大套测试。

真实验收：用已留存真实 AI 定稿展示预览，确认不会创建正式会话；再从已有合法课程冻结来源执行真实 ActivityPlan → Draft → Editor → Final，以真实输出预览及发布隔离验收课程，浏览正式首活动并核查存储。若真实 AI 输出失败，保留响应并针对性修正/重跑，直到有可验收结果。人工教学质量评价仍由用户对实际教材完成，不宣称自动达到原 HTML 教学质量。

## 文件及运行环境

运行源代码位于 `C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio`；`D:/proj/learning_stack` 保存设计、计划、证据及源代码快照。C 目录没有 Git 元数据，不初始化/伪造提交。使用受审查授权的精确路径写入，避免覆盖 D 的旧应用；不打印密钥。保持当前 accepted 提示词默认，实验 draft 不因本功能自动启用。



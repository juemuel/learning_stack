# 提示词工作台：流程试跑、可见结构处理与受控配置

日期：2026-10-09。调查代码基线：1037c652。状态：设计复核与实施计划审阅均 PASS，准备实施；文档阶段未修改产品、启动服务或外呼 AI。

## 1. 目标、方案与边界

用户希望从首个或指定起点真正运行创作流程，看到 AI 节点之间的数据传递、结构处理与等待动画，并能维护处理配置。现有“当前节点试跑一次”保留，不能把它改成暗中调用整条链。

本规格选择固定正式流程的隔离执行器：复用正式 request compiler/layout、解析/整形及质量 helper，将真实处理拆为可观察步骤；可编辑的 transfer 配置实际参与映射和版本/槽选择。拒绝两种替代：浏览器用定时器播放假流程不产生真实依赖；通用任意 DAG/脚本编排改变调用预算与安全规则且超出需求。

默认流程只生成一个版本中的一个 Activity。生成大纲可以包含多个版本，生成计划可以包含多个 slot，但只展开选择的一个 slot。默认首版本、首槽（索引 0）。流程不批准正式契约，不创建课程/版本/学习 session，不作答，不标完成，不发布教材，不生成后续学习循环。局部确定性质量门通过也不代表达到原 HTML 的教学质量。

兼容“学习设计→大纲→整版内容”作为明确选择的 legacy 分支；它的终点是一版内容，而非单 Activity，界面必须标“兼容整版生成”。不是默认路线。answer-judge 仍只提供现有独立节点试跑，不接入创作流程。首轮不做批量多个 slot、自动质量改稿循环、任意模型参数、生产 graph runtime 迁移、课程导入或正式历史读取。

用户已授权持续按设计审阅→计划审阅→实施验收推进；本规格交独立设计审阅，尚不授权跳过计划/source gates。

## 2. 固定分支、起点与调用预算

| flowKind | 固定 AI 顺序 | 合法起点 | 终点 | 完整调用预算 |
| --- | --- | --- | --- | --- |
| adaptive-activity | course-contract→course-outline→activity-plan→activity-draft→activity-editor→条件 activity-assessment | 此链每个 AI 节点 | 一个 Activity 的最终局部门 | 5，条件成立最多 6 |
| compat-version | learning-design→course-outline→version-content | 此链每个 AI 节点 | 一个版本的现有质量门 | 3 |

adaptive 从 outline 开始为 4/最多5，plan 为3/最多4，draft为2/最多3，editor为1/最多2，assessment为1。compat 从 outline为2，version-content为1。每个 AI 节点最多调用一次；无 gateway/provider retry，无 contract 服务层自纠，无 judge 隐式重试，无嵌套 generator 偷调 learning-design。结构处理、条件判断与 gate 不计 AI 调用。

条件复核直接复用正式 needsAssessmentReview(originalRequest)：冻结 courseMode 为 traditional-symbolic-learning，且 slot.goal/requiredCoverage 涉及正式既有分类/编码/关系条件。条件不是可编辑配置。只有条件成立的完整 originalRequest 才允许把 assessment 作为流程起点，否则预览/POST 返回400；该限制不改变独立 assessment 节点试跑。

预览返回剩余节点、条件分支、最多调用数及明确已知/未知信息。上游尚未生成时，版本与slot总数为null，显示“待实际大纲/计划输出”，不能编造数量。选择器默认 index0，也可改 index或id：id只在显式已有结构中可预先验证；未知上游的索引在产物出现后校验，越界失败并保留上游，不偷偷改回0或补生成。

开始后的实际调用数由 durable callStarted 记录计算；等待显示真实开始时间和耗时，不百分比、不伪预计剩余时间。

## 3. 起始输入与学习证据

每个合法起点必须提供其全部真实生产输入类型；不从磁盘课程、最新trial或隐藏样本补前置。允许 contextSource=example（后端明确原创flow example）或custom（按实际节点schema验证）。中途 example 显示“前置结构来自示例，不是本次AI上游结果”；custom同样显示用户提供。未执行的上游在图上是 seeded/skipped，不标AI成功。

- contract：ContractGenerateInput；outline：OutlineGenerateInput +完整契约；plan：PlanContext；draft：ActivityContext。
- editor：原始 originalRequest +显式非空 draft object；originalRequest.user必须是完整冻结 ActivityContext。坏 draft 缺completionRule、题型/字段有待修复可以进入编辑器，不能要求先通过最终schema。null、数组、空对象、缺draft拒绝。
- assessment：originalRequest +已编辑的真实四字段payload；完整 schema 和固定复核条件均通过才允许此起点。原请求由start context提供，不能重编一个可能不同的draft request代替它。
- compat learning-design：LearningDesignGenerateInput；compat version-content：VersionGenerationContext。

自定义输入在预约前复用当前 workbench validator 并增补 flow 需要的计划身份/依赖结构及条件校验：identity.blueprintId等于blueprint.id，plan.identity逐字段等于context.identity，slot必须逐字等于plan内实际选中槽（含order/dependsOn），learningDesign逐字等于teachingNorms.learningDesign，先用 versionTeachingPlanSchema 校验完整 plan，再调用 validatePlan(context, { slots: plan.slots, requiredCoverage: plan.requiredCoverage })，避免将 planId/identity/inputHash/generatedAt 误传给严格的生成输出 schema。draft/editor/assessment都检查同一冻结上下文；不能只靠浅shape validator，也不能重写originalRequest修正冲突。400含完整字段路径，0预约、0gateway。example也通过同样流程结构验证，不因“示例”绕过门。现有单节点的宽松示例身份不直接冒充正式可通过validatePlan的身份；新的flow example使用合法、标记隔离的syl/ctr/run/plan ID，但不落正式对象。

默认 evidenceState=unknown、evidence=[]、history=[]、previousSummaries=[]。起点输入之外的可选seedHistory只承载明确提供的教学摘要/历史（schema与ActivityContext.history一致），是transfer白名单源；与startContext已有摘要冲突时拒绝，不能静默覆盖。可显式提供教学历史摘要 previousSummaries/history作为seed，但必须标来源；首轮不输入真实学员作答证据，custom evidenceState=known或非空evidence拒绝，不默默覆盖为unknown。摘要不能代表已完成/已掌握。局部门 published=[]、semanticReviewer=null，作用域明确“单Activity/未核验已发布历史”；不能声称跨历史冲突/完整学习循环已验证。

选择后续slot（order>0且有前置依赖）不能假装已学。默认 continuationMode=first-slot-only，遇到后槽拒绝；用户可明确选择 independent-seed，显示“孤立生成此槽；前置学习未发生，证据未知”，并保留真实dependsOn。仍运行正式预算/覆盖/局部门；不删除依赖、合成attempt/completed或连续生成前槽。实际学习的下一步由正式系统负责。

contract输出仅“本流程采用的试跑契约”，通过正式Contract gate后可传下游。existing approvedContract 字段名为原builder兼容接口，不意味着调用了正式approve。blocking unresolved仍通过现有gate真实阻断。

## 4. 可观察步骤与正式helper复用

AI nodeId是配置身份；flow stepId是执行身份，两者不可混用。固定registry定义 templateStepId、kind(ai/process/condition/gate)、nodeId或operationId、静态edgeId及输入输出说明。实际 stepId由flowId+模板序号生成；即使未来同node重复也不覆盖记录。execution记录包含真实activeStepId和activeEdgeId，以及fromStepId/toStepId。

每个AI步骤：同一compilePromptRequest编译→先持久实际request/hash/节点身份→记录callStarted→直接一次gateway.complete→先持久原raw/hash→进入可见 decode处理。decode仅接受完整JSON/BOM/完整围栏，原raw保持不变。JSON坏外层/前后叙述不恢复子对象。生产原extractJson不改；流程严格decode与已有节点试跑一致。

| 处理节点/操作 | 真实作用 | 复用与保护 |
| --- | --- | --- |
| decode:<nodeId> | 原文→完整JSON；不产生AI调用 | 复用现有严格解析helper；失败停止，不替换样本 |
| learning-design-materialize | compat解码结果→正式学习设计本体，回填实际资料来源标签 | 抽取AiLearningDesignGenerator原纯helper供正式与flow同用：拒绝外包contract，learningDesignContractSchema，formatGroundingForPrompt(input.references,frozenSnapshot).sourceLabels覆盖grounding.userSources；schema/外层约束/来源回填只读，0额外AI call |
| contract-materialize-and-gate | 合法envelope→ContractDraftRecord，mode差异诊断；Contract gate | 抽取AiContractGenerator当前纯envelope整形供正式与flow共用；domainModeUnresolved、runContractQualityGate复用 |
| outline-input-transfer | seed brief/资料映射，传同一试跑契约 | 真实transfer配置执行；contract来源固定且不可换 |
| outline-check | schema、内嵌契约逐字守恒、自洽 | 复用outlineDraftSchema；将AiOutlineGenerator原守恒检查提取纯helper，共用；runLearningDesignQualityGate对完整blueprints执行 |
| version-select / plan-context-transfer | 选一个blueprint，组装PlanContext | 有限typed映射与selector；身份由固定代码生成/保留，不来自可编辑路径 |
| plan-gate | 校验计划slot顺序、依赖、coverage、章节与负载 | validatePlan；失败不进入draft |
| slot-select / activity-context-transfer | 选一个slot，冻结plan/context，计算剩余预算 | remainingLoadBudget/context；未知证据及空published显式，未来slot预留不删除 |
| draft-diagnostics | 保留可修草稿，记录局部结构诊断 | development用现有validateActivity的published=[]/semantic null；accepted维持原不传诊断。shape失败但非空JSON对象可去editor；null/数组/空对象停止 |
| assessment-condition | 是否需要第三次复核 | 最小export正式needsAssessmentReview，不复制判定；false为skipped且有reason |
| assessment-conservation | 复核不得改body/coverage或题ID/顺序 | 最小export正式conservedAssessmentFinal，共用且不能配置跳过 |
| activity-normalize | 仅现有缺失short-answer.aiEnhanceFeedback→false | 最小export normalizeActivityOutput；记录actual changes/path和前后hash，不改答案/正文 |
| activity-final-gate | 最终结构/绑定/覆盖/负载门 | validateActivity(frozenContext,payload,{published:[],semanticReviewer:null})；失败拒绝结果，不再外呼 |
| compat-payload-and-gate | one-shot拆content/questions/summary并门检 | 抽取OneShotVersionGenerator原最小payload适配；runQualityGate，scope=one-version，semantic not-run |

learning-design-materialize完整保留模型raw、decode后的原对象、实际references/冻结snapshot来源、整形前后input/output及各hash。safeOps不能替换或跳过回填、采用模型自报来源，也不能从最新active重新计算sourceLabels；schema或外层约束失败停止兼容下游。下游outline只接收正式helper回填后的契约。

draft-diagnostics步骤succeeded表示检查已执行，payload的ok:false仍以warning和issues显示“发现问题，交编辑器修复”，不能表示教材合格。accepted不新增其正式请求不存在的diagnostics字段。

AIAdaptiveGenerator中的needsAssessmentReview/conservedAssessmentFinal/normalizeActivityOutput当前私有，允许最小export；任何helper提取必须正式调用方也使用同一函数，保持旧18请求golden、两次/条件三次、normalization及守恒回归，不另写AI链。仅工作台编排固定步骤和持久留证，不能调用带课程写入的SyllabusService/GenerationService/AdaptiveGenerationService来“复用流程”。

最终步骤真实失败则run.failed，成功则run.succeeded；validation单独返回结构/确定性门结果、gateVersion/checkedAt、scope、semantic=not-run。“流程完成”不能写“教学质量验收通过”。

## 5. 受限处理中间配置与实际执行

新增独立 FlowTransferBundle（schemaVersion=1），不破坏PromptBundle schema1及旧hash/active。处理配置仅用于工作台流程试跑，不改变正式生产graph或安全规则。默认配置文件为 `src/modules/prompts/defaults/flow-transfers.json`，通过静态JSON import及server dist构建携带；不依赖cwd。页面展示working、saved draft、active/history，与提示词配置分开命名。

配置根形状：`{schemaVersion:1, steps:Record<TransferTemplateId,{label:string, safeOps:SafeOp[]}>}`。key集合固定，operation顺序和操作数固定。safeOps为受控判别联合：

- `map-field`：`{op:'map-field',target:<该步骤白名单字段>,source:<有限源身份>,pointer:<对应源的白名单JSON Pointer>}`。不是任意可解析路径。只允许registry声明的typed路径，运行校验实际存在、返回类型、target schema；缺失失败，不猜测默认。禁止prototype/constructor/__proto__、通配符、表达式、拼接、脚本/文件/URL、远程fetch/LLM、环、对象任意merge。
- `select-version` / `select-slot`：`{op,selector:{kind:'index',value:nonnegativeInteger}|{kind:'id',value:string}}`。实际从本次outline/plan或明确start seed结构选择，不读其它run。一次只选一个。
- 安全固定操作如decode/gate/normalize/条件/冻结原请求显示为只读代码步骤；参数与名称不可借配置改变。label可以修改，但固定kind/op/edge/allowlist/gate/call预算不变。

首轮真正可编辑/执行的映射范围：outline.userBrief从起始seed文本或试跑契约competencyGoal（两个声明路径）；outline.references从起始references或显式empty-reference-set；plan.previousSummaries从显式seed摘要或empty-summaries；activity.history从显式seed教学历史或empty-history；version/slot选择器。每个源/target的类型schema、路径列表由registry返回。默认全部沿原seed/显式seed及index0。不同映射必须实际改变下游request，并在处理节点显示from/to/path/value/hash；不能只有改label和查看JSON。

固定传递：契约本体、teachingNorms/blueprint/plan/slot来自此次已校验产物或完整start seed；identity、contractRevisionId、runId、planId、预算、originalRequest、coverage/题型、schema/grade及gate不可被编辑路径覆写。原始draft request在外呼前深冻结保存，editor/assessment引用同一原文/hash，不能在active切换后重编。

新处理配置管理与提示词管理采用相同可靠模式但独立目录：完整immutable revision先temp→exclusive atomic publish，draft/active pointer再原子切换、单实例锁内CAS；成功持久才换cache。GET无pointer返回builtin，不写。保存仅draft；启用后仅后续flow用新配置，既有flow frozen不变。普通文本历史恢复只创建draft，启用另点。Readonly步骤schema/gate不能改；未知operation/path/target/字段、删保护操作、重复覆盖target返回400含路径。

seedHistory的registry源固定为flow.seedHistory.previousSummaries和flow.seedHistory.history；未提供时使用明确empty-summaries/empty-history操作源，不假称路径存在。startContext已有摘要与seedHistory内容不同则400，一致只采用一份且记录来源，禁止隐藏覆盖。

预览对working transfers执行同一解释器；已知start seed可真实计算处理输入输出，依赖尚未生成的处理显示deferred+required source，不拿示例冒充本次产物。允许独立“预览此处理”给显式example/custom输入，零AI、零课程写；它只提供处理效果，不跳过完整flow的上下游校验。

## 6. DTO与HTTP契约（后端先定稿）

新 `src/shared/prompt-flow-contracts.ts`；现有单节点DTO/API原样保留。以下为必需字段约定，实施时可补有限展示元数据但不能让前端推导运行真值。

```ts
type FlowKind='adaptive-activity'|'compat-version';
type FlowStatus='queued'|'running'|'succeeded'|'failed'|'interrupted';
type StepStatus='pending'|'running'|'succeeded'|'failed'|'skipped'|'seeded';
interface FlowTransferRevision {revisionId:string;transferHash:string;bundle:FlowTransferBundle;}
interface FlowStartInput {
 clientRequestId:string;flowKind:FlowKind;startNodeId:PromptNodeId;
 promptBundle:PromptBundle;transferBundle:FlowTransferBundle;
 contextSource:'example'|'custom';startContext?:unknown;
 seedHistory?:{previousSummaries:string[];history:Array<{source:ContentSource;summary:string;coveredGoals:string[]}>};
 continuationMode:'first-slot-only'|'independent-seed';
}
interface FlowPreview {
 flowKind:FlowKind;startNodeId:PromptNodeId;promptHash:string;transferHash:string;
 contextSource:'example'|'custom';steps:FlowStepTemplate[];edges:FlowEdgeTemplate[];
 maxAICalls:number;minAICalls:number;versionCount:number|null;slotCount:number|null;
 selections:FlowSelections;processedSeed:unknown;warnings:string[];
}
interface FlowStepRecord {
 stepId:string;templateStepId:string;kind:'ai'|'process'|'condition'|'gate';
 nodeId:PromptNodeId|null;operationId:string|null;status:StepStatus;reason:string|null;
 startedAt:string|null;finishedAt:string|null;durationMilliseconds:number|null;
 inputHash:string|null;outputHash:string|null;requestHash:string|null;
 responseHash:string|null;artifactAvailable:boolean;issues:string[];
}
interface FlowTransition {
 eventId:string;seq:number;edgeId:string;fromStepId:string;toStepId:string;
 status:'entered'|'completed'|'skipped';at:string;reason:string|null;
}
interface FlowRun {
 flowId:string;flowKind:FlowKind;startNodeId:PromptNodeId;status:FlowStatus;
 promptHash:string;transferHash:string;executionHash:string;model:string|null;
 activeStepId:string|null;activeEdgeId:string|null;revision:number;
 maxAICalls:number;actualAICalls:number;steps:FlowStepRecord[];transitions:FlowTransition[];
 contextSource:'example'|'custom';selections:FlowSelections;
 startedAt:string|null;finishedAt:string|null;durationMilliseconds:number|null;
 validation:{scope:'single-activity'|'one-version';structural:'passed'|'failed'|'not-run';
   deterministic:'passed'|'failed'|'not-run';semantic:'not-run';issues:string[]};
 error:{code:string;stepId:string|null;message:string}|null;
}
```

FlowSelections包含请求的version/slot selector、实际选中id/index、总数或null、continuationMode、source='generated'|'example-seed'|'custom-seed'。source不能由浏览器覆盖后台派生结果。step detail单独GET返回完整真实input/output/request/raw/normalization/gate结果与对应hash，默认run摘要不重复大原文。快速处理步骤即使GET未捕获running，也保留完整steps与带from/to执行身份的transitions，轨道可选回看真实产物；不补演浏览器假阶段。

新路由prefix `/api/prompt-workbench`：

| route | request / response | 行为 |
| --- | --- | --- |
| GET /flow-workspace | registry、allowed起点、transfer defaults/active/draft/history、safeOps白名单、provider | 0AI、空root0写 |
| PUT /flow-config/draft | {expectedDraftRevisionId:string\|null,bundle}→workspace | validate + CAS；400/409可读code/message |
| POST /flow-config/activate | {expectedDraftRevisionId,expectedActiveRevisionId}→workspace | 独立处理配置启用，不启用prompt，不生成 |
| POST /flow-config/restore | {expectedDraftRevisionId,revisionId}→workspace | builtin-flow-default或已知history→draft |
| POST /flow-preview | FlowStartInput去clientRequestId→FlowPreview | 完整输入校验及计划/已知处理预览，0AI |
| POST /flow-processing-preview | {transferBundle,templateStepId,inputSource:'example'\|'custom',input?}→实际处理输入输出/hash/warnings | 同一解释器，0AI，不能调AI步骤 |
| POST /flows | FlowStartInput→FlowRun（202） | 前置合法且provider可用后durable reservation；排队 |
| GET /flows/:flowId | FlowRun | 只读轮询，无恢复外呼 |
| GET /flows/:flowId/steps/:stepId | 实际step详情 | 同run受控ID，404未知，不接受路径/URL |

POST contextSource=custom要求startContext存在；example禁止同时提供custom startContext。非法起点/branch/结构/配置400，key不同体409，provider缺失503，损坏持久数据409 RECOVERY_REQUIRED。same-key已存在结果即使provider关闭可回读；错误统一 `{code,message}`。不提供resume/继续生成/取消途中再发模型的接口。

## 7. 冻结、持久执行与故障语义

每次POST在首个await前复制必要输入、promptBundle、transferBundle并验证；同步形成immutable execution snapshot。包含两个完整bundle、有效start seed、固定workflowVersion/gateVersions/selection/continuationMode以及canonical hash；executionHash覆盖它们。本轮不改旧inputHash或正式manifest。配置启用/页面编辑不能改变正在运行的request、原草稿或后续处理。

存储与正式144文件完全分离：`runtimeRoot/prompt-workbench/flow-config/{revisions,pointer.json}`、`runtimeRoot/prompt-workbench/flows/{flowId}/{snapshot.json,run.json,events,steps}`、`flows/reservations/<server-hashed-client-key>.json`。server只构造固定路径，输入不含磁盘路径/URL。首次实际运行归档prompt/transfer完整快照；启动/GET不写默认。

单runtime一个服务实例/单writer为首轮部署契约，沿既有manager串行锁/CAS；不声称支持跨进程共享root水平扩展。reservation先完整snapshot/初始ledger持久，再发布key预约，只有新预约创建者调度。same-key+same canonical输入payload复用同flowId，不同体409；预约payloadHash仅覆盖经校验的提交字段，不含新生成flowId/隔离身份/时间，避免同key重提因服务器随机值误判冲突。未发布预约的孤立目录不可执行、history不冒充真实run。

每步骤先写input与state.running，再执行；AI在complete前还必须写request和不可变callStarted记录，持久失败0外呼。真实raw先存原字节/hash，再parse/gate；输出及step成功持久后才走下一edge。处理失败保留所有已完成上游；下游pending/未执行，不自动灌示例继续。同一执行只调用每AI节点一次。

进程重启将残留queued/running run标interrupted（保留已有raw、callStarted与全部产物），0自动外呼、0续跑；同key回看仍interrupted。raw收到而final ledger未写也保留真实原文，不能追认“成功完成”。用户若要再次运行只能显式新run/key或显式新起点+完整seed，并在UI说明这是新收费尝试，不是重试不计费。

GET只读快照/日志，不repair课程、不触发task。事件采用递增seq/revision与真实timestamps；run.json原子checkpoint，step artifacts完整temp→原子发布，reader不读半文件。由事件权威状态驱动activeStep/edge；损坏必需snapshot/artifact/hash failclosed，不能以最新配置或例子兜底。成功终态先持久，再显示。保存原文或ledger失败也必须停止后续外呼。

## 8. 网页体验与真实动画

保留现有九AI节点配置图和独立“当前节点1次试跑”。新增显式流程图层/控制条：flowKind、startNode、example/custom完整seed、版本/槽selector、independent-seed开关、冻结prompt/transfer两个hash、调用上限及“运行流程试跑”。不增加任意画线/graph编辑。

processing节点可点：左侧固定op/保护字段，配置区label+typed映射/selector，侧栏可预览/保存/启用独立处理配置；“输入输出”展示服务端真实产物，“运行记录”展示此次step而非当前working。只读decode/normalize/gate/condition明确标代码保护。

运行高亮只来自GET实际activeStepId/activeEdgeId，选中节点不改变执行光标。进入真实edge才播放传递动画，AI waiting使用真实开始时间；条件跳过虚线+reason。GET断线停止流动并标状态待确认，恢复GET继续查看不重跑。reduced-motion关闭动画，live-region只播阶段改变，不每秒播计时。

前端flow状态与旧trial状态分离，URL `flowId` 刷新只GET，`trialId`回看保持独立；同时存在查询参数时显式mode决定显示，不能两个poller抢进度。POST未知结果保留同key+原payload，只有显式同key查询式重提交，不生成新key试探。换flow/离页清理poll，迟到response不得覆盖新flow/step；GET step详情也校验generation/id。失败保留旧产物，后续编辑只影响下一次运行。

桌面/390px、画布pan/zoom/fit、侧栏宽度与关闭焦点、键盘/reduced-motion沿现有能力。流水轨道显示AI/处理/条件/门类型、真实步骤状态、跳过原因和已调用数；不把skipped/seeded计作模型完成。

## 9. 文件边界、测试与交付门

后端建议新增 `prompt-flow-contracts.ts`、`prompt-flow-registry.ts`、`prompt-flow-transfer-config.ts`、`prompt-flow-transfers.ts`、`prompt-flow-store.ts`、`prompt-flow-service.ts`、`prompt-flow-routes.ts`、`defaults/flow-transfers.json`。复用/最小export正式pure helpers，app接同一gateway/source及隔离root。单节点service/API保持原样。具体必要拆分由计划控制，不用大文件塞所有逻辑。

后续实施拆两个顺序task：Task1后端DTO/transfer配置+durable执行+真实HTTP测试，独立source gate通过后；Task2前端处理中间节点、配置与动画、typed client和浏览器。共享DTO由Task1先锁定，不能前后端各发明字段。Root负责完整测试/build/异cwdJSON/浏览器/4450安全接入，不提前假成功。

最低有意义测试：

1. 全部起点/schema条件/空契约/坏originalRequest/未知路径/越界selector预览与POST拒绝；前置失败0gateway、0预约。默认版本/槽0、实际数量来自生成，不靠fixture预判。
2. 实际录制gateway返回前一节点唯一marker，下一request必须来自它且同compiler；改safeOps实际改变允许目标字段，保护来源/hash/gate不能改。processing-preview与执行同输入同输出。
3. compat带真实references夹具：模型userSources故意不同，保留decode前错来源与materialize后实际sourceLabels/hash；下游outline收到正式回填契约，外包contract/坏schema失败停止，safeOps不能覆盖，0额外call。默认adaptive5calls，符号条件6calls；draft/editor起点2/3、1/2；compat3calls、answer-judge不偷调；false复核记录skipped。任一中间失败停止下游，无retry或第二模型审阅。
4. 可修draft缺completionRule/坏questions仍进入editor；坏JSON/null/空root不进入；finalnormalize只现有安全改动，assessment body/coverage/ID守恒真拒绝；真实final gate失败不能run成功。
5. 配置/seed在await期间变更不漂移；editor收到逐字冻结originalRequest；保留旧18golden/正式调用数及现有9node trial tests。
6. 指针CAS/immutable可见性/持久失败gateway前0调用；同key并发/重启/网络未知结果最多同run调用数；response raw/hash原字节，crash时interrupt且0重调；损坏不补样本。
7. 原正式runtime文件hash不变，flow对象只在隔离root；没有approve/session/attempt/completed；后槽independent-seed不伪造前置证据。
8. UI真实step/edge动画与unknown counts、process输入输出/冻结hash、失联停止/reconnect GET、URL刷新0POST、竞态防串、dirty配置/409保留、独立trial调用不变、移动与无动画可用。

验收交付包含实际可打开页面、默认配置路径、每起点操作demo、处理修改的真实下游影响记录、一次明确原创seed、隔离recording gateway的完整真实服务/HTTP/处理执行链原文及失败证据（软件全链证据，不是真实模型教学样本）。正式jobs terminal和原文件hash记录后才升级4450；配置启用不自动跑课。本feature默认不做真实AI外呼、不要求新增付费模型样本；录制gateway仅返回明确标记的原创测试响应，仍经过全部实际生产helper与gate，不能称之为大模型质量验收。浏览器只有显式运行按钮才能请求运行；本轮软件浏览器环境同样使用隔离recording gateway。通过软件门不能删旧教学质量FAIL或声称已经达到原HTML；真实内容质量另行授权/审阅。

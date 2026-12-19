# AI 提示词节点工作台实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** 将全部九个AI节点提示词外置为可版本化文件，提供网页节点阅读编辑、与生产同源请求预览及显式隔离试跑。

**Architecture:** 固定节点registry和纯request compiler复用生产上下文组装，受限模板/保护字段与代码gate保持。immutable bundle及draft/active指针提供热启用，生产每完整操作捕获同版本，外呼前记录配置来源；试跑直接单节点一次gateway，独立存储。

**Tech Stack:** TypeScript / Node24、React / React Router、Fastify、Zod、Vitest，原生JSON文件与CSS，无新依赖。

**Spec:** ../specs/2026-10-09-prompt-workbench-design.md（已通过子代理设计审阅）

## Global Constraints

- 固定nodeId：course-contract、learning-design、course-outline、version-content、activity-plan、activity-draft、activity-editor、activity-assessment、answer-judge。
- PromptBundle={schemaVersion:1,baseProfile:"accepted"|"development",texts:Record<string,string>}；默认accepted来源3653eb9b，development来源0f432042/823fbd4b。
- 正式无active pointer用accepted；实验默认只有显式恢复草稿并启用后生效，不自动激活。直接构造generator缺省development是开发兼容接缝，生产显式管理source。
- 正常Activity2calls、conditional symbolic3calls与已有contract/judge重试次数保持；不实施5call语义闭环。
- 输入/配置在第一次await前捕获；contract外层自动自纠和outline嵌套同snapshot。新完整attempt可取新active，不能混用以前阶段。
- 外呼前持久immutable bundle及nodeId/bundleHash/requestHash/操作关联，失败零外呼；生产judge不留原文/反馈正文。
- GET/preview/save/activate/restore零AI；trial用户显式点击且最多1call，保存真实原文/hash/时间，不发布、不答题、不修改课程。
- 不改旧inputHash/已发布manifest、不伪造旧prompt来源、不改规则引擎/required adaptive禁AI升级/分支或schema。
- 全程既有工作树 C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack，分支codex/adaptive-activity-learning，源审、类型/构建与实际验收后才更新4450，不合并推送。

## Review Focus

- 保存与启用并发：相同expected revision不能两边静默覆盖，失败保留working。
- active在await或outerretry之间改变：同operation请求仍同bundle，下一新operation才读取新active。
- 默认基线及异cwd部署：UI与正式source为accepted全文，开发实验system/user不会夹带；编译产物有完整JSON。
- 未声明/恶意模板变量、保护段、路径及伪造revision：拒绝配置或输入，不eval、不读任意文件、不泄env/key。
- 试跑刷新/重复POST/进程中断：同key最多一次外呼，记录原文；恢复不自动重试，不把shape验证叫质量验收。

## 文件及责任

后端代理负责Task1与Task2产品源码/测试：src/shared/prompt-contracts.ts；src/modules/prompts/{prompt-catalog.ts,prompt-bundle.ts,prompt-compiler.ts,prompt-examples.ts,prompt-store.ts,prompt-workbench-service.ts,prompt-routes.ts,defaults/*.json}；所有生成器/工厂/必要freeze接缝，src/server/app.ts和tsconfig.server.json。

前端代理负责Task3：src/web/api/prompt-client.ts、src/web/pages/PromptWorkbenchPage.tsx、src/web/app/App.tsx、src/web/styles.css及tests/web对应tests。

root负责Task4：独立跨模块HTTP验收tests/acceptance/prompt-workbench.test.ts、真实浏览器及现有4450启动/文件哈希验证、docs/superpowers/progress/prompt-workbench/证据。root不同时编辑代理owned源码。独立reviewer不实现，逐任务审阅并给PASS/阻断。

## Task 1：默认文件、编译器及全部生产节点外置

**Files:**
- Create: src/shared/prompt-contracts.ts；src/modules/prompts/prompt-catalog.ts、prompt-bundle.ts、prompt-compiler.ts、prompt-examples.ts、defaults/*.json；tests/prompts/prompt-compiler.test.ts。
- Modify: src/modules/syllabus/ai-contract-generator.ts、ai-learning-design-generator.ts、ai-outline-generator.ts、grounding.ts、outline-provider.ts、syllabus-service.ts/相关generator接口；src/modules/generation/oneshot-version-generator.ts、version-generator-provider.ts；src/modules/adaptive/ai-adaptive-generator.ts及必要接口；src/modules/learning/answer-judge.ts；tsconfig.server.json。

**Interfaces:**
- Shared DTO：PromptNodeId上述精确联合，PromptBundle上述对象；PromptRevision={revisionId:string,bundleHash:string,bundle:PromptBundle}。
- PromptWorkspace={nodes:PromptNodeDescriptor[],edges:PromptEdge[],parts:PromptPartDescriptor[],defaults:PromptRevision,active:PromptRevision,draft:PromptRevision|null,history:PromptRevisionSummary[],provider:{configured:boolean,model:string|null}}。nodes含id/title/purpose/condition/inputSources/outputDescription/retryDescription/exampleContext；edges={from:PromptNodeId,to:PromptNodeId,condition:string}；parts含key/title/editable/nodeIds/variables；history含revisionId/bundleHash/title/sourceCommit/createdAt及baseProfile，builtin项标源。
- PromptSource={capture():PromptSnapshot,recordUse(snapshot:PromptSnapshot,nodeId:PromptNodeId,request:AIGatewayRequest,operationId?:string):Promise<void>}，capture同步。PromptSnapshot包含immutable bundle/bundleHash/revisionId。
- Export createPromptSnapshot(bundle:PromptBundle):PromptSnapshot、validatePromptBundle(bundle:unknown):PromptBundle、ACCEPTED_PROMPTS/DEVELOPMENT_PROMPTS、compilePromptRequest(nodeId:PromptNodeId,context:unknown,snapshot:PromptSnapshot):AIGatewayRequest、examplePromptContext(nodeId:PromptNodeId):unknown。
- 各生产generator使用同compiler/纯builder，工厂接受可选PromptSource；freezePrompts可选返回同类型绑定snapshot新generator，不改显式fake/null。recordUse在真实complete之前await，同operation所有request对应同snapshot。

- [x] **Step 1: 写红测试。** 比较9节点原始基线请求与迁移编译的system/user/thinking；accepted与development的adaptive布局分别按原提交捕获fixture，不手改参照。合法配置允许更改指定指导文本且实际请求变化，未知key/变量、cycle、protected变更失败。gateway首await改变active/caller上下文，后阶段保持原snapshot；contract外层自纠/outline嵌套同配置；symbolic守恒、AIjudge解析重试不回归。断言recordUse失败gateway计数0。
- [x] **Step 2: 运行并保存RED。** pnpm exec vitest run tests/prompts/prompt-compiler.test.ts；真实看到缺模块/方法或行为失败，日志D证据目录。
- [x] **Step 3: 实现默认JSON/严格编译及生成器接线。** 受限变量只按catalog声明值/共享片段替换，JSON结构token依法序列化，不eval。代码业务数据及grade保持；人工prompt/system/user指导/共享retry规则全部来自配置。accepted/development布局保护按各来源校验，不能accepted换system却夹带实验user字段。产出上述共享DTO供Task2/3。
- [x] **Step 4: focused、既有generator/adaptive测试与类型检查。** pnpm exec vitest run tests/prompts/prompt-compiler.test.ts tests/adaptive/adaptive-assessment-review.test.ts tests/generation/oneshot-prompt-contract.test.ts tests/syllabus tests/learning/answer-judge.test.ts（现有实际文件按rg定位，不造不存在命令）；pnpm typecheck。实际suite保留grade/fake/null/外层自纠行为。
- [x] **Step 5: 子代理独立源审Task1 PASS后本地提交。** 未PASS则定点修复再审，不能以mock输出声称教学质量通过。

## Task 2：配置管理、真实预览及隔离试跑API

**Files:**
- Create: src/modules/prompts/prompt-store.ts、prompt-workbench-service.ts、prompt-routes.ts；tests/prompts/prompt-store.test.ts、prompt-routes.test.ts。
- Modify: src/server/app.ts及Task1shared DTO（仅补本任务响应类型，不改已约定字段）。

**Interfaces:**
- PromptWorkbenchService implements PromptSource；static async open({root:string,gateway:AIGateway|null,model:string|null}):Promise<PromptWorkbenchService>；root=runtimeRoot/prompt-config，trials独立runtimeRoot/prompt-workbench/trials（构造显式trialsRoot，不能由API指定路径）。
- workspace():Promise<PromptWorkspace>；saveDraft({expectedDraftRevisionId:string|null,bundle:PromptBundle}):Promise<PromptWorkspace>；activate({expectedDraftRevisionId:string,expectedActiveRevisionId:string}):Promise<PromptWorkspace>；restore({expectedDraftRevisionId:string|null,revisionId:string}):Promise<PromptWorkspace>。
- preview({nodeId,bundle,context?}):Promise<PromptPreview>，PromptPreview={nodeId,bundleHash,request:{system,user,providerThinking?},contextSource:"example"|"custom",warnings:string[]}。
- startTrial({clientRequestId:string,nodeId,bundle,context?}):Promise<PromptTrial>；getTrial(trialId:string):Promise<PromptTrial>。PromptTrial含trialId/nodeId/bundleHash/requestHash/model/contextSource/status:"queued"|"running"|"succeeded"|"failed",startedAt/finishedAt/durationMilliseconds/null,rawResponse:string|null,responseHash:string|null,parsedOutput:unknown|null,validation:{status:"shape-passed"|"shape-failed"|"not-run",issues:string[]},error:string|null。任何shape-passed不等教学PASS。
- GET /api/prompt-workbench；PUT /draft；POST /activate、/restore、/preview、/trials；GET /trials/:trialId；写入请求strict字段检查。409冲突、400配置/context非法、503真实provider缺失、404trial/revision未知；禁止任意文件/URL参数。
- BuildServerOptions新增promptTrialGateway?:AIGateway|null及promptTrialModel?:string，用于隔离测试；undefined环境装配，null显式关闭。正式generators同service source，保留旧fake/null接缝。

- [x] **Step 1: 写红测试。** 空root GET返回accepted active/draft:null且零文件/AI写入；save后active不动；activate双expected冲突；两个并发save相同expected仅一个成功，原子指针和immutable bundle有效；restore default/development/history仅draft；坏hash/保护段/变量/路径拒绝；录配置外呼前留证失败零AI；生产judge记录无原文。
- [x] **Step 2: route/trial RED。** preview编译deep等正式compiler零gateway；POST trial留request/bundle/raw/time/hash只有一call；same clientRequestId+same payload重复和并发均同trial，不同payload409；POST reservation先原子落盘再异步跑；失败留错误无伪raw；重启遗留queued/running标failed且不自动gateway；custom context非法先400、没有生成。运行pnpm exec vitest run tests/prompts/prompt-store.test.ts tests/prompts/prompt-routes.test.ts保存RED。
- [x] **Step 3: 实现store/service/routes并注入真实source。** 内容hash采用canonical JSON确定性规范化（对象key排序，数组顺序保留，字符串不修饰），对应同内容同revision。默认bundle外呼时才归档。mutation串行锁内重新检expected，pointer采用同目录temp写→rename，hash revision先存后指针，失败不更新cache；不接受API磁盘路径。启动只读取/recover试跑，不触发生产生成。trial请求输入/校验→幂等reservation落盘→异步1complete→先raw持久再解析/shape→更新结果。节点shape复用既有schema，未适用明确not-run。
- [x] **Step 4: 验证全部新测试、HTTP保护边界与typecheck。** 保存日志，确保GET/preview/save/activate/restore零课程写入/零AI。待Task1/2合同类型稳定即可解锁Task3并行。
- [x] **Step 5: 独立Task2源审PASS后本地提交。** 源审必须检查activation与productionsource同对象、trial1call/幂等/重启不中AI、default accepted与protected限制，非仅路由mock。

## Task 3：网页节点编辑、预览与效果回看

**Files:**
- Create: src/web/api/prompt-client.ts、src/web/pages/PromptWorkbenchPage.tsx；tests/web/prompt-client.test.ts、PromptWorkbenchPage.test.tsx。
- Modify: src/web/app/App.tsx、src/web/styles.css、tests/web/App.test.tsx；课程库入口只在现有页面加链接。

**Interfaces:**
- PromptClient={workspace(),saveDraft(input),activate(input),restore(input),preview(input),startTrial(input),getTrial(trialId)}，Promise返回Task1/2共享DTO，导出promptClient常规fetch实例，页面可注入测试client。
- route /author/prompts，制作导航标“AI 提示词”。node button accessible label为中文title；上下文选默认原创示例或显式custom JSON，编辑JSON不自动请求。

- [x] **Step 1: 页面/client RED。** 模拟精确workspace，9nodes/条件/readonly保护段显示；选择节点与编辑无trial调用，切节点不丢working；预览真实compiler结果/context来源显式且不触发AI；dirty禁activate；save/activate409保留working且不显示成功；restore当前default和experimental/history生成draft显示未启用；emptyprofile/providerdisabled表现正确。client断言URL/body/错误映射及空/非法response失败。
- [x] **Step 2: trial RED。** 点击“真实试跑当前节点（1次AI调用）”才POST；busy禁重复；未知POST结果用同clientRequestId显式重试、不autoPOST；GETpoll终态停止，离开unmount停止poll；URL中trialId刷新继续GET回看且不POST；raw/hash/model/time显示，shape-passed文案仍“未作完整教学验收”。
- [x] **Step 3: 实现页面和typed client。** 固定节点轨道，编辑共享fragment也说明影响其他node；textarea只editable，source/profile/readonly变量可看。working/draft/active分明，错误不清空输入；只activate已保存版本；restore有dirty时保留working并提供先保存/撤销操作，不静默丢弃。Desktop两列、<=700px一列，代码/JSON长行局部滚动不撑破屏。
- [x] **Step 4: 页面/client/App测试、typecheck、build。** 不新增图形库；现有制作/学习/完成版本详情导航保留。
- [x] **Step 5: 独立Task3源审PASS后本地提交。** 重点实际用户操作有无隐式AI/错误启用/数据丢失以及移动布局。

## Task 4：跨层及真实验收与上线

**Files:**
- Create: tests/acceptance/prompt-workbench.test.ts（root独占）；D docs/superpowers/progress/prompt-workbench/{progress.md,验证日志,截图与真实trial记录}。
- No concurrent production edits by root；修复派回所属实现者后再审。

- [x] **Step 1: 真实HTTP跨层fixture。** 注入recording gateway，生成器直接用同service source；修改可编辑片段保存/启用，新operation真实request变；改变active于首call await中，多call frozen；reload root后同active持久有效；readonly旧课程文件SHA不变，保存/启用/试跑不写课程。不以mock响应当教学质量证明。
- [x] **Step 2: 完整回归、typecheck、build、diffcheck。** pnpm test、pnpm typecheck、pnpm build；确认dist/server/modules/prompts/defaults所有JSON；从另一cwd执行node import编译模块snapshot/preview成功，无仓库绝对路径。独立whole-change源审PASS，修复后必要复测。
- [x] **Step 3: 浏览器在隔离runtime验收完整页面。** 使用browser skill实际click/edit/preview/save/activate/restore/单节点trial与refresh。隔离recording gateway先检查功能，真实配置仅1次原创demo节点试跑，明确记录真实model/raw/time/hash与shape状态，零正式教材/作答外发。图、键盘、desktop/390px手机截图，确认无全页横溢、无浏览器错误。
- [x] **Step 4: 4450安全加载。** 确认所有正式job terminal和144原文件hash；只停止已验证node.exe/start-cfa-learning.ts/cfa-adaptive/4450 PID；用原env/provider/start脚本和新dist启动。buildServer无pointer source必须accepted3653，确认active API和原course/v2/details可访问，无课程生成/答题POST；只read工作台/生产source视图，试跑证据来自隔离runtime。记录新增管理文件与原144不变，不能说runtime总数始终不变。
- [x] **Step 5: 独立验收报告、同步D/C文档、分支本地提交。** 提供访问URL、实际配置文件位置、中文操作步骤。明确节点试跑≠整门教学质量PASS；不重写旧课程、不合并推送。全部必要测试及实际UI完成后才称可验收。

## 执行选择

按用户既有明确授权采用当前session子代理实现：后端Task1→独立审阅→Task2；前端在DTO锁定后与Task2并行Task3；root做Task4，独立reviewer做每门及最终审阅。先独立计划PASS再实施，无进一步人工审批；变更超出spec则记录可逆ruling并review，不默默改变AI调用预算。

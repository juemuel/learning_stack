# AI 创作提示词配置与节点工作台

## 目标及授权流程

用户要把整个AI创作流程的prompt拆成配置文件，网页按节点展示和编辑，方便维护、查看效果。优先保持现有两次Activity调用，不实施另议的五次质量审阅闭环。所有正常流程、条件分支、已有重试预算和代码评分不因配置迁移改变。

按用户此前明确要求：子代理审阅设计，通过后创建plan，再交子代理审阅，通过后执行直到可验收。沿用此审阅授权，不反复人工确认，但不跳过设计/计划/源码/真实界面验收。当前设计源于backend-inventory.md及frontend-inventory.md。

## 选择方案

选择文件配置+固定真实流程图+受控编辑/预览/隔离试跑。只拆system常量不足以覆盖user指令和共享规则；任意拖拽编排会改变运行管线与调用预算，不在本需求。网页以节点选择和编辑为主，不增加图库依赖，不用图形DSL执行任意代码。

## 九个节点与固定关系

固定nodeId：course-contract、learning-design、course-outline、version-content、activity-plan、activity-draft、activity-editor、activity-assessment、answer-judge。

课程意图→course-contract→批准契约→course-outline。旧链在无approvedContract时先learning-design，再course-outline；已有批准契约时跳过该节点。版本可走version-content历史一次性路径，或activity-plan→冻结线性plan→activity-draft→activity-editor。traditional-symbolic-learning且当前goal/coverage涉及分类、编码或关系才追加activity-assessment，保持原正文/coverage/题目身份守恒。answer-judge是学习阶段可选语义判定辅助，不算创作正文节点，图上另轨显示。

contract既有校验失败自纠最多2次、answer-judge解析失败最多2次及网络不重试的行为保持。图由后端真实registry返回，显示每节点目的、触发条件、输入来源、输出、重试策略和引用片段。图不可增删、重排或任意连线。

## 配置与编译

默认文件放apps/learning-studio/src/modules/prompts/defaults/，九节点及共享片段JSON，显式JSON import with {type:'json'}；tsconfig.server启用resolveJsonModule使tsc复制资产，开发tsx/部署node均不依赖cwd。前端只经API读取服务端配置，不直接导入server资源。

PromptBundle为{schemaVersion:1,baseProfile:"accepted"|"development",texts:Record<string,string>}。baseProfile只标明受保护布局基线，不是模型或流程选择器；布局/保护字段按对应已知基线校验，网页不能自由改profile，只能恢复已知默认/历史版本为草稿。提示片段包括全部system、user的人工指导/标签/修改指令、adaptive教学风格/checklist/输出规则/evidenceBrief、引用边界与自纠指令，不能迁移后仍藏一份真正生效的硬编码提示词。中文/英文默认文字完整保留，迁移第一步不顺便重写教学风格。

描述每个key归属节点、可编辑性、支持变量。共享文本与模板通过受限命名变量替换，不使用eval/Function/任意脚本，不从模板读任意文件或URL；未知变量、循环引用、缺必需key/未知key、超长与空必需内容拒绝。占位符名称及上下文结构受节点白名单约束。代码所有身份绑定、允许题型、评分逻辑、固定输出结构、引用隔离、pipeline条件及完成gate保持；输出schema/封闭词汇在默认配置作为只读保护片段，API不能修改该部分，网页显示其内容和优先级。

生产generator与网页preview调用同一组纯request builder/compiler。各generator可注入PromptSource，缺省内置默认，保留旧显式注入fake/null测试接缝；服务器环境装配统一接到同一PromptSource。各基线迁移的每节点system/user及providerThinking须与各自明确的原构造深等（除不发送模型的独立配置诊断），不产生额外AI调用。

## 版本、生效与运行固定

bundle采用规范内容SHA256作为bundleHash/revisionId，不可变配置文件保留到runtimeRoot/prompt-config/revisions，draft/active为原子指针。GET只读、没有pointer时管理服务和正式生产PromptSource使用accepted内置基线，不在启动/浏览时自动写默认或触发生成。development内置配置作为显式可选择恢复的实验草稿来源，在history标注来源和未验收；无draft pointer时仍返回draft:null，不伪称已保存。保存草稿不会生效，启用已保存草稿只更新指针和内存source；后续新操作读取新active，无需重启。历史/默认恢复只生成草稿，再单独启用，不改已发布课程。

一次完整generate/judge操作在第一次await前捕获配置和必要输入，所有阶段及内部自动重试用同一个immutable snapshot。contract服务外层自纠属于同一次创作operation，也须在外层捕获一次并通过固定source/冻结generator复用；outline缺契约的learning-design与outline同一次snapshot。不能每次gateway.complete热读active。允许新增可选freezePrompts接口，但不可改变显式注入fake/null行为。

异步job的恢复当前重跑完整生成链，不续接上次部分draft；明确按执行attempt记录配置，不把恢复前后请求混成一组。同一执行attempt各阶段固定bundle，启动恢复若创建新attempt可取新的active，但必须保留上次attempt/config来源并清楚记录，不复用上次阶段内容或旧审阅结果。显式用户重试也作为新完整attempt，可使用当前active，便于修复未发布内容。不要承诺跨attempt总用旧配置。

旧frozen inputHash和published manifest不修改，不为旧快照补造prompt来源。新真实请求另记nodeId、bundleHash及requestHash，并保存被使用的immutable bundle，使adaptive现有job/attempt/requestHash可关联其配置。诊断不把bundleHash当原inputHash。生产answer-judge沿用不持久化学员原文/反馈正文要求，只能记录不含内容的配置/请求摘要。留存失败不能默默标为可复现成功。历史未记录来源明确未知。

## 管理接口及工作台

路由/入口：/author/prompts，制作导航和课程库可进入。服务地址/api/prompt-workbench，runtimeRoot存在时注册；provider缺失仍可编辑/预览，真实试跑明确不可用。

GET概览返回固定nodes/edges/parts、defaults/active/draft、revision历史及provider configured/model（不含密钥、env或带凭证URL）。PromptRevision={revisionId,bundleHash,bundle}；parts描述包含key/title/editable/nodeIds/variables，nodes带示例上下文。

PUT /draft：{expectedDraftRevisionId:string|null,bundle}，严格验证全部配置，乐观锁，创建immutable revision并原子更新draft。POST /activate：{expectedDraftRevisionId:string,expectedActiveRevisionId:string}，仅启用相同已保存草稿，双指针冲突409，零生成。POST /restore：{expectedDraftRevisionId,revisionId}，已知hash或builtin-default，恢复成draft，零生成。读和写不能接受任意磁盘路径/模型参数/URL，修订hash格式固定。

POST /preview：{nodeId,bundle,context?}，使用working内容或已保存版本，由同一生产builder返回最终system/user/providerThinking、bundleHash、context来源/条件/提醒；无context用显式固定原创demo。context提供时按节点实际结构校验，缺前置draft/contract不编成真实上下文，400带可读路径；示例数据可用于展示，但必须标示“示例上下文”，不能称当前正式课程或真实历史请求。preview无gateway.complete、无课程/session mutation。

网页采用节点轨道+选择详情。详情包含可编辑system/user指导/共享片段、变量及组装规则，代码固定段只读。working、saved draft、active三个状态区别清楚；切节点保持修改，未保存时不能启用；保存/启用冲突保留working并提示重新载入，不能静默覆盖。可撤销本地修改、恢复默认/历史为草稿。schema、grade、上下文真值由后端保护，不让UI假装它们可以随意编辑。

## 显式单节点真实试跑

支持“真实试跑当前节点（1次AI调用）”，默认示例上下文，也可明确输入合法custom context。只调用生产同一compiler+既有配置HttpAIGateway一次，不调用具有隐藏重试的judge()/contract流程。清楚说明是孤立节点效果，不是完整链验收；依赖节点输入由demo/custom提供，没有假装AI生成了前置结果。此功能不增生产预算，只有用户点击才外呼。

POST /trials：{clientRequestId,nodeId,bundle,context?}，返回trialId/状态；相同key与相同payload幂等，key冲突409。GET /trials/:id轮询。试跑记录保存在runtimeRoot/prompt-workbench/trials，与正式课程完全分开，留snapshot、实际请求/响应、requestHash/bundleHash/responseHash、耗时、model及状态；不写正式course/plan/activity/answers/progress。原文不可手补。只解析完整JSON并按适用既有schema做形状校验，未完成正式质量gate必须标“仅节点试跑，未作完整教学验收”，不能用JSON可解析当质量PASS。

后台异步执行单次调用，失败友好显示，刷新可回看同trial；启动对遗留queued/running试跑标中断失败，不自动重试外呼。不自动比较生成两组，不双击并发或网络失败自动重复计费。真实response只在显式试跑留存，不能借此改变生产answer-judge的隐私策略。纯preview/save/activate/restore零AI调用。

首轮不新增整门课程生成或两组自动质量打分；后续可利用试跑记录做效果对照。真实教学质量验收继续靠实际内容，不是配置工作台功能通过就代表课程达标。

## 验收与交付

TDD验证配置完整/变量边界/保护字段、默认请求等价、dist JSON复制和异cwd读取、revision原子/乐观冲突、热启用后新operation用新配置、await期间active变化同操作不漂移、contract外层retry与outline嵌套固定、旧fake/null装配不外呼、节点描述与实际条件一致。

真实HTTP验证GET/preview/save/activate/restore无AI无课程修改；显式trial最多一次且真实compiler相同、幂等/失败/重启无自动外呼、原文hash一致、非创作grade保护。网页测试选择/编辑/保存/预览/启用/冲突与trial轮询，无隐藏AI；桌面/手机与键盘可用。完整回归、类型、构建通过，子代理源码审阅通过后用现有4450环境安全启动新工作台；启动前确认所有正式job terminal，不执行任何课程生成或答题。

实际浏览器验收完整工作流，可用隔离本地runtime和受控gateway验证，真实provider只做一个默认原创demo节点试跑（明确操作），保存原文及效果，不发送学习者作答或未授权教材。正式runtime原有144文件hash不变，新配置/试跑文件独立列明；不能声称未新增管理文件。默认active内容等价旧prompt，未经独立教学验收不把失败的生活化实验配置默认启用到正式4450；以此前正式已接受prompt为默认live基线，开发实验变更作为草稿可见、单独启用。

交付需有可访问页面、配置文件路径、操作步骤和真实效果记录，不止spec/plan。保留所有已有失败证据及现有课程结构、版本详情功能。未合并推送。

## 设计初审澄清（生效规则与外呼留证）

两份完整builtin配置来源明确：accepted源于managed worktree提交3653eb9b的真实默认构造（当前4450已接受服务基线）；development源于0f432042/823fbd4b的实验构造。当前差异集中adaptive体系。各配置记sourceCommit和规范bundleHash，迁移等价测试分别以该提交捕获的请求为参照，包括system、user字段/布局/规则/可选指导及providerThinking，不能只换system。protected user布局支持这两份已知基线的差异，但身份、字段来源、题型与评分仍由代码约束。恢复实验默认是显式创建development draft，启用还要另点，不在GET/启动时激活；恢复默认的builtin-default指accepted。普通直接构造generator缺省development是现有开发测试兼容接缝，正式buildServer统一显式注入管理source的accepted/active，不允许混用默认。

同步capture():PromptSnapshot取得已初始化内存cache中的不可变bundle，先捕获配置/必要输入，再开始任何await；启用原子持久后才换cache。新增可选freezePrompts():Generator固定source用于contract服务外层自动自纠，修改反馈文案由同snapshot配置编译；没有该方法的显式注入fake/null沿用原行为。outline嵌套learning-design与outline也使用同一捕获版。

任何生产外呼前，先持久化本次使用的immutable完整bundle及不含原文的nodeId/bundleHash/requestHash/operation-or-attempt关联记录，再调用gateway；builtin首次实际使用也如此。记录或bundle保存失败failclosed，零外呼。配置管理、preview、浏览不承担这个写入。snapshot在此之前已同步固定，await持久化期间active变更不能改变该调用或后续阶段。已有adaptive requestHash关联job/attempt保留；新记录独立存储，不改inputHash/已发布manifest。恢复是全新完整attempt，保留以前attempt来源，不复用旧阶段；必须能辨别本次实际bundle，而非事后以最新active补来源。生产judge只记hash/节点/配置来源，不保存学员原文或反馈文本。

固定grade保护仅承诺规则引擎、允许题型、AI judge触发/解析条件以及required adaptive禁止AI升级不变。修改可选answer-judge语义文字可能影响其AI verdict，这是该节点真实作用，网页清楚标明，不能承诺文字修改绝不影响可选判定。

# 真实 AI 质量推进记录

- 范围：原 CFA V2 HTML 前两 Step（TVM → 复利），不代表完整 Quant 版本。
- 真实 provider：dots3-note-prev，通过现有 HttpAIGateway 与 AIAdaptiveGenerator。
- 教学契约、大纲与测试作答由人工对照输入；规划、正文、题目全部真实 AI，未用手写正文替换。
- 原课程数据未写入；实际 buildServer 运行在临时 runtime；凭据只进程内读取，未输出或复制。
- 基线：3 次真实请求均保留输入、响应原文、hash、耗时；请求 1 规划覆盖集合不闭合；请求 2 规划通过；请求 3 正文把 coveredGoals 填成 slot.goal，门拒绝。没有可验收正文发布。
- 请求 3 还暴露教学问题：检查点直接复用已算出示例答案；解释题精确匹配一整段人工无法自由表达的答案；公式字段混入字面反斜杠 n；普通段落夹 LaTeX。
- 最小改动：保持确定性质量门严格，明确覆盖集合/逐字引用；要求完整参数与推导/意义/过程表/小实验；迁移题另用数值；原因理解用选择题；公式单独渲染；错后对要求针对实际误区修复。
- 提示词契约测试：分别看到失败，再修复，通过 10 项。
- iteration-1 正在实际 HTTP 双路径采样。累计请求由各 rounds 的 calls.jsonl 明确记账；未经独立教学审阅不能称达标。

## 第一次迭代

- 6 次真实请求（累计 9）：直接答对路径第一步发布，第二步因为跨 Activity 重复 blockId 拒绝；离线用原文、冻结输入与第一步快照复现，唯一问题为 same-run duplicate blockId。
- 错后对路径两步均发布，但教学仍有固定检查参数复用等缺陷；保留为未达标样本，不宣称通过。
- 根因：历史只有摘要，没有早期完整块 ID，模型使用 b1 等通用 ID 无法遵守跨 run 唯一要求。已把当前 slotId 派生命名空间作为生产请求显式输入，所有块/绑定/题 ID 必须使用该前缀，不放宽 ID 质量门。
- 英文长规则未能压住契约固定检查题的引导：在生产 builder 输入末尾加入中文关键规则，人工教学契约移除固定检查参数，保留同范围同难度能力目标；所有原始样本保留。
- 第二次迭代 4421 正在进行；已确认双向完整数值代入、百分比转换、计息期间口径、独立迁移题和原因选择题要求在冻结生产输入中。

## 第二、三次迭代与编译策略

- 第二次迭代 6 请求：直接答对路径两步发布但仍未达到固定基准；错后对第二步 JSON 数组闭合错误，原文保留，未发布。发现问题包括数值单位格式白名单不一致、指数含义遗漏。
- 有语义错后对补采样 2 请求：规划通过，首正文在 120 秒网络超时；没有完整返回响应可保存，失败计账保留。不宣称形成有效自适应对照。
- 第三次迭代 5 请求：直接对首正文缺 aiEnhanceFeedback，schema 拒绝；错后对两步真实发布且实际记录有意义的数值/选项错答，但格式提示直接示范了正确金额、错误数值别名可通过、后继正文未具体承接真实误解，独立评审拒收。
- 截至此时累计 22 次真实生成请求（21 次收到响应、1 次超时）；另有 1 次只读 /models 查询，返回仅 dots3-note-prev，没有可选 GPT 模型。
- 编译最小规则：只对真正缺省的 short-answer aiEnhanceFeedback 元数据补 false，不改教学正文/题干/答案/coverage；显式 true/null 不默改，其他缺字段不补。原文先存，每 job/attempt 的 normalization 差异不可覆盖，审计失败就不编译发布。不是新 AI 输出，变换将与真实调用分别记账。
- Adaptive 局部严格 JSON 编译：只接受完整 JSON（含 BOM 或完整 JSON fence），不从坏外壳/叙述中捞合法内层对象；共享 legacy parser 不改，非法数组不猜测修补。
- 真实测试驱动必须先保留实际 HTTP 判题结果，再核验预计错答确实 incorrect、预计正答确实 correct；后继模型外呼等待此核验完成，不把有效答案误标为 wrong 证据。
- 局部确定性门补充：格式提示直接 echo accepted 金额会拒绝；明确指定精度的单一金额题的数字别名不得代表不同数值（多合法数值问题不一刀切）。不替模型自动补答案。
- 生产请求末尾提供真实证据摘要，引用实际错答文字/数值与后来重试，不猜心理原因；契约允许时数值迁移优先唯一数值选择，另测因果理解，减少精确字符串判题脆弱性。这不证明独立书写推导或长期掌握。
- 第四次迭代固定 b8dcda53 生产版本，实际服务器 4424、临时 runtime，180 秒实验超时。含同风险可兑现/给定正利率假设、指数展开、无数字格式示例与上述编译/证据规则，开始两完整路线真实采样。
- 验证：33 项聚焦测试、生产 typecheck、实验脚本单独 TypeScript 检查通过；待真实样本独立教学审阅，不宣称已达标。

## 第四次迭代

- 5 次真实生成请求，累计 27 次（26 次返回、1 次超时）；模型列表只读查询仍另计。全部原始响应与输入 hash 保留。
- 直接答对路径：规划与 TVM 正文真实发布，实际测试答题 correct 后请求复利；复利 raw 的 activity.id 追加了 -activity 后缀，违反冻结 slot 身份而拒绝，未自动改 ID。独立审阅继续确认教学细节。
- 错后对路径：新规划通过，TVM raw 缺逐字章节“概念讲解”，实际门拒绝发布；没有伪造答题或假定后继自适应形成。
- 本轮不能验收。复利 raw 还未提供已要求的第三期变化实验，不能把只修 ID 当教学通过。
- 已补既有样本 viewer 脚本：读取指定 round 的真实临时 runtime，严格校验位于系统临时目录，显式禁用所有生成 provider（非 fake）、不 seed、不读取凭据、不额外调用 AI；最终构建后另起服务以读取新资源 shell，保留原快照与证据。

## 第五次迭代（进行中）

- 固定生产版本 8c9a2c58：请求末尾提供冻结身份/coverage/精确标题常量；观察实验明确与迁移检查分开。规划考虑当前蓝图范围内契约 progression 目的与 evidence，不分配范围外阶段。
- 人工对照契约显式增加“小实验”必需章节，对应原 HTML 已有实验及固定量表，不新增课程领域。独立审阅允许两步整体原因检查、数值选择题，不强制每步两题或固定第三期表格。
- 实际服务 4426，临时 runtime adaptive-real-quality-Pl9AXF；全新目录保留冻结输入，19 项 provider 回归、生产 typecheck、实验脚本 strict TypeScript 已通过。尚未收到完整结果，不能宣称达标。
- 诊断 viewer 已在隐藏进程 PID45956、4425 启动：仅展示第四轮已发布 TVM 样本，HTTP HTML/JS/CSS 均 200 且 JS 为正确 MIME；它不是教学达标页面。最终验收将选择通过的 runtime 并在最终 web 构建后另起新服务。
- 第五轮请求1规划通过（25.1秒），请求2 TVM发布（61.6秒）；规划将“小实验”标题显式分配到两步，正文实验改变5%为6%，说明106未来值/99.06现值相较原例的选择变化。完整教学裁定待独立审阅。

## 第五轮完整结果与第六轮启动

- 第五轮 6 次真实请求全部返回，两条路径各两步发布；仍因独立教学硬错拒收，发布并不代表教学达标。累计 33 次真实生成请求（32 返回、1 超时），另有 1 次只读 models 查询。
- 直接对复利正文出现单利错误等式（本金重复计入）、三年差额分解不完整、原因选择题非唯一真项；错后对正文出现利息来源期次描述错误和冻结实验 coverage 与实际实验不完全一致。全部原文、快照、真实 attempt 留存，不手改。
- 第六轮固定 c31cc540：生产已有规则明确逐等号复算、单利本金仅加一次、差额分解合计一致，不确定就准确相减；原因题只有唯一真命题，干扰项可反证；数值选项不给完整推导或正确/错误标签。未加入固定CFA数字、特定算式语法门或新通用语义解析器。
- 20项 provider 回归与 typecheck通过，父代理将按该SHA执行一次完整验证。第六轮真实服务4427/runtime adaptive-real-quality-msUAYn；请求1规划28.4秒通过，正文正在生成，不将未发生结果视为通过或失败。
- 第六轮结束5次真实请求：直接对两步发布但同风险/可兑现比较条件及“总是”命题仍被固定量表拒收；错路径首正文的knowledgePointIds含非ASCII字符，schema拒绝，未制造wrong作答证据或后继样本。累计38次生成（37返回原文、1超时），GETmodels另1次。公开规范化审计0事件；该能力已代码验证，本次真实已发布样本尚未触发缺省补false。
- 单次模型生成经六轮已证实不稳定，停止相同方式盲重采样。只读接入调查已落editor-interface-facts.md，父代理真实AI编辑核对补充设计待独立审阅，尚未修改生产；最终代码HEAD8ee539ec仅测试修复，当前采样教师规则C31。

## 第七轮编辑采样与第八轮受控补采样

- 固定224b71f71b8047350fc71504671a19d010f7a6ec，生产真实draft/editor默认开启。第七轮8请求：plan2/draft3/editor3，7原文、1首步editor180秒超时；direct两步发布，wrong首步无published，未伪造attempt/后继。
- 第八轮父批准wrong-only受控补采样，同代码、模型与对照要求：5请求（plan1/draft2/editor2）全部原文返回，两步published；真实错误200.00名义额与未来支付不确定性选项均先保存actualincorrect，再correct重试核验后开放下继外呼。
- 两轮所有最终editor与published activity/questions/coverage/summary深相等，normalization0；完整request/raw hash重核、Activity阶段privatemetadata绑定真实job.inputHash，PLAN旧字节/截断metadata明确兼容不伪称phase字段。
- 全量累计51生成、49原文、2超时；GETmodels1另计；规范化事件0，编辑修订不冒称编译事件。详细见iteration-7/8-sampling-report、对应audit-verification/plan-raw-verification；所有失败未覆盖。
- direct内容及其UI由父与独立reviewer另记。第八轮独立拒收：冻结slot-2.goal承诺第三期实验，但final只变利率两年实验；不得手改goal/body。父安排generic逐项核查冻结goal/purpose的最小编辑prompt修复，等代码独立reviewgate，不立即同规则盲采样；本轮不启动正式viewer验收。

## 第九、十轮与证据目标补核

- 第九轮c7fd2dd/freshwrong-only：5calls、4raw，末editor180秒超时；首步3requiredwrongcorrect6条实际HTTP记录保留，nextdraft保留，无final后继/无fallback。累计56/53/3timeout。
- 父授权第十轮仅质量进程timeout240000入口（source/.env不改），metadata实际确认240k、动态wait750k/510k。5calls全部raw（plan1draft2editor2），2published。独立reviewer拒收：冻结contract.expectedEvidence明确独立PV新参数计算，Step1却仅FV题和折现方法题。
- 第九首步与第十轮两步的四字段finalrawpublished深相等；所有历史request/rawhash重核，Activityprivatemetadata与jobinputHash绑定一致，PLAN旧metadata明示兼容；累计61生成58raw3timeout、GETmodels1另计、norm0。
- 第十轮最后在途editor完整留账，不自称整体验收；等待generic expectedEvidence逐项核查最小prompt修复独立codegate，不手改生成教材。4431direct-reader已父批准读取第七轮已通过runtime+最新build，全providersnull/0newAI，HTML/JS/CSS均实际200正确MIME；wrong-reader未启动。


## 第十一轮

- 固定1051b1ea，freshwrong-only，已有进程timeout240000实际metadata确认，5calls全部raw，plan1draft2editor2，无timeoutretry。3requiredwrongcorrect6条真实HTTP记录保存核验后才放行下继。
- request03/05最终editor与published四字段深相等；全历史request/rawhash重核，Activity阶段绑定真实job.inputHash，PLAN旧metadata明确兼容；累计66生成63raw3timeout、GETmodels1另计、norm0，全部失败保留。
- 独立reviewer contentgate No：仍缺N3冻结实验；原因选项“本金增加”可合理成立；实验无条件每年基数变化存在第一年反例。不可开启4433验收reader，不自行新轮。
- 父安排PLAN逐字分配当前范围purpose/expectedEvidence至slot-local requiredCoverage/topunion，generic互斥选项和固定参数/逐期输入/结果核对，等待最小修复独立代码gate；不手改已生成教材。4431direct已通过样本reader继续全provider=null，旧服务均保留。

## 第十二轮

- 固定057ba8133，actualprocess240k，freshwrong-only4437。PLAN实际逐字保留slot-local完整purpose/expectedEvidence以及topunion，已received即时发独立审阅，不以label当actual教学覆盖。
- 实际3calls plan1draft1editor1：2raw，首editor240005ms网络超时。ready0，无wrongcorrect或后继、无fallback/内部retry、无finalraw伪造。全部失败原文/账保留，不自行重跑。
- 全历史hash重核一致；累计69生成65raw4timeout、GETmodels1另计、norm0。equalityChecks明确空（无final/published），draftstageinputHash绑定与PLAN旧meta单call原文兼容核验见12audit-verification/plan-raw-verification。
- 父057最新fulltest/build后另起4438direct-readerfrom7，全providersnull/0newAI，实际HTML/JS/CSS均200正确MIME；旧4431保留，父最终UI取证。4433错后对reader继续不启，待完整真实内容gate。

## 第十三轮

- same057code/prompt/rubric，父明确网络补采process360000有限预算（source/.env不改），freshwrong-only4439。5calls全部raw，无timeoutretry。
- PLANreceived即时审：stagepurpose/expectedEvidence literal虽保留，却新增第三整合slot违反strict2范围；父及独立reviewer scopeNo。父要求保留在途账；driver不作答第二步，因此没有生成/推进slot3，只2published/3planned，不验收reader、不自采下一轮。
- 03/05finalrawpublished四字段深相等，5hash及privateActivityinputHash绑定核验一致、PLAN旧meta单call兼容；累计74生成70raw4timeout、GETmodels1另计、norm0。失败历史均保留，详见13report/audit-verification。
- 父安排PLAN最后槽整合语义修复与adaptive默认有限timeout适配（不影响common默认），等待designscope/codegate；不手改冻结plan/body/answers。4438已通过directfinalbuild全nullreader保留，4433wrongreader仍不启。

## 第十四轮

- 固定d52aeaf（独立gate通过），freshwrong-only4440，process实际360k；PLANexact2slots/currentstagepurpose/expectedEvidence逐字保留并在既有slot2整合globalgoal，received即时送独立审。
- 5calls全部raw，无timeoutretry；末editor276117ms在360k内，2published/2planned。实际wrongcorrect先保存assert，再开放后继draft/editor。
- 03/05finalrawpublished四字段深相等，5hash/privatestagejobinputHash绑定核验，PLAN旧meta单call兼容，累计79生成75raw4timeout、GETmodels1另计、norm0，失败全部保留。
- 独立reviewer No，唯一Important：Step2 block05 (1+r)×N在5%/2错误=1.10，实为2.10；1+r×N才1.10。N3/原因唯一/新题/actualcause其它对应要求改善不能抵消数学硬错。不启4433，不自行next。
- d52最新build后另起4441direct-readerfrom7，全providersnull/noloadenv/0newAI，实际HTML/JS/CSS200正确MIME，旧4438保留，父取最终UI证据。等待后续最小修复独立gate。


## Iteration 15 — independent content gate No

Code 5cbca22, process budget 360000 ms; wrong-only five received requests (PLAN1/draft2/editor2), two published, all jobs done. Rejected: dim3 temporal source of .25 incorrectly attributed to Year2 interest instead of Year1 interest; dim1/4 cause premise omits N>1, one-period equality counterexample. Minor exponent/linear wording. Error originated raw04 draft and persisted raw05 editor; summary exact equal. All final numeric calculations agree, but do not cure these semantic failures. Four-field editor-to-published deepEqual and all source hashes verified, norm0. Cumulative 84 generation / 80 raw / 4 timeout + modelsGET1. Preserved full diagnostics; 4433 not started. See iteration-15-sampling-report.md and iteration-15/draft-editor-causal-error-comparison.json.


## Iteration 16 — independent Step1 content gate No

Code14351418, wrong-only5 all received, two slots published/alljobsdone; rejected fixeddim1/4: absent same-risk/redeemability/risk-free premise, positive-rate-only cause cannot exclude inflation/default distractors. Failure existed draft02 and editor03 cause exactequal. Actual wrong196.15→correct192.31 and inflation→investment recorded. Step2 retained for diagnostic review, period source correct and26 math expressions agree, cause scope still flagged. Editor final four-fields deepEqual/source hashes verified. Cumulative89gen85raw4timeout+GET1/norm0. 4433 not started, no self-new sampling; see iteration-16-sampling-report.md.


## Iteration 17 — independent Step1 content gate No

417d354, 5calls allraw/alljobsdone/two published. Reject: same-anchor cause prompt leaks PV141.51; correctfeedback reverses discount direction; inflation/risk cause alternatives not excluded. All existed draft02 and persisted editor03; editor only repaired Dfalse conclusion. Editor05 newly quotes reversed correct feedback in Step2 bridge (absent draft04). N3/periodsource and19 numericchecks agree; no semantic acceptance. All source hashes/private bindings/fourfieldsDeepEqual verified, norm0. Cumulative94gen90raw4timeout+GET1. No4433/new sampling/source edits. See iteration-17-sampling-report.md.


## Iteration 18 — independent content review pending

Initial SHA940e260,5calls allraw/two published/jobsdone, allphasehash/privatebindings/fourfieldsDeepEqual pass/norm0. Actual auth safe-config verification is Bearer (api-keyfalse), so internal editorThinkingtrue does NOT map wireenable_thinking; no provider reasoning or max12000 body claim. Auth/parameters untouched, configverify0network. ActualPVwrong515→500; causeA→B. Math12+19 agree, semantic gate pending. Cumulative99gen95raw4historicaltimeout+GET1. 4433 not started; see iteration-18-sampling-report.md.

Iteration18 independent content gateYes dimensions1–6 each2. Final UI/engineering pending; no overallPASS/no AI new call. Reviewer independently confirmed hashes/source deepEqual. Await final build for4433 readonly from18.

18 contentYes readonly4433 started from finalbuild179 (sampling940 separately), allprovidersnull/noenv/0AI. HTML/JS/CSS200 correctMIME verified, provenance retained. Root UI/fullregression pending; totals99/95/4+GET1/norm0 unchanged.


## 最终收口（2026-10-09）

最终工程验收通过：代码检查点 `6c0652953c1d99988bfccff69f1d67d30ce868c4` 完整回归892通过、5项原有跳过，106文件通过、1文件跳过，耗时191.16秒；顺序类型检查和前后端构建均退出0。测试同步修复be999eb1、8002b0ca、c7650407、6c065295均独立审阅通过；此前完整失败日志继续保留。生产源码与实际页面仍为179a54a4，18采样为940e260d。直接答对与错后改正两路线通过内容和实际宽窄屏验收；18固定七维各2分。累计99次生成、95份原文、4次历史超时，另有只读GET1、规范化0，收口阶段没有新增AI调用。实际Bearer未映射推理参数，不能归因于推理开关。结论仅限原HTML已有两步与已审真实样本。详见comparison-and-acceptance.md、final-engineering-verification.md。

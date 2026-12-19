# 真实 AI 编辑补充实施审阅记录

## 已完成门槛

- 设计：`2026-10-08-adaptive-activity-ai-editor-design.md`，review_final 独立通过，无 must-fix。
- 计划：`2026-10-08-adaptive-activity-ai-editor-plan.md`，review_final 独立通过，无 must-fix。澄清维7须在实际UI验证后定分，最终七维门槛不变。
- 用户授权：自主实施到原HTML同范围教学达标；设计与计划由子代理审阅后启动，不重复人工确认。
- 补充实施前代码：8ee539ecd925dfc475548e5f25ba1ae4dcaa1be8；此前六轮生产生成规则最后固定c31cc540。
- 补充实施前验证：`pnpm test --maxWorkers=4`，101文件通过/1跳过，821用例通过/5跳过，30.83秒；typecheck与web/server build通过。默认workers首次有隐私测试字面误报及两个资源争用超时，已保留诊断并修正字段级隐私断言；没有放大测试deadline或修改生产。
- 六轮真实生成38请求：37收到原文、1超时；只读models查询1另计；规范化事件0。全部六轮仍拒收，不能当教学验收。

## 执行中

Task1由fresh editor_audit实施并提交df21e8a554aa7fef50e52710b3f30edf5774842b：真实RED13失败/31通过，最终44/44通过、typecheck及diffcheck通过。review_final独立定向审阅通过，Ready Yes，无Critical/Important；提交版本与所审diff一致，inputHash由service最后注入，阶段路径/保存/失败边界及旧规范化兼容。

Task2由fresh editor_generation提交981cec63db489de24de39532ee6da4d2d69982d0：真实RED provider/normalization12失败与driver3失败；5聚焦文件98用例通过，typecheck、三个脚本strict TypeScript及diffcheck通过。review_final初审唯一Important是采样diagnostic仍用extractJson，可能从坏外壳提取合法内部对象并误记ok，而实际生产严格解析拒收。

Task2定向修复224b71f71b8047350fc71504671a19d010f7a6ec：三阶段badouter旧行为真实RED3失败/10通过，严格parseAdaptiveJson复用后58聚焦用例、类型及三个脚本strict检查通过。review_final复审唯一Important ADDRESSED，无新增Critical/Important，Task2 Ready Yes，允许计划内真实采样；原文保存和received网络事实仍保留，诊断失败不能冒称生产成功。

父完整验证当前224b71：101文件通过/1跳过，856用例通过/5跳过，32.85秒；typecheck、web/server build、diffcheck通过。实际web资产hash未变：index-DEevjrmu.js / index-Dx9eTDfc.css。

Task3正式交fresh editor_sample，新一轮iteration-7，按真实默认两阶段生产行为采样两条路线，通常10请求。内容与实际UI尚未验收，禁止以代码通过冒称教学达标。

Task3首次实采命令自动审批拒绝：认为缺少向具体外部AI目的地发送潜在敏感课程上下文的授权，未执行命令、未创建iteration-7、未新增请求。只读核实目的地为现有 `https://note3-prev-api.askdiandian.com/v1/chat/completions`，脚本空catalog/全新临时runtime，输入仅人工公开CFA数学教学契约、大纲及脚本模拟作答，不含原课程data或真实学员记录。保留原命令与权限，向正常审批提交新增低风险证据复核；不得绕过、间接执行或虚构用户新的具体目的地授权。若再次拒绝，必须由用户明确批准该目的地，不能继续同类尝试。

基于上述只读证据，同一命令正常审批复核已批准并启动，没有绕过或新增人工授权。iteration-7服务4430，全新runtime adaptive-real-quality-fFZ3Iq，模型dots3-note-prev；逐请求账本随后留存。教学与UI尚待验收。

iteration-7 直接答对两步最终内容与桌面/窄屏、练习选择、历史回看均通过独立对应门槛；错后对首步 editor180秒超时，保留失败不发布draft。iteration-8受控wrong-only五次请求全部返回、两步发布，实际修复200元未折现与不确定性归因；仍因冻结goal指定第三期实验而actual只改利率/仍两年被独立拒收。累计51生成、49原文、2超时、modelsGET1、规范化0。全部hash与final/published四字段一致已独立核验，来源真实不等于教学覆盖合格。

最小修复进行中：generic明确slot.goal与requiredCoverage共同约束实际正文；purpose/summary声明不能冒充覆盖，冻结指定期数/过程不能以另一参数实验替代。不改架构、模型、调用次数或已发布内容。iteration8真实缺教与独立评审是语义失败证据；请求集成验证守护完整目标传递，禁止把字符串断言或代码测试冒称模型语义通过。

最小修复已提交c7fd2dd6587e1c5a6fb8b86e068ad3bc29a74060并获review_final独立通过，无Critical/Important。实施者58聚焦用例/typecheck/diffcheck通过；父完整101文件通过/1跳过、856用例通过/5跳过（35.66秒），web/server构建通过。仅draft/editor指令和既有集成断言变化，schema、调用次数、编译/发布、semantic行为均未变。已批准新iteration9 wrong-only真实验证，内容结论仍待最终模型输出。

iteration9首步内容通过，第二步editor180秒超时，未发布；保留全部在途账。iteration10通过既有LEARNING_STUDIO_AI_TIMEOUT_MS进程配置将质量采样等待设240秒，未改代码或凭据文件；五请求全部收到、两步发布。但独立审阅发现两项契约缺漏：首步expectedEvidence指定独立新PV计算，actual只有FV计算与除法概念识别；后继purpose指定第三期实验，actual仍两年利率实验。两年计算、唯一真选项、实际错因修复与来源绑定均正确，也不能抵消这两项缺漏。累计61生成/58原文/3超时/modelsGET1，规范化0。

expectedEvidence通用补充1051b1ea1830f2ed080f8ae24f21f11e5d952fee已获独立代码gate通过，无Critical/Important：指定结果量的新情境求解不能由另一量或方法识别替代，仍只取当前slot相关契约要求。58聚焦/typecheck/diff通过；父856用例通过/5跳过（31.14秒）、101文件通过/1跳过及web/serverbuild通过。允许iteration11 freshwrong-only240秒实采，语义效果仍待真实最终产物。

iteration11两步完整发布但仍拒收：第三期实验未落地；原因题“差额来自本金增加”能指利息转入下一年计息本金，因此并非必然假；改变利率的实验错误声称每年计息基数变大，第一年基数仍100。PV独立检测、全部数值和实际错答修复虽已补齐，也不能掩盖这三项。全账66生成/63原文/3超时/GET1，规范化0；源审计全部通过。

转向规划阶段的具体收口057ba8133cba75d97fd1fff716273736e67e5f5d：PLAN私有coverageAllocationCandidates逐字列原contract阶段purpose/evidence，模型按blueprintscope筛选，并逐字分配到slot.requiredCoverage与topunion；候选不是分配或教学证明，不自动强塞跨版本阶段。直接请求数据测试真实RED缺field1失败，GREEN59聚焦；typecheck/3脚本strict/diff通过。review_final先审该具体设计scope，再审commit，均通过无Critical/Important。父当前完整857通过/5跳过、101文件通过/1跳过（30.94秒），web/serverbuild通过。允许iteration12实采，须先看真实plan是否保留字面义务，再看实际教材；无第三外呼/publicschema/语义假证书变化。

## Rulings

- Ruling: 原架构保持逐Activity，增加每当前Activity一次真实AI编辑，而不继续无限加长提示词盲采样 — 六轮数值、前提与题目真值错误反复，单次生成缺独立核对步骤 — 每Activity新增一次调用与耗时，同一模型自检仍须外部独立验收。
- Ruling: 编辑结果仍标semantic:not-run — 当前SemanticReviewer并未装配，编辑不等于独立通过证明 — 以后任意课程输出不能据此宣称普遍达标。
- Ruling: Task3先审内容，再测UI，最后完整七维门槛 — 展示维无法从原文alone定最终分 — 任何阶段失败都不交付为已通过。
- Ruling: PLAN保留旧单响应私有诊断metadata形状 — 已批准新增phase接口针对Activity两阶段且明确legacy兼容，规划原文不可覆盖、FrozenJobInput仍绑定，driver另记plan requestHash — 最终报告不能冒称生产plan raw metadata已含Activity新增phase字段，未来可单独增强。
- Ruling: 保留已通过的iteration7 direct，并在修复后新目录验证wrong — 固定量表验收两条真实学习产物，未要求同prompt/同冻结plan统计实验；review_final明确认可 — 最终逐路记录code/requestSHA与runtime，不宣称新提示词所有direct输出均已验证，也不隐藏iteration8拒收。

后续迭代12 editor240秒超时；13两步发布但规划额外第三槽、无证据推测错答操作、原因题另一个选项在给定前提下为真，独立拒收。实际超时及编辑耗时支持调整adaptive factory默认：7a7c986仅在既有超时配置缺失/空白时设360000ms，明确是Node socket inactivity并非整次绝对截止；显式非空配置及其他生成器旧30秒规则不变。真实factory→HttpAIGateway→nodePostJson回归RED观察30秒，修复后8测试通过；独立代码门Yes。PLAN全局目标并入已有最后教学槽，不新增总结槽。

d52aeaf仅收紧实际证据归因与原因题真值：错数本身不能证明采用某种运算，必须有实际选择/书面表达及重算支持；所有干扰项在当前题设下确实为假。81聚焦/typecheck/脚本strict通过、独立门Yes。14五次真实请求返回，两步冻结义务和实际错题衔接已落实，仍因editor新增错式把(1+r)×N误算为1+r×N而拒收。79次生成/75原文/4超时，GET1另计，规范化0；不发布草稿替代该失败。

c162afaf要求普通文字与新增错法示例也按括号、运算优先级和分配律逐式核算。5cbca22明确只修实际错误/缺项，尽量保留已经正确且完整的内容，仍必须返回完整JSON，真实第二次editor最终响应为唯一来源。两次定向代码审阅合并门Yes，无Critical/Important；无跳过编辑、程序fallback、第三调用或semantic伪通过。父对最终5cbca22重新完整验证：102文件通过/1跳过，865用例通过/5跳过，35.64秒；typecheck、web/server build通过。新的15 wrong-only实采已授权，教学及最终UI门仍待真实证据，不用离线测试替代。

iteration15五请求全返回，两步发布但固定门仍拒收：draft与editor均把首期5元利息误归次期，正文表中的次期5.25与callout/teachingSummary来源描述不一致；原因题仅正利率且同本金/率/期限便预设复利严格大于单利，缺多期条件，本文一期相等直接反例。独立题目/数值/真实240未折现与通胀必然论修复其余通过，不抵消两硬错误。累计84生成/80原文/4超时/GET1，规范化0；sourcehash和final/published四字段全核验一致。15没有启动最终wrong reader，不以真实来源冒称教学达标。

14351418f91633ca3aed90da115aeafce683f4a1经review_final先具体scope后commit两门Yes：仅generic来源量产生期→后续输入期→贡献结果期的正文/callout/表/摘要交叉核对；以本活动已有相等边界反查比较题干和summary必要条件；错误方法术语与实际表达式作用范围一致。正确完整内容保留及真实第二次editor唯一final来源不变，无schema/更多调用/自动semantic证书。81聚焦/typecheck/三个strict脚本/diff通过；父最新完整102文件通过/1跳过、865测试通过/5跳过（78.84秒），typecheck/web+server build通过。iteration16 fresh wrong-only现有360秒过程配置已批准；未预写语义通过。

iteration16最终89生成/85raw/4超时/GET1/norm0。首步未声明风险/兑现前提，原因题通胀/风险并未条件排除；真实编辑修数值等价却保留这些选项。数值、后继利息期次与第三期实验通过不抵消固定门。417d354重排已有编辑核对，先前提/题干/逐选项，后数学与覆盖，全部满足才保留；具体scope与commit分别独立Yes，81聚焦/type/3脚本strict/diff通过，无新增字段/第三call。

iteration17继续真实No：q2公开同场景新PV141.51泄露q1；q1正确反馈称未来金额小于今天金额，方向反；通胀/风险cause仍未条件排除。editor在后继新增原样引用错误反馈，错误传播；summary正利率复利>单利漏多期边界。全部来源hash/published四字段准确，实际94生成/90raw/4超时/GET1/norm0。参数表/假设列表与正确N3、来源期次已改善，不能抵消这些缺陷；不启动最终wrong reader。

417最新父类型及web/server build通过；完整回归133.96秒出现6失败/859通过/5跳过，均为恢复/HTTP页等待超时；两个后续串行相关文件复查各2失败/13通过，失败网页案例变化。没有放宽断言或时间上限，不能报告当前最终完整回归全过。核对task专属脚本及quality目录身份后正常审批停止14个已结束旧QA/重复reader进程，只保留当时active4446与current4445及用户原4416；保留所有raw和runtime文件。单独actor复现learning整文件2通过（3054/4712ms），web3通过1失败；临时诊断确认累积目录扫描和请求延迟抖动（3397readdir、1796readFile），未证prompt改动触发fake行为回归，未擅加缓存。高CPU Expo属于其他项目，未停止。暂存性能诊断事实，最终仍须新完整验证通过。

只读gateway源码确证api-key兼容分支body原为chat_template_kwargs.enable_thinking:false、max_tokens12000；当时误把该分支当实际配置，已撤回。Task2A mini设计与plan补充经review_final正式双门Yes：仅内部可选providerThinking，editor opt-intrue，PLAN/draft/未指定false、Bearer无额外提供方字段，requestHash包括flag；只正常content原样保存/strictparse，不剥think、不取reasoning字段作正文，无fallback/第三call/semantic变更。

940e260d定向代码门Yes；88聚焦测试、typecheck、三个脚本strict通过。18五次真实请求均收到原文，sampling SHA940，source/phase/privateinput/request/raw哈希与final发布四字段独立一致。安全读取实际配置分支确认Bearer，因此内部flag虽为true，线上未发送推理参数，实际默认推理及输出上限未知；不称推理已开启，不将18质量改善归因于此。18两步逐段复算与实际证据承接通过，固定内容维1–6各2。

179a54a4仅增加每store实例已知ID的正向目录索引，每次仍新读并严格验证JSON与目标身份、哈希，无内容/负向/全局缓存。设计、计划与最终commit scope独立Yes；21store测试通过。关联24通过2项超时明确Pending。父完整maxWorkers2为879通过1失败5跳过、104文件、206.68秒；恢复与web已通过，唯一剩余是learning V2两branch测试5310ms超过默认5秒。typecheck与build通过，工程门未绿。

179最新构建只读reader：direct4447与wrong4433，全provider禁用，新增AI0。父实际宽窄屏、错216后反馈再正确216.32反馈、回看MathML/表格、原因题可操作均留证；review_final亲自查看截图及DOM，18维7=2、七维均2，样本教学与展示通过，整体仍待工程门。累计99生成/95raw/4历史timeout/GET1/norm0。

be999eb1仅test同步/拆V2场景经具体设计、计划、代码与commit四门Yes。每branch原5s和真实完整V1→V2流程保留，实际goal/coverage同一个独立冻结期望，精确证据/body断言保留。父全套2workers为883通过1失败5跳过、105文件、215.37秒；V2及恢复通过，web最后正确submit后默认1s查找完成按钮失败，另清理hook10s。完整日志failed-be999-regression.txt保留，不是15swholetest失败。读取真实submit→getLearningView→setView时序后，下一test-only方案只通过现有clientProp透传实际原Promise，在对应body完成后act刷新再原DOM断言，未动生产/时限/其它故障case。小seam/整个web8通过，独立实际代码门Yes；关联20case19通过1失败为旧firstlearning5s/hook10s，仍Pending，不把局部绿记全绿。该旧case须独立量化及设计审阅后修复。


## 最终收口（2026-10-09）

最终工程验收通过：代码检查点 `6c0652953c1d99988bfccff69f1d67d30ce868c4` 完整回归892通过、5项原有跳过，106文件通过、1文件跳过，耗时191.16秒；顺序类型检查和前后端构建均退出0。测试同步修复be999eb1、8002b0ca、c7650407、6c065295均独立审阅通过；此前完整失败日志继续保留。生产源码与实际页面仍为179a54a4，18采样为940e260d。直接答对与错后改正两路线通过内容和实际宽窄屏验收；18固定七维各2分。累计99次生成、95份原文、4次历史超时，另有只读GET1、规范化0，收口阶段没有新增AI调用。实际Bearer未映射推理参数，不能归因于推理开关。结论仅限原HTML已有两步与已审真实样本。详见comparison-and-acceptance.md、final-engineering-verification.md。

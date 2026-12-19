# Iteration 9 受控采样与来源核验

固定c7fd2dd6587e1c5a6fb8b86e068ad3bc29a74060（generic冻结goal/purpose逐项核查修复已独立代码审阅通过）；模型dots3-note-prev，pipeline adaptive-ai-editor-v1，wrong-only，单请求180秒。现有正常审批通过，输入限公开CFA教学契约/大纲、模型草稿及合成作答，未读原data或真实学员资料，未输出凭据。

实际5请求plan1/draft2/editor2，耗时33834/108964/109840/110789/180005毫秒。最后editor网络超时；4份原文保留，无final后继、无fallback、无内部retry、无手改正文/答案/冻结目标。

course c7c5b76a5291691f3，run run-a2dceaada468419d，plan plan-9e6ab0c303cd491c；slot-tvm首步published act-snap-a8f217f0d60d47ee；slot-compounding失败job adapt-job-7323a22545ce49ae AI_UNAVAILABLE，ready=1。URL http://127.0.0.1:4434/learn/courses/c7c5b76a5291691f3/versions/v2 为不完整诊断路径，不能作双步验收。

runtime C:/Users/juemuel/AppData/Local/Temp/adaptive-real-quality-kBOtZx；采样服务4434/execsession82040保留。三道必做题6条实际错误/正确HTTP结果先持久化再assert，后继守真实证据门；错误包括250误减5%成237.50、折现归于通胀且与利率无关、200未来名义额未折现。实际语义可追溯，不冒称真实学员或推断心理原因。

request03最终editor的activity/questions/coveredGoals/teachingSummary与首步published深相等，无规范化。全部历史56份request hash、53份实际raw hash重核；当轮Activity阶段metadata绑定真实request/raw/job.inputHash，plan旧byte/truncation metadata原文亦等于真实单call。request05没有响应raw/finalmetadata，不虚构。证据见audit-verification/plan-raw-verification；执行前prior-audit-summary保留。

全量实际56生成、53原文、3超时；GETmodels1另计；normalization0。第8轮教学拒收与第9轮网络超时均完整保留。第9轮未获双步内容gate，不启动4433错后对reader。

父已允许4431direct-reader读取第7轮已通过样本：hidden launcherPID51976，最新c7fd2ddbuild，全provider=null，不loadenv、不seed、0新增AI。实际HTML200 text/html，JS index-DEevjrmu.js 200 application/javascript;charset=utf-8，CSS index-Dx9eTDfc.css 200 text/css;charset=utf-8。证据见iteration7/reader-4431-verification及stdout/stderr；无权限取监听PID时字段保持null，不虚构。

网络补采由父另行明确：允许同代码/模型/规则的一次freshwrong-only，并通过既有timeout环境入口将质量单请求预算改240000ms；不改生产行为/次数/质量标准。本轮不自行重跑，所有old样本留存。

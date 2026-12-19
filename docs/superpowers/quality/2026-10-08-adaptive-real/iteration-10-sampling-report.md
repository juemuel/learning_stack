# Iteration 10 受控网络补采与来源核验

固定c7fd2dd6587e1c5a6fb8b86e068ad3bc29a74060，模型dots3-note-prev，pipeline adaptive-ai-editor-v1，wrong-only。第9轮最后editor180秒网络超时后父批准单phase质量预算240000ms，使用已有LEARNING_STUDIO_AI_TIMEOUT_MS进程入口，无source或.env修改；synthetic临时文件验证Node已有进程变量优先于文件值，未加载真实凭据文件作验证。实际metadata确认240000ms，bootstrap750000/next510000。

5真实调用全部返回：plan30028/draft61805/editor38933/draft133005/editor115442毫秒。没有内部retry/fallback/手改，实际body只来自AI最终editor。公开人工CFA契约/大纲、模型草稿及合成作答，空catalog/freshTMP，未上传原data或真实学员资料，凭据只script进程认证无日志/复制。

course c7c5b76a5291691f3，run run-a64ca3e3b5554868，session sess-0090595d841c4c00，plan plan-b1873055d33845b5；slot-tvm快照act-snap-cfa2d35374c14281、slot-compound快照act-snap-a6a3cd765840490c，ready2。URL http://127.0.0.1:4435/learn/courses/c7c5b76a5291691f3/versions/v2 为失败教学样本诊断路径，不能验收交付。runtime C:/Users/juemuel/AppData/Local/Temp/adaptive-real-quality-Jd3tHY，采样service4435/execsession37194保留。

实际HTTP两题wrong→correct四条记录，先保存后assert：FV200/7%先207错误后214正确；折现先乘(1+r)错误后除正确。后继draft/editor均守实际证据门。不能把脚本选答案当真实学员能力证据。

来源核验：request03/05最终editor与published activity/questions/coveredGoals/teachingSummary逐字段深相等，无normalization。全量61requesthash/58rawhash重新计算一致，Activity私有phase metadata绑定真实request/raw/job.inputHash；PLAN旧byte/truncation metadata原文等于真实一次plan调用，不伪称新phasefields。所有历史样本/timeout不覆盖，详细见audit-verification、plan-raw-verification和执行前prior-audit-summary。

全量实际61生成、58原文、3超时；GETmodels1另计；normalization0。AI编辑修订不计作缺省false编译事件。

父转发独立reviewer拒收：contract.progression[0].expectedEvidence明确要求独立新参数PV计算，但Step1只有FV计算与折现方法识别，不能证明该冻结证据目标。最后editor在途仍完整留账，Step2仅供根因验证，不让后继优点抵消首步缺项。未启动wrong-reader。

父已安排generic expectedEvidence逐项核查最小prompt修复，独立代码审阅后才允许下一freshwrong-only。本文不自评教学通过，direct已通过历史样本仍保留，4431只读reader继续无AI运行。

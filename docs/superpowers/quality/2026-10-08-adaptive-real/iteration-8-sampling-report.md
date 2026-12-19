# Iteration 8 受控补采样与来源核验

固定代码224b71f71b8047350fc71504671a19d010f7a6ec；编辑规则adaptive-ai-editor-v1。父明确批准在iteration7首步编辑网络超时后仅补wrong-only，未重跑direct；沿用同一模型、公开CFA教学对照与人工合成作答，正常外呼审批通过，未改目的地或绕过审查。仍180秒单请求，无生产代码、数据、答案或身份手改。

本轮实际5请求（plan1/draft2/editor2），全部返回原文，耗时分别49926/79492/129006/130445/110601毫秒，没有重试或超时。真实AI默认编辑行为未关闭。两步已发布仅表示结构门通过，semantic:not-run未改。

实际course c7c5b76a5291691f3，syllabus syl-163f0e4b4f204558，run run-b1d931a644dd4d2f，session sess-0a61500725574317，plan plan-ef100d72c0de43b3；slot-1与slot-2均有真实published快照，ready=2。服务http://127.0.0.1:4432，URL http://127.0.0.1:4432/learn/courses/c7c5b76a5291691f3/versions/v2；runtime C:/Users/juemuel/AppData/Local/Temp/adaptive-real-quality-oFAoJh；进程execsession60407保留。

首步实际HTTP记录：数字选择题先选未来名义额200.00元incorrect，后选192.31元correct；原因题先选未来的钱不确定incorrect，后选今天的钱可投资赚利息correct。原题完整语义、答案、结果、反馈与顺序先持久化，再assert并开放后继draft/editor。脚本读私有判题准备合成答案，不代表真实学生能力。

只读来源核验：request03/05最终editor的activity/questions/coveredGoals/teachingSummary分别与两份published快照完全深相等，无规范化变换。5份完整request hash重算与calls一致，5份raw hash独立复算；Activity私有phase metadata的requestHash/rawHash与模型调用一致，inputHash与实际冻结job一致。plan仍旧式字节数/截断metadata，原文与单次plan实际调用相等，不伪称具有新phase审计字段。详细证据见iteration-8/audit-verification.json及plan-raw-verification.json。

全量audit-summary实际51生成、49原文、2超时；models只读查询1另计；规范化事件0。编辑模型修订不计作缺省false编译事件。iteration7超时、此前全部失败与本轮原文均保留；iteration8保存执行前prior-audit-summary。

父转发review_final独立内容裁定：本轮拒收。冻结slot-2.goal明确第三期小实验，最终只有利率变化的两年实验，冻结教学目标未实际覆盖。参数变化实验形式本身允许，不把第三期新增为全局固定rubric；拒收原因是本计划已经承诺却未实际完成。未手改已发布内容或冻结目标。

本轮不能作验收交付，不启动正式viewer。父安排generic冻结goal/purpose逐项编辑核查的最小prompt修复，须代码独立审阅通过后才允许下一受控采样。已通过direct样本保留，不重新发布。本文为执行/来源报告，不替代独立教学与UI裁定。

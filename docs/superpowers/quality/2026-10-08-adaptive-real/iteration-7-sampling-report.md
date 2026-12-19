# Iteration 7 实采与来源核验

固定代码：224b71f71b8047350fc71504671a19d010f7a6ec；编辑规则 adaptive-ai-editor-v1。实际生产 AIAdaptiveGenerator 默认草稿→编辑流程，规划一次；人工教学契约/大纲及模拟作答不是模型生成或真实学员表现。教学是否达标由独立 review_final 裁定。

同一命令首次被自动审批拒绝；只读证明现有目的地及纯人工数学输入/空catalog/新临时runtime后，正常审批复核通过。未绕过审批、改目的地、输出或复制凭据。两条路线在新目录运行，单请求180秒，初始等待570秒、后继390秒，硬上限12请求。

本轮实际8请求：plan2、draft3、editor3；7次收到原文，先错后对首步editor在180008毫秒超时。没有草稿降级发布、自动第3调用或手改教学。未构成完整错后对分支，不能验收本轮整体。

| 路线 | 实际course / run / session | 计划/slot与ready | 实际URL及状态 |
|---|---|---|---|
| 直接答对 | c861919d9a76e1a31 / run-b574f6e8e03c4ed8 / sess-08d788002a984616 | plan-48c164fff0334927；step-1-tvm、step-2-compound-interest，2 published | http://127.0.0.1:4430/learn/courses/c861919d9a76e1a31/versions/v2；待独立教学和UI审阅 |
| 先错后对 | c7c5b76a5291691f3 / run-9a5ce59d206f4eab / sess-d90a213b16e74e00 | plan-e8a8f363656e4cdf；slot-tvm，0 published；job adapt-job-9985599cee534c36 failed AI_UNAVAILABLE | http://127.0.0.1:4430/learn/courses/c7c5b76a5291691f3/versions/v2；失败诊断页，不能验收 |

runtime：C:/Users/juemuel/AppData/Local/Temp/adaptive-real-quality-fFZ3Iq；采样服务4430仍保留，旧服务未停止。两条路线的规划来自各自真实调用；并未冒称共享同一plan。

真实HTTP证据：直接对首步两题实际correct结果已先写http-transcript和simulated-attempts，再assert并开放后继draft/editor；先错后对没有已发布首步，因此没有制造任何错误尝试或后继生成。脚本模拟答案读取私有判题，不能证明实际学员能力。

只读来源核验：request03/05最终editor的activity、questions、coveredGoals、teachingSummary分别与两份published snapshot深相等；无规范化差异。每份真实调用完整request hash重算与calls吻合，raw hash独立复算；Activity私有phase metadata的requestHash/rawHash与实际调用及job.inputHash分别一致。超时request08没有raw或final metadata，不虚构。两个plan私有旧metadata仅字节数/截断信息，原文仍与相应实际单调用raw完全相等，见plan-raw-verification.json，不伪称具有新phase字段。

全量audit-summary已按全部历史真实calls复核并更新：46生成、44原文、2超时；GETmodels1另计；规范化事件0。AI编辑是真实生成阶段，不计作缺省false规范化事件。六轮历史失败全部保留，iteration7保留prior-audit-summary及新audit-verification。

父代理已收到首步及双步发布通知。本报告不自评教学通过，不以结构semantic:not-run或编辑自检替代固定七维审阅。未启动正式viewer；须独立内容通过并经父明确后，使用最终build另起全部provider=null的新reader。

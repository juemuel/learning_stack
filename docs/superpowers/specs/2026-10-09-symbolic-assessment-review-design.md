# 符号课程检查题独立核对设计

状态：2026-10-09 子代理 metaphysics_import_design 独立审阅 PASS；延续已授权的逐 Activity 质量推进，不改变课程架构或原始资料。

实际阻断：中华术数 v2 run-bed39c17721b468f 第 3 次生成正文已达标，第二题却写“根据五行相生规则（木生火）”，提前提示待选择的关系。追加长编辑提示未解决问题。

## 范围与来源

只对冻结 learningDesign.courseMode === traditional-symbolic-learning 且当前 slot.goal 或 requiredCoverage 含分类、编码或关系的 Activity 增加专门 AI 检查题核对。依据冻结 buildActivityRequest 的序列化快照，不能读取 await 后发生变化的调用方对象。普通课程保持 draft → final 两次外呼。

符号课程执行 draft → editor → final 三次真实外呼。新增 final 只接收必要冻结目标、允许题型、编辑结果，不重复巨大 originalRequest。要求返回既有四字段 GeneratedActivity，AI 保留 activity 全部内容、coveredGoals 原序原值、questions ID 数量和顺序，仅修订 questions 内容及 teachingSummary。程序使用深度结构等值校验（不受对象键顺序影响）；根对象四字段封闭，任何缺失、多余、正文或身份变化均抛 INVALID_RESPONSE，停止发布，不回退 editor。最终仍由已有 validateActivity 校验题型、绑定、评分和完整范围。

核对要求：已有独立分类题有效时保留；关系题指明具体对象和判断方向，但不得在题面标注待判断的“相生/相克”、给出该组合的已解箭头或答案。学习者可利用正文完整规则表独立判断。全规则并列给出相生与相克并非自动泄漏；仍须人工独立审阅真实样本语义，不能拿关键字扫描冒充验收。错误反馈不得泄漏答案，正确反馈给规则依据；边界不夸称预测效力。短请求携带冻结 goal、requiredCoverage、允许题型与 evidenceState；teachingSummary 只总结实际教学和检测，不能宣称新作答或掌握。

## 留证与失败

metadata 新增 phase editor 与 pipelineVersion adaptive-ai-assessment-v2；v2 的三个阶段均用 v2 版本，旧 v1 draft/final 记录继续可读。留存 stem 为 attempt.draft / attempt.editor / attempt（final），不可覆盖，每阶段保留 inputHash/requestHash/rawHash。editor 不做发布归一化，final 仅沿用既有缺失 short-answer aiEnhanceFeedback=false 的明确留证规则。不得宣称归一化前后字节完全相同；除记录的映射外发布正文及题目必须与真实 final 一致。

第三外呼失败、JSON 错误、身份/正文改变均失败关闭，既有诊断捕获仍生效。无新依赖、无手写样本替代、无用户代答、无修改已发布快照。

## 验收与当前样本处理

测试证明冻结条件、两/三次调用、第三调用无重复 originalRequest、题目身份与正文守恒、缺失/多余/解析/外呼失败拒绝、旧 metadata 兼容与三阶段独立留证。实际 AI 新样本独立审阅原七维 rubric，再进行桌面/窄屏展示核验；第一步通过不等于全十二版本通过。

当前已发布失败样本完全未开始、未作答时，沿用已审阅的一次性 archive-unused-quality-run.ps1，精确加入 run-bed39c17721b468f 允许名单；停服务、全局终态与无学习事实检查、目录边界和 SHA 核对不变，整目录移入 quarantine 后正常恢复生成。不得改状态强行重试已发布任务，原始失败留证保持。

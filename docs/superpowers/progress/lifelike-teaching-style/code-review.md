# 生活化教学语言：独立源代码审阅

2026-10-09，symbolic_final_review。基于用户批准 brief（2026-10-09-lifelike-teaching-style.md）和 3653eb9b 之后当前差异。结论：**PASS（提示词及隔离采样脚本范围）**；真实内容风格与正确性尚须独立样本审阅。

共享 teachingStylePolicy 在初稿、编辑、符号检查题核对的实际 system/user 请求链中传入。具体要求覆盖正文、题干、选项与反馈，生活情境中的条件和后果参与推理，术语在场景中解释；不把角色包装或固定黑名单当作语言质量。原时点、风险可兑现、计息口径、单位精度、专业边界及反泄题约束保留。未新增生产调用或更改触发、题型评分、冻结范围、输出 schema 和已发布快照。

符号第三阶段明确仅润色允许修改的题目和反馈，不能为润色改变正文、绑定、完成规则或 coverage；原深度正文守恒与题目身份校验完全保留。编辑修正未发布草稿错误的既有权限仍有效，不把风格要求变成禁止真正纠错。

public-sample-01 独立 FAIL 后的最小补强已复审：用途或待做决定必须参与结果解释；口语因果区分固定未来目标与今日本金；错误反馈不能逐项排除答案；draft/editor 的 finalOutputChecklist 复核 ASCII 知识点/选项 IDs、未知掌握、实际正文边界和时点/固定量。未添加自动黑名单质量 gate，也未将正文修复 checklist 施加到只能守恒正文的 symbolic 第三阶段。原样本 FAIL 报告和原始响应完整保留，不能手改样本充作通过。

public-sample-02 再次独立 FAIL 后，fix2 按被检测能力区分反馈：原因解释选择题只提示回看位置或检验方向，不能陈述或改写本题正确因果链；数值题不报最终结果。原编辑第5条和 symbolic 检查题反馈指令同步改掉“指明机制”歧义，正文仍完整教因果。参数表明确实际数值目标/冻结规则要求时输出 symbol/meaning/value/unit 表，不拿实验表替代；严格 PV 比较条件须在题内自然说清。未改发布 gate、题型评分、调用层或学习证据。

初稿英文 “incorrect feedback names the reasoning to revisit” 的歧义已最后同义澄清：解释选择题只回看位置/检验方向，不能给正确因果或排除选项；数值题不报最终值。直接阅读 adaptive-english-feedback-focused.txt 为 **2 文件 / 43 测试通过**。第三样本请求在该措辞更新前已冻结，不能追改证据或冒称它使用了后来措辞；没有为同义修辞额外采样。

批准语言补项已落实：policy 首句显式遵守 teachingNorms.languageStyle、课程语言与专业受众，生活化要求在批准的语言、水平与教学风格约束内执行。原上下文仍完整携带 teachingNorms，未改其值；补后 focused 40 项通过由 root 再核验。

原隔离 sample-lifelike-style.ts 初审发现未传必需 captureRaw callback，会在首份真实响应后抛错；已在任何 AI 外呼前修复。随后自动审批明确拒绝正式 frozen course payload 外发（approval-status.json），正式采样命令未执行、载荷未发送；不得重试该拒绝的路径绕过审批。

安全替代 sample-public-lifelike-style.ts 已复审：仅允许精确 public-demo-input.json 路径，明确禁止 formal input。已直接阅读该 fixture，是独立原创公共一期 TVM 数学情境，空 history/evidence/userSources，无正式课程资料、旧教材和学习记录。输出限制本 evidence 新鲜子目录，使用既有真实 gateway，最多三次调用、无 retry，显式保存逐请求原文、capture metadata 与 normalization，不启动学习或写课程。metadata 明确公共 demo、未发布和非学习证据。此样本只可证明公共 demo 的生成表现；**不能称同冻结正式课程输入的受控对照或证明现有课程已达到原 HTML**。

直接阅读真实日志：两条请求传播测试先因缺 policy 失败（adaptive-red.txt）；随后 focused **40 测试**、adaptive **19 文件 / 286 测试**通过。这仅证明请求约束传播和既有边界未回归，不证明真实 AI 的亲切表达、推理自然程度或答案正确性。最终类型/构建和批准语言补项后的新测试由 root 核验。

样本后补强的请求回归日志 adaptive-sample-repair-focused.txt 为 **2 文件 / 41 测试通过**。最新整体 suite、类型/构建由 root 最终记录，不能使用补强前结果充作最终版本验证。

未发现剩余源代码阻断。公共数学 demo 真实样本仍需逐段核对生活情境是否真正参与理解、必要推理和条件完整、检测未被降级、无泄题及评分正确。原 HTML 与现系统稿只能作为本地定性风格参照，输入不同无法据此归因提示词改善；不得以本源审 PASS 代替实际样本质量验收。

最终实际样本审阅：public-sample-01、02、03 均 **FAIL**，具体报告分别为 sample-01-review.md、sample-02-review.md、sample-03-review.md。样本03在生活用途贯穿和错误反馈隔离上进展，但缺 completionRule 导致结构失败，仍复用已解原因情境并遗漏实际比较条件。源代码 PASS 仅确认有界提示词实施，不表示公共 demo 或正式课程质量通过。按 root 约定不继续盲目堆叠提示词；后续质量闭环架构应另行收口与审查，不能手改真实样本作伪。

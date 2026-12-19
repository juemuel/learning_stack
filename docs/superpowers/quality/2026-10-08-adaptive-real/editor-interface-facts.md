# 每 Activity 真实 AI 编辑核对：接口事实与最小草案

状态：只读调查与待审方案，尚未实现或启动新采样。第六轮仍使用 c31cc540 生产规则。

| 现有边界 | 实际能力 | 最小接入影响 |
|---|---|---|
| HttpAIGateway.complete | 只收 system/user，单次返回 string；每次固定公网地址、同配置模型、独立超时；没有内置自动重试、JSON schema response_format 或多阶段会话 | 同一 gateway 显式调用两次即可，不改网关、共享判题或模型配置 |
| AIAdaptiveGenerator.generateActivity | 一次正文调用，原文先 captureRaw，再局部完整 JSON parse、缺省 false 的审计编译 | 每 Activity 一次 draft + 最多一次 editor，最终 payload 沿原 strict parse/compile；PLAN仍一次调用 |
| AdaptiveGenerationStrategy.withCaptureRaw | 每 job/attempt 创建独立 sink；目前只有 text 参数 | 可增加可选 phase 元数据参数；旧 fake/单调用实现仍兼容，不共享并发 sink |
| AdaptiveStore.captureRaw | attempt.txt 使用 wx，1MiB上限，超限留UTF8前缀与truncated记录后fail closed | 两次原文必须不同私有文件；建议 draft 为 attempt.draft.txt，最终 editor 沿 attempt.txt，不覆盖；phase枚举限制，不拼任意路径 |
| captureNormalization | 检查 attempt.txt 已存在，wx写 attempt.normalization.json，只接受真正缺失short-answer false | 最终editor原文沿旧位置可保持该规则；不对draft手动补教学或答案 |
| validateActivity + semanticReviewer | 结构/身份/coverage/预算/判题门后，reviewer只能返回ok/issues，不能返回修订正文；buildServer没有默认装配 | editor属于generator输出形成阶段，不扩reviewer职责；editor审查不是独立验收，不自动把semantic改passed |
| jobretry | failed时attemptNo+1、相同FrozenJobInput/inputHash、再核验当前计划/前序refs/session；succeeded不可重写 | editor失败仍整attempt失败，用户/现有continue可显式新attempt；不循环内部retry，不改已发布快照 |
| FrozenJobInput | context+prerequisiteRefs的JSON hash；不包含provider请求或prompt版本 | 每phase诊断还需保存无凭据request hash、raw hash、编辑规则版本，以及绑定既有inputHash；不能把prompt hash冒称context hash |

## 草案边界

1. Activity仍先使用当前生产builder真实生成draft。draft原文先不可覆盖保存，失败/超限立即终止。AI editor收到同一冻结context、真实前序证据、原始draft作为数据，以及清晰编辑核对规则。最多一次真实外呼，返回完整既有GeneratedActivity JSON；不返回随意patch让程序猜改。
2. 编辑核对聚焦已实证缺陷：条件/经济含义、逐等号与逐期基数/变化来源、完整差额分解、唯一真因果选项、独立迁移/不泄题、分配范围与章节/实验真实覆盖、纯文本/公式载体、实际错误证据承接。规则是通用审查要求，不写固定CFA数值或手写教学答案。
3. editor原文也必须先保存，之后仍局部完整JSON解析、限定元数据编译、原质量门、live边界核验、候选与引用发布。editor失败、非法JSON、审计保存失败、门拒绝均失败，不回退draft、不手写补齐、不继续第三次外呼。
4. 原已发布activity/questions/accepted/correctChoiceId不可改。未发布draft题目/判题载荷是否允许真实editor纠错，应由正式设计明确；程序不重算/重写答案、不放宽全局judge。编辑输出若改变题目必须保持自足、唯一真值、绑定一致与当前冻结能力范围。
5. 诊断应至少区分plan/draft/editor，jobId、attemptNo、context inputHash、phase requestHash、rawHash、prompt version；provider模型/耗时/真实调用数由采样gateway审计提供。每phase保存失败也是failclosed；公共学习DTO仍不暴露诊断/答案。
6. 真实driver两条完整路径将从通常6次请求变为通常10次（2个规划+4draft+4editor），仍符合每轮12次节奏。每次实际网络调用单独计数与留原文；draft诊断与最终输出门阶段明确区分，不混称模型一次生成。actualHTTP wrong/correct核验和后继请求门继续生效。

## 建议定向TDD覆盖

- PLAN一次请求；Activity最多draft/editor各一次，失败不会fallback或第三次。
- 每phase原文先保存，parse失败与审计失败仍有原文且不发布；wx不覆盖，超限/路径枚举拒绝。
- 并发两个job sink不串档；retry另attempt保留上一attempt双raw与request hash。
- 最终仍拒绝非法JSON、wrong slot/coverage、true/null AI升级判题和其它missing字段；安全false规范化只在最终生成编译且可审计。
- 正常编辑后的最终生成payload通过既有gate，published正文/题目等于最终模型内容（除了明确安全元数据diff），不能来自手写fixture替换实际采样。
- driver分别记录draft/editor调用、原文与冻结hash；实际incorrect/correct先保存再核验，失败后不下一Activity外呼。

这份草案没有声明AI editor可保证数学正确。最终仍需按固定HTML量表独立审阅两条真实HTTP路径，再提供可验收URL。

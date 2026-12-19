# 逐 Activity 真实 AI 核对与修订补充设计

状态：子代理 review_final 设计审阅通过，无 must-fix（2026-10-08）。用户已授权自主推进、子代理审阅及真实 AI 迭代到原 HTML 对照可验收；沿用既有逐 Activity 架构，不请求重复人工授权。

## 问题与证据

六轮真实采样证明单次生成的结构正确不代表教学正确：第五轮有单利错等号、原因单选多真命题、期次来源错误及实际覆盖缺项；第六轮仍出现不公平的现金流比较与把“总是”错误命题设为正确答案。继续追加长提示词并随机重采样不足以稳定解决。独立固定量表保持不变。

## 决定

配置真实 AI 的生产 `AIAdaptiveGenerator.generateActivity` 每次最多两次模型请求：当前 Activity 草稿 → 同一配置模型的真实编辑核对及完整修订。规划仍一次请求。编辑始终运行一次，无自动循环；编辑失败时本 job 失败，不能发布草稿或替换手写内容。既有显式重试沿用同一冻结输入、增加 attemptNo，不能改已发布教材。

编辑请求携带原生成请求的约束与冻结上下文、严格解析后的草稿，以及通用核对清单。只输出既有 GeneratedActivity JSON，不新增公共字段。核对全部数值等号、期次来源、比较假设、单选命题与答案唯一性、题干完整条件、实际覆盖与章节、示范/检查题隔离、真实错后对的对应修复、公式显示。编辑允许真实 AI 修改正文和题目以修正问题，不能更改冻结 slot 身份、目标或题型边界，不能生成未来 Activity。

最终编辑结果继续严格 JSON 解析、既有仅缺省 aiEnhanceFeedback=false 的安全编译、确定性质量门和不可变发布。编辑不是独立通过证书；现有 `semantic:not-run` 保持诚实，外部独立教学评审及实际 UI 验收才决定本次是否达标。不扩展 SemanticReviewer 成修改器，不引入通用修复框架、新依赖、新判题器或前端流程。

## 原文与故障边界

- 私有 captureRaw 回调增加可选 phase="draft"；无 phase 沿用原最终响应。AdaptiveStore 对 draft phase 使用 `<attemptNo>.draft.txt` 与相应 `.json`；最终沿用 `<attemptNo>.txt/.json`，缺省规范化审计路径兼容。
- jobId、attemptNo、phase 严格校验，phase 不接受任意路径；两阶段文件都不可覆盖，以 wx 写入。现有 1 MiB 与 UTF-8 截断后失败边界逐阶段保留。任何保存失败立即终止，不进入编辑或发布。
- 草稿原文先保存再严格解析。坏 JSON 不捞内层对象、不自动编辑。编辑原文先保存再严格解析；无返回时不虚构原文。
- 编辑失败、非法 JSON、最终结构/覆盖门失败时不发布；草稿和已经收到的编辑原文仍保留。只有最终结果触发既有缺省字段编译审计，不能覆盖草稿。
- 两次真实请求均进入采样 calls.jsonl，包括各自输入 hash、模型、耗时、状态及原文。每阶段私有诊断元数据还绑定 jobId、attemptNo、冻结 job inputHash、phase requestHash、rawHash 和固定编辑规则版本；requestHash 是完整 system/user 请求 hash，不能冒称冻结 context hash。阶段元数据使用封闭枚举，不接受任意文件路径。凭据与请求头不出现在文档、响应或源码。
- FakeAdaptiveGenerator 不增加模型请求，旧协议测试仍明确是假样本；真实对照必须使用新增生产行为，不能禁用编辑后声称通过。

## 代价与验收

每 Activity 至多增加一次真实调用与相应耗时，异步 job 状态沿用原流程。无新环境变量或无限重试。没有保证同一模型自检消除所有未来错误，最终必须真实采样证明。

编辑可纠正未发布草稿的题干、选项、accepted 或 correctChoiceId；这些修改必须来自真实模型，程序不计算或改写教学答案。已发布题目/判题载荷始终不可变。编辑后的绑定与引用仍须通过现有质量门。

先 TDD 验证原文两阶段保存、失败不降级、上下文冻结、最终严格门及原文不覆盖，子代理代码审阅通过后运行两完整真实路径。固定七维全部至少2且无硬阻断；最终构建后新服务完成桌面/窄屏公式、题目、旧内容回看验收。全部失败历史与实际请求总数保留，不宣称全学科普遍达标。

## 受控推理参数验证补充（iteration17 后）

真实17仍出现检查题互泄答案、经济解释方向反与可真干扰项。只读代码证据：现有api-key兼容请求固定chat_template_kwargs.enable_thinking:false和max_tokens12000；Bearer分支不带这些提供方参数。不能据此断言关闭推理是唯一根因，或接口一定执行推理。

批准实验仅增加内部AIGatewayRequest可选providerThinking:boolean，adaptive editor请求显式true；PLAN、draft及未指定请求保持原false。只有api-key兼容分支映射到enable_thinking，Bearer请求体不增加提供方字段，其他生成器默认不变。全AIGatewayRequest的requestHash包含该flag。原2次Activity调用、1次PLAN、api-key分支12000 token上限、360秒adaptive连接无活动超时、完整原文保存、不可变发布与semantic:not-run都保持。

网关仍只将provider正常message.content作为原始正文；不剥离think文本、不捞取reasoning字段或内层JSON来绕过strictparse。若接口不支持、思考内容混入导致非法JSON、截断或超时，真实失败留存，不发布draft、不补第3请求。模型是否有效执行以及教学是否改善，只能用新的真实最终输出与原固定七维独立审阅验证。无领域数字或手写教材；无新公共输出字段或人类重复批准要求。

实施后实测更正：现有真实配置为Bearer，18仅留内部flag/hash，未向提供方发送推理参数；本轮不是有效推理开启实验。未改变认证以制造实验结果。实际提供方默认推理/输出上限未知；18内容通过须依据原文和固定量表，不作推理因果结论。

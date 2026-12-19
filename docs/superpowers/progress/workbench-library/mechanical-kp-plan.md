# 知识点标签机械编码实施计划

设计：[mechanical-kp-design.md](mechanical-kp-design.md)，独立审阅 PASS：[mechanical-kp-design-review.md](mechanical-kp-design-review.md)。本补充处理本轮真实格式失败；不替代教学验收，不改旧记录或任何教材正文、题目、评分及答案。

实际源码：C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio。保持当前附着工作区，无Git元数据不虚构提交。D保存before/after、red/green及审阅证据。根代理负责统一空闲重启和真实界面试跑。

## 实施

- [x] 先写行为测试并保存RED：非法非空标签可逆UTF8编码；合法ID原样；同标签跨题一致；原对象不变、非标签字段深等、幂等；碰撞不受顺序影响；空/错误类型/无效Unicode/超长原文或编码/超过100标签/超过500转换事件拒绝，不截断、删除或猜测。
- [x] 最小实现纯codec和共享normalizeActivityOutput；仅questions[i].knowledgePointIds[j]。两阶段全payload扫描合法ID，再校验编码碰撞。空白不trim、不同Unicode不合并。保留原短答missing→false，所有转换事件合计最多500；超限抛路径明确错误，不返回部分产物。
- [x] 扩展AdaptiveNormalizationChange为窄union；生产adaptive-store诊断allowlist仅接受精确标签元素路径及codec可复算的from/to。原规则版本和事件保持可读，新标签编码使用明确新版本。保留raw-first、wx不可覆盖和审计写入失败阻止编译。不得只放开任意字符串变更。
- [x] 生产AIAdaptiveGenerator与workbench已有activity-normalize共用函数；assessment conservation先执行再编码，不改守恒检查。不增加流程节点、AI调用或schema豁免。
- [x] 运行codec/normalizer、生成流水线、诊断store、workbench专项回归和server tsc，保存完整快照/命令/日志，交独立子代理审阅，按实际反馈修复复审。

预计文件：新增modules/adaptive/knowledge-point-tag-codec.ts；修改ai-adaptive-generator.ts、adaptive-generator.ts、adaptive-store.ts；新增/修改对应tests/adaptive及tests/prompts测试（按仓库既有测试组织）。不修改共享题目schema、已发布快照、prompt文本、run或AI输出文件。

## 真实验证

- [x] 审阅通过后检查全部flow/job终态，核对4450确切进程身份，重启读取新后端；前端资产保持已审阅版本。
- [x] 从合法课程来源用普通一句需求生成新的真实flow，读取实际raw/normalization/gate；实际出现中文标签时验证原文和转换链保留，未出现也不伪造。旧ff失败保留，不重写为成功，不用诊断原型发布。新296实际两条标签编码，amount-normalization-verification.json深等确认仅标签改变。
- [x] 新终稿独立教学审阅、预览错/对/重置；仅教学通过且可信provenance完整时隔离发布。验证工作台历史正式入口、刷新/返回链、原74文件哈希不变及仅新增派生课程。若教学仍失败，保留并继续修复；不将格式PASS冒称教学PASS。新296教学PASS、wcb98d2e1941a6ddf9发布验证通过，原74不变、仅18派生文件新增。
- [x] 更新主Design/Plan/report/ledger，明确仅当前opaque标签语义、payload碰撞范围及未来registry升级边界；独立最终审阅后向用户交付验收链接。final-review.md PASS，真实两条标签转换及正式发布全链一致，当前活动范围可验收。


# 知识点标签机械编码独立代码审阅

结论：**PASS**，无阻断修改意见。适用范围是当前 opaque 知识点标签的语法编码，不包含教学质量、部署或真实 AI 验收。未编辑产品/运行配置/历史产物，没有重启、浏览器或真实 AI 调用。

独立读取已通过设计、计划、implementation/report、完整 changes.diff、实际 C 源码和两份测试。四产品文件为 codec、ai-adaptive-generator、adaptive-generator、adaptive-store；两测试为 mechanical-knowledge-point-normalization、mechanical-knowledge-point-flow。六份实际 C 文件 SHA256 与 after 快照全部一致，明细已保存 `mechanical-kp-implementation/review-hashes.json`。

## 独立核查结果

- 转换仅发生在 questions[i].knowledgePointIds[j]。题目/选项/绑定 ID、评分答案、正文、反馈、coverage、summary 没有转换；既有短答 missing→false 原规则仍保留。review-schema 明确这些值“仅作标签，不驱动调度”；item-creation 复制标签，不据其做来源查找。
- codec 保留合法 1–128 字符 ASCII ID。非法非空标签按 UTF-8→小写 hex 编码，没有 trim、Unicode 合并、翻译、截断或随机映射；使用原字符串 UTF-8 roundtrip 拒绝不配对 surrogate。8 字符前缀加最多 60 UTF-8 字节，编码超 128 拒绝。前后空白原样编码，纯空白拒绝。其可逆性是通过确定性 hex/UTF-8 构造保证，不依靠语义猜测。
- normalizer 在接受编码前预扫描整个 payload 的所有合法 ID，再检查不同原值碰撞，故题目顺序不会隐藏合法前缀 ID 与编码输出的冲突。相同标签跨题同 ID，顺序与重复次数不变。合法-only 输入返回原 payload；输入不被修改。
- 标签数组缺失/错误类型/超过 100 拒绝，不填字段或删值；questions 超 500 拒绝。标签与旧 flag 事件合计最多 500，第 501 个抛具体路径，不返回部分结果；中间局部 map/数组不会修改原对象。500 不是单独给每种规则的额度。
- store allowlist 限定规范索引：question 0..499、tag 0..99，无前置零、负号或任意路径。事件恰有三项键，path/from/to 类型与值匹配；标签必须实际发生变化且 from 经同 codec 精确产生 to，非法 Unicode、伪造合法目标、大写 hex、额外字段均拒绝。原 missing→false 事件仍用 v1；有标签转换使用 v2。没有放开任意字符串审计。
- 保留先 raw 后 audit 与 `wx` 不覆盖，缺 raw 拒绝。captureNormalization await 失败会阻止生产 generator 返回候选；没有吞掉写错误。旧 flag-only 审计版本保持原样，新类型不要求重写旧记录。
- 生产普通路径在编辑 raw 捕获后执行 final normalization；复核路径先 conservedAssessmentFinal 再 normalization。工作台直接调用同 normalizeActivityOutput；assessment-conservation 在其之前。没有新节点/调用或 schema、评分/守恒豁免。测试明确 semantic:not-run，未把结构通过报为教学通过。

## 独立执行验证

实际 cwd 为 `C:/Users/juemuel/.codex/worktrees/adaptive-activity/learning_stack/apps/learning-studio`；使用 `D:/Dev/runtimes/node/current/node.exe`：

```text
node node_modules/vitest/vitest.mjs run tests/adaptive/mechanical-knowledge-point-normalization.test.ts tests/prompts/mechanical-knowledge-point-flow.test.ts
node node_modules/typescript/bin/tsc -p tsconfig.server.json --noEmit
```

专项 **38/38，2 文件，exit 0**；server tsc **exit 0，无诊断**。独立日志为 `mechanical-kp-implementation/review-green.log`、`review-tsc.log`。已检查作者 red 为 23 failed/15 passed、green 回归为 206/206（10 文件）；独立没有重跑全部 206，不将作者结果冒称独立执行。

## 边界

碰撞保证限定当前 payload。保留所有合法 ID 与将非法字符串编码到同一 ID 域，不能保证跨历史全局唯一；将来若改成 registry/mastery 聚合，需明确保留 namespace 或扩展全局只读碰撞规则。不要仅凭 kp-utf8- 前缀解码任意合法原 ID，应结合审计。

该实现可以解除未来真实输出的中文标签语法障碍；旧 ff13 失败记录及其正文错误不变。空闲部署、新合法来源真实生成、实际 raw/normalization/gate、独立教学验收和正式隔离发布仍由父代理推进。编码通过不批准手机样本教学或原 HTML 质量对照整体通过。

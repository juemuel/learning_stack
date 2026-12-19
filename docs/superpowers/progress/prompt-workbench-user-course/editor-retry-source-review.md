# 编辑续跑入口独立源码审阅

**Spec PASS；Quality PASS。未发现 critical / important 阻塞。** 结论适用于本次冻结的前端补丁；实际浏览器准备与续跑、续跑产物质量仍须另行验收。

独立读取设计/设计审阅、实际完整 diff、新测试和现有提交/输入/执行路径。源码 HEAD 为 `e258047c6fcd0c209e33048614dc77bc1d200ff9`；git 状态仅 `apps/learning-studio/src/web/components/PromptFlowRunPanel.tsx` 修改及 `tests/web/prompt-flow-editor-retry.test.tsx` 新增，未见后端、协议或其他产品文件变更。

独立计算 `editor-retry-final-source-hashes.json` SHA256 为 `48fe5a37b29f7fae22295055ee1bffcc2b26af1e0be01f7bc8ad7af8b65c84c3`，与停写通知一致。清单中的两份源码及隔离 web-retry 三份产物逐项匹配：Panel `317250c7…`、新测试 `3b29e2b8…`；JS `index-COcXJG8d.js`、CSS `index-BbWzxk9X.css` 和 index.html 均匹配。未修改源码、index、HEAD，未启动服务、重复测试或调用 AI。

以下行号以 C worktree 的 `apps/learning-studio` 为根：

- `src/web/components/PromptFlowRunPanel.tsx:152`、`:177` 限制来源为终态 adaptive、真实已执行 editor，并禁止 busy/submitting/unknown/读取失败/读取中/禁用态准备。`:185` 仅调用步骤 GET；`src/web/api/prompt-flow-client.ts:61` 的 HTTP 方法确为 GET。没有准备时 POST 或示例回退。
- Panel `:187` 同时检查 flowId、stepId、record.stepId，并验证 editor 模板、节点、AI 类型、开始时间和 succeeded/failed 状态；同身份但 seeded 回包也拒绝。`:21` 验证原请求非空、user 可解析为对象，以及 draft 的必要对象/数组/摘要形状。此处是输入完整性检查，不是教学内容质量判定。
- Panel `:191` 完整序列化实际 detail.input，没有用编辑后输出或新 working 重建 originalRequest。`:192` 仅装填现有 editor/custom 表单；`:193` 关闭额外 history override、保留 historyText，并采用来源 continuationMode。错误发生于装填前，`:196` 保留已有表单和有效来源标记。
- Panel `:90`、`:92`、`:182` 的表单签名、generation、AbortController、当前 flow、mounted 和提交代次共同拒绝过期结果；表单/记录/禁用状态变化与卸载均清理。`:166` 共用 action/busyRef 锁，准备与新运行不会并发提交；旧 preview 仍由原签名失效路径处理。
- Panel `:200` 以后原提交逻辑未改：用户必须再点运行，才冻结当前 prompt/transfer 与实际 custom input；unknown 仍使用原 intent/key。query 合并、CAS/working 保存、辅助节点、侧栏焦点及 resize 路径未变。`prompt-flow-input.ts:84`–`:98` 仍验证实际原请求及 history，`prompt-flow-executor.ts:32`–`:48` 沿用其上下文和 draft；条件 assessment 与最终 gate 未放宽。
- Panel `:154`、`:257` 的来源提示绑定准备时 exact context、分支/起点/来源/continuationMode 及无额外 history override。用户更改输入后不再无条件声称是原输入。文案明确前置为沿用输入、只重跑后半段、仍需显式运行；原记录及失败未被改写。图的 seeded 状态逻辑没有改变。

已读实际日志：`retry-red.txt` 为 14 failed / 4 passed；`retry-executed-record-red.txt` 为同身份 seeded 回包拒绝用例 1 failed / 21 skipped；最终 `retry-green.txt` 为 5 files / 109 passed。新测试 `:15`–`:43` 覆盖实际输入/零 POST/显式运行、错身份和 shape、GET 失败、迟到与卸载、unknown、读取中断、来源失效、历史文字保留、continuationMode 及非适用记录。typecheck、tracked diffcheck、新测试空白检查及隔离 build 的完成证据与报告相符；未为审阅重新运行测试。Vite 仍有 500 kB chunk advisory，当前 JS 502.90 kB，不构成本次功能阻塞。

明确边界：准备来源标签是当前表单状态，不是新增持久化谱系协议；刷新后的来源追溯应依赖保留的实际 run 输入与验收证据。前端形状检查也不代替服务器语义验证。此次读取检查未发现需要扩大后端或修改 gate 的理由。

Declined-to-judge：原生浏览器布局/真实网络交互由 root 验收；未重跑全套测试；未启动任何真实生成。不能据本源码 PASS 宣称第三轮全链路成功、后半段修复成功、教学质量合格或学员掌握。新的实际执行应单列 round-3-repair，并保留 round-3-attempt-1 失败及原请求证据。

# Whole-change final fix — 工作台自定义上下文边界

修复 whole-change-review.md 唯一 P2。代码基线 18bd1a68；源码已停写，等待独立定点复审。

## 实际 RED → GREEN

新增 `tests/prompts/prompt-custom-context.test.ts` 23 用例后先在未改产品上执行，`final-fix-red.log` 为 18 failed / 5 passed。包括审阅确认的空 version blueprint/design/norms、空 approvedContract、editor draft:null、assessment edited:null，均复现旧工作台错误接受行为。

20 个非法上下文用例分别通过真实 HTTP preview 和 trials 检验：400 + INVALID_PROMPT_CONTEXT、可读完整字段路径、gateway 调用 0、临时根目录完全空（无配置、trial或 reservation 写入）。同型错误覆盖 references/current/base、规范深层数组、slot/plan/budget、acceptedValues、缺失/错误根前置及 originalRequest.user 内冻结契约/蓝图。

两 profile × 九节点默认/custom 合法预览逐字 request 相等，零外呼、零写。另用坏 draft 缺 completionRule 回归，编辑器仍接受并完整携带坏草稿供修复。

## 实现边界

- 新 `src/modules/prompts/prompt-custom-context.ts`：仅工作台输入 validator，复用现有 learningDesignContract、teachingNorms、blueprint、outline、references、slot、evidence、activity/question 等结构；联合 schema 的内部相对路径展开成完整字段路径。
- `prompt-workbench-service.ts`：仅在显式 custom context 的 preview 内先验证，startTrial 继续复用同一 preview，因此预约与计费前拒绝非法前置。
- 编辑器草稿是待修复模型数据：仅要求显式非空 object，不要求先通过最终 Activity/Question schema。assessment 则校验已经编辑的实际四字段 payload。冻结 originalRequest.user 的教学结构独立校验。
- 工作台示例身份用于说明数据依赖，身份只校验非空字符串；不要求真实 runtime 文件键或生成 opaque ID，因此 accepted/development 示例不假装真实已发布来源。
- safeParse 只用于拒绝，保留原输入供同一 compiler；不应用转换，不补字段，不改请求原文。生产 compiler、extractJson、调用次数、评分、normalize、golden、正式生成链均未修改。

范围共四文件：新 validator、新上下文 tests、service 两行接线，以及既有 prompt-routes tests 的轮询 5ms→50ms。后一测试调整解决 Windows 高频读取 record.json 与 atomic rename 竞争；未修改生产存储。

## 最终验证

- `final-fix-focused-final.log`：24 文件 / 309 tests PASS，exit 0；包括 18 golden、正式两次/条件三次链、root 五个真实 HTTP 验收。
- `final-fix-typecheck.log`：应用与 server 双 tsc PASS，exit 0。
- `final-fix-full-suite.log`：`pnpm exec vitest run --maxWorkers=2`，完整 124 文件中 123 PASS / 1 skipped；1128 tests PASS / 5 skipped，exit 0；与此前相同全套新增23 tests，没有新增跳过。
- `final-fix-diffcheck.log`：无 whitespace 错误；两新未跟踪文件与修改文件另做 EOF/行尾空白检查通过。

中间失败原文保留：`final-fix-focused-initial.log`、`final-fix-focused.log` 为联合规范字段路径不足（已纠正）；`final-fix-focused-green.log` 为旧 trial test 的实际 Windows EPERM rename，与新增23用例无关。已将测试轮询降频且最终 focused/full 均通过，没有用重试生产调用、增加 skip 或放松核心断言处理。

未编辑 root/frontend、正式课程/runtime、index；未启动服务、调用 AI 或 commit。Root 可继续独立源码复审、build、浏览器和4450加载验收。软件回归结果不替代真实模型教学质量审阅。

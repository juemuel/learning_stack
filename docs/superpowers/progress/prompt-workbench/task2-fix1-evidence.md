# Task 2 fix round 1 — trial-only 完整 JSON 协议

修复范围：仅 `src/modules/prompts/prompt-workbench-service.ts` 的试跑 `validateShape` 与 `tests/prompts/prompt-routes.test.ts`。其余 Task 2 源码冻结，未编辑 frontend、root 验收、生产 extractJson、正式 runtime、index；未启动服务、调用 AI 或提交。

## RED → GREEN

先新增九节点协议回归，旧代码实跑 `task2-fix1-red.log`：5 failed / 11 passed。五个非 activity 节点将前后叙述里的合法 JSON 标为 shape-passed，实际重现独立审阅 finding。

最小产品改动：删除 trial 服务 extractJson import，九节点统一 BOM/首尾空白处理、完整围栏可接受、对整个剩余文本 JSON.parse。禁止捞取子 JSON。生产生成器提取和重试行为保持。

每节点五种真实录制网关响应：完整 JSON、BOM + 完整 json 围栏、前后叙述、损坏外层内含合法子对象、合法 JSON 但错误根 envelope。逐一验证仅一次网关调用、原始 raw 字符串和独立 SHA256 完全一致、正常协议通过、解析失败为 shape-failed/null，错误根保留真实 parsedOutput 并 shape-failed。只判断形状，不宣称教学质量通过。

## 验证

- `task2-fix1-focused-final.log`：23 文件，286 tests PASS，exit 0。
- `task2-fix1-full-suite-bounded.log`：完整 123 文件中 122 PASS / 1 skipped，1105 tests PASS / 5 skipped，exit 0；命令 `pnpm exec vitest run --maxWorkers=2`。
- `task2-fix1-typecheck-final.log`：应用与 server 双 tsc PASS，exit 0。
- `task2-fix1-diffcheck.log`：git diff --check 无错误（已有 app.ts LF→CRLF 提示）；两修改文件手动 EOF/行尾空格检查通过。

保留默认并行两次失败日志，不覆盖或隐藏：`task2-fix1-full-suite.log` 旧 same-key 轮询 timeout；`task2-fix1-full-suite-recheck.log` 旧 adaptive 5s timeout、两个 trial failed。默认完整并行 Windows 文件 I/O 压力下不稳定，定向均绿；测试 helper 将固定 200×5ms 轮询改成真实 5s 截止，新增协议轮询同样处理并加入错误消息。没有放松内容/调用数/raw/hash/协议断言。限制 worker 的完整套件覆盖相同全部测试，未增加跳过。

源码已停写，供独立定点复审与 root 重 build/browser 验收。

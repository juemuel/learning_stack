# 原始提示词 oracle 与 Windows 并行配置窄审阅

结论：**PASS，无阻断意见**。独立只读审阅实际 D patch、fixture 来源及配置；没有修改产品/测试、操作服务或真实 AI。

原 committed-requests.json SHA256 仍为 `8a434fce3c3b4adaf5202de946345281fc84c809f46cf45dfad0d3cd27a3c7b8`，未用当前生成结果覆盖历史 oracle。新增 committed-original-bundles.json 的 accepted/development 两 profiles 与 D 既有 `workbench-library/backend/before/src/modules/prompts/defaults` 两原始 bundle 深等，source 标识与 captured requests 一致。不是从当前默认反推或改写预期。

原始 18 请求仍全对象精确相等，只将用于编译的输入改为与 oracle 同期的冻结 bundle。另新增当前默认的 18 请求回归：只允许 draft/editor/assessment 三节点各一个带版本 marker 的指导块，其它节点必须零块；分别校验起止 marker 数与完整块数量；仅移除这个块后，system/user/其他请求字段全对象精确等于原 oracle。不是把整个 system/user 丢弃、子串代替精确比较，或删除原 assertions。块内本身由已存在 checkpoint 专项测试与此前指导审阅承担，不将该 bounded 兼容性测试宣称教学质量验证。

compiler test 当前 SHA 为 `e8cc43e785475ccf44b8f00161775bff078327bc26211c0eae0e7cd0ed2c84c6`，新 fixture 为 `406d5f4a27c1e3f2a24d4366e80a3c0b12bc541a59f47a2b74729adc580650ad`，与修复 manifest 一致。原 provenance/freeze/compile 测试没有删除或放宽。

Windows 配置只将 maxWorkers 限为4，保留 threads 和既有 timeout；非Windows undefined。原默认高并发日志19失败文件，控制并发后仅同一文件2项原始黄金输入用例不匹配；修正同期输入后最终默认命令全套通过。这是限制争抢资源的并行配置，不是延长 timeout、跳过测试或吞失败。已独立读取三日志末尾；最终 166 passed/1 skipped 文件、1572 passed/5 skipped 测试、80.36秒。这里读取根代理全套执行日志，不冒称本人独立重新跑了1577项。

该 PASS 限定当前 oracle 修复和 maxWorkers 配置合理性；不替代其它代理的 source 合并审阅或运行切换身份/idle/data 验收。

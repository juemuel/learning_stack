# Operations 两项修复复审

结论：**PASS**。限定复审此前两项安装反馈，无需重复未改变的 PowerShell/AGENTS/候选测试。

- 读取实际 install-operations.mjs 的 localSection 正则，用该正则对实际 README-start 候选执行纯内存替换，确认候选免责声明已去掉且固定 D 启动说明保留。
- install-operations.mjs 在每个实际写前再次核对 target hash；before===null 用 `flag:'wx'`，检查后新文件出现会拒绝创建而不会覆盖。已有 README/AGENTS 原文保留与原 hash 对照仍在。
- consolidate.mjs 同样在每个实际写前重查 D 原 hash，并对新 source 文件用 wx；不因为批量前置检查而退回默认覆盖新增文件。

两脚本 `node --check` 均 exit0；只读/纯内存 scoped 检查 exit0，证据 operations-rereview-check.json，检查脚本 operations-rereview-check.mjs。未运行 --apply，未改产品/服务/环境，未重复候选全套。此前 4/4 候选检查依然有效；安装后的真实 5case Vitest 仍待统一合并执行。

复审 hash：install `411512EE0C06C63419F44B30156B7C2D9ABE2C5355FFF0AD004ADB4FC3792C2A`；consolidate `7467AD73F2EC2C31427744953C4EBE18B25EEAD57C6993628F1887E21ACCC2DD`。这里核查 consolidate 的新增写保护，不替代其它代理对完整 source 合并候选的审阅。

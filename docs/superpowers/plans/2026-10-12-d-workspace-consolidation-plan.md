# D盘统一实施计划

沿用用户授权的独立子代理review及持续完成，不反复人工确认。设计../specs/2026-10-12-d-workspace-consolidation-design.md。

1. 分别只读审计完整C/D产品树、D用户最新UI修改，保存inventory及D before/source/data/runtime哈希；独立设计plan审阅。
2. 生成可复核合入staging：C完整成熟代码+D-only文件+D最新UI冲突合并；保留.git/env/deps/data/runtime，所有D写入CAS保护，原文件备份。
3. 根AGENTS与D固定启动script；用户版本筛选行为测试及可信课程入口约束检查，测试先RED再修实际行为（若必要）。独立范围review。
4. 在D完成完整Vitest、前后端tsc、Vite build，处理合入导致的真实问题，不放宽旧验证；源码和产物hash留存。
5. 独立整体review通过后，所有jobs/flows终态，核对旧C4450精准PID；hidden从绝对D脚本/工作目录启动服务。保存PID/命令与HTTP资源证据。
6. 真页overview筛选/continue/零完成all、工作台/archive/返回正式课程验证；data/runtime全hash不变；收口文档与独立最终审阅，交付用户固定入口。

2026-10-12 执行完成：1–6 均已落实。全量1572通过/5跳过，前后端类型检查及构建通过；4450绝对D入口、HTTP资源哈希一致，原1941 data/runtime文件不变。证据与结果见 ../progress/d-workspace-consolidation/acceptance.md，最终独立部署审阅 final-review.md PASS。

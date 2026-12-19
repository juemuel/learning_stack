# D迁移综合切换前独立审阅

结论：**PASS，允许精准idle切换到已验证D服务**。此结论是切换前代码/构建验证，不是启动后来源/资源/实页/数据最终验收。

源/UI融合及operations先前独立PASS，已装D源码最终manifest仅README、Windows vitest workers、原prompt golden输入测试是批准增量，新增launcher/AGENTS/测试/同期bundle fixture明确列明。独立重算final-source-hashes全部385条匹配实际D；根审计确认C历史树原hash不变，1941原data/runtime仍零变化。

全默认D Vitest最终167文件：166通过、1跳过；1572题通过、5跳过，exit0，80.36秒，日志all-tests-final.log。双tsc/Vite通过。独立从实际D运行合并course-detail与installed launcher两文件 **15/15 PASS**，日志independent-merge-tests.log；不是复制C测试结果。继续卡/零完成/all锁定及五CheckOnly测试均支持真实D合入。

golden-config-review.md独立窄审PASS现已齐：旧committed-requests未覆盖，新输入bundle与旧原defaults深等，18旧请求仍全对象精确；当前18请求只允许三版本marker块，去该块后其它所有字段精确相等。Windows仅maxWorkers4，不延长timeout/删除assertions/吞失败，完整绿支持本地资源调度修复。

switch-to-d窄修已复审：实际旧完整命令精确匹配D data/runtime/env/course/末端port及父子链，stop前再核对command，不用模糊同名脚本；原入口是实际相对C工作目录，尊重历史部署证据不制造absolute命令。hidden启动绝对D launcher/cwd，CheckOnly解析及默认build/绝对Dtsx/CLI边界已审。未执行switch。

下一步root确认当前全flow/job idle，执行精准PID切换；保存实际D进程链/绝对入口、HTTP资源SHA和旧PID退出。实页overview默认已完成、continue/全部锁定/零完成回退，以及workbench/archive/正式回链核验；全data/runtime仍1941旧hash不变。没有这些后置证据前不要声称整个迁移已完成。后续test脚本、node源码与dist均以D为准，历史C只留备份，不再同步回去。

本审阅仅read/test/写D证据，不服务、AI、产品或runtime操作。

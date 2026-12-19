# 已安装D迁移只读预审

当前结论：源合入/固定launcher符合已审方案；切换脚本身份窄修复审通过，**整体仍待完整测试及实页数据保护，不能宣告完成**。

独立重算381源manifest实际D：仅README.md和vitest.config.ts偏离原staging。README为已审operations追加且有installed manifest；vitest仅Windows maxWorkers=4，未改断言/timeout，属于调度收敛，需加入最终manifest。其余379文件全部与合入afterHash一致。operations安装清单含rootlauncher、AGENTS、五case测试及README，根约束与绝对D launcher保持已审行为。

data-after-source-merge-diff.json原1941文件changed=[]/added=[]。双tsc/Vite通过但当前完整测试2个旧golden prompt断言失败（165files pass/1skip/1fail），不能因fixture原C即陈旧就忽略；待实证定位与独立审阅的精确golden更新，再完整D重跑。

## 切换脚本身份窄修及复审

switch-to-d.ps1目前核对固定PID的node executable，但CommandLine只要求任意scripts/start-cfa-learning.ts以及任意包含“ 4450”。应明确验证**旧C绝对start入口、原D data/runtime参数和独立4450端口参数**，不能用任意同名脚本/子串代替旧C服务身份。建议保存可审command/ParentProcessId并核对所监听4450的进程属于已验证链，再停确切PID。不要求端口盲杀，不猜进程。

上述原问题已修：实际脚本将新鲜CIM获取的两个完整command字符串逐字比较，原D data/runtime/env、course与末尾4450包含在整个期望字符串；child父PID必须47220，保存完整已验证身份，stop前再次精确command校验。旧入口实际为相对路径，不能制造不存在的绝对C命令；原部署脚本已固定C working directory是历史来源证据，未来新launcher使用绝对D入口。此次采用完整现有命令/PID父子链能确认应替换服务，不再使用通配符，所以脚本层阻断解除。未执行任何stop/start。

其余逻辑：全部flow/job queued/running则拒绝，JSON读失败终止；hidden以绝对D root脚本/working directory启动，原环境不打印，stdout/stderr保存。调用SkipBuild前须以刚通过D构建asset hash为准。必须在最后两测试解决/通过后执行，启动后另证实际D命令/cwd与HTTPasset，data/runtime仍不变。

本预审不执行切换、启动或修改产品，只写报告。待PID窄修及完整测试证据后复审收口。
